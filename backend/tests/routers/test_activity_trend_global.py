# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models.activity import Activity, ActivityAction, ActivityEntityType
from app.models.agents.agent import Agent
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from tests.routers.test_personal_briefing import personal_key

GLOBAL_TREND_URL = "/api/me/activity-trend"
WORKSPACE_TREND_URL = "/api/workspaces/default/activity-trend"
AS_SECOND_USER = {"X-User-Email": "other@valaris.dev"}
AS_LONER = {"X-User-Email": "loner@valaris.dev"}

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
        # Naive UTC, as ActivityRepository.record stamps it.
        created_at=when,
    )


async def _add(db_session: AsyncSession, *rows) -> None:
    db_session.add_all(rows)
    await db_session.flush()


async def _workspace(
    db_session: AsyncSession,
    slug: str,
    *,
    members: dict[User, WorkspaceRole],
    created_at: datetime | None = None,
) -> Workspace:
    creator = next(iter(members))
    workspace = Workspace(name=slug.title(), slug=slug, created_by=creator.id)
    if created_at is not None:
        workspace.created_at = created_at
    await _add(db_session, workspace)
    await _add(
        db_session,
        *[
            WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=role)
            for user, role in members.items()
        ],
    )
    return workspace


@pytest.fixture
def freeze_trend_clock(monkeypatch):
    def _freeze(naive_utc_moment: datetime) -> None:
        monkeypatch.setattr(
            "app.services.activity_trend.utcnow", lambda: naive_utc_moment
        )

    return _freeze


@pytest.fixture
async def personal_client(http_app_factory, db_session: AsyncSession, test_user: User):
    """Only the database is overridden: the caller is authenticated for real,
    by the dev identity header or by an API key."""
    app = http_app_factory()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        yield client


def _count_by_day(trend: dict) -> dict[str, int]:
    by_day: dict[str, int] = {}
    for day_index, _family_index, _actor_index, count in trend["cells"]:
        day = trend["days"][day_index]
        by_day[day] = by_day.get(day, 0) + count
    return by_day


def _actor_keys(trend: dict) -> set[str]:
    return {actor["key"] for actor in trend["actors"]}


# --- membership scoping -------------------------------------------------------


async def test_get_global_activity_trend_sums_every_workspace_the_caller_belongs_to(
    personal_client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    second_user: User,
):
    freeze_trend_clock(NOON_UTC_NOV_29)
    shared = await _workspace(
        db_session,
        "shared",
        members={second_user: WorkspaceRole.owner, test_user: WorkspaceRole.viewer},
    )
    theirs = await _workspace(
        db_session, "theirs", members={second_user: WorkspaceRole.owner}
    )
    morning = datetime(2026, 11, 28, 9, 0)
    await _add(
        db_session,
        _activity(test_workspace, test_user, morning),
        _activity(shared, second_user, morning, action=ActivityAction.moved),
        _activity(shared, test_user, datetime(2026, 11, 27, 9, 0)),
        _activity(theirs, second_user, morning),
        _activity(theirs, second_user, datetime(2026, 11, 18, 9, 0)),
    )

    response = await personal_client.get(GLOBAL_TREND_URL, params={"days": 7})

    assert response.status_code == 200
    body = response.json()
    assert body["total"] == 3
    assert _count_by_day(body) == {"2026-11-27": 1, "2026-11-28": 2}
    totals = {actor["key"]: actor["total"] for actor in body["actors"]}
    # One series per person across workspaces, not one per workspace.
    assert totals == {f"user:{test_user.id}": 2, f"user:{second_user.id}": 1}
    assert body["previous"]["cells"] == []


async def test_get_global_activity_trend_disjoint_memberships_never_see_each_other(
    personal_client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    second_user: User,
    test_agent: Agent,
):
    freeze_trend_clock(NOON_UTC_NOV_29)
    theirs = await _workspace(
        db_session, "theirs", members={second_user: WorkspaceRole.owner}
    )
    test_agent.name = "their-secret-agent"
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 28, 9, 0)),
        _activity(theirs, second_user, datetime(2026, 11, 28, 10, 0)),
        _activity(
            theirs, second_user, datetime(2026, 11, 26, 10, 0),
            agent_id=test_agent.id, principal_key=str(test_agent.id),
        ),
        _activity(theirs, second_user, datetime(2026, 11, 20, 10, 0)),
    )

    mine = await personal_client.get(GLOBAL_TREND_URL, params={"days": 7})
    their = await personal_client.get(
        GLOBAL_TREND_URL, params={"days": 7}, headers=AS_SECOND_USER
    )

    assert mine.status_code == their.status_code == 200
    assert mine.json()["total"] == 1
    assert _actor_keys(mine.json()) == {f"user:{test_user.id}"}
    assert mine.json()["previous"]["cells"] == []
    for leaked in (str(second_user.id), "Other User", str(test_agent.id), "their-secret-agent"):
        assert leaked not in mine.text

    assert their.json()["total"] == 2
    assert _actor_keys(their.json()) == {
        f"user:{second_user.id}", f"agent:{test_agent.id}",
    }
    assert len(their.json()["previous"]["cells"]) == 1
    assert str(test_user.id) not in their.text


