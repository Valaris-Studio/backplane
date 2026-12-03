# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import itertools
import uuid
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import Activity, ActivityAction, ActivityEntityType
from app.models.user import User
from app.models.workspace import Workspace

TREND_URL = "/api/workspaces/default/activity-trend"

# Every flat fixture event lands at minute 45 of a UTC hour. The zones below
# are whole-hour offsets and every frozen clock sits at :30 local, so no event
# ever falls on a window edge and "equal" can be exact.
FLAT_EVENT_MINUTE = 45


def _activity(workspace: Workspace, actor: User, when: datetime) -> Activity:
    return Activity(
        workspace_id=workspace.id,
        actor_id=actor.id,
        entity_type=ActivityEntityType.card,
        entity_id=uuid.uuid4(),
        action=ActivityAction.created,
        principal_key="",
        summary="trend fixture",
        # Naive UTC, as ActivityRepository.record stamps it.
        created_at=when,
    )


async def _add(db_session: AsyncSession, rows: list[Activity]) -> None:
    db_session.add_all(rows)
    await db_session.flush()


@pytest.fixture
def freeze_trend_clock(monkeypatch):
    def _freeze(naive_utc_moment: datetime) -> None:
        monkeypatch.setattr(
            "app.services.activity_trend.utcnow", lambda: naive_utc_moment
        )

    return _freeze


def _naive_utc_of_local(zone: ZoneInfo, wall_clock: datetime) -> datetime:
    return wall_clock.replace(tzinfo=zone).astimezone(UTC).replace(tzinfo=None)


def _hourly_events_since(
    workspace: Workspace, actor: User, first_utc: datetime, now_utc: datetime
) -> list[Activity]:
    """One event an hour, perfectly flat, from `first_utc` up to the frozen now."""
    moment = first_utc.replace(minute=FLAT_EVENT_MINUTE, second=0, microsecond=0)
    events = []
    while moment <= now_utc:
        events.append(_activity(workspace, actor, moment))
        moment += timedelta(hours=1)
    return events


def _previous_total(trend: dict) -> int:
    return sum(count for _family, _actor, count in trend["previous"]["cells"])


async def _flat_trend(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    workspace: Workspace,
    actor: User,
    *,
    zone_name: str,
    local_now: datetime,
    days: int,
) -> dict:
    zone = ZoneInfo(zone_name)
    now_utc = _naive_utc_of_local(zone, local_now)
    freeze_trend_clock(now_utc)
    # Two whole windows back, and a day of margin before them.
    first_utc = now_utc - timedelta(days=2 * days + 1)
    await _add(db_session, _hourly_events_since(workspace, actor, first_utc, now_utc))

    response = await client.get(
        TREND_URL, params={"days": days, "tz": zone_name}
    )

    assert response.status_code == 200
    return response.json()


# --- same length, same shape ---------------------------------------------------


@pytest.mark.parametrize("days", [7, 30])
@pytest.mark.parametrize(
    ("zone_name", "local_now"),
    [
        # Just after local midnight: today is half an hour old.
        ("America/Santiago", datetime(2026, 11, 29, 0, 30)),
        ("Asia/Tokyo", datetime(2026, 11, 29, 0, 30)),
        # Just before local midnight: today is almost whole.
        ("America/Santiago", datetime(2026, 11, 29, 23, 30)),
        ("Asia/Tokyo", datetime(2026, 11, 29, 23, 30)),
    ],
    ids=["santiago-0030", "tokyo-0030", "santiago-2330", "tokyo-2330"],
)
async def test_get_activity_trend_flat_activity_shows_no_change_at_any_hour(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    zone_name: str,
    local_now: datetime,
    days: int,
):
    """A workspace that does exactly the same every hour must not read as a
    drop each morning: both windows are N-1 whole local days plus the same
    part of a day, so with no clock change in either they hold the same
    number of hourly events."""
    trend = await _flat_trend(
        client, db_session, freeze_trend_clock, test_workspace, test_user,
        zone_name=zone_name, local_now=local_now, days=days,
    )

    assert trend["total"] == _previous_total(trend)
    assert trend["total"] > 0


