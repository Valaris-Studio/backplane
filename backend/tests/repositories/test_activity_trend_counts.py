# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import ActivityAction, ActivityEntityType
from app.models.agents.agent import Agent
from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace
from app.repositories.activity import ActivityRepository

WINDOW_START = datetime(2026, 11, 10, 0, 0)
WINDOW_END = datetime(2026, 11, 17, 0, 0)


async def _record(
    repo: ActivityRepository,
    workspace: Workspace,
    actor: User,
    when: datetime,
    *,
    entity_type: ActivityEntityType = ActivityEntityType.card,
    action: ActivityAction = ActivityAction.created,
    board_id: uuid.UUID | None = None,
    agent_id: uuid.UUID | None = None,
    principal_key: str | None = "",
) -> None:
    await repo.record(
        workspace_id=workspace.id,
        actor_id=actor.id,
        entity_type=entity_type,
        entity_id=uuid.uuid4(),
        action=action,
        board_id=board_id,
        agent_id=agent_id,
        principal_key=principal_key,
        summary="trend fixture",
        created_at=when,
    )


@pytest.fixture
def repo(db_session: AsyncSession) -> ActivityRepository:
    return ActivityRepository(db_session)


@pytest.fixture
async def other_workspace(db_session: AsyncSession, second_user: User) -> Workspace:
    workspace = Workspace(name="Elsewhere", slug="elsewhere", created_by=second_user.id)
    db_session.add(workspace)
    await db_session.flush()
    return workspace


def _as_plain_rows(rows) -> list[tuple]:
    return sorted(
        (
            (str(row[0]), row[1].value, row[2].value, row[3], row[4], row[5], row[6])
            for row in rows
        ),
        key=repr,
    )


def _count_by_day(rows) -> dict[str, int]:
    totals: dict[str, int] = {}
    for row in rows:
        totals[str(row[0])] = totals.get(str(row[0]), 0) + row[6]
    return totals


# --- trend_counts -------------------------------------------------------------


async def test_trend_counts_groups_by_day_entity_action_and_actor(
    repo, test_workspace, test_user, second_user, test_agent
):
    same_group_moments = [
        datetime(2026, 11, 12, 9, 0),
        datetime(2026, 11, 12, 9, 0, 30),
        datetime(2026, 11, 12, 21, 15),
    ]
    for moment in same_group_moments:
        await _record(repo, test_workspace, test_user, moment)
    await _record(
        repo, test_workspace, test_user, datetime(2026, 11, 12, 10, 0),
        action=ActivityAction.moved,
    )
    await _record(
        repo, test_workspace, test_user, datetime(2026, 11, 12, 10, 0),
        entity_type=ActivityEntityType.note,
    )
    await _record(repo, test_workspace, second_user, datetime(2026, 11, 12, 10, 0))
    await _record(
        repo, test_workspace, test_user, datetime(2026, 11, 12, 10, 0),
        agent_id=test_agent.id, principal_key=str(test_agent.id),
    )
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 13, 10, 0))

    rows = await repo.trend_counts(test_workspace.id, WINDOW_START, WINDOW_END, 0)

    assert _as_plain_rows(rows) == sorted(
        [
            ("2026-11-12", "card", "created", test_user.id, None, "", 3),
            ("2026-11-12", "card", "moved", test_user.id, None, "", 1),
            ("2026-11-12", "note", "created", test_user.id, None, "", 1),
            ("2026-11-12", "card", "created", second_user.id, None, "", 1),
            (
                "2026-11-12", "card", "created", test_user.id,
                test_agent.id, str(test_agent.id), 1,
            ),
            ("2026-11-13", "card", "created", test_user.id, None, "", 1),
        ],
        key=repr,
    )


async def test_trend_counts_returns_enum_members_and_iso_day_strings(
    repo, test_workspace, test_user
):
    await _record(
        repo, test_workspace, test_user, datetime(2026, 11, 12, 9, 0),
        entity_type=ActivityEntityType.loop_template, action=ActivityAction.published,
    )

    rows = await repo.trend_counts(test_workspace.id, WINDOW_START, WINDOW_END, 0)

    assert len(rows) == 1
    day, entity_type, action, actor_id, agent_id, principal_key, count = rows[0]
    assert day == "2026-11-12"
    assert entity_type is ActivityEntityType.loop_template
    assert action is ActivityAction.published
    assert actor_id == test_user.id
    assert agent_id is None
    assert principal_key == ""
    assert count == 1


