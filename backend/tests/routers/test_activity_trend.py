# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import Activity, ActivityAction, ActivityEntityType
from app.models.agents.agent import Agent
from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole

TREND_URL = "/api/workspaces/default/activity-trend"
SUMMARY_URL = "/api/workspaces/default/summary"

FAMILY_ORDER = ["cards", "moves", "notes", "runs", "setup", "people", "other"]
NOON_UTC_NOV_29 = datetime(2026, 11, 29, 12, 0)


def _activity(
    workspace: Workspace,
    actor: User,
    when: datetime,
    *,
    entity_type: ActivityEntityType = ActivityEntityType.card,
    action: ActivityAction = ActivityAction.created,
    board_id: uuid.UUID | None = None,
    agent_id: uuid.UUID | None = None,
    principal_key: str | None = "",
) -> Activity:
    return Activity(
        workspace_id=workspace.id,
        actor_id=actor.id,
        entity_type=entity_type,
        entity_id=uuid.uuid4(),
        action=action,
        board_id=board_id,
        agent_id=agent_id,
        principal_key=principal_key,
        summary="trend fixture",
        # Naive UTC, as ActivityRepository.record stamps it.
        created_at=when,
    )


async def _add(db_session: AsyncSession, *rows) -> None:
    db_session.add_all(rows)
    await db_session.flush()


@pytest.fixture
def freeze_trend_clock(monkeypatch):
    def _freeze(naive_utc_moment: datetime) -> None:
        monkeypatch.setattr(
            "app.services.activity_trend.utcnow", lambda: naive_utc_moment
        )

    return _freeze


def _count_by_day(trend: dict) -> dict[str, int]:
    by_day: dict[str, int] = {}
    for day_index, _family_index, _actor_index, count in trend["cells"]:
        day = trend["days"][day_index]
        by_day[day] = by_day.get(day, 0) + count
    return by_day


# --- happy path ---------------------------------------------------------------


async def test_get_activity_trend_success(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    test_agent: Agent,
):
    freeze_trend_clock(NOON_UTC_NOV_29)
    test_workspace.created_at = datetime(2026, 10, 15, 14, 0)
    await db_session.flush()
    as_agent = {"agent_id": test_agent.id, "principal_key": str(test_agent.id)}
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 29, 9, 0), action=ActivityAction.moved, **as_agent),
        _activity(test_workspace, test_user, datetime(2026, 11, 29, 9, 5), action=ActivityAction.moved, **as_agent),
        _activity(test_workspace, test_user, datetime(2026, 11, 28, 9, 0), entity_type=ActivityEntityType.note),
        _activity(test_workspace, test_user, datetime(2026, 11, 20, 9, 0)),
    )

    response = await client.get(TREND_URL, params={"days": 7, "tz": "UTC"})

    assert response.status_code == 200
    body = response.json()
    assert set(body) == {
        "timezone", "days", "workspace_created_on", "families",
        "actors", "cells", "previous", "total",
    }
    assert body["timezone"] == "UTC"
    assert body["days"] == [
        "2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26",
        "2026-11-27", "2026-11-28", "2026-11-29",
    ]
    assert body["workspace_created_on"] == "2026-10-15"
    assert body["families"] == [{"key": key} for key in FAMILY_ORDER]

    agent_actor, user_actor = body["actors"]
    assert (agent_actor["key"], agent_actor["kind"], agent_actor["name"], agent_actor["total"]) == (
        f"agent:{test_agent.id}", "agent", "test-agent", 2,
    )
    assert (user_actor["key"], user_actor["kind"], user_actor["name"], user_actor["total"]) == (
        f"user:{test_user.id}", "user", "Dev User", 1,
    )

    moves, notes, cards = FAMILY_ORDER.index("moves"), FAMILY_ORDER.index("notes"), FAMILY_ORDER.index("cards")
    assert sorted(body["cells"]) == sorted([[6, moves, 0, 2], [5, notes, 1, 1]])
    assert body["previous"] == {
        "start": "2026-11-16",
        "end": "2026-11-22",
        "cells": [[cards, 1, 1]],
    }
    assert body["total"] == 3


