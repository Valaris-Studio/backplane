# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime

from sqlalchemy import delete, or_, select, update

from app.models.agents.agent import Agent
from app.models.api_key import ApiKey
from app.models.companion import TOKEN_SCOPE_FULL, CompanionInstallation
from app.repositories.base import BaseRepository


class ApiKeyRepository(BaseRepository[ApiKey]):
    model = ApiKey

    async def stamp_last_used(
        self,
        key_id: uuid.UUID,
        used_at: datetime,
        *,
        older_than: datetime,
        expect_never_used: bool,
    ) -> bool:
        """Stamp a never-used or stale key; True only for the first-use winner.

        One conditional UPDATE: concurrent requests race in the database, not in
        Python. A row that another request already refreshed no longer matches,
        so it is neither overwritten with an older timestamp nor announced twice.
        The caller's loaded value says whether this request saw the key unused;
        RETURNING says whether this request's write is the one that landed.
        """
        stamped = await self.db.scalar(
            update(ApiKey)
            .where(
                ApiKey.id == key_id,
                or_(ApiKey.last_used_at.is_(None), ApiKey.last_used_at < older_than),
            )
            .values(last_used_at=used_at)
            .returning(ApiKey.id)
            .execution_options(synchronize_session=False)
        )
        return expect_never_used and stamped is not None

    async def stamp_mcp_server(
        self,
        key_id: uuid.UUID,
        version: str | None,
        seen_at: datetime,
        *,
        older_than: datetime,
    ) -> None:
        """One conditional UPDATE, so concurrent invocations race in the
        database: a row another request already refreshed with the same
        version is left alone."""
        await self.db.execute(
            update(ApiKey)
            .where(
                ApiKey.id == key_id,
                or_(
                    ApiKey.mcp_server_version.is_distinct_from(version),
                    ApiKey.mcp_server_seen_at.is_(None),
                    ApiKey.mcp_server_seen_at < older_than,
                ),
            )
            .values(mcp_server_version=version, mcp_server_seen_at=seen_at)
            .execution_options(synchronize_session=False)
        )

    async def agent_linked_ids(self, key_ids: list[uuid.UUID]) -> set[uuid.UUID]:
        if not key_ids:
            return set()
        result = await self.db.execute(
            select(Agent.api_key_id).where(Agent.api_key_id.in_(key_ids))
        )
        return set(result.scalars().all())

    async def get_by_key_hash(self, key_hash: str) -> ApiKey | None:
        result = await self.db.execute(
            select(ApiKey).where(ApiKey.key_hash == key_hash)
        )
        return result.scalar_one_or_none()

    async def installation_refuses_keys(self, installation_id: uuid.UUID) -> bool:
        """True when the installation is revoked or not full (capture-only):
        its agent key then authenticates nowhere."""
        found = (
            await self.db.execute(
                select(
                    CompanionInstallation.revoked_at, CompanionInstallation.token_scope
                ).where(CompanionInstallation.id == installation_id)
            )
        ).one_or_none()
        if found is None:
            return False
        revoked_at, token_scope = found
        return revoked_at is not None or token_scope != TOKEN_SCOPE_FULL

    async def lock_installation(self, installation_id: uuid.UUID) -> None:
        """Serialize rotations of one installation's key (a no-op on SQLite)."""
        await self.db.execute(
            select(CompanionInstallation.id)
            .where(CompanionInstallation.id == installation_id)
            .with_for_update()
        )

    async def latest_for_installation(self, installation_id: uuid.UUID) -> ApiKey | None:
        result = await self.db.execute(
            select(ApiKey)
            .where(ApiKey.installation_id == installation_id)
            .order_by(ApiKey.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def delete_for_installation(self, installation_id: uuid.UUID) -> None:
        await self.db.execute(
            delete(ApiKey)
            .where(ApiKey.installation_id == installation_id)
            .execution_options(synchronize_session="fetch")
        )

    async def list_by_user(self, user_id: uuid.UUID) -> list[ApiKey]:
        result = await self.db.execute(
            select(ApiKey)
            .where(ApiKey.user_id == user_id)
            .order_by(ApiKey.created_at.desc())
        )
        return list(result.scalars().all())
