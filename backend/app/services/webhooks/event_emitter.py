# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import asyncio
import hashlib
import hmac
import json
import logging
import uuid

import httpx
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import BadRequestError
from app.models.webhooks.webhook import Webhook
from app.repositories.webhooks.webhook import WebhookRepository
from app.services.webhooks.events import queue_webhooks_changed
from app.services.webhooks.formats import delivery_payload
from app.services.webhooks.url_guard import public_delivery_address

logger = logging.getLogger(__name__)

DELIVERY_TIMEOUT_SECONDS = 5
MAX_CONSECUTIVE_FAILURES = 10


def compute_hmac_signature(payload: str, secret: str) -> str:
    return hmac.new(
        secret.encode("utf-8"),
        payload.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


class PublicWebhookTransport(httpx.AsyncHTTPTransport):
    def __init__(self):
        # Different receiver hostnames may resolve to one IP. Each needs a fresh
        # TLS connection authenticated for its own hostname.
        super().__init__(limits=httpx.Limits(max_keepalive_connections=0))

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        url = request.url
        address = await asyncio.to_thread(public_delivery_address, str(url))
        request.extensions["sni_hostname"] = url.raw_host.decode("ascii")
        # Preserve the original Host header and pin the socket to the checked IP.
        request.url = url.copy_with(host=address)
        return await super().handle_async_request(request)


class EventEmitter:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repo = WebhookRepository(db)

    async def emit(
        self,
        workspace_id: uuid.UUID,
        event: str,
        payload: dict,
        transport: httpx.AsyncBaseTransport | None = None,
    ) -> list[dict]:
        webhooks = await self.repo.list_active_for_event(workspace_id, event)
        if not webhooks:
            return []
        results = []
        async with transport or PublicWebhookTransport() as sender:
            for webhook in webhooks:
                result = await self._send(sender, webhook, event, payload)
                failures = await self.repo.record_delivery(
                    webhook.id, success=result["delivered"], failure_limit=MAX_CONSECUTIVE_FAILURES,
                )
                if failures == MAX_CONSECUTIVE_FAILURES:
                    logger.warning("Webhook %s paused at %d consecutive failures", webhook.id, failures)
                results.append(result)
        queue_webhooks_changed(self.db, workspace_id)
        return results

    async def send_test(
        self, webhook: Webhook, transport: httpx.AsyncBaseTransport | None = None
    ) -> dict:
        async with transport or PublicWebhookTransport() as sender:
            result = await self._send(sender, webhook, "webhook.test", {"test": True})
        return {"delivered": result["delivered"], "status_code": result["status_code"]}

    async def _send(
        self,
        sender: httpx.AsyncBaseTransport,
        webhook: Webhook,
        event: str,
        payload: dict,
    ) -> dict:
        body = json.dumps(
            delivery_payload(webhook.payload_format, event, payload), default=str
        )
        signature = compute_hmac_signature(body, webhook.secret)
        headers = {
            "Content-Type": "application/json",
            "X-Webhook-Event": event,
            "X-Webhook-Signature-256": f"sha256={signature}",
        }
        result = {
            "webhook_id": webhook.id,
            "url": webhook.url,
            "event": event,
            "signature": signature,
            "body": body,
            "status_code": None,
            "delivered": False,
        }
        try:
            # Use the transport directly: AsyncClient logs the complete request
            # URL at INFO, including the bearer token in Slack and Teams URLs.
            request = httpx.Request("POST", webhook.url, content=body, headers=headers)
            if request.url.username or request.url.password:
                auth = httpx.BasicAuth(request.url.username, request.url.password)
                request = next(auth.auth_flow(request))
            async with asyncio.timeout(DELIVERY_TIMEOUT_SECONDS):
                response = await sender.handle_async_request(request)
                result["status_code"] = response.status_code
                result["delivered"] = response.is_success
                await response.aclose()
        except (TimeoutError, httpx.TimeoutException):
            result["error"] = "Delivery timed out"
        except (BadRequestError, httpx.HTTPError, httpx.InvalidURL):
            result["error"] = "Could not reach webhook destination"

        logger.log(
            logging.INFO if result["delivered"] else logging.WARNING,
            "Webhook delivery id=%s event=%s status=%s",
            webhook.id,
            event,
            result["status_code"],
        )
        return result
