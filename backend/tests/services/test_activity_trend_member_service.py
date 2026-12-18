# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import current_agent_id, current_authentication_method
from app.exceptions import ForbiddenError
from app.models.activity import Activity, ActivityAction, ActivityEntityType
from app.models.agents.agent import Agent
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.services import activity_trend
from app.services.activity_trend import ActivityTrendService

NOON_UTC_NOV_29 = datetime(2026, 11, 29, 12, 0)


def _activity(
    workspace: Workspace,
    actor: User,
    when: datetime,
    *,
    entity_type: ActivityEntityType = ActivityEntityType.card,
    action: ActivityAction = ActivityAction.created,
    agent_id: uuid.UUID | None = None,
    principal_key: str | None = "",
) -> Activity:
    return Activity(
        workspace_id=workspace.id,
        actor_id=actor.id,
        entity_type=entity_type,
        entity_id=uuid.uuid4(),
        action=action,
        agent_id=agent_id,
        principal_key=principal_key,
        summary="trend fixture",
        created_at=when,
    )


async def _add(db_session: AsyncSession, *rows) -> None:
    db_session.add_all(rows)
    await db_session.flush()


@contextmanager
def _connected(method: str | None = "session", agent: uuid.UUID | None = None) -> Iterator[None]:
    method_token = current_authentication_method.set(method)
    agent_token = current_agent_id.set(agent)
    try:
        yield
    finally:
        current_agent_id.reset(agent_token)
        current_authentication_method.reset(method_token)


@pytest.fixture
def freeze_now(monkeypatch):
    def _freeze(naive_utc_moment: datetime) -> None:
        monkeypatch.setattr(activity_trend, "utcnow", lambda: naive_utc_moment)

    return _freeze


@pytest.fixture
def service(db_session: AsyncSession) -> ActivityTrendService:
    return ActivityTrendService(db_session)


async def test_get_member_trend_equals_the_workspace_trend_for_a_single_workspace(
    service, db_session, freeze_now, test_workspace, test_user, test_agent: Agent
):
    freeze_now(NOON_UTC_NOV_29)
    await db_session.refresh(test_workspace)
    as_agent = {"agent_id": test_agent.id, "principal_key": str(test_agent.id)}
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 29, 9, 0)),
        _activity(test_workspace, test_user, datetime(2026, 11, 28, 9, 0), action=ActivityAction.moved, **as_agent),
        _activity(test_workspace, test_user, datetime(2026, 11, 18, 9, 0), entity_type=ActivityEntityType.note),
    )

    with _connected():
        member_trend = await service.get_member_trend(test_user, days=7, tz="Asia/Kolkata")
    workspace_trend = await service.get_trend(test_workspace, days=7, tz="Asia/Kolkata")

    assert member_trend.total == 2
    assert member_trend.model_dump(mode="json") == workspace_trend.model_dump(mode="json")


async def test_get_member_trend_previous_window_adds_up_every_member_workspace(
    service, db_session, freeze_now, test_workspace, test_user, second_user
):
    freeze_now(NOON_UTC_NOV_29)
    shared = Workspace(name="Shared", slug="shared", created_by=second_user.id)
    theirs = Workspace(name="Theirs", slug="theirs", created_by=second_user.id)
    await _add(db_session, shared, theirs)
    await _add(
        db_session,
        WorkspaceMember(workspace_id=shared.id, user_id=test_user.id, role=WorkspaceRole.member),
        WorkspaceMember(workspace_id=theirs.id, user_id=second_user.id, role=WorkspaceRole.owner),
        _activity(test_workspace, test_user, datetime(2026, 11, 20, 9, 0)),
        _activity(shared, test_user, datetime(2026, 11, 21, 9, 0)),
        _activity(theirs, test_user, datetime(2026, 11, 21, 9, 0)),
    )

    with _connected():
        trend = await service.get_member_trend(test_user, days=7, tz="UTC")

    assert trend.total == 0
    assert trend.previous.cells == [(0, 0, 2)]
    # Only the previous window has them, so they sit behind the fold.
    assert [actor.key for actor in trend.actors] == ["others:user"]


async def test_get_member_trend_without_workspace_starts_today(
    service, db_session, freeze_now
):
    freeze_now(datetime(2026, 11, 30, 1, 30))
    loner = User(email="loner@valaris.dev", name="Loner")
    await _add(db_session, loner)

    with _connected():
        trend = await service.get_member_trend(loner, days=7, tz="America/Santiago")

    assert trend.total == 0
    assert trend.cells == []
    assert str(trend.days[-1]) == "2026-11-29"
    assert str(trend.workspace_created_on) == "2026-11-29"


async def test_get_member_trend_refuses_a_runner_bound_key(
    service, freeze_now, test_workspace, test_user, test_agent: Agent
):
    freeze_now(NOON_UTC_NOV_29)

    with _connected(method="api_key", agent=test_agent.id), pytest.raises(ForbiddenError):
        await service.get_member_trend(test_user, days=7, tz="UTC")


@pytest.mark.parametrize("method", [None, "mcp_grant", "some_future_scoped_credential"])
async def test_get_member_trend_refuses_connections_without_the_full_personal_reach(
    service, freeze_now, test_workspace, test_user, method
):
    freeze_now(NOON_UTC_NOV_29)

    with _connected(method=method), pytest.raises(ForbiddenError):
        await service.get_member_trend(test_user, days=7, tz="UTC")
