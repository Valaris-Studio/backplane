# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from collections import Counter
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ResourceNotFoundError
from app.models.activity import Activity, ActivityAction, ActivityEntityType
from app.models.agents.agent import Agent
from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace
from app.schemas.activity import ActivityTrendRead
from app.services import activity_trend
from app.services.activity_trend import ActivityTrendService

FAMILY_ORDER = ["cards", "moves", "notes", "runs", "setup", "people", "other"]

# Sunday noon UTC: the same calendar day in every zone these tests name unless
# a test freezes its own moment.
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


@pytest.fixture
def freeze_now(monkeypatch):
    def _freeze(naive_utc_moment: datetime) -> None:
        monkeypatch.setattr(activity_trend, "utcnow", lambda: naive_utc_moment)

    return _freeze


@pytest.fixture(autouse=True)
async def _workspace_as_the_router_hands_it_over(db_session: AsyncSession, test_workspace):
    # The fixture row was only flushed, so its server-default created_at may be
    # unloaded; the router passes a workspace read back from the database.
    await db_session.refresh(test_workspace)


@pytest.fixture
def service(db_session: AsyncSession) -> ActivityTrendService:
    return ActivityTrendService(db_session)


async def _add(db_session: AsyncSession, *rows) -> None:
    db_session.add_all(rows)
    await db_session.flush()


async def _get_trend(service, workspace, *, days=7, tz="UTC", board_id=None) -> dict:
    result = await service.get_trend(workspace, days=days, tz=tz, board_id=board_id)
    assert isinstance(result, ActivityTrendRead)
    return result.model_dump(mode="json")


def _counts(trend: dict) -> dict[tuple[str, str, str], int]:
    """Cells keyed by (day, family key, actor key), proving on the way that
    every cell is non-zero, in range and unique."""
    decoded: dict[tuple[str, str, str], int] = {}
    for day_index, family_index, actor_index, count in trend["cells"]:
        assert count > 0
        key = (
            trend["days"][day_index],
            trend["families"][family_index]["key"],
            trend["actors"][actor_index]["key"],
        )
        assert key not in decoded, f"duplicate cell for {key}"
        decoded[key] = count
    return decoded


def _count_by_day(trend: dict) -> dict[str, int]:
    by_day: Counter[str] = Counter()
    for (day, _family, _actor), count in _counts(trend).items():
        by_day[day] += count
    return dict(by_day)


def _previous_counts(trend: dict) -> dict[tuple[str, str], int]:
    decoded: dict[tuple[str, str], int] = {}
    for family_index, actor_index, count in trend["previous"]["cells"]:
        assert count > 0
        key = (
            trend["families"][family_index]["key"],
            trend["actors"][actor_index]["key"],
        )
        assert key not in decoded, f"duplicate previous cell for {key}"
        decoded[key] = count
    return decoded


# --- shape --------------------------------------------------------------------


async def test_get_trend_response_shape(
    service, db_session, freeze_now, test_workspace, test_user
):
    freeze_now(NOON_UTC_NOV_29)
    await _add(db_session, _activity(test_workspace, test_user, datetime(2026, 11, 29, 9, 0)))

    trend = await _get_trend(service, test_workspace, days=7)

    assert set(trend) == {
        "timezone", "days", "workspace_created_on", "families",
        "actors", "cells", "previous", "total",
    }
    assert trend["timezone"] == "UTC"
    assert trend["families"] == [{"key": key} for key in FAMILY_ORDER]
    assert set(trend["previous"]) == {"start", "end", "cells"}
    assert trend["cells"] == [[6, 0, 0, 1]]
    assert trend["total"] == 1

    (actor,) = trend["actors"]
    assert {"key", "kind", "name", "total", "folded_kind"} <= set(actor)
    assert set(actor) <= {"key", "kind", "name", "total", "member_count", "folded_kind"}
    assert actor["key"] == f"user:{test_user.id}"
    assert actor["kind"] == "user"
    assert actor["name"] == "Dev User"
    assert actor["total"] == 1
    # Additive and nullable: only a fold says which kind it holds.
    assert actor["folded_kind"] is None