@pytest.mark.parametrize("days", [7, 30])
@pytest.mark.parametrize(
    ("zone_name", "local_now"),
    [
        # Falls back at 02:00: today has 25 hours.
        ("America/New_York", datetime(2026, 11, 1, 12, 30)),
        # Springs forward at 02:00: today has 23 hours.
        ("America/New_York", datetime(2026, 3, 8, 12, 30)),
        # Springs forward AT midnight: 00:00 on the 6th never happens.
        ("America/Santiago", datetime(2026, 9, 6, 12, 30)),
    ],
    ids=["new-york-fall-back", "new-york-spring-forward", "santiago-midnight-jump"],
)
async def test_get_activity_trend_flat_activity_on_a_clock_change_day_stays_within_one_event(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
    zone_name: str,
    local_now: datetime,
    days: int,
):
    """The windows share their wall-clock shape, so a clock change inside one
    of them moves the comparison by that hour's single event, no more."""
    trend = await _flat_trend(
        client, db_session, freeze_trend_clock, test_workspace, test_user,
        zone_name=zone_name, local_now=local_now, days=days,
    )

    assert abs(trend["total"] - _previous_total(trend)) <= 1


@pytest.mark.parametrize("days", [7, 30, 91])
async def test_get_activity_trend_previous_range_names_the_same_shape_of_days(
    client: AsyncClient,
    freeze_trend_clock,
    test_workspace: Workspace,
    days: int,
):
    """Guard, green before the fix: the shape stays. `previous.start` is its
    first whole local day and `previous.end` its last, partial, day, cut at
    the same time of day as the current window's today."""
    zone = ZoneInfo("America/Santiago")
    freeze_trend_clock(_naive_utc_of_local(zone, datetime(2026, 11, 29, 0, 30)))

    trend = (
        await client.get(TREND_URL, params={"days": days, "tz": "America/Santiago"})
    ).json()

    first_day = date.fromisoformat(trend["days"][0])
    today = date.fromisoformat(trend["days"][-1])
    assert today == date(2026, 11, 29)
    assert set(trend["previous"]) == {"start", "end", "cells"}
    assert trend["previous"]["start"] == (first_day - timedelta(days=days)).isoformat()
    assert trend["previous"]["end"] == (today - timedelta(days=days)).isoformat()


async def test_get_activity_trend_previous_window_stops_at_the_same_time_of_day(
    client: AsyncClient,
    db_session: AsyncSession,
    freeze_trend_clock,
    test_workspace: Workspace,
    test_user: User,
):
    zone = ZoneInfo("America/Santiago")
    # 09:00 on Sunday the 29th in Santiago.
    freeze_trend_clock(_naive_utc_of_local(zone, datetime(2026, 11, 29, 9, 0)))

    def local(*wall_clock: int) -> datetime:
        return _naive_utc_of_local(zone, datetime(*wall_clock))

    await _add(
        db_session,
        [
            # The previous window opens at local midnight on the 16th...
            _activity(test_workspace, test_user, local(2026, 11, 15, 23, 59)),
            _activity(test_workspace, test_user, local(2026, 11, 16, 0, 0)),
            # ...and closes at 09:00 on the 22nd, seven days before now.
            _activity(test_workspace, test_user, local(2026, 11, 22, 8, 59)),
            _activity(test_workspace, test_user, local(2026, 11, 22, 9, 1)),
            _activity(test_workspace, test_user, local(2026, 11, 22, 23, 59)),
            # Today, before now.
            _activity(test_workspace, test_user, local(2026, 11, 29, 8, 0)),
        ],
    )

    trend = (
        await client.get(TREND_URL, params={"days": 7, "tz": "America/Santiago"})
    ).json()

    assert trend["total"] == 1
    assert _previous_total(trend) == 2
    assert trend["previous"]["start"] == "2026-11-16"
    assert trend["previous"]["end"] == "2026-11-22"


# --- one reading of the clock -------------------------------------------------


async def test_get_activity_trend_reads_the_clock_once_for_both_windows(
    client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch,
    test_workspace: Workspace,
    test_user: User,
):
    """Guard for the fix, green before it: `today` and the previous window's
    cut come from one instant. A clock that ticks past local midnight between
    two reads would otherwise end the previous window inside the current one
    and count the same event twice."""
    zone = ZoneInfo("America/Santiago")
    first_read = _naive_utc_of_local(zone, datetime(2026, 11, 29, 23, 59))
    later_reads = _naive_utc_of_local(zone, datetime(2026, 11, 30, 0, 1))
    readings = itertools.chain([first_read], itertools.repeat(later_reads))
    monkeypatch.setattr("app.services.activity_trend.utcnow", lambda: next(readings))
    # Thirty seconds into the current window's first local day.
    await _add(
        db_session,
        [
            _activity(
                test_workspace,
                test_user,
                _naive_utc_of_local(zone, datetime(2026, 11, 23, 0, 0, 30)),
            )
        ],
    )

    trend = (
        await client.get(TREND_URL, params={"days": 7, "tz": "America/Santiago"})
    ).json()

    assert trend["days"][-1] == "2026-11-29"
    assert trend["days"][0] == "2026-11-23"
    assert trend["total"] == 1
    assert _previous_total(trend) == 0
