# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The executions `since`/`until` window is compared with a naive UTC column.

asyncpg refuses a zone-aware value against `agent_executions.started_at`, and
SQLite silently compares the wall-clock digits, so these tests pin the contract
SQLite can observe: every spelling of one window selects the same rows on each
of the three list paths (SQL, card-scoped, inflight), and the repository only
ever receives naive values.
"""

from datetime import datetime

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agents.agent import Agent
from app.models.agents.execution import AgentExecution, ExecutionStatus
from app.models.kanban.board import Board
from app.models.kanban.card import Card
from app.models.workspace import Workspace
from app.repositories.agents.execution import ExecutionRepository

EXECUTIONS = "/api/workspaces/default/executions"
SINCE_NAIVE_UTC = datetime(2026, 11, 23, 2, 0, 0)
UNTIL_NAIVE_UTC = datetime(2026, 11, 23, 4, 0, 0)
WINDOW_SPELLINGS = {
    "naive": ("2026-11-23T02:00:00", "2026-11-23T04:00:00"),
    "zulu": ("2026-11-23T02:00:00.000Z", "2026-11-23T04:00:00.000Z"),
    "utc_offset": ("2026-11-23T02:00:00+00:00", "2026-11-23T04:00:00+00:00"),
    "minus_five": ("2026-11-22T21:00:00-05:00", "2026-11-22T23:00:00-05:00"),
    "plus_five_thirty": ("2026-11-23T07:30:00+05:30", "2026-11-23T09:30:00+05:30"),
}
AWARE_SPELLINGS = [name for name in WINDOW_SPELLINGS if name != "naive"]
# since and until are inclusive: both boundary rows stay in.
LABELS_IN_WINDOW = ["at 04:00", "at 03:00", "at 02:00"]
# Valid ISO-8601 whose UTC instant falls outside datetime's year range.
OUT_OF_RANGE_BOUNDS = ["9999-12-31T23:59:59-05:00", "0001-01-01T00:00:00+05:00"]


@pytest_asyncio.fixture
async def hourly_inflight_card_executions(
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_card: Card,
    test_agent: Agent,
) -> None:
    # Running, unfinished and touching one card, so the same rows are reachable
    # through the SQL path, the card_id branch and the inflight branch.
    # 2026-11-22 21:00 to 23:00 is the wall-clock reading of the -05:00 window:
    # a comparison that ignores the offset would select the 22:00 row alone.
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


def _window(spelling: str) -> dict[str, str]:
    since, until = WINDOW_SPELLINGS[spelling]
    return {"since": since, "until": until}


async def _labels(
    client: AsyncClient, spelling: str, **scope: str
) -> tuple[list[str], str]:
    response = await client.get(
        EXECUTIONS, params={**_window(spelling), **scope, "limit": 200}
    )
    assert response.status_code == 200, response.text
    labels = [row["input_summary"] for row in response.json()]
    return labels, response.headers["X-Total-Count"]


@pytest.mark.parametrize("spelling", list(WINDOW_SPELLINGS))
async def test_executions_window_selects_same_rows_for_every_spelling(
    client: AsyncClient, hourly_inflight_card_executions: None, spelling: str
):
    assert await _labels(client, spelling) == (LABELS_IN_WINDOW, "3")


@pytest.mark.parametrize("spelling", list(WINDOW_SPELLINGS))
async def test_card_scoped_executions_window_selects_same_rows_for_every_spelling(
    client: AsyncClient,
    hourly_inflight_card_executions: None,
    test_card: Card,
    spelling: str,
):
    assert await _labels(client, spelling, card_id=str(test_card.id)) == (
        LABELS_IN_WINDOW,
        "3",
    )


@pytest.mark.parametrize("spelling", list(WINDOW_SPELLINGS))
async def test_inflight_executions_window_selects_same_rows_for_every_spelling(
    client: AsyncClient, hourly_inflight_card_executions: None, spelling: str
):
    assert await _labels(client, spelling, status="inflight") == (
        LABELS_IN_WINDOW,
        "3",
    )


@pytest.mark.parametrize("spelling", list(WINDOW_SPELLINGS))
async def test_executions_window_keeps_both_boundary_rows(
    client: AsyncClient,
    hourly_inflight_card_executions: None,
    test_card: Card,
    spelling: str,
):
    for scope in ({}, {"card_id": str(test_card.id)}, {"status": "inflight"}):
        labels, _ = await _labels(client, spelling, **scope)
        assert "at 02:00" in labels and "at 04:00" in labels
        assert "at 01:00" not in labels and "at 05:00" not in labels


@pytest.mark.parametrize("bound", ["since", "until"])
@pytest.mark.parametrize("instant", OUT_OF_RANGE_BOUNDS)
async def test_executions_window_without_representable_utc_instant_is_validation_error(
    client: AsyncClient, test_workspace: Workspace, bound: str, instant: str
):
    response = await client.get(EXECUTIONS, params={bound: instant})
    assert response.status_code == 422, response.text
    body = response.json()
    assert (body["error_code"], body["detail"]) == (
        "validation_error",
        f"Invalid {bound} filter",
    )


def _record_window_arguments(monkeypatch, method_name: str) -> list:
    received = []
    original = getattr(ExecutionRepository, method_name)

    async def recording(self, workspace_id, *args, **filters):
        received.append((filters.get("since"), filters.get("until")))
        return await original(self, workspace_id, *args, **filters)

    monkeypatch.setattr(ExecutionRepository, method_name, recording)
    return received


@pytest.mark.parametrize("spelling", AWARE_SPELLINGS)
async def test_executions_window_hands_repository_naive_utc_bounds(
    client: AsyncClient, test_workspace: Workspace, monkeypatch, spelling: str
):
    listed = _record_window_arguments(monkeypatch, "list_by_workspace")
    counted = _record_window_arguments(monkeypatch, "count_by_workspace")

    await _labels(client, spelling)

    for received in (listed, counted):
        assert received == [(SINCE_NAIVE_UTC, UNTIL_NAIVE_UTC)]
        since, until = received[0]
        assert since.tzinfo is None and until.tzinfo is None


async def test_executions_without_window_hands_repository_none(
    client: AsyncClient, test_workspace: Workspace, monkeypatch
):
    listed = _record_window_arguments(monkeypatch, "list_by_workspace")
    counted = _record_window_arguments(monkeypatch, "count_by_workspace")

    assert (await client.get(EXECUTIONS)).status_code == 200

    assert listed == [(None, None)]
    assert counted == [(None, None)]
