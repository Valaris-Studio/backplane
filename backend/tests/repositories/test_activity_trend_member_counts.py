# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import ActivityAction, ActivityEntityType
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.repositories.activity import ActivityRepository
from app.repositories.workspace import WorkspaceMemberRepository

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
) -> None:
    await repo.record(
        workspace_id=workspace.id,
        actor_id=actor.id,
        entity_type=entity_type,
        entity_id=uuid.uuid4(),
        action=action,
        principal_key="",
        summary="trend fixture",
        created_at=when,
    )


@pytest.fixture
def repo(db_session: AsyncSession) -> ActivityRepository:
    return ActivityRepository(db_session)


@pytest.fixture
async def shared_workspace(
    db_session: AsyncSession, test_user: User, second_user: User
) -> Workspace:
    workspace = Workspace(name="Shared", slug="shared", created_by=second_user.id)
    db_session.add(workspace)
    await db_session.flush()
    db_session.add_all(
        [
            WorkspaceMember(
                workspace_id=workspace.id, user_id=second_user.id, role=WorkspaceRole.owner
            ),
            WorkspaceMember(
                workspace_id=workspace.id, user_id=test_user.id, role=WorkspaceRole.viewer
            ),
        ]
    )
    await db_session.flush()
    return workspace


@pytest.fixture
async def their_workspace(db_session: AsyncSession, second_user: User) -> Workspace:
    workspace = Workspace(name="Theirs", slug="theirs", created_by=second_user.id)
    db_session.add(workspace)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(
            workspace_id=workspace.id, user_id=second_user.id, role=WorkspaceRole.owner
        )
    )
    await db_session.flush()
    return workspace


def _total(rows, count_column: int) -> int:
    return sum(row[count_column] for row in rows)


# --- member_trend_counts ------------------------------------------------------


async def test_member_trend_counts_adds_up_every_member_workspace_in_one_group(
    repo, test_workspace, shared_workspace, test_user
):
    moment = datetime(2026, 11, 12, 9, 0)
    await _record(repo, test_workspace, test_user, moment)
    await _record(repo, shared_workspace, test_user, moment)

    rows = await repo.member_trend_counts(test_user.id, WINDOW_START, WINDOW_END, 0)

    assert [(str(row[0]), row[1], row[2], row[3], row[6]) for row in rows] == [
        ("2026-11-12", ActivityEntityType.card, ActivityAction.created, test_user.id, 2)
    ]


async def test_member_trend_counts_leaves_out_workspaces_the_user_is_not_in(
    repo, test_workspace, their_workspace, test_user, second_user
):
    moment = datetime(2026, 11, 12, 9, 0)
    await _record(repo, test_workspace, test_user, moment)
    await _record(repo, their_workspace, second_user, moment)
    # Even the user's own activity, once they are no longer a member.
    await _record(repo, their_workspace, test_user, moment)

    mine = await repo.member_trend_counts(test_user.id, WINDOW_START, WINDOW_END, 0)
    theirs = await repo.member_trend_counts(second_user.id, WINDOW_START, WINDOW_END, 0)

    assert _total(mine, 6) == 1
    assert {row[3] for row in mine} == {test_user.id}
    assert _total(theirs, 6) == 2


async def test_member_trend_counts_user_without_workspace_returns_no_rows(
    repo, db_session, test_workspace, test_user
):
    loner = User(email="loner@valaris.dev", name="Loner")
    db_session.add(loner)
    await db_session.flush()
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 12, 9, 0))

    assert await repo.member_trend_counts(loner.id, WINDOW_START, WINDOW_END, 0) == []


async def test_member_trend_counts_window_is_half_open_and_offset_moves_the_day(
    repo, test_workspace, test_user
):
    await _record(repo, test_workspace, test_user, WINDOW_START)
    await _record(repo, test_workspace, test_user, WINDOW_END)
    # 02:00 UTC on the 13th is the 12th at UTC-3.
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 13, 2, 0))

    rows = await repo.member_trend_counts(test_user.id, WINDOW_START, WINDOW_END, -180)

    assert sorted((str(row[0]), row[6]) for row in rows) == [
        ("2026-11-09", 1),
        ("2026-11-12", 1),
    ]


# --- member_trend_totals ------------------------------------------------------


async def test_member_trend_totals_adds_up_member_workspaces_only(
    repo, test_workspace, shared_workspace, their_workspace, test_user, second_user
):
    await _record(repo, test_workspace, test_user, datetime(2026, 11, 10, 9, 0))
    await _record(repo, shared_workspace, test_user, datetime(2026, 11, 14, 9, 0))
    await _record(repo, shared_workspace, second_user, datetime(2026, 11, 14, 9, 0))
    await _record(repo, their_workspace, second_user, datetime(2026, 11, 14, 9, 0))
    await _record(repo, test_workspace, test_user, WINDOW_END)

    rows = await repo.member_trend_totals(test_user.id, WINDOW_START, WINDOW_END)

    assert sorted((row[2], row[5]) for row in rows) == sorted(
        [(test_user.id, 2), (second_user.id, 1)]
    )


# --- earliest member workspace ------------------------------------------------


async def test_earliest_created_at_for_member_is_the_oldest_of_their_workspaces(
    db_session, test_workspace, shared_workspace, their_workspace, test_user
):
    test_workspace.created_at = datetime(2026, 9, 1, 12, 0)
    shared_workspace.created_at = datetime(2026, 8, 2, 2, 0)
    their_workspace.created_at = datetime(2025, 1, 1, 0, 0)
    await db_session.flush()

    earliest = await WorkspaceMemberRepository(db_session).earliest_created_at_for_member(
        test_user.id
    )

    assert (earliest.year, earliest.month, earliest.day, earliest.hour) == (2026, 8, 2, 2)


async def test_earliest_created_at_for_member_without_workspace_is_none(
    db_session, test_workspace
):
    loner = User(email="loner@valaris.dev", name="Loner")
    db_session.add(loner)
    await db_session.flush()

    assert (
        await WorkspaceMemberRepository(db_session).earliest_created_at_for_member(loner.id)
        is None
    )
