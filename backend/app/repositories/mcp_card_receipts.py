# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.mcp_oauth import McpCardReceipt
from app.repositories.dialect_insert import conflict_aware_insert


class McpCardReceiptRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def claim(
        self,
        *,
        grant_id: uuid.UUID,
        client_request_id: uuid.UUID,
        board_id: uuid.UUID,
        fingerprint: str,
    ) -> uuid.UUID | None:
        """The new receipt's id, or None when this connection already used the
        request id. On PostgreSQL a concurrent claim of the same key waits here
        until the holder's transaction ends, so None means a committed receipt
        exists (or the holder rolled back and this claim won instead)."""
        return await self.db.scalar(
            conflict_aware_insert(self.db, McpCardReceipt)
            .values(
                id=uuid.uuid4(),
                grant_id=grant_id,
                client_request_id=client_request_id,
                board_id=board_id,
                fingerprint=fingerprint,
            )
            .on_conflict_do_nothing(index_elements=["grant_id", "client_request_id"])
            .returning(McpCardReceipt.id)
        )

    async def get(
        self, grant_id: uuid.UUID, client_request_id: uuid.UUID
    ) -> McpCardReceipt | None:
        return await self.db.scalar(
            select(McpCardReceipt)
            .where(
                McpCardReceipt.grant_id == grant_id,
                McpCardReceipt.client_request_id == client_request_id,
            )
            .execution_options(populate_existing=True)
        )

    async def complete(self, receipt_id: uuid.UUID, card_id: uuid.UUID) -> None:
        await self.db.execute(
            update(McpCardReceipt)
            .where(McpCardReceipt.id == receipt_id)
            .values(card_id=card_id)
        )
