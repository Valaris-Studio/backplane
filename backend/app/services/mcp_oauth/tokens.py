# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Codes and tokens of remote MCP grants: redeeming, refreshing, revoking, and
resolving an access token into the grant it stands for.

Every credential is opaque and stored as a digest. A token carries no
permission of its own: what it may do is read from its grant on each use, so a
revocation, a narrowed grant or a lost membership applies to the next call.
"""

import hashlib
import logging
import uuid
from dataclasses import dataclass
from datetime import datetime, timedelta

from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.core.remote_mcp import issuer, mcp_resource, mint_delegation
from app.core.time import as_utc
from app.models.mcp_oauth import (
    TOKEN_KIND_ACCESS,
    TOKEN_KIND_REFRESH,
    McpGrant,
)
from app.repositories.mcp_oauth import McpOAuthRepository
from app.services.mcp_oauth import clock, scopes
from app.services.mcp_oauth.clients import OAuthClient
from app.services.mcp_oauth.grants import LiveGrant, load_live_grant
from app.services.mcp_oauth.protocol import (
    ACCESS_TOKEN_PREFIX,
    CodeRecord,
    Exchange,
    OAuthProtocol,
    Pairs,
    ProtocolResponse,
    TokenRecord,
)

logger = logging.getLogger(__name__)

# A refresh that was just exchanged may be presented once more within this long
# and still be answered: a client whose response was lost, or two of its
# processes refreshing at once, are not theft. Any other presentation (a second
# replay, or one past the leeway) is confirmed reuse and ends the connection.
REFRESH_REUSE_LEEWAY = timedelta(seconds=30)

# One stamp per window rather than one write per MCP call.
LAST_USED_REFRESH_INTERVAL = timedelta(minutes=5)

REVOKED_BY_PERSON = "revoked_by_person"
REVOKED_BY_CLIENT = "revoked_by_client"
REVOKED_CODE_REPLAYED = "authorization_code_replayed"
REVOKED_REFRESH_REUSED = "refresh_token_reused"
REVOKED_MEMBERSHIP_ENDED = "membership_ended"

INACTIVE = {"active": False}


@dataclass(frozen=True)
class LiveAccessToken:
    expires_at: datetime
    live: LiveGrant


def credential_digest(raw: str) -> str:
    return hashlib.sha256(raw.encode()).hexdigest()


def instance_protocol() -> OAuthProtocol:
    return OAuthProtocol(
        issuer=issuer(),
        resource=mcp_resource(),
        access_token_ttl=settings.REMOTE_MCP_ACCESS_TOKEN_TTL_SECONDS,
    )


class TokenService:
    def __init__(self, db: AsyncSession):
        self.repo = McpOAuthRepository(db)
        self.protocol = instance_protocol()

    async def token(self, pairs: Pairs) -> ProtocolResponse:
        form = _first_values(pairs)
        exchange = Exchange(client=await self._stored_client(form.get("client_id")))
        grant_type = form.get("grant_type")
        if grant_type == "authorization_code":
            return await self._redeem_code(pairs, form, exchange)
        if grant_type == "refresh_token":
            return await self._refresh(pairs, form, exchange)
        return self.protocol.token(pairs, exchange)

    async def revoke(self, pairs: Pairs) -> ProtocolResponse:
        form = _first_values(pairs)
        exchange = Exchange(client=await self._stored_client(form.get("client_id")))
        raw_token = form.get("token")
        token_row = (
            await self.repo.get_token(credential_digest(raw_token)) if raw_token else None
        )
        grant = await self.repo.get_grant(token_row.grant_id) if token_row else None
        if grant is not None:
            exchange.revocable_token = TokenRecord(
                client_id=grant.client.client_id, scope=scopes.render(grant.scopes)
            )
        response = self.protocol.revoke(pairs, exchange)
        if exchange.revocation_requested and grant is not None:
            # RFC 7009 §2.1: either token of a pair ends both. Here that is the
            # whole connection, since its tokens are only handles to the grant.
            await self.revoke_grant(grant, REVOKED_BY_CLIENT)
        return response

    async def live_access_token(
        self, raw_token: str, resource: str
    ) -> LiveAccessToken | None:
        """The grant an access token stands for, as it is right now, or None
        for a token that is not active, for whatever reason."""
        if not raw_token.startswith(ACCESS_TOKEN_PREFIX):
            return None
        token_row = await self.repo.get_token(credential_digest(raw_token))
        if (
            token_row is None
            or token_row.kind != TOKEN_KIND_ACCESS
            or as_utc(token_row.expires_at) <= clock.now()
        ):
            return None
        live = await load_live_grant(
            self.repo, await self.repo.get_grant(token_row.grant_id), resource
        )
        if live is None:
            return None
        return LiveAccessToken(expires_at=as_utc(token_row.expires_at), live=live)

    async def introspection(self, access: LiveAccessToken | None) -> dict:
        """What the service is told about a token. Says nothing about why a
        token is not active."""
        if access is None:
            return INACTIVE
        live = access.live
        grant = live.grant
        now = clock.now()
        if grant.last_used_at is None or (
            now - as_utc(grant.last_used_at) >= LAST_USED_REFRESH_INTERVAL
        ):
            await self.repo.touch_grant(grant.id, now)
        return {
            "active": True,
            "sub": str(grant.user_id),
            "client_id": grant.client.client_id,
            "client_name": grant.client.client_name,
            "grant_id": str(grant.id),
            "aud": grant.resource,
            "iss": issuer(),
            "exp": int(access.expires_at.timestamp()),
            # Union over the workspaces: what the service may offer at all.
            # Each workspace says what it allows itself.
            "scope": scopes.render(live.scopes),
            "operations": live.operations,
            "workspaces": [
                {
                    "id": str(here.workspace.id),
                    "slug": here.workspace.slug,
                    "role": here.role.value,
                    "scope": scopes.render(here.scopes),
                    "operations": here.operations,
                    "all_boards": here.all_boards,
                }
                for here in live.workspaces
            ],
            # For remote services that predate several workspaces: the primary
            # workspace, and the boards of every workspace together.
            "role": live.primary.role.value,
            "workspace": {
                "id": str(live.primary.workspace.id),
                "slug": live.primary.workspace.slug,
            },
            "board_ids": sorted(str(board_id) for board_id in live.board_ids),
            # What the service presents, beside its own secret, to act as this
            # grant on the delegated routes. The caller's token stops here.
            "delegation": mint_delegation(grant.id),
        }

    async def revoke_grant(self, grant: McpGrant, reason: str) -> None:
        if await self.repo.revoke_grant(grant.id, reason=reason, at=clock.now()):
            logger.info(
                "mcp grant revoked grant=%s user=%s reason=%s",
                grant.id,
                grant.user_id,
                reason,
            )

    async def end_membership_grants(
        self, workspace_id: uuid.UUID, user_id: uuid.UUID
    ) -> None:
        """Being added back later is not consenting again, so a membership
        that ends takes that workspace out of the person's connections for
        good. A connection keeps its other workspaces, and ends only when it
        has none left."""
        dropped, revoked = await self.repo.drop_member_workspace(
            workspace_id, user_id, reason=REVOKED_MEMBERSHIP_ENDED, at=clock.now()
        )
        if dropped:
            logger.info(
                "mcp grants lost a workspace workspace=%s user=%s count=%d "
                "revoked=%d reason=%s",
                workspace_id,
                user_id,
                dropped,
                revoked,
                REVOKED_MEMBERSHIP_ENDED,
            )

    async def workspace_deleted(self, workspace_id: uuid.UUID) -> None:
        """Before a workspace is deleted: connections that also hold other
        workspaces keep them, instead of going down with its cascade."""
        dropped, revoked = await self.repo.drop_deleted_workspace(
            workspace_id, reason=REVOKED_MEMBERSHIP_ENDED, at=clock.now()
        )
        if dropped:
            logger.info(
                "mcp grants lost a deleted workspace workspace=%s count=%d revoked=%d",
                workspace_id,
                dropped,
                revoked,
            )

    async def _stored_client(self, client_id: str | None) -> OAuthClient | None:
        # No network on this path: a client that holds a code or a token was
        # stored when its person consented, and a token request must not be a
        # way to make this server fetch a URL.
        if not client_id:
            return None
        row = await self.repo.get_client(client_id)
        return OAuthClient.from_row(row) if row else None

    async def _redeem_code(
        self, pairs: Pairs, form: dict[str, str], exchange: Exchange
    ) -> ProtocolResponse:
        now = clock.now()
        raw_code = form.get("code")
        code_row = (
            await self.repo.get_code(credential_digest(raw_code)) if raw_code else None
        )
        grant = await self.repo.get_grant(code_row.grant_id) if code_row else None
        if code_row is not None and grant is not None:
            if code_row.consumed_at is not None:
                # A code presented twice may have been intercepted: whatever
                # its first use issued is withdrawn (RFC 6749 §4.1.2).
                await self.revoke_grant(grant, REVOKED_CODE_REPLAYED)
            elif grant.revoked_at is None and as_utc(code_row.expires_at) > now:
                exchange.code = CodeRecord(
                    client_id=grant.client.client_id,
                    redirect_uri=code_row.redirect_uri,
                    scope=scopes.render(grant.scopes),
                    code_challenge=code_row.code_challenge,
                )
                exchange.subject = grant

        response = self.protocol.token(pairs, exchange)
        if exchange.issued_tokens is None:
            return response
        if not await self.repo.consume_code(code_row.id, now):
            # Two requests redeemed the same code at once and the other one
            # won. This one is the replay.
            await self.revoke_grant(grant, REVOKED_CODE_REPLAYED)
            return self.protocol.invalid_grant()
        await self._store_tokens(grant, exchange.issued_tokens, now)
        return response

    async def _refresh(
        self, pairs: Pairs, form: dict[str, str], exchange: Exchange
    ) -> ProtocolResponse:
        now = clock.now()
        raw_token = form.get("refresh_token")
        token_row = (
            await self.repo.get_token(credential_digest(raw_token)) if raw_token else None
        )
        if token_row is not None and token_row.kind != TOKEN_KIND_REFRESH:
            token_row = None
        grant = await self.repo.get_grant(token_row.grant_id) if token_row else None

        if (
            token_row is not None
            and grant is not None
            and grant.revoked_at is None
            and as_utc(token_row.expires_at) > now
        ):
            reused = token_row.rotated_at is not None and (
                token_row.replayed_at is not None
                or now - as_utc(token_row.rotated_at) > REFRESH_REUSE_LEEWAY
            )
            if reused:
                await self.revoke_grant(grant, REVOKED_REFRESH_REUSED)
            elif await load_live_grant(self.repo, grant, grant.resource) is not None:
                exchange.refresh_token = TokenRecord(
                    client_id=grant.client.client_id,
                    scope=scopes.render(grant.scopes),
                )
                exchange.subject = grant

        response = self.protocol.token(pairs, exchange)
        if exchange.issued_tokens is None:
            return response
        # Losing the rotation to a concurrent exchange makes this the one
        # replay, inside the leeway by construction since that exchange just
        # happened. Losing the replay too makes it reuse. Both are conditional
        # updates, so concurrent presentations are counted like sequential ones.
        answered = await self.repo.rotate_refresh_token(
            token_row.id, now
        ) or await self.repo.claim_refresh_replay(token_row.id, now)
        if not answered:
            await self.revoke_grant(grant, REVOKED_REFRESH_REUSED)
            return self.protocol.invalid_grant()
        await self._store_tokens(grant, exchange.issued_tokens, now)
        return response

    async def _store_tokens(self, grant: McpGrant, issued: dict, now: datetime) -> None:
        await self.repo.create_token(
            token_hash=credential_digest(issued["access_token"]),
            kind=TOKEN_KIND_ACCESS,
            grant_id=grant.id,
            expires_at=now + timedelta(seconds=issued["expires_in"]),
        )
        if "refresh_token" in issued:
            await self.repo.create_token(
                token_hash=credential_digest(issued["refresh_token"]),
                kind=TOKEN_KIND_REFRESH,
                grant_id=grant.id,
                expires_at=now
                + timedelta(seconds=settings.REMOTE_MCP_REFRESH_TOKEN_TTL_SECONDS),
            )


def _first_values(pairs: Pairs) -> dict[str, str]:
    values: dict[str, str] = {}
    for key, value in pairs:
        values.setdefault(key, value)
    return values
