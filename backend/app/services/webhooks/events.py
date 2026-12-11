# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.events import WEBHOOK_CHANGED
from app.services.committed_events import queue_until_commit


def queue_webhooks_changed(db: AsyncSession, workspace_id: uuid.UUID) -> None:
    # The workspace bus reaches non-admins too. Only the authenticated refetch
    # carries destination details or delivery health.
    queue_until_commit(
        db, WEBHOOK_CHANGED, {}, workspace_id, coalesce_key=(WEBHOOK_CHANGED, workspace_id),
    )
