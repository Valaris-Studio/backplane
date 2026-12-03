# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Regression: the MCP tracker sends zone-aware timestamps, the
tool_invocations columns are naive UTC, and asyncpg refuses an aware value
there, so every POST .../tool-invocations answered 500 on Postgres. SQLite
instead stores the wall-clock digits, which is what these tests can observe.
"""

from datetime import datetime, timedelta, timezone

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agents.agent import Agent
from app.models.agents.execution import AgentExecution, ExecutionStatus
from app.models.agents.tool_invocation import ToolInvocation
from app.models.user import User
from app.models.workspace import Workspace
from app.schemas.agents.execution import ToolInvocationCreate
from app.services.agents.tool_invocation import ToolInvocationService


async def test_record_invocations_stores_aware_timestamps_as_naive_utc_instants(
    db_session: AsyncSession, test_workspace: Workspace, test_agent: Agent, test_user: User
):
    execution = AgentExecution(
        agent_id=test_agent.id,
        workspace_id=test_workspace.id,
        action="implement",
        status=ExecutionStatus.running,
    )
    db_session.add(execution)
    await db_session.flush()

    recorded = await ToolInvocationService(db_session).record_invocations(
        test_agent.id,
        execution.id,
        [
            ToolInvocationCreate(
                tool_name="get_card",
                started_at=datetime(
                    2026, 11, 22, 22, 0, tzinfo=timezone(timedelta(hours=-5))
                ),
                completed_at=datetime(
                    2026, 11, 23, 8, 31, tzinfo=timezone(timedelta(hours=5, minutes=30))
                ),
            )
        ],
        user_id=test_user.id,
    )

    assert [(row.started_at.tzinfo, row.completed_at.tzinfo) for row in recorded] == [
        (None, None)
    ]
    stored = await db_session.execute(
        select(ToolInvocation.started_at, ToolInvocation.completed_at).where(
            ToolInvocation.execution_id == execution.id
        )
    )
    assert stored.all() == [(datetime(2026, 11, 23, 3, 0), datetime(2026, 11, 23, 3, 1))]
