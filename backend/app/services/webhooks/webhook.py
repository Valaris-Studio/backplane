# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import secrets
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ConflictError, ResourceNotFoundError, ValidationError
from app.models.webhooks.webhook import Webhook, WebhookEvent, WebhookPayloadFormat
from app.repositories.webhooks.webhook import WebhookRepository
from app.schemas.webhooks.webhook import WebhookCreate, WebhookUpdate
from app.services.webhooks.event_emitter import EventEmitter
from app.services.webhooks.events import queue_webhooks_changed
from app.services.webhooks.url_guard import validate_delivery_url


class WebhookService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repo = WebhookRepository(db)

    @staticmethod
    def events() -> list[WebhookEvent]:
        # Bare aliases remain valid on saved subscriptions during migration.
        return [e for e in WebhookEvent if not e.value.startswith(("card.", "column."))]

    async def create(
        self,
        workspace_id: uuid.UUID,
        created_by_id: uuid.UUID,
        data: WebhookCreate,
    ) -> Webhook:
        validate_delivery_url(data.url)
        if data.payload_format == WebhookPayloadFormat.generic and not data.secret:
            raise ValidationError("Generic webhooks require a signing secret")
        events = [event.value for event in data.events]
        webhook_id = data.id or uuid.uuid4()
        webhook = await self.repo.create(
            id=webhook_id,
            workspace_id=workspace_id,
            created_by_id=created_by_id,
            url=data.url,
            events=events,
            secret=data.secret or secrets.token_urlsafe(32),
            name=data.name,
            payload_format=data.payload_format.value,
        )
        if webhook is None:
            existing = await self.get(webhook_id, workspace_id)
            if existing.created_by_id != created_by_id:
                raise ResourceNotFoundError("Webhook not found")
            if (
                existing.url != data.url
                or existing.name != data.name
                or existing.payload_format != data.payload_format
                or set(existing.events) != set(events)
                or (data.secret is not None and not secrets.compare_digest(
                    existing.secret.encode(), data.secret.encode(),
                ))
            ):
                raise ConflictError(
                    "This ID already identifies a destination with different settings",
                    error_code="webhook_create_conflict",
                )
            return existing
        queue_webhooks_changed(self.db, workspace_id)
        return webhook

    async def get(
        self, webhook_id: uuid.UUID, workspace_id: uuid.UUID
    ) -> Webhook:
        webhook = await self.repo.get_by_id(webhook_id, workspace_id)
        if not webhook:
            raise ResourceNotFoundError("Webhook not found")
        return webhook

    async def list(
        self, workspace_id: uuid.UUID, is_active: bool | None = None
    ) -> list[Webhook]:
        return await self.repo.list_by_workspace(workspace_id, is_active)

    async def update(
        self,
        webhook_id: uuid.UUID,
        workspace_id: uuid.UUID,
        data: WebhookUpdate,
    ) -> Webhook:
        webhook = await self.repo.get_by_id(webhook_id, workspace_id, for_update=True)
        if webhook is None:
            raise ResourceNotFoundError("Webhook not found")
        if (
            data.payload_format == WebhookPayloadFormat.generic
            and webhook.payload_format != WebhookPayloadFormat.generic
            and not data.secret
        ):
            raise ValidationError("Provide a signing secret when switching to generic JSON")
        updates = data.model_dump(exclude_unset=True, mode="json")
        if data.url is not None:
            validate_delivery_url(data.url)
        if data.is_active and not webhook.is_active:
            updates["failure_count"] = 0
        updated = await self.repo.update(webhook, **updates)
        queue_webhooks_changed(self.db, workspace_id)
        return updated

    async def send_test(self, webhook_id: uuid.UUID, workspace_id: uuid.UUID) -> dict:
        webhook = await self.get(webhook_id, workspace_id)
        return await EventEmitter(self.db).send_test(webhook)

    async def delete(self, webhook_id: uuid.UUID, workspace_id: uuid.UUID) -> None:
        webhook = await self.get(webhook_id, workspace_id)
        await self.repo.delete(webhook)
        queue_webhooks_changed(self.db, workspace_id)
