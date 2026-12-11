# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import asyncio

import httpx
import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.models.webhooks.webhook import Webhook
from app.services.webhooks.event_emitter import EventEmitter, MAX_CONSECUTIVE_FAILURES
from tests.routers.agents.test_context_receipts_postgres import db_engine as postgres_db_engine

# The shared fixture creates an isolated schema in a disposable local PostgreSQL database.
db_engine = postgres_db_engine


@pytest.mark.slow
@pytest.mark.timeout(60)
async def test_concurrent_failed_deliveries_pause_at_threshold(db_session, db_engine, test_user, test_workspace):
    hook = Webhook(
        workspace_id=test_workspace.id, created_by_id=test_user.id, url="https://example.com/hook",
        secret="shared-key", events=["execution.started"], failure_count=MAX_CONSECUTIVE_FAILURES - 2,
    )
    db_session.add(hook)
    await db_session.commit()
    sessions = async_sessionmaker(db_engine, expire_on_commit=False)
    both_loaded_the_same_counter = asyncio.Barrier(2)

    async def reject(_request):
        await both_loaded_the_same_counter.wait()
        return httpx.Response(503)

    async def deliver():
        async with sessions.begin() as db:
            result = await EventEmitter(db).emit(
                test_workspace.id, "execution.started", {}, transport=httpx.MockTransport(reject),
            )
            assert result[0]["status_code"] == 503

    await asyncio.gather(deliver(), deliver())
    await db_session.refresh(hook)
    assert hook.failure_count == MAX_CONSECUTIVE_FAILURES
    assert hook.is_active is False
