# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""From a client's authorization request to a person's decision.

The request arrives on an unauthenticated browser hop, so it is validated,
signed and handed to the consent screen; nothing is stored until a signed-in
person approves. What they approve is a grant: themselves, this client, the
workspaces they ticked, in each every board or the ones they ticked, and the
scopes they left on.
"""

import logging
from datetime import timedelta
from urllib.parse import urlencode

from itsdangerous import BadSignature, SignatureExpired, URLSafeTimedSerializer
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.remote_mcp import mcp_resource, public_origin
from app.exceptions import BadRequestError, ConflictError
from app.models.mcp_oauth import REGISTRATION_PREREGISTERED
from app.models.user import User
from app.repositories.mcp_oauth import McpOAuthRepository
from app.schemas.mcp_oauth import (
    ConsentAccount,
    ConsentClient,
    ConsentDecision,
    ConsentScreen,
    WorkspaceChoice,
)
from app.services.mcp_oauth import clock
from app.services.mcp_oauth.client_metadata import (
    ClientMetadataFetcher,
    cache_seconds,
    is_client_id_url,
    resolve_metadata_document_client,
)
from app.services.mcp_oauth.clients import OAuthClient
from app.services.mcp_oauth.protocol import (
    AuthorizationRefused,
    Exchange,
    Pairs,
    ValidatedAuthorization,
    redirect_host,
)
from app.services.mcp_oauth.selection import (
    either_shape,
    grantable_workspaces,
    selection_required,
    validate_selection,
)
from app.services.mcp_oauth.tokens import credential_digest, instance_protocol

logger = logging.getLogger(__name__)

CONSENT_UI_PATH = "/-/connect"
CONSENT_REQUEST_SALT = "mcp-oauth-consent-request"
# How long a person has between landing on the consent screen and deciding.
CONSENT_REQUEST_MAX_AGE_SECONDS = 600
# The client redeems the code in the same browser round trip.
AUTHORIZATION_CODE_TTL = timedelta(seconds=60)

# The only request parameters carried to the consent screen and back.
CONSENT_PARAMETERS = frozenset(
    {
        "response_type",
        "client_id",
        "redirect_uri",
        "scope",
        "state",
        "code_challenge",
        "code_challenge_method",
        "resource",
    }
)


def _serializer() -> URLSafeTimedSerializer:
    return URLSafeTimedSerializer(
        settings.OAUTH_STATE_SIGNING_KEY, salt=CONSENT_REQUEST_SALT
    )


def _unsign(consent_request: str) -> Pairs:
    try:
        payload = _serializer().loads(
            consent_request, max_age=CONSENT_REQUEST_MAX_AGE_SECONDS
        )
    except SignatureExpired:
        raise BadRequestError(
            "This connection request has expired. Start again from your agent.",
            error_code="mcp_consent_request_expired",
        ) from None
    except BadSignature:
        raise BadRequestError(
            "This connection request is not valid.",
            error_code="mcp_consent_request_invalid",
        ) from None
    return [(str(key), str(value)) for key, value in payload]


class AuthorizationService:
    def __init__(self, db: AsyncSession, fetcher: ClientMetadataFetcher):
        self.repo = McpOAuthRepository(db)
        self.fetcher = fetcher
        self.protocol = instance_protocol()

    async def begin(self, pairs: Pairs) -> str:
        """Validate a client's authorization request and return the consent
        screen URL to send the browser to. Raises AuthorizationRefused."""
        carried = [(key, value) for key, value in pairs if key in CONSENT_PARAMETERS]
        client = await self._client(carried)
        try:
            self.protocol.validate_authorization(carried, Exchange(client=client))
        except AuthorizationRefused as refused:
            if client is None or client.registration == REGISTRATION_PREREGISTERED:
                raise
            # A metadata document is a page anyone can publish: it proves a
            # redirect URI belongs to the document, not that the browser may
            # be sent there before a person decides (RFC 9700 §4.11.2).
            raise AuthorizationRefused(
                refused.error, refused.description, redirect_to=None
            ) from None
        consent_request = _serializer().dumps(carried)
        return f"{public_origin()}{CONSENT_UI_PATH}?{urlencode({'request': consent_request})}"

    async def describe(self, consent_request: str, user: User) -> ConsentScreen:
        client, validated = await self._validated(_unsign(consent_request))
        return ConsentScreen(
            client=ConsentClient(
                client_id=client.client_id,
                name=client.client_name,
                uri=client.client_uri,
                redirect_host=redirect_host(validated.redirect_uri),
            ),
            account=ConsentAccount(id=user.id, email=user.email, name=user.name),
            requested_scopes=validated.requested_scopes,
            workspaces=await grantable_workspaces(self.repo, user.id),
        )

    async def decide(self, decision: ConsentDecision, user: User) -> str:
        """Record the person's decision and return where their browser goes
        next: back to the client, with a code or with access_denied."""
        pairs = _unsign(decision.request)
        client, validated = await self._validated(pairs)
        if decision.account_id != user.id:
            raise ConflictError(
                "You are now signed in as a different account than the one this "
                "screen showed. Review the request again.",
                error_code="mcp_consent_account_changed",
            )
        if decision.decision == "deny":
            return self.protocol.complete_authorization(
                pairs, Exchange(client=client), approved=False
            )

        chosen = await validate_selection(
            self.repo,
            user.id,
            _workspace_choices(decision),
            decision.scopes,
            requested_scopes=validated.requested_scopes,
        )
        exchange = Exchange(client=client, subject=user)
        redirect_to = self.protocol.complete_authorization(pairs, exchange, approved=True)

        now = clock.now()
        client_row = await self.repo.save_client(
            client_id=client.client_id,
            registration=client.registration,
            client_name=client.client_name,
            client_uri=client.client_uri,
            logo_uri=client.logo_uri,
            redirect_uris=list(client.redirect_uris),
            grant_types=list(client.grant_types),
            metadata_expires_at=(
                now + timedelta(seconds=cache_seconds(None))
                if is_client_id_url(client.client_id)
                else None
            ),
        )
        grant = await self.repo.create_grant(
            user_id=user.id,
            client_row_id=client_row.id,
            scopes=list(chosen.scopes),
            resource=mcp_resource(),
            workspaces=chosen.workspaces,
        )
        await self.repo.create_code(
            code_hash=credential_digest(exchange.issued_code),
            grant_id=grant.id,
            redirect_uri=validated.redirect_uri,
            code_challenge=validated.code_challenge,
            expires_at=now + AUTHORIZATION_CODE_TTL,
        )
        logger.info(
            "mcp grant created grant=%s user=%s workspaces=%d all_boards=%d boards=%d scopes=%s",
            grant.id,
            user.id,
            len(chosen.workspaces),
            chosen.all_boards_count,
            chosen.board_count,
            ",".join(chosen.scopes),
        )
        return redirect_to

    async def _validated(self, pairs: Pairs) -> tuple[OAuthClient, ValidatedAuthorization]:
        client = await self._client(pairs)
        validated = self.protocol.validate_authorization(pairs, Exchange(client=client))
        return client, validated

    async def _client(self, pairs: Pairs) -> OAuthClient | None:
        client_id = next((value for key, value in pairs if key == "client_id"), None)
        if not client_id:
            return None
        if is_client_id_url(client_id):
            return await resolve_metadata_document_client(client_id, self.fetcher)
        row = await self.repo.get_client(client_id)
        if row is None or row.registration != REGISTRATION_PREREGISTERED:
            return None
        return OAuthClient.from_row(row)


def _workspace_choices(decision: ConsentDecision) -> list[WorkspaceChoice]:
    choices = either_shape(
        decision.workspaces,
        v1_sent=decision.workspace_id is not None or decision.board_ids is not None,
    )
    if choices is not None:
        return choices
    if decision.workspace_id is None:
        raise selection_required("Choose a workspace and at least one board.")
    return [
        WorkspaceChoice(
            workspace_id=decision.workspace_id, board_ids=decision.board_ids or []
        )
    ]