async def test_get_trend_empty_workspace(service, freeze_now, test_workspace):
    freeze_now(NOON_UTC_NOV_29)

    trend = await _get_trend(service, test_workspace, days=30)

    assert len(trend["days"]) == 30
    assert trend["families"] == [{"key": key} for key in FAMILY_ORDER]
    assert trend["actors"] == []
    assert trend["cells"] == []
    assert trend["total"] == 0
    assert trend["previous"] == {"start": "2026-10-01", "end": "2026-10-30", "cells": []}


# --- the day axis -------------------------------------------------------------


@pytest.mark.parametrize("days", [7, 30, 91])
async def test_get_trend_days_lists_every_day_including_quiet_ones(
    service, db_session, freeze_now, test_workspace, test_user, days
):
    freeze_now(NOON_UTC_NOV_29)
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 29, 9, 0)),
        _activity(test_workspace, test_user, datetime(2026, 11, 26, 9, 0)),
    )

    trend = await _get_trend(service, test_workspace, days=days)

    assert trend["days"] == [
        (date(2026, 11, 29) - timedelta(days=back)).isoformat()
        for back in range(days - 1, -1, -1)
    ]
    assert _count_by_day(trend) == {"2026-11-29": 1, "2026-11-26": 1}


async def test_get_trend_today_is_the_viewers_today_behind_utc(
    service, db_session, freeze_now, test_workspace, test_user
):
    # 01:30 UTC on the 30th is still 22:30 on the 29th in Santiago (UTC-3).
    freeze_now(datetime(2026, 11, 30, 1, 30))
    await _add(db_session, _activity(test_workspace, test_user, datetime(2026, 11, 30, 1, 0)))

    santiago = await _get_trend(service, test_workspace, days=7, tz="America/Santiago")
    utc = await _get_trend(service, test_workspace, days=7, tz="UTC")

    assert santiago["timezone"] == "America/Santiago"
    assert santiago["days"][-1] == "2026-11-29"
    assert santiago["days"][0] == "2026-11-23"
    assert _count_by_day(santiago) == {"2026-11-29": 1}
    assert utc["days"][-1] == "2026-11-30"
    assert _count_by_day(utc) == {"2026-11-30": 1}


async def test_get_trend_today_is_the_viewers_today_ahead_of_utc(
    service, db_session, freeze_now, test_workspace, test_user
):
    # 20:00 UTC on the 29th is already 05:00 on the 30th in Tokyo (UTC+9).
    freeze_now(datetime(2026, 11, 29, 20, 0))
    await _add(db_session, _activity(test_workspace, test_user, datetime(2026, 11, 29, 19, 0)))

    tokyo = await _get_trend(service, test_workspace, days=7, tz="Asia/Tokyo")
    utc = await _get_trend(service, test_workspace, days=7, tz="UTC")

    assert tokyo["timezone"] == "Asia/Tokyo"
    assert tokyo["days"][-1] == "2026-11-30"
    assert _count_by_day(tokyo) == {"2026-11-30": 1}
    assert utc["days"][-1] == "2026-11-29"
    assert _count_by_day(utc) == {"2026-11-29": 1}


async def test_get_trend_event_at_2330_local_belongs_to_the_local_day(
    service, db_session, freeze_now, test_workspace, test_user
):
    freeze_now(NOON_UTC_NOV_29)
    # 23:30 on the 27th in Santiago is 02:30 UTC on the 28th.
    await _add(db_session, _activity(test_workspace, test_user, datetime(2026, 11, 28, 2, 30)))

    santiago = await _get_trend(service, test_workspace, days=7, tz="America/Santiago")
    utc = await _get_trend(service, test_workspace, days=7, tz="UTC")

    assert _count_by_day(santiago) == {"2026-11-27": 1}
    assert _count_by_day(utc) == {"2026-11-28": 1}


