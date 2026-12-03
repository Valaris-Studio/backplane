# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The card-scoped and inflight branches filter `since`/`until` in Python.

Their rows carry naive UTC `started_at`; comparing those with a zone-aware
bound raises TypeError, so the service must hand the filter naive bounds.
"""

from datetime import datetime, timedelta, timezone

import pytest
import pytest_asyncio
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agents.agent import Agent
from app.models.agents.execution import AgentExecution, ExecutionStatus
from app.models.kanban.board import Board
from app.models.kanban.card import Card
from app.models.workspace import Workspace
from app.services.agents.execution import ExecutionService

MINUS_FIVE = timezone(timedelta(hours=-5))
PLUS_FIVE_THIRTY = timezone(timedelta(hours=5, minutes=30))
AWARE_WINDOWS = {
    "utc": (
        datetime(2026, 11, 23, 2, 0, tzinfo=timezone.utc),
        datetime(2026, 11, 23, 4, 0, tzinfo=timezone.utc),
    ),
    "minus_five": (
        datetime(2026, 11, 22, 21, 0, tzinfo=MINUS_FIVE),
        datetime(2026, 11, 22, 23, 0, tzinfo=MINUS_FIVE),
    ),
    "plus_five_thirty": (
        datetime(2026, 11, 23, 7, 30, tzinfo=PLUS_FIVE_THIRTY),
        datetime(2026, 11, 23, 9, 30, tzinfo=PLUS_FIVE_THIRTY),
    ),
}
LABELS_IN_WINDOW = ["at 04:00", "at 03:00", "at 02:00"]


@pytest_asyncio.fixture
async def hourly_inflight_card_executions(
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_card: Card,
    test_agent: Agent,
) -> None:
    # 2026-11-22 21:00 to 23:00 is the wall-clock reading of the -05:00 window:
    # a SQL comparison that ignores the offset would select the 22:00 row alone.
    hourly = [datetime(2026, 11, 23, hour, 0, 0) for hour in (1, 2, 3, 4, 5)]
    for started_at in (*hourly, datetime(2026, 11, 22, 22, 0, 0)):
        db_session.add(
            AgentExecution(
                agent_id=test_agent.id,
                workspace_id=test_workspace.id,
                board_id=test_board.id,
                action="implement",
                status=ExecutionStatus.running,
                input_summary=f"at {started_at:%H:%M}",
                cards_affected=[str(test_card.id)],
                started_at=started_at,
            )
        )
    await db_session.flush()


@pytest.mark.parametrize("window", list(AWARE_WINDOWS))
async def test_card_scoped_window_filters_aware_bounds_without_raising(
    db_session: AsyncSession,
    hourly_inflight_card_executions: None,
    test_workspace: Workspace,
    test_card: Card,
    window: str,
):
    since, until = AWARE_WINDOWS[window]

    rows, total = await ExecutionService(db_session).list_workspace_executions_page(
        test_workspace.id, card_id=test_card.id, since=since, until=until
    )

    assert [row.input_summary for row in rows] == LABELS_IN_WINDOW
    assert total == 3


@pytest.mark.parametrize("window", list(AWARE_WINDOWS))
async def test_inflight_window_filters_aware_bounds_without_raising(
    db_session: AsyncSession,
    hourly_inflight_card_executions: None,
    test_workspace: Workspace,
    window: str,
):
    since, until = AWARE_WINDOWS[window]

    rows, total = await ExecutionService(db_session).list_workspace_executions_page(
        test_workspace.id, status="inflight", since=since, until=until
    )

    assert [row.input_summary for row in rows] == LABELS_IN_WINDOW
    assert total == 3


@pytest.mark.parametrize("window", list(AWARE_WINDOWS))
async def test_bare_list_normalises_its_own_aware_bounds(
    db_session: AsyncSession,
    hourly_inflight_card_executions: None,
    test_workspace: Workspace,
    test_card: Card,
    window: str,
):
    since, until = AWARE_WINDOWS[window]
    service = ExecutionService(db_session)

    for scope in ({}, {"card_id": test_card.id}, {"status": "inflight"}):
        rows = await service.list_workspace_executions(
            test_workspace.id, since=since, until=until, **scope
        )
        assert [row.input_summary for row in rows] == LABELS_IN_WINDOW, scope