async def test_get_activity_trend_defaults_to_30_days_in_utc(
    client: AsyncClient, freeze_trend_clock, test_workspace: Workspace
):
    freeze_trend_clock(NOON_UTC_NOV_29)

    response = await client.get(TREND_URL)

    assert response.status_code == 200
    body = response.json()
    assert body["timezone"] == "UTC"
    assert len(body["days"]) == 30
    assert body["days"][0] == "2026-10-31"
    assert body["days"][-1] == "2026-11-29"
    assert body["actors"] == []
    assert body["cells"] == []
    assert body["total"] == 0
    assert body["previous"] == {"start": "2026-10-01", "end": "2026-10-30", "cells": []}


async def test_get_activity_trend_last_day_is_the_real_utc_today(
    client: AsyncClient, test_workspace: Workspace
):
    """No frozen clock: guards the wiring against a service that only works
    with the test seam."""
    before = datetime.now(UTC).date()
    response = await client.get(TREND_URL, params={"days": 7})
    after = datetime.now(UTC).date()

    assert response.status_code == 200
    last_day = date.fromisoformat(response.json()["days"][-1])
    assert last_day in {before, after}


@pytest.mark.parametrize("days", [7, 30, 91])
async def test_get_activity_trend_allowed_days(
    client: AsyncClient, freeze_trend_clock, test_workspace: Workspace, days: int
):
    freeze_trend_clock(NOON_UTC_NOV_29)

    response = await client.get(TREND_URL, params={"days": days})

    assert response.status_code == 200
    body = response.json()
    assert body["days"] == [
        (date(2026, 11, 29) - timedelta(days=back)).isoformat()
        for back in range(days - 1, -1, -1)
    ]


# --- validation ---------------------------------------------------------------


@pytest.mark.parametrize("days", ["0", "-7", "1", "8", "29", "31", "90", "92", "365", "week", "7.5", ""])
async def test_get_activity_trend_days_outside_allowed_set_422(
    client: AsyncClient, test_workspace: Workspace, days: str
):
    response = await client.get(TREND_URL, params={"days": days})

    assert response.status_code == 422


async def test_get_activity_trend_malformed_board_id_422(
    client: AsyncClient, test_workspace: Workspace
):
    response = await client.get(TREND_URL, params={"board_id": "not-a-uuid"})

    assert response.status_code == 422


# --- time zone ----------------------------------------------------------------


async def test_get_activity_trend_follows_the_viewers_timezone(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
):
    # 01:30 UTC on the 30th is still 22:30 on the 29th in Santiago.
    freeze_trend_clock(datetime(2026, 11, 30, 1, 30))
    await _add(
        db_session,
        # 23:30 on the 28th in Santiago, already the 29th in UTC.
        _activity(test_workspace, test_user, datetime(2026, 11, 29, 2, 30)),
    )

    santiago = (
        await client.get(TREND_URL, params={"days": 7, "tz": "America/Santiago"})
    ).json()
    utc = (await client.get(TREND_URL, params={"days": 7, "tz": "UTC"})).json()

    assert santiago["timezone"] == "America/Santiago"
    assert santiago["days"][-1] == "2026-11-29"
    assert _count_by_day(santiago) == {"2026-11-28": 1}
    assert utc["timezone"] == "UTC"
    assert utc["days"][-1] == "2026-11-30"
    assert _count_by_day(utc) == {"2026-11-29": 1}


@pytest.mark.parametrize(
    "unknown_timezone",
    ["Mars/Olympus_Mons", "not a zone", "../../etc/passwd", "GMT+25", ""],
)
async def test_get_activity_trend_unknown_timezone_falls_back_to_utc(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    unknown_timezone: str,
):
    freeze_trend_clock(datetime(2026, 11, 30, 1, 30))
    await _add(db_session, _activity(test_workspace, test_user, datetime(2026, 11, 30, 1, 0)))

    response = await client.get(TREND_URL, params={"days": 7, "tz": unknown_timezone})

    assert response.status_code == 200
    body = response.json()
    assert body["timezone"] == "UTC"
    assert body["days"][-1] == "2026-11-30"
    assert _count_by_day(body) == {"2026-11-30": 1}


async def test_get_activity_trend_overlong_timezone_falls_back_to_utc(
    client: AsyncClient, freeze_trend_clock, test_workspace: Workspace
):
    freeze_trend_clock(NOON_UTC_NOV_29)

    response = await client.get(TREND_URL, params={"days": 7, "tz": "A" * 200})

    assert response.status_code == 200
    assert response.json()["timezone"] == "UTC"


# --- board filter -------------------------------------------------------------