async def test_get_trend_half_hour_zone_day_boundary(
    service, db_session, freeze_now, test_workspace, test_user
):
    freeze_now(NOON_UTC_NOV_29)
    # Midnight in Kolkata (UTC+5:30) is 18:30 UTC.
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 27, 18, 29)),
        _activity(test_workspace, test_user, datetime(2026, 11, 27, 18, 30)),
    )

    trend = await _get_trend(service, test_workspace, days=7, tz="Asia/Kolkata")

    assert _count_by_day(trend) == {"2026-11-27": 1, "2026-11-28": 1}


async def test_get_trend_window_edges_follow_local_midnight(
    service, db_session, freeze_now, test_workspace, test_user
):
    # 23:59:30 on the 29th in Santiago. Late in the day on purpose: the
    # previous window stops at the same time of day seven days back, so only
    # this late does it reach 23:59 on the 22nd.
    freeze_now(datetime(2026, 11, 30, 2, 59, 30))
    # 7 days ending the 29th in Santiago: the window opens at 03:00 UTC on the 23rd.
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 23, 2, 59)),
        _activity(test_workspace, test_user, datetime(2026, 11, 23, 3, 0)),
    )

    trend = await _get_trend(service, test_workspace, days=7, tz="America/Santiago")

    assert _count_by_day(trend) == {"2026-11-23": 1}
    assert trend["total"] == 1
    assert sum(_previous_counts(trend).values()) == 1


async def test_get_trend_unknown_timezone_falls_back_to_utc_and_says_so(
    service, db_session, freeze_now, test_workspace, test_user
):
    freeze_now(datetime(2026, 11, 30, 1, 30))
    await _add(db_session, _activity(test_workspace, test_user, datetime(2026, 11, 30, 1, 0)))

    trend = await _get_trend(service, test_workspace, days=7, tz="Mars/Olympus_Mons")

    assert trend["timezone"] == "UTC"
    assert trend["days"][-1] == "2026-11-30"
    assert _count_by_day(trend) == {"2026-11-30": 1}


async def test_get_trend_missing_timezone_is_utc(service, freeze_now, test_workspace):
    freeze_now(NOON_UTC_NOV_29)

    trend = await _get_trend(service, test_workspace, days=7, tz=None)

    assert trend["timezone"] == "UTC"


# Minutes between synthetic events: coprime with 60 so they drift across every
# minute of the hour and land on both sides of each midnight.
_DST_EVENT_SPACING_MINUTES = 47


@pytest.mark.parametrize(
    ("zone_name", "now_utc"),
    [
        ("America/Santiago", datetime(2026, 9, 8, 15, 0)),
        ("America/Santiago", datetime(2026, 4, 7, 15, 0)),
        ("America/New_York", datetime(2026, 11, 3, 15, 0)),
        ("America/New_York", datetime(2026, 3, 10, 15, 0)),
        ("Australia/Lord_Howe", datetime(2026, 4, 7, 3, 0)),
        ("Asia/Kolkata", datetime(2026, 11, 29, 15, 0)),
    ],
)
async def test_get_trend_days_are_exact_across_a_clock_change(
    service, db_session, freeze_now, test_workspace, test_user, zone_name, now_utc
):
    zone = ZoneInfo(zone_name)
    freeze_now(now_utc)
    today = now_utc.replace(tzinfo=UTC).astimezone(zone).date()
    window_days = [today - timedelta(days=back) for back in range(6, -1, -1)]

    def local_day_of(naive_utc: datetime) -> date:
        return naive_utc.replace(tzinfo=UTC).astimezone(zone).date()

    def utc_of_local_midnight(day: date) -> datetime:
        local_midnight = datetime(day.year, day.month, day.day, tzinfo=zone)
        return local_midnight.astimezone(UTC).replace(tzinfo=None)

    moments: list[datetime] = []
    moment = utc_of_local_midnight(window_days[0]) - timedelta(hours=30)
    while moment <= now_utc:
        moments.append(moment)
        moment += timedelta(minutes=_DST_EVENT_SPACING_MINUTES)
    for day in window_days:
        midnight = utc_of_local_midnight(day)
        moments += [midnight - timedelta(seconds=1), midnight, midnight + timedelta(minutes=59)]
    await _add(
        db_session, *[_activity(test_workspace, test_user, at) for at in moments]
    )

    expected = Counter(
        local_day_of(at).isoformat() for at in moments if local_day_of(at) in window_days
    )

    trend = await _get_trend(service, test_workspace, days=7, tz=zone_name)

    assert trend["days"] == [day.isoformat() for day in window_days]
    assert _count_by_day(trend) == dict(expected)
    assert trend["total"] == sum(expected.values())