async def test_get_global_activity_trend_workspace_the_caller_left_no_longer_counts(
    personal_client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    second_user: User,
):
    """The caller's own past activity in a workspace they no longer belong to
    is that workspace's, not theirs to keep seeing."""
    freeze_trend_clock(NOON_UTC_NOV_29)
    former = await _workspace(
        db_session, "former", members={second_user: WorkspaceRole.owner}
    )
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 28, 9, 0)),
        _activity(former, test_user, datetime(2026, 11, 28, 9, 0)),
        _activity(former, test_user, datetime(2026, 11, 20, 9, 0)),
    )

    body = (await personal_client.get(GLOBAL_TREND_URL, params={"days": 7})).json()

    assert body["total"] == 1
    assert body["actors"][0]["total"] == 1
    assert body["previous"]["cells"] == []


async def test_get_global_activity_trend_caller_without_workspace_is_zero_filled(
    personal_client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
):
    freeze_trend_clock(NOON_UTC_NOV_29)
    await _add(db_session, User(email="loner@valaris.dev", name="Loner"))
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 28, 9, 0)),
        _activity(test_workspace, test_user, datetime(2026, 11, 10, 9, 0)),
    )

    response = await personal_client.get(GLOBAL_TREND_URL, headers=AS_LONER)

    assert response.status_code == 200
    body = response.json()
    assert len(body["days"]) == 30
    assert body["days"][0] == "2026-10-31"
    assert body["days"][-1] == "2026-11-29"
    assert body["actors"] == []
    assert body["cells"] == []
    assert body["total"] == 0
    assert body["previous"] == {"start": "2026-10-01", "end": "2026-10-30", "cells": []}
    # No workspace has existed for this caller yet.
    assert body["workspace_created_on"] == "2026-11-29"


async def test_get_global_activity_trend_matches_the_workspace_trend_for_a_single_workspace_member(
    personal_client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    test_agent: Agent,
):
    freeze_trend_clock(datetime(2026, 11, 30, 1, 30))
    test_workspace.created_at = datetime(2026, 10, 15, 14, 0)
    as_agent = {"agent_id": test_agent.id, "principal_key": str(test_agent.id)}
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 29, 2, 30)),
        _activity(test_workspace, test_user, datetime(2026, 11, 28, 9, 0), action=ActivityAction.moved, **as_agent),
        _activity(test_workspace, test_user, datetime(2026, 11, 27, 9, 0), entity_type=ActivityEntityType.note),
        _activity(test_workspace, test_user, datetime(2026, 11, 26, 9, 0), action=ActivityAction.task_run, **as_agent),
        _activity(test_workspace, test_user, datetime(2026, 11, 20, 9, 0)),
        _activity(test_workspace, test_user, datetime(2026, 11, 19, 9, 0), entity_type=ActivityEntityType.member),
    )
    params = {"days": 7, "tz": "America/Santiago"}

    workspace_trend = await personal_client.get(WORKSPACE_TREND_URL, params=params)
    global_trend = await personal_client.get(GLOBAL_TREND_URL, params=params)

    assert workspace_trend.status_code == global_trend.status_code == 200
    assert global_trend.json()["total"] == 4
    assert global_trend.json() == workspace_trend.json()


async def test_get_global_activity_trend_workspace_created_on_is_the_callers_earliest_workspace(
    personal_client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    second_user: User,
):
    freeze_trend_clock(NOON_UTC_NOV_29)
    test_workspace.created_at = datetime(2026, 9, 1, 12, 0)
    await _workspace(
        db_session,
        "older",
        members={second_user: WorkspaceRole.owner, test_user: WorkspaceRole.member},
        # 02:00 UTC on Aug 2 is still Aug 1 in Santiago.
        created_at=datetime(2026, 8, 2, 2, 0),
    )
    await _workspace(
        db_session,
        "oldest-but-not-mine",
        members={second_user: WorkspaceRole.owner},
        created_at=datetime(2025, 1, 1, 12, 0),
    )

    santiago = await personal_client.get(
        GLOBAL_TREND_URL, params={"tz": "America/Santiago"}
    )
    utc = await personal_client.get(GLOBAL_TREND_URL, params={"tz": "UTC"})

    assert santiago.json()["workspace_created_on"] == "2026-08-01"
    assert utc.json()["workspace_created_on"] == "2026-08-02"


# --- days and time zone -------------------------------------------------------