async def test_get_activity_trend_board_filter(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    test_board: Board,
):
    freeze_trend_clock(NOON_UTC_NOV_29)
    other_board = Board(workspace_id=test_workspace.id, name="Second", created_by=test_user.id)
    await _add(db_session, other_board)
    morning = datetime(2026, 11, 27, 9, 0)
    await _add(
        db_session,
        _activity(test_workspace, test_user, morning, board_id=test_board.id),
        _activity(test_workspace, test_user, morning, board_id=test_board.id),
        _activity(test_workspace, test_user, morning, board_id=other_board.id),
        # Workspace-level event: no board, so it is out when a board is chosen.
        _activity(test_workspace, test_user, morning, entity_type=ActivityEntityType.member),
    )

    filtered = await client.get(TREND_URL, params={"days": 7, "board_id": str(test_board.id)})
    unfiltered = await client.get(TREND_URL, params={"days": 7})

    assert filtered.status_code == 200
    assert filtered.json()["total"] == 2
    assert _count_by_day(filtered.json()) == {"2026-11-27": 2}
    assert unfiltered.json()["total"] == 4


async def test_get_activity_trend_unknown_board_404(
    client: AsyncClient, freeze_trend_clock, test_workspace: Workspace
):
    freeze_trend_clock(NOON_UTC_NOV_29)

    response = await client.get(TREND_URL, params={"board_id": str(uuid.uuid4())})

    assert response.status_code == 404


async def test_get_activity_trend_board_of_another_workspace_404(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    second_user: User,
):
    """Same answer as a board that does not exist, even though the caller is a
    member of the workspace that owns it."""
    freeze_trend_clock(NOON_UTC_NOV_29)
    other_workspace = Workspace(name="Elsewhere", slug="elsewhere", created_by=second_user.id)
    await _add(db_session, other_workspace)
    await _add(
        db_session,
        WorkspaceMember(
            workspace_id=other_workspace.id, user_id=test_user.id, role=WorkspaceRole.member
        ),
    )
    their_board = Board(workspace_id=other_workspace.id, name="Theirs", created_by=second_user.id)
    await _add(db_session, their_board)
    await _add(
        db_session,
        _activity(other_workspace, second_user, datetime(2026, 11, 27, 9, 0), board_id=their_board.id),
    )

    crossed = await client.get(TREND_URL, params={"board_id": str(their_board.id)})
    missing = await client.get(TREND_URL, params={"board_id": str(uuid.uuid4())})

    assert crossed.status_code == 404
    assert crossed.status_code == missing.status_code


# --- access -------------------------------------------------------------------


@pytest.mark.parametrize("role", [WorkspaceRole.viewer, WorkspaceRole.member, WorkspaceRole.admin])
async def test_get_activity_trend_any_member_may_read(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_user: User,
    second_user: User,
    role: WorkspaceRole,
):
    freeze_trend_clock(NOON_UTC_NOV_29)
    shared = Workspace(name="Shared", slug="shared", created_by=second_user.id)
    await _add(db_session, shared)
    await _add(
        db_session,
        WorkspaceMember(workspace_id=shared.id, user_id=second_user.id, role=WorkspaceRole.owner),
        WorkspaceMember(workspace_id=shared.id, user_id=test_user.id, role=role),
        _activity(shared, second_user, datetime(2026, 11, 28, 9, 0)),
    )

    response = await client.get("/api/workspaces/shared/activity-trend", params={"days": 7})

    assert response.status_code == 200
    assert response.json()["total"] == 1


async def test_get_activity_trend_non_member_forbidden(
    client: AsyncClient,
    db_session: AsyncSession,
    second_user: User,
):
    locked = Workspace(name="Locked", slug="locked", created_by=second_user.id)
    await _add(db_session, locked)
    await _add(
        db_session,
        WorkspaceMember(workspace_id=locked.id, user_id=second_user.id, role=WorkspaceRole.owner),
        _activity(locked, second_user, datetime.now(UTC).replace(tzinfo=None)),
    )

    trend = await client.get("/api/workspaces/locked/activity-trend")
    history = await client.get("/api/workspaces/locked/history")

    assert trend.status_code == 403
    # The same refusal every other workspace route gives.
    assert (trend.status_code, trend.json()) == (history.status_code, history.json())
    assert "cells" not in trend.json()