# --- cells and families -------------------------------------------------------


async def test_get_trend_folds_raw_types_into_one_cell_per_family(
    service, db_session, freeze_now, test_workspace, test_user
):
    freeze_now(NOON_UTC_NOV_29)
    morning = datetime(2026, 11, 28, 9, 0)
    card, note = ActivityEntityType.card, ActivityEntityType.note
    await _add(
        db_session,
        _activity(test_workspace, test_user, morning, entity_type=card, action=ActivityAction.created),
        _activity(test_workspace, test_user, morning, entity_type=card, action=ActivityAction.updated),
        _activity(test_workspace, test_user, morning, entity_type=card, action=ActivityAction.archived),
        _activity(test_workspace, test_user, morning, entity_type=card, action=ActivityAction.moved),
        _activity(test_workspace, test_user, morning, entity_type=card, action=ActivityAction.moved),
        _activity(test_workspace, test_user, morning, entity_type=card, action=ActivityAction.task_run),
        _activity(test_workspace, test_user, morning, entity_type=note),
        _activity(test_workspace, test_user, morning, entity_type=ActivityEntityType.definition, action=ActivityAction.updated),
        _activity(test_workspace, test_user, morning, entity_type=ActivityEntityType.skill, action=ActivityAction.published),
        _activity(test_workspace, test_user, morning, entity_type=ActivityEntityType.member, action=ActivityAction.added_member),
    )

    trend = await _get_trend(service, test_workspace, days=7)

    me = f"user:{test_user.id}"
    assert _counts(trend) == {
        ("2026-11-28", "cards", me): 3,
        ("2026-11-28", "moves", me): 2,
        ("2026-11-28", "runs", me): 1,
        ("2026-11-28", "notes", me): 2,
        ("2026-11-28", "setup", me): 1,
        ("2026-11-28", "people", me): 1,
    }
    assert trend["total"] == 10


async def test_get_trend_total_and_actor_totals_equal_the_sum_of_cells(
    service, db_session, freeze_now, test_workspace, test_user, second_user
):
    freeze_now(NOON_UTC_NOV_29)
    await _add(
        db_session,
        *[_activity(test_workspace, test_user, datetime(2026, 11, 24 + n, 9, 0)) for n in range(5)],
        *[
            _activity(test_workspace, second_user, datetime(2026, 11, 27, 9 + n, 0), entity_type=ActivityEntityType.note)
            for n in range(3)
        ],
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert trend["total"] == 8 == sum(cell[3] for cell in trend["cells"])
    assert [(actor["key"], actor["total"]) for actor in trend["actors"]] == [
        (f"user:{test_user.id}", 5),
        (f"user:{second_user.id}", 3),
    ]
    for actor_index, actor in enumerate(trend["actors"]):
        assert actor["total"] == sum(
            cell[3] for cell in trend["cells"] if cell[2] == actor_index
        )


async def test_get_trend_excludes_events_older_than_both_windows(
    service, db_session, freeze_now, test_workspace, test_user
):
    freeze_now(NOON_UTC_NOV_29)
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 15, 23, 59)),
        _activity(test_workspace, test_user, datetime(2026, 10, 1, 9, 0)),
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert trend["cells"] == []
    assert trend["total"] == 0
    assert trend["actors"] == []
    assert trend["previous"]["cells"] == []


