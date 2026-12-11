# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.webhooks.webhook import Webhook
from app.repositories.dialect_insert import conflict_aware_insert
from app.utils import utcnow


class WebhookRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def create(
        self, *, id: uuid.UUID, workspace_id: uuid.UUID, created_by_id: uuid.UUID, **values
    ) -> Webhook | None:
        return await self.db.scalar(
            conflict_aware_insert(self.db, Webhook)
            .values(id=id, workspace_id=workspace_id, created_by_id=created_by_id, **values)
            .on_conflict_do_nothing(index_elements=["id"])
            .returning(Webhook)
        )

    async def get_by_id(
        self, webhook_id: uuid.UUID, workspace_id: uuid.UUID | None = None,
        *, for_update: bool = False,
    ) -> Webhook | None:
        stmt = select(Webhook).where(Webhook.id == webhook_id)
        if workspace_id is not None:
            stmt = stmt.where(Webhook.workspace_id == workspace_id)
        if for_update:
            stmt = stmt.with_for_update().execution_options(populate_existing=True)
        return await self.db.scalar(stmt)

    async def list_by_workspace(
        self, workspace_id: uuid.UUID, is_active: bool | None = None
    ) -> list[Webhook]:
        stmt = (
            select(Webhook)
            .where(Webhook.workspace_id == workspace_id)
            .order_by(Webhook.created_at.desc())
        )
        if is_active is not None:
            stmt = stmt.where(Webhook.is_active == is_active)
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def list_active_for_event(
        self, workspace_id: uuid.UUID, event: str
    ) -> list[Webhook]:
        """Get all active webhooks subscribed to a specific event."""
        stmt = (
            select(Webhook)
            .where(
                Webhook.workspace_id == workspace_id,
                Webhook.is_active.is_(True),
            )
        )
        result = await self.db.execute(stmt)
        # Filter by event in Python since events is a JSON array
        webhooks = result.scalars().all()
        return [w for w in webhooks if event in w.events]

    async def update(self, webhook: Webhook, **kwargs) -> Webhook:
        for key, value in kwargs.items():
            setattr(webhook, key, value)
        await self.db.flush()
        await self.db.refresh(webhook)
        return webhook

    async def delete(self, webhook: Webhook) -> None:
        await self.db.delete(webhook)
        await self.db.flush()

    async def record_delivery(
        self, webhook_id: uuid.UUID, *, success: bool, failure_limit: int,
    ) -> int | None:
        stmt = update(Webhook).where(Webhook.id == webhook_id)
        if success:
            stmt = stmt.values(last_delivered_at=utcnow(), failure_count=0)
        else:
            # Concurrent deliveries may have loaded the same counter. Decide
            # whether to pause from the locked row as part of its increment.
            next_count = Webhook.failure_count + 1
            stmt = stmt.values(
                failure_count=next_count,
                is_active=Webhook.is_active & (next_count < failure_limit),
            )
        return await self.db.scalar(stmt.returning(Webhook.failure_count))
