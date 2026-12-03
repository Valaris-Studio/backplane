# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The history `before` cursor is compared with a naive UTC column.

asyncpg refuses a zone-aware value against it, and SQLite silently compares
the wall-clock digits, so these tests pin the contract SQLite can observe:
every spelling of one instant selects the same rows, and the repository only
ever receives a naive value.
"""

import uuid
from datetime import datetime

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import Activity, ActivityAction, ActivityEntityType
from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace
from app.repositories.activity import ActivityRepository

WORKSPACE_HISTORY = "/api/workspaces/default/history"
CURSOR_NAIVE_UTC = datetime(2026, 11, 23, 3, 0, 0)
CURSOR_SPELLINGS = {
    "naive": "2026-11-23T03:00:00",
    "zulu": "2026-11-23T03:00:00.000Z",
    "utc_offset": "2026-11-23T03:00:00+00:00",
    "minus_five": "2026-11-22T22:00:00-05:00",
    "plus_five_thirty": "2026-11-23T08:30:00+05:30",
}
AWARE_SPELLINGS = [name for name in CURSOR_SPELLINGS if name != "naive"]
SUMMARIES_BEFORE_CURSOR = ["at 02:00", "at 01:00"]
# Valid ISO-8601 whose UTC instant falls outside datetime's year range.
OUT_OF_RANGE_CURSORS = ["9999-12-31T23:59:59-05:00", "0001-01-01T00:00:00+05:00"]


def _board_history(board: Board) -> str:
    return f"/api/workspaces/default/boards/{board.id}/history"


@pytest_asyncio.fixture
async def hourly_board_activity(
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_user: User,
) -> None:
    # Read as wall-clock digits, the -05:00 spelling (2026-11-22 22:00) would
    # drop every row and the +05:30 one (08:30) would let 03:00 and 04:00 in.
    for hour in (1, 2, 3, 4):
        db_session.add(
            Activity(
                workspace_id=test_workspace.id,
                board_id=test_board.id,
                actor_id=test_user.id,
                entity_type=ActivityEntityType.card,
                entity_id=uuid.uuid4(),
                action=ActivityAction.updated,
                summary=f"at {hour:02d}:00",
                created_at=datetime(2026, 11, 23, hour, 0, 0),
            )
        )
    await db_session.flush()


async def _summaries(client: AsyncClient, url: str, spelling: str) -> list[str]:
    response = await client.get(url, params={"before": CURSOR_SPELLINGS[spelling]})
    assert response.status_code == 200, response.text
    return [row["summary"] for row in response.json()]


@pytest.mark.parametrize("spelling", list(CURSOR_SPELLINGS))
async def test_workspace_history_before_selects_same_rows_for_every_spelling(
    client: AsyncClient, hourly_board_activity: None, spelling: str
):
    assert await _summaries(client, WORKSPACE_HISTORY, spelling) == SUMMARIES_BEFORE_CURSOR


@pytest.mark.parametrize("spelling", list(CURSOR_SPELLINGS))
async def test_board_history_before_selects_same_rows_for_every_spelling(
    client: AsyncClient, hourly_board_activity: None, test_board: Board, spelling: str
):
    assert (
        await _summaries(client, _board_history(test_board), spelling)
        == SUMMARIES_BEFORE_CURSOR
    )


@pytest.mark.parametrize("spelling", list(CURSOR_SPELLINGS))
async def test_history_before_excludes_the_boundary_row(
    client: AsyncClient, hourly_board_activity: None, test_board: Board, spelling: str
):
    for url in (WORKSPACE_HISTORY, _board_history(test_board)):
        assert "at 03:00" not in await _summaries(client, url, spelling)


@pytest.mark.parametrize("before", OUT_OF_RANGE_CURSORS)
async def test_history_before_without_representable_utc_instant_is_validation_error(
    client: AsyncClient, test_board: Board, before: str
):
    for url in (WORKSPACE_HISTORY, _board_history(test_board)):
        response = await client.get(url, params={"before": before})
        assert response.status_code == 422, response.text
        body = response.json()
        assert (body["error_code"], body["detail"]) == (
            "validation_error",
            "Invalid before filter",
        )


def _record_before_argument(monkeypatch, method_name: str) -> list:
    received = []
    original = getattr(ActivityRepository, method_name)

    async def recording(self, scope_id, limit=50, before=None, **filters):
        received.append(before)
        return await original(self, scope_id, limit, before, **filters)

    monkeypatch.setattr(ActivityRepository, method_name, recording)
    return received


@pytest.mark.parametrize("spelling", AWARE_SPELLINGS)
async def test_workspace_history_hands_repository_a_naive_utc_before(
    client: AsyncClient, test_workspace: Workspace, monkeypatch, spelling: str
):
    received = _record_before_argument(monkeypatch, "list_by_workspace")

    await _summaries(client, WORKSPACE_HISTORY, spelling)

    assert received == [CURSOR_NAIVE_UTC]
    assert received[0].tzinfo is None


@pytest.mark.parametrize("spelling", AWARE_SPELLINGS)
async def test_board_history_hands_repository_a_naive_utc_before(
    client: AsyncClient, test_board: Board, monkeypatch, spelling: str
):
    received = _record_before_argument(monkeypatch, "list_by_board")

    await _summaries(client, _board_history(test_board), spelling)

    assert received == [CURSOR_NAIVE_UTC]
    assert received[0].tzinfo is None


async def test_history_without_before_hands_repository_none(
    client: AsyncClient, test_board: Board, monkeypatch
):
    workspace_calls = _record_before_argument(monkeypatch, "list_by_workspace")
    board_calls = _record_before_argument(monkeypatch, "list_by_board")

    assert (await client.get(WORKSPACE_HISTORY)).status_code == 200
    assert (await client.get(_board_history(test_board))).status_code == 200

    assert workspace_calls == [None]
    assert board_calls == [None]
