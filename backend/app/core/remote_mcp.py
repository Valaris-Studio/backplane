# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The remote MCP switch and the one public origin it is served from.

Issuer and audience come from configuration alone. A request's Host or
forwarded headers never decide them: whoever can send a header could otherwise
mint metadata pointing clients at an origin of their choosing.
"""

import hmac
import uuid
from urllib.parse import urlsplit

from fastapi import HTTPException, Request
from itsdangerous import BadData, URLSafeTimedSerializer

from app.config import settings

MCP_RESOURCE_PATH = "/mcp"
DELEGATION_HEADER = "X-Backplane-Delegation"
DELEGATION_SALT = "mcp-internal-delegation"
# Minted when the service resolves a caller's access token and spent within
# that same request, so it only has to outlive one request.
DELEGATION_TTL_SECONDS = 60
# Where the remote MCP service, and nobody else, calls the backend.
SERVICE_CHANNEL_PREFIXES = ("/api/internal/mcp/", "/api/delegated/")
MIN_SERVICE_SECRET_LENGTH = 32
LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}


async def require_remote_mcp_enabled() -> None:
    """Router dependency for every remote MCP surface. List it FIRST: a 401,
    403 or 422 from a later dependency would confirm the route exists."""
    if not settings.REMOTE_MCP_ENABLED:
        raise HTTPException(status_code=404, detail="Not Found")


def service_channel_presented(authorization: str) -> bool:
    secret = settings.REMOTE_MCP_SERVICE_SECRET
    scheme, _, presented = authorization.partition(" ")
    return (
        bool(secret)
        and scheme.casefold() == "bearer"
        and hmac.compare_digest(presented.encode(), secret.encode())
    )


def require_service_channel(request: Request) -> None:
    """The caller is this deployment's remote MCP service. That alone grants
    nothing: every answer still depends on the caller it is asking about."""
    if not service_channel_presented(request.headers.get("Authorization", "")):
        raise HTTPException(status_code=401, detail="Unauthorized")


def _delegation_serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(settings.OAUTH_STATE_SIGNING_KEY, salt=DELEGATION_SALT)


def mint_delegation(grant_id: uuid.UUID) -> str:
    """What the service presents, beside its own secret, to act as one grant."""
    return _delegation_serializer().dumps(str(grant_id))


def delegated_grant_id(delegation: str) -> uuid.UUID | None:
    """The grant a delegation names, or None for anything this backend did not
    mint for that purpose within the last minute."""
    try:
        return uuid.UUID(
            str(_delegation_serializer().loads(delegation, max_age=DELEGATION_TTL_SECONDS))
        )
    except (BadData, ValueError):
        return None


def public_origin() -> str:
    return settings.FRONTEND_URL.rstrip("/")


def issuer() -> str:
    return public_origin()


def mcp_resource() -> str:
    return public_origin() + MCP_RESOURCE_PATH


def remote_mcp_configuration_problems() -> list[str]:
    """Why this deployment cannot serve the remote MCP, in operator terms.
    Empty when it can."""
    problems: list[str] = []

    origin = urlsplit(settings.FRONTEND_URL)
    is_loopback_http = (
        origin.scheme == "http"
        and origin.hostname in LOOPBACK_HOSTS
        and settings.is_development
    )
    if origin.scheme != "https" and not is_loopback_http:
        problems.append(
            "FRONTEND_URL must be the instance's public https:// origin "
            "(in Compose, BACKPLANE_URL): agents reach the remote MCP there."
        )
    if (
        not origin.hostname
        or origin.username
        or origin.path not in ("", "/")
        or origin.query
        or origin.fragment
    ):
        problems.append(
            "FRONTEND_URL must be a bare origin (scheme and host, optional port): "
            "it is the OAuth issuer and the base of the /mcp resource."
        )
    if not settings.OAUTH_STATE_SIGNING_KEY:
        problems.append(
            "OAUTH_STATE_SIGNING_KEY is not set, so consent requests cannot be "
            "signed. Generate one with `openssl rand -hex 32`."
        )
    if len(settings.REMOTE_MCP_SERVICE_SECRET) < MIN_SERVICE_SECRET_LENGTH:
        problems.append(
            "REMOTE_MCP_SERVICE_SECRET must be set to at least "
            f"{MIN_SERVICE_SECRET_LENGTH} characters: the remote MCP service "
            "presents it to the backend. Generate one with `openssl rand -hex 32`."
        )
    return problems