async def test_trend_counts_keeps_deleted_agent_and_legacy_principals_apart(
    repo, test_workspace, test_user
):
    deleted_agent_principal = str(uuid.uuid4())
    moment = datetime(2026, 11, 12, 9, 0)
    await _record(repo, test_workspace, test_user, moment, principal_key="")
    await _record(repo, test_workspace, test_user, moment, principal_key=None)
    await _record(
        repo, test_workspace, test_user, moment, principal_key=deleted_agent_principal
    )
    await _record(
        repo, test_workspace, test_user, moment, principal_key=deleted_agent_principal
    )

    rows = await repo.trend_counts(test_workspace.id, WINDOW_START, WINDOW_END, 0)

    assert sorted(((row[5], row[6]) for row in rows), key=repr) == sorted(
        [("", 1), (None, 1), (deleted_agent_principal, 2)], key=repr
    )


async def test_trend_counts_window_is_half_open(repo, test_workspace, test_user):
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 9, 23, 59, 59))
    await _record(repo, test_workspace, test_user, WINDOW_START)
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 16, 23, 59, 59))
    await _record(repo, test_workspace, test_user, WINDOW_END)

    rows = await repo.trend_counts(test_workspace.id, WINDOW_START, WINDOW_END, 0)

    assert _count_by_day(rows) == {"2026-11-10": 1, "2026-11-16": 1}


async def test_trend_counts_days_without_activity_are_absent(
    repo, test_workspace, test_user
):
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 10, 12, 0))
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 15, 12, 0))

    rows = await repo.trend_counts(test_workspace.id, WINDOW_START, WINDOW_END, 0)

    assert _count_by_day(rows) == {"2026-11-10": 1, "2026-11-15": 1}


async def test_trend_counts_empty_window_returns_no_rows(repo, test_workspace):
    rows = await repo.trend_counts(test_workspace.id, WINDOW_START, WINDOW_END, 0)

    assert list(rows) == []


@pytest.mark.parametrize(
    ("moment", "offset_minutes", "expected_local_day"),
    [
        (datetime(2026, 11, 14, 20, 0), 0, "2026-11-14"),
        # 20:00 UTC is 01:30 the next day in +05:30.
        (datetime(2026, 11, 14, 20, 0), 330, "2026-11-15"),
        (datetime(2026, 11, 14, 18, 29), 330, "2026-11-14"),
        (datetime(2026, 11, 14, 18, 30), 330, "2026-11-15"),
        # 02:30 UTC is 23:30 the day before in -03:00.
        (datetime(2026, 11, 14, 2, 30), -180, "2026-11-13"),
        (datetime(2026, 11, 14, 3, 0), -180, "2026-11-14"),
        (datetime(2026, 11, 14, 2, 59, 59), -180, "2026-11-13"),
        (datetime(2026, 11, 14, 11, 59), 720, "2026-11-14"),
        (datetime(2026, 11, 14, 12, 0), 720, "2026-11-15"),
        (datetime(2026, 11, 14, 11, 59), -720, "2026-11-13"),
    ],
)
async def test_trend_counts_offset_shifts_the_event_onto_its_local_day(
    repo, test_workspace, test_user, moment, offset_minutes, expected_local_day
):
    await _record(repo, test_workspace, test_user, moment)

    rows = await repo.trend_counts(
        test_workspace.id, WINDOW_START, WINDOW_END, offset_minutes
    )

    assert _count_by_day(rows) == {expected_local_day: 1}


async def test_trend_counts_offset_does_not_move_the_utc_window(
    repo, test_workspace, test_user
):
    """The window bounds are UTC instants chosen by the caller; the offset only
    relabels the day of the rows inside them."""
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 9, 23, 0))
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 16, 23, 0))

    rows = await repo.trend_counts(test_workspace.id, WINDOW_START, WINDOW_END, 330)

    assert _count_by_day(rows) == {"2026-11-17": 1}