async def test_get_activity_trend_nonexistent_workspace_404(client: AsyncClient):
    trend = await client.get("/api/workspaces/nonexistent/activity-trend")
    history = await client.get("/api/workspaces/nonexistent/history")

    assert trend.status_code == 404
    assert (trend.status_code, trend.json()) == (history.status_code, history.json())


async def test_get_activity_trend_other_workspace_activity_never_leaks(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    second_user: User,
):
    freeze_trend_clock(NOON_UTC_NOV_29)
    other_workspace = Workspace(name="Elsewhere", slug="elsewhere", created_by=second_user.id)
    await _add(db_session, other_workspace)
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 28, 9, 0)),
        _activity(other_workspace, second_user, datetime(2026, 11, 28, 9, 0)),
        _activity(other_workspace, second_user, datetime(2026, 11, 18, 9, 0)),
    )

    body = (await client.get(TREND_URL, params={"days": 7})).json()

    assert body["total"] == 1
    assert [actor["key"] for actor in body["actors"]] == [f"user:{test_user.id}"]
    assert body["previous"]["cells"] == []


# --- families -----------------------------------------------------------------


async def test_get_activity_trend_configuration_is_setup_and_only_task_runs_are_runs(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
):
    freeze_trend_clock(NOON_UTC_NOV_29)
    morning = datetime(2026, 11, 28, 9, 0)
    events = {
        # Pausing an agent is how the workspace is set up, not a run.
        "paused agent": (ActivityEntityType.agent, ActivityAction.updated),
        "deleted agent": (ActivityEntityType.agent, ActivityAction.deleted),
        "renamed workspace": (ActivityEntityType.workspace, ActivityAction.updated),
        "opened channel": (ActivityEntityType.channel, ActivityAction.created),
        "added member": (ActivityEntityType.member, ActivityAction.added_member),
        "task run on a card": (ActivityEntityType.card, ActivityAction.task_run),
        "card edit": (ActivityEntityType.card, ActivityAction.updated),
    }
    await _add(
        db_session,
        *[
            _activity(test_workspace, test_user, morning, entity_type=entity_type, action=action)
            for entity_type, action in events.values()
        ],
    )

    body = (await client.get(TREND_URL, params={"days": 7, "tz": "UTC"})).json()

    by_family: dict[str, int] = {}
    for _day, family_index, _actor, count in body["cells"]:
        key = body["families"][family_index]["key"]
        by_family[key] = by_family.get(key, 0) + count
    assert by_family == {"setup": 4, "people": 1, "runs": 1, "cards": 1}


# --- /summary stays as it was -------------------------------------------------


async def test_get_activity_trend_summary_endpoint_unchanged(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
    test_agent: Agent,
):
    """`/summary` keeps its 30 UTC-day `{day, count}` points for the same data,
    whatever the new endpoint is asked. Passes before the feature exists for
    the `/summary` half; it is the trend call that makes it red."""
    today_utc = datetime.now(UTC).replace(tzinfo=None, hour=12, minute=0, second=0, microsecond=0)
    await _add(
        db_session,
        _activity(test_workspace, test_user, today_utc),
        _activity(test_workspace, test_user, today_utc, action=ActivityAction.moved),
        _activity(
            test_workspace, test_user, today_utc,
            agent_id=test_agent.id, principal_key=str(test_agent.id),
        ),
        _activity(test_workspace, test_user, today_utc - timedelta(days=3), entity_type=ActivityEntityType.note),
        _activity(test_workspace, test_user, today_utc - timedelta(days=29)),
        _activity(test_workspace, test_user, today_utc - timedelta(days=30)),
    )
    expected_points = [
        {"day": (today_utc.date() - timedelta(days=back)).isoformat(), "count": 0}
        for back in range(29, -1, -1)
    ]
    expected_points[-1]["count"] = 3
    expected_points[-4]["count"] = 1
    expected_points[0]["count"] = 1

    before = (await client.get(SUMMARY_URL)).json()
    trend = await client.get(TREND_URL, params={"days": 91, "tz": "Asia/Kolkata"})
    after = (await client.get(SUMMARY_URL)).json()

    assert before["activity_trend"] == expected_points
    assert after["activity_trend"] == expected_points
    assert set(before) == set(after) == {
        "board_count", "card_count", "note_count", "channel_count",
        "recent_activity", "board_stats", "activity_trend",
    }
    assert trend.status_code == 200
    assert trend.json()["total"] == 6