async def test_get_trend_other_workspace_activity_never_leaks(
    service, db_session, freeze_now, test_workspace, test_user, second_user
):
    freeze_now(NOON_UTC_NOV_29)
    other_workspace = Workspace(name="Elsewhere", slug="elsewhere", created_by=second_user.id)
    await _add(db_session, other_workspace)
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 28, 9, 0)),
        _activity(other_workspace, second_user, datetime(2026, 11, 28, 9, 0)),
        _activity(other_workspace, test_user, datetime(2026, 11, 28, 9, 0)),
        _activity(other_workspace, second_user, datetime(2026, 11, 20, 9, 0)),
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert trend["total"] == 1
    assert [actor["key"] for actor in trend["actors"]] == [f"user:{test_user.id}"]
    assert trend["previous"]["cells"] == []


# --- actors -------------------------------------------------------------------


async def test_get_trend_agent_activity_is_the_agents_not_its_key_owners(
    service, db_session, freeze_now, test_workspace, test_user, test_agent: Agent
):
    freeze_now(NOON_UTC_NOV_29)
    morning = datetime(2026, 11, 28, 9, 0)
    as_agent = {"agent_id": test_agent.id, "principal_key": str(test_agent.id)}
    await _add(
        db_session,
        _activity(test_workspace, test_user, morning, **as_agent),
        _activity(test_workspace, test_user, morning, **as_agent),
        _activity(test_workspace, test_user, morning, **as_agent),
        _activity(test_workspace, test_user, morning),
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert [
        (actor["key"], actor["kind"], actor["name"], actor["total"])
        for actor in trend["actors"]
    ] == [
        (f"agent:{test_agent.id}", "agent", "test-agent", 3),
        (f"user:{test_user.id}", "user", "Dev User", 1),
    ]


async def test_get_trend_deleted_agent_keeps_its_own_series_without_a_name(
    service, db_session, freeze_now, test_workspace, test_user
):
    freeze_now(NOON_UTC_NOV_29)
    deleted_agent_id = uuid.uuid4()
    morning = datetime(2026, 11, 28, 9, 0)
    # ON DELETE SET NULL cleared agent_id; principal_key still names the agent.
    await _add(
        db_session,
        _activity(test_workspace, test_user, morning, principal_key=str(deleted_agent_id)),
        _activity(test_workspace, test_user, morning, principal_key=str(deleted_agent_id)),
        _activity(test_workspace, test_user, morning),
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert [
        (actor["key"], actor["kind"], actor["name"], actor["total"])
        for actor in trend["actors"]
    ] == [
        (f"agent:{deleted_agent_id}", "agent", None, 2),
        (f"user:{test_user.id}", "user", "Dev User", 1),
    ]


async def test_get_trend_legacy_rows_with_unknown_principal(
    service, db_session, freeze_now, test_workspace, test_user, test_agent: Agent
):
    freeze_now(NOON_UTC_NOV_29)
    morning = datetime(2026, 11, 28, 9, 0)
    await _add(
        db_session,
        _activity(test_workspace, test_user, morning, principal_key=None),
        _activity(test_workspace, test_user, morning, principal_key=""),
        _activity(test_workspace, test_user, morning, agent_id=test_agent.id, principal_key=None),
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert {actor["key"]: actor["total"] for actor in trend["actors"]} == {
        f"user:{test_user.id}": 2,
        f"agent:{test_agent.id}": 1,
    }


async def test_get_trend_user_without_a_name_shows_the_email_local_part(
    service, db_session, freeze_now, test_workspace
):
    freeze_now(NOON_UTC_NOV_29)
    nameless = User(email="quiet.person@valaris.dev", name="")
    await _add(db_session, nameless)
    await _add(db_session, _activity(test_workspace, nameless, datetime(2026, 11, 28, 9, 0)))

    trend = await _get_trend(service, test_workspace, days=7)

    assert [actor["name"] for actor in trend["actors"]] == ["quiet.person"]


async def _people(db_session: AsyncSession, count: int) -> list[User]:
    people = [
        User(email=f"person{index:02d}@valaris.dev", name=f"Person {index:02d}")
        for index in range(count)
    ]
    await _add(db_session, *people)
    return people


async def test_get_trend_exactly_twelve_actors_has_no_others_entry(
    service, db_session, freeze_now, test_workspace
):
    freeze_now(NOON_UTC_NOV_29)
    people = await _people(db_session, 12)
    morning = datetime(2026, 11, 28, 9, 0)
    await _add(
        db_session,
        *[
            _activity(test_workspace, person, morning)
            for index, person in enumerate(people)
            for _ in range(index + 1)
        ],
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert len(trend["actors"]) == 12
    assert all(actor["kind"] == "user" for actor in trend["actors"])
    assert [actor["total"] for actor in trend["actors"]] == list(range(12, 0, -1))


async def test_get_trend_caps_named_actors_at_twelve_and_folds_the_rest(
    service, db_session, freeze_now, test_workspace
):
    freeze_now(NOON_UTC_NOV_29)
    people = await _people(db_session, 15)
    morning = datetime(2026, 11, 28, 9, 0)
    # Person NN acts NN+1 times, so the three quietest are 00, 01 and 02.
    await _add(
        db_session,
        *[
            _activity(test_workspace, person, morning)
            for index, person in enumerate(people)
            for _ in range(index + 1)
        ],
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert len(trend["actors"]) == 13
    named, others = trend["actors"][:12], trend["actors"][12]
    assert [actor["name"] for actor in named] == [
        f"Person {index:02d}" for index in range(14, 2, -1)
    ]
    assert [actor["total"] for actor in named] == list(range(15, 3, -1))
    # Only people overflowed, so only the people fold exists.
    assert others["key"] == "others:user"
    assert others["kind"] == "others"
    assert others["folded_kind"] == "user"
    assert others["name"] is None
    assert others["total"] == 1 + 2 + 3
    assert others["member_count"] == 3

    assert _counts(trend)[("2026-11-28", "cards", "others:user")] == 6
    assert trend["total"] == sum(range(1, 16))


async def test_get_trend_previous_only_actor_past_the_cap_counts_as_others(
    service, db_session, freeze_now, test_workspace, test_user
):
    freeze_now(NOON_UTC_NOV_29)
    people = await _people(db_session, 13)
    morning = datetime(2026, 11, 28, 9, 0)
    await _add(
        db_session,
        *[
            _activity(test_workspace, person, morning)
            for index, person in enumerate(people)
            for _ in range(index + 1)
        ],
        # test_user was active only in the previous window.
        _activity(test_workspace, test_user, datetime(2026, 11, 18, 9, 0)),
        _activity(test_workspace, test_user, datetime(2026, 11, 19, 9, 0)),
        # The folded person from this window was also active before.
        _activity(test_workspace, people[0], datetime(2026, 11, 18, 9, 0)),
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert len(trend["actors"]) == 13
    assert trend["actors"][12]["key"] == "others:user"
    assert trend["actors"][12]["folded_kind"] == "user"
    assert trend["actors"][12]["member_count"] == 1
    assert _previous_counts(trend) == {("cards", "others:user"): 3}


# --- previous window ----------------------------------------------------------


async def test_get_trend_previous_covers_the_same_days_up_to_the_same_time_of_day(
    service, db_session, freeze_now, test_workspace, test_user, second_user
):
    freeze_now(NOON_UTC_NOV_29)
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 25, 9, 0)),
        _activity(test_workspace, second_user, datetime(2026, 11, 25, 9, 0)),
        # Previous window: the 16th from midnight to the 22nd at noon, the
        # same shape as the current window's six whole days and half a today.
        _activity(test_workspace, test_user, datetime(2026, 11, 16, 0, 0)),
        _activity(test_workspace, test_user, datetime(2026, 11, 20, 9, 0), action=ActivityAction.updated),
        _activity(test_workspace, test_user, datetime(2026, 11, 22, 11, 59), action=ActivityAction.moved),
        _activity(test_workspace, second_user, datetime(2026, 11, 20, 9, 0), entity_type=ActivityEntityType.note),
        # After the previous window's cut, before the current window opens.
        _activity(test_workspace, test_user, datetime(2026, 11, 22, 12, 1), action=ActivityAction.moved),
        _activity(test_workspace, test_user, datetime(2026, 11, 22, 23, 59), action=ActivityAction.moved),
        # Before the previous window.
        _activity(test_workspace, test_user, datetime(2026, 11, 15, 23, 59)),
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert trend["previous"]["start"] == "2026-11-16"
    assert trend["previous"]["end"] == "2026-11-22"
    assert _previous_counts(trend) == {
        ("cards", f"user:{test_user.id}"): 2,
        ("moves", f"user:{test_user.id}"): 1,
        ("notes", f"user:{second_user.id}"): 1,
    }
    assert trend["total"] == 2


@pytest.mark.parametrize(
    ("days", "previous_start", "previous_end"),
    [
        (7, "2026-11-16", "2026-11-22"),
        (30, "2026-10-01", "2026-10-30"),
        (91, "2026-06-01", "2026-08-30"),
    ],
)
async def test_get_trend_previous_range_for_each_allowed_length(
    service, freeze_now, test_workspace, days, previous_start, previous_end
):
    freeze_now(NOON_UTC_NOV_29)

    trend = await _get_trend(service, test_workspace, days=days)

    assert trend["previous"]["start"] == previous_start
    assert trend["previous"]["end"] == previous_end


async def test_get_trend_previous_window_follows_the_viewers_days(
    service, db_session, freeze_now, test_workspace, test_user
):
    freeze_now(NOON_UTC_NOV_29)
    # Both previous windows end at the same instant, seven days before now;
    # they open at different local midnights. 01:00 UTC on the 16th is 22:00
    # on the 15th in Santiago: inside the UTC previous window, before
    # Santiago's.
    await _add(db_session, _activity(test_workspace, test_user, datetime(2026, 11, 16, 1, 0)))

    santiago = await _get_trend(service, test_workspace, days=7, tz="America/Santiago")
    utc = await _get_trend(service, test_workspace, days=7, tz="UTC")

    assert santiago["total"] == 0
    assert santiago["previous"]["cells"] == []
    assert utc["total"] == 0
    assert sum(cell[2] for cell in utc["previous"]["cells"]) == 1


async def test_get_trend_previous_only_actor_points_at_a_real_others_entry(
    service, db_session, freeze_now, test_workspace, test_user, second_user
):
    """Fewer than twelve actors now, and someone who was active only before:
    the previous cell must still resolve to an entry of `actors`."""
    freeze_now(NOON_UTC_NOV_29)
    await _add(
        db_session,
        _activity(test_workspace, test_user, datetime(2026, 11, 25, 9, 0)),
        _activity(test_workspace, second_user, datetime(2026, 11, 18, 9, 0)),
        _activity(test_workspace, second_user, datetime(2026, 11, 19, 9, 0)),
    )

    trend = await _get_trend(service, test_workspace, days=7)

    assert trend["total"] == 1
    ((family_index, actor_index, count),) = trend["previous"]["cells"]
    assert trend["families"][family_index]["key"] == "cards"
    assert count == 2
    assert 0 <= actor_index < len(trend["actors"])
    fold = trend["actors"][actor_index]
    # Kept on purpose (the client hides it): a zero-total fold of the
    # previous-only person's own kind, with nobody folded into it this window.
    assert fold["kind"] == "others"
    assert fold["folded_kind"] == "user"
    assert fold["key"] == "others:user"
    assert fold["total"] == 0
    assert fold["member_count"] == 0
    assert f"user:{second_user.id}" not in [actor["key"] for actor in trend["actors"]]


# --- workspace_created_on -----------------------------------------------------


async def test_get_trend_workspace_created_on_is_a_local_date(
    service, db_session, freeze_now, test_workspace
):
    freeze_now(NOON_UTC_NOV_29)
    # 02:00 UTC on the 10th is 23:00 on the 9th in Santiago.
    test_workspace.created_at = datetime(2026, 11, 10, 2, 0)
    await db_session.flush()

    santiago = await _get_trend(service, test_workspace, days=7, tz="America/Santiago")
    utc = await _get_trend(service, test_workspace, days=7, tz="UTC")
    tokyo = await _get_trend(service, test_workspace, days=7, tz="Asia/Tokyo")

    assert santiago["workspace_created_on"] == "2026-11-09"
    assert utc["workspace_created_on"] == "2026-11-10"
    assert tokyo["workspace_created_on"] == "2026-11-10"


async def test_get_trend_workspace_created_inside_the_window_keeps_the_full_axis(
    service, db_session, freeze_now, test_workspace, test_user
):
    freeze_now(NOON_UTC_NOV_29)
    test_workspace.created_at = datetime(2026, 11, 27, 15, 0)
    await db_session.flush()
    await _add(db_session, _activity(test_workspace, test_user, datetime(2026, 11, 27, 16, 0)))

    trend = await _get_trend(service, test_workspace, days=30)

    assert trend["workspace_created_on"] == "2026-11-27"
    assert len(trend["days"]) == 30
    assert trend["days"][0] == "2026-10-31"


# --- board filter -------------------------------------------------------------


async def test_get_trend_board_filter_restricts_both_windows(
    service, db_session, freeze_now, test_workspace, test_user, second_user, test_board
):
    freeze_now(NOON_UTC_NOV_29)
    other_board = Board(workspace_id=test_workspace.id, name="Second", created_by=test_user.id)
    await _add(db_session, other_board)
    current, before = datetime(2026, 11, 27, 9, 0), datetime(2026, 11, 19, 9, 0)
    await _add(
        db_session,
        _activity(test_workspace, test_user, current, board_id=test_board.id),
        _activity(test_workspace, test_user, current, board_id=test_board.id),
        _activity(test_workspace, second_user, current, board_id=other_board.id),
        _activity(test_workspace, test_user, current, board_id=None, entity_type=ActivityEntityType.member),
        _activity(test_workspace, test_user, before, board_id=test_board.id),
        _activity(test_workspace, test_user, before, board_id=other_board.id),
        _activity(test_workspace, test_user, before, board_id=None),
    )

    filtered = await _get_trend(service, test_workspace, days=7, board_id=test_board.id)
    unfiltered = await _get_trend(service, test_workspace, days=7)

    assert _counts(filtered) == {("2026-11-27", "cards", f"user:{test_user.id}"): 2}
    assert filtered["total"] == 2
    assert [actor["key"] for actor in filtered["actors"]] == [f"user:{test_user.id}"]
    assert _previous_counts(filtered) == {("cards", f"user:{test_user.id}"): 1}
    assert unfiltered["total"] == 4
    assert sum(_previous_counts(unfiltered).values()) == 3


async def test_get_trend_board_without_activity_is_an_empty_trend(
    service, db_session, freeze_now, test_workspace, test_user, test_board
):
    freeze_now(NOON_UTC_NOV_29)
    await _add(db_session, _activity(test_workspace, test_user, datetime(2026, 11, 27, 9, 0)))

    trend = await _get_trend(service, test_workspace, days=7, board_id=test_board.id)

    assert trend["total"] == 0
    assert trend["cells"] == []
    assert len(trend["days"]) == 7


async def test_get_trend_unknown_board_not_found(service, freeze_now, test_workspace):
    freeze_now(NOON_UTC_NOV_29)

    with pytest.raises(ResourceNotFoundError):
        await service.get_trend(test_workspace, days=7, tz="UTC", board_id=uuid.uuid4())


async def test_get_trend_board_of_another_workspace_not_found(
    service, db_session, freeze_now, test_workspace, test_user, second_user
):
    freeze_now(NOON_UTC_NOV_29)
    other_workspace = Workspace(name="Elsewhere", slug="elsewhere", created_by=second_user.id)
    await _add(db_session, other_workspace)
    their_board = Board(workspace_id=other_workspace.id, name="Theirs", created_by=second_user.id)
    await _add(db_session, their_board)
    await _add(
        db_session,
        _activity(other_workspace, second_user, datetime(2026, 11, 27, 9, 0), board_id=their_board.id),
    )

    with pytest.raises(ResourceNotFoundError):
        await service.get_trend(test_workspace, days=7, tz="UTC", board_id=their_board.id)