async def test_trend_counts_board_filter_keeps_only_that_board(
    repo, db_session, test_workspace, test_user, test_board
):
    other_board = Board(
        workspace_id=test_workspace.id, name="Second", created_by=test_user.id
    )
    db_session.add(other_board)
    await db_session.flush()
    moment = datetime(2026, 11, 12, 9, 0)
    await _record(repo, test_workspace, test_user, moment, board_id=test_board.id)
    await _record(repo, test_workspace, test_user, moment, board_id=test_board.id)
    await _record(repo, test_workspace, test_user, moment, board_id=other_board.id)
    await _record(repo, test_workspace, test_user, moment, board_id=None)

    filtered = await repo.trend_counts(
        test_workspace.id, WINDOW_START, WINDOW_END, 0, board_id=test_board.id
    )
    unfiltered = await repo.trend_counts(test_workspace.id, WINDOW_START, WINDOW_END, 0)

    assert sum(row[6] for row in filtered) == 2
    assert sum(row[6] for row in unfiltered) == 4


async def test_trend_counts_other_workspace_rows_never_leak(
    repo, db_session, test_workspace, test_user, second_user, other_workspace
):
    other_board = Board(
        workspace_id=other_workspace.id, name="Theirs", created_by=second_user.id
    )
    db_session.add(other_board)
    await db_session.flush()
    moment = datetime(2026, 11, 12, 9, 0)
    await _record(repo, test_workspace, test_user, moment)
    await _record(repo, other_workspace, test_user, moment)
    await _record(repo, other_workspace, second_user, moment, board_id=other_board.id)

    mine = await repo.trend_counts(test_workspace.id, WINDOW_START, WINDOW_END, 0)
    mine_through_their_board = await repo.trend_counts(
        test_workspace.id, WINDOW_START, WINDOW_END, 0, board_id=other_board.id
    )

    assert sum(row[6] for row in mine) == 1
    assert list(mine_through_their_board) == []


# --- trend_totals -------------------------------------------------------------


async def test_trend_totals_groups_without_a_day(
    repo, test_workspace, test_user, second_user, test_agent: Agent
):
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 10, 9, 0))
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 13, 9, 0))
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 16, 9, 0))
    await _record(
        repo, test_workspace, test_user, datetime(2026, 11, 11, 9, 0),
        action=ActivityAction.moved,
    )
    await _record(repo, test_workspace, second_user, datetime(2026, 11, 11, 9, 0))
    await _record(
        repo, test_workspace, test_user, datetime(2026, 11, 14, 9, 0),
        entity_type=ActivityEntityType.agent, action=ActivityAction.updated,
        agent_id=test_agent.id, principal_key=str(test_agent.id),
    )

    rows = await repo.trend_totals(test_workspace.id, WINDOW_START, WINDOW_END)

    assert sorted(
        ((row[0].value, row[1].value, row[2], row[3], row[4], row[5]) for row in rows),
        key=repr,
    ) == sorted(
        [
            ("card", "created", test_user.id, None, "", 3),
            ("card", "moved", test_user.id, None, "", 1),
            ("card", "created", second_user.id, None, "", 1),
            ("agent", "updated", test_user.id, test_agent.id, str(test_agent.id), 1),
        ],
        key=repr,
    )


async def test_trend_totals_window_is_half_open(repo, test_workspace, test_user):
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 9, 23, 59, 59))
    await _record(repo, test_workspace, test_user, WINDOW_START)
    await _record(repo, test_workspace, test_user, WINDOW_END)

    rows = await repo.trend_totals(test_workspace.id, WINDOW_START, WINDOW_END)

    assert sum(row[5] for row in rows) == 1


async def test_trend_totals_empty_window_returns_no_rows(repo, test_workspace):
    rows = await repo.trend_totals(test_workspace.id, WINDOW_START, WINDOW_END)

    assert list(rows) == []


async def test_trend_totals_board_filter_keeps_only_that_board(
    repo, test_workspace, test_user, test_board
):
    moment = datetime(2026, 11, 12, 9, 0)
    await _record(repo, test_workspace, test_user, moment, board_id=test_board.id)
    await _record(repo, test_workspace, test_user, moment, board_id=None)

    rows = await repo.trend_totals(
        test_workspace.id, WINDOW_START, WINDOW_END, board_id=test_board.id
    )

    assert sum(row[5] for row in rows) == 1


async def test_trend_totals_other_workspace_rows_never_leak(
    repo, test_workspace, test_user, other_workspace
):
    moment = datetime(2026, 11, 12, 9, 0)
    await _record(repo, test_workspace, test_user, moment)
    await _record(repo, other_workspace, test_user, moment)
    await _record(repo, other_workspace, test_user, moment)

    rows = await repo.trend_totals(test_workspace.id, WINDOW_START, WINDOW_END)

    assert sum(row[5] for row in rows) == 1