async def test_get_global_activity_trend_defaults_to_30_days_in_utc(
    personal_client: AsyncClient, freeze_trend_clock, test_workspace: Workspace
):
    freeze_trend_clock(NOON_UTC_NOV_29)

    response = await personal_client.get(GLOBAL_TREND_URL)

    assert response.status_code == 200
    body = response.json()
    assert body["timezone"] == "UTC"
    assert body["days"][0] == "2026-10-31"
    assert body["days"][-1] == "2026-11-29"
    assert len(body["days"]) == 30
    assert body["families"] == [
        {"key": key}
        for key in ["cards", "moves", "notes", "runs", "setup", "people", "other"]
    ]


@pytest.mark.parametrize("days", [7, 30, 91])
async def test_get_global_activity_trend_allowed_days(
    personal_client: AsyncClient, freeze_trend_clock, test_workspace: Workspace, days: int
):
    freeze_trend_clock(NOON_UTC_NOV_29)

    response = await personal_client.get(GLOBAL_TREND_URL, params={"days": days})

    assert response.status_code == 200
    assert len(response.json()["days"]) == days
    assert response.json()["days"][-1] == "2026-11-29"


@pytest.mark.parametrize("days", ["0", "-7", "1", "8", "29", "31", "90", "92", "365", "week", "7.5", ""])
async def test_get_global_activity_trend_days_outside_allowed_set_422(
    personal_client: AsyncClient, test_workspace: Workspace, days: str
):
    response = await personal_client.get(GLOBAL_TREND_URL, params={"days": days})

    assert response.status_code == 422


async def test_get_global_activity_trend_follows_the_viewers_timezone(
    personal_client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
):
    # 01:30 UTC on the 30th is still 22:30 on the 29th in Santiago.
    freeze_trend_clock(datetime(2026, 11, 30, 1, 30))
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 29, 2, 30)),
    )

    santiago = (
        await personal_client.get(
            GLOBAL_TREND_URL, params={"days": 7, "tz": "America/Santiago"}
        )
    ).json()
    utc = (
        await personal_client.get(GLOBAL_TREND_URL, params={"days": 7, "tz": "UTC"})
    ).json()

    assert santiago["timezone"] == "America/Santiago"
    assert santiago["days"][-1] == "2026-11-29"
    assert _count_by_day(santiago) == {"2026-11-28": 1}
    assert utc["days"][-1] == "2026-11-30"
    assert _count_by_day(utc) == {"2026-11-29": 1}


@pytest.mark.parametrize(
    "unknown_timezone",
    ["Mars/Olympus_Mons", "not a zone", "../../etc/passwd", "GMT+25", "", "A" * 200],
)
async def test_get_global_activity_trend_unknown_timezone_falls_back_to_utc(
    personal_client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    unknown_timezone: str,
):
    freeze_trend_clock(datetime(2026, 11, 30, 1, 30))
    await _add(
        db_session, _activity(test_workspace, test_user, datetime(2026, 11, 30, 1, 0))
    )

    response = await personal_client.get(
        GLOBAL_TREND_URL, params={"days": 7, "tz": unknown_timezone}
    )

    assert response.status_code == 200
    body = response.json()
    assert body["timezone"] == "UTC"
    assert body["days"][-1] == "2026-11-30"
    assert _count_by_day(body) == {"2026-11-30": 1}


# --- connection ---------------------------------------------------------------


async def test_get_global_activity_trend_is_never_cached_by_shared_caches(
    personal_client: AsyncClient, test_workspace: Workspace
):
    response = await personal_client.get(GLOBAL_TREND_URL, params={"days": 7})

    assert response.status_code == 200
    assert response.headers["cache-control"] == "private, no-store"


async def test_get_global_activity_trend_personal_api_key_reads_its_owners_trend(
    personal_client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
):
    freeze_trend_clock(NOON_UTC_NOV_29)
    await _add(
        db_session, _activity(test_workspace, test_user, datetime(2026, 11, 28, 9, 0))
    )
    _, headers = await personal_key(db_session, test_user)

    response = await personal_client.get(
        GLOBAL_TREND_URL, params={"days": 7}, headers=headers
    )

    assert response.status_code == 200
    assert response.json()["total"] == 1


async def test_get_global_activity_trend_runner_bound_key_is_refused(
    personal_client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    test_agent: Agent,
):
    """A runner's key resolves to the person who created it; adding up every
    workspace that person belongs to would reach past the runner's scope."""
    freeze_trend_clock(NOON_UTC_NOV_29)
    await _add(
        db_session, _activity(test_workspace, test_user, datetime(2026, 11, 28, 9, 0))
    )
    key, headers = await personal_key(db_session, test_user)
    test_agent.api_key_id = key.id
    await db_session.flush()

    response = await personal_client.get(
        GLOBAL_TREND_URL, params={"days": 7}, headers=headers
    )

    assert response.status_code == 403
    assert "cells" not in response.json()


async def test_get_global_activity_trend_unrecognized_bearer_is_refused(
    personal_client: AsyncClient, test_workspace: Workspace
):
    response = await personal_client.get(
        GLOBAL_TREND_URL, headers={"Authorization": "Bearer scoped"}
    )

    assert response.status_code == 403
