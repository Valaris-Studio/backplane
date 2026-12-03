# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import itertools
import uuid
from datetime import UTC, date, datetime, timedelta
from zoneinfo import ZoneInfo

import pytest

from app.models.activity import ActivityAction, ActivityEntityType
from app.services.activity_trend import (
    FAMILY_KEYS,
    MAX_NAMED_ACTORS,
    ActorFold,
    actor_key_for,
    family_for,
    folds_by_kind,
    local_day_segments,
    rank_actors,
    resolve_timezone,
)

# The family each entity type lands in when no action rule claims the event
# first. Deliberately a second copy of the service's table: adding an enum
# value must be a decision made in both places, never a silent fall to "other".
#
# "setup" covers how the workspace is configured: boards, columns, repos,
# templates, skills, workspace settings, channels and agents (pause, resume,
# poll, restart, create, update, delete). "people" is membership only.
# "runs" is not an entity family at all: only task runs land there.
FAMILY_BY_ENTITY = {
    ActivityEntityType.card: "cards",
    ActivityEntityType.note: "notes",
    ActivityEntityType.definition: "notes",
    ActivityEntityType.resource: "notes",
    ActivityEntityType.board: "setup",
    ActivityEntityType.column: "setup",
    ActivityEntityType.git_repo: "setup",
    ActivityEntityType.loop_template: "setup",
    ActivityEntityType.skill: "setup",
    ActivityEntityType.workspace: "setup",
    ActivityEntityType.channel: "setup",
    ActivityEntityType.agent: "setup",
    ActivityEntityType.member: "people",
}

ACTIONS_WITH_A_DECIDED_FAMILY = {
    ActivityAction.created,
    ActivityAction.updated,
    ActivityAction.deleted,
    ActivityAction.moved,
    ActivityAction.uploaded,
    ActivityAction.archived,
    ActivityAction.added_member,
    ActivityAction.removed_member,
    ActivityAction.dependency_added,
    ActivityAction.dependency_removed,
    ActivityAction.dependencies_replaced,
    ActivityAction.published,
    ActivityAction.unarchived,
    ActivityAction.task_run,
}


def _expected_family(entity_type: ActivityEntityType, action: ActivityAction) -> str:
    if action is ActivityAction.task_run:
        return "runs"
    if entity_type is ActivityEntityType.card and action is ActivityAction.moved:
        return "moves"
    return FAMILY_BY_ENTITY[entity_type]


def _utc_naive(moment: datetime) -> datetime:
    if moment.tzinfo is None:
        return moment
    return moment.astimezone(UTC).replace(tzinfo=None)


def _utc_of_local_midnight(day: date, zone: ZoneInfo) -> datetime:
    return _utc_naive(datetime(day.year, day.month, day.day, tzinfo=zone))


def _offset_minutes_at_local_midnight(day: date, zone: ZoneInfo) -> int:
    offset = datetime(day.year, day.month, day.day, tzinfo=zone).utcoffset()
    return int(offset.total_seconds() // 60)


# --- family_for ---------------------------------------------------------------


def test_family_keys_are_the_seven_families_in_stack_order():
    assert tuple(FAMILY_KEYS) == (
        "cards", "moves", "notes", "runs", "setup", "people", "other",
    )


def test_family_for_every_entity_type_has_a_decided_family():
    assert set(FAMILY_BY_ENTITY) == set(ActivityEntityType), (
        "A new ActivityEntityType needs an explicit family in the trend "
        "service's table and in this test"
    )


def test_family_for_every_action_has_been_considered():
    assert ACTIONS_WITH_A_DECIDED_FAMILY == set(ActivityAction), (
        "A new ActivityAction needs a decision: does it fold into its entity's "
        "family or claim one of its own (as task_run and card moves do)?"
    )


@pytest.mark.parametrize(
    ("entity_type", "action"),
    list(itertools.product(ActivityEntityType, ActivityAction)),
    ids=lambda value: value.value,
)
def test_family_for_known_pair_never_falls_to_other(entity_type, action):
    family = family_for(entity_type, action)

    assert family == _expected_family(entity_type, action)
    assert family != "other"
    assert family in FAMILY_KEYS


def test_family_for_task_run_wins_over_the_entity_family():
    assert family_for(ActivityEntityType.card, ActivityAction.task_run) == "runs"
    assert family_for(ActivityEntityType.board, ActivityAction.task_run) == "runs"


def test_family_for_card_move_is_split_from_other_card_events():
    assert family_for(ActivityEntityType.card, ActivityAction.moved) == "moves"
    assert family_for(ActivityEntityType.card, ActivityAction.updated) == "cards"
    assert family_for(ActivityEntityType.card, ActivityAction.dependency_added) == "cards"


def test_family_for_move_of_a_non_card_stays_in_the_entity_family():
    assert family_for(ActivityEntityType.column, ActivityAction.moved) == "setup"


@pytest.mark.parametrize(
    "action",
    [
        ActivityAction.created,
        ActivityAction.updated,
        ActivityAction.deleted,
        ActivityAction.archived,
        ActivityAction.unarchived,
    ],
    ids=lambda action: action.value,
)
def test_family_for_agent_lifecycle_is_setup_not_runs(action):
    # Pause, resume, poll, restart, deactivate and hard delete are all
    # recorded against the agent entity with one of these actions.
    assert family_for(ActivityEntityType.agent, action) == "setup"


def test_family_for_runs_holds_task_runs_and_nothing_else():
    landing_in_runs = {
        (entity_type, action)
        for entity_type, action in itertools.product(ActivityEntityType, ActivityAction)
        if family_for(entity_type, action) == "runs"
    }

    assert landing_in_runs == {
        (entity_type, ActivityAction.task_run) for entity_type in ActivityEntityType
    }


def test_family_for_people_holds_membership_only():
    landing_in_people = {
        entity_type
        for entity_type, action in itertools.product(ActivityEntityType, ActivityAction)
        if family_for(entity_type, action) == "people"
    }

    assert landing_in_people == {ActivityEntityType.member}


@pytest.mark.parametrize(
    "entity_type",
    [ActivityEntityType.workspace, ActivityEntityType.channel, ActivityEntityType.agent],
    ids=lambda entity_type: entity_type.value,
)
def test_family_for_workspace_configuration_is_setup(entity_type):
    assert family_for(entity_type, ActivityAction.updated) == "setup"
    assert family_for(entity_type, ActivityAction.created) == "setup"


def test_family_for_unrecognised_value_is_other():
    # A raw value the Python enum does not know yet, e.g. a row written by a
    # newer deploy during a rolling update.
    assert family_for("future_entity", "future_action") == "other"


# --- resolve_timezone ---------------------------------------------------------


@pytest.mark.parametrize(
    "name",
    ["UTC", "America/Santiago", "America/New_York", "Asia/Kolkata", "Asia/Tokyo"],
)
def test_resolve_timezone_known_name_is_kept(name):
    assert resolve_timezone(name).key == name


@pytest.mark.parametrize(
    "name",
    [
        None,
        "",
        "   ",
        "Not/AZone",
        "Mars/Olympus_Mons",
        "../../etc/passwd",
        "/etc/localtime",
        "America/New_York\x00",
        "GMT+25",
        "A" * 65,
    ],
)
def test_resolve_timezone_unknown_or_malformed_falls_back_to_utc(name):
    assert resolve_timezone(name).key == "UTC"


# --- local_day_segments -------------------------------------------------------


def test_local_day_segments_utc_is_one_segment_on_utc_midnights():
    segments = local_day_segments(ZoneInfo("UTC"), date(2026, 11, 29), 30)

    assert len(segments) == 1
    segment = segments[0]
    assert segment.first_day == date(2026, 10, 31)
    assert segment.last_day == date(2026, 11, 29)
    assert segment.offset_minutes == 0
    assert _utc_naive(segment.start_utc) == datetime(2026, 10, 31, 0, 0)
    assert _utc_naive(segment.end_utc) == datetime(2026, 11, 30, 0, 0)


def test_local_day_segments_single_day_window():
    segments = local_day_segments(ZoneInfo("UTC"), date(2026, 11, 29), 1)

    assert len(segments) == 1
    assert segments[0].first_day == segments[0].last_day == date(2026, 11, 29)
    assert _utc_naive(segments[0].start_utc) == datetime(2026, 11, 29, 0, 0)
    assert _utc_naive(segments[0].end_utc) == datetime(2026, 11, 30, 0, 0)


def test_local_day_segments_half_hour_offset_zone():
    segments = local_day_segments(ZoneInfo("Asia/Kolkata"), date(2026, 11, 29), 7)

    assert len(segments) == 1
    segment = segments[0]
    assert segment.first_day == date(2026, 11, 23)
    assert segment.last_day == date(2026, 11, 29)
    assert segment.offset_minutes == 330
    # Local midnight in +05:30 is 18:30 UTC of the day before.
    assert _utc_naive(segment.start_utc) == datetime(2026, 11, 22, 18, 30)
    assert _utc_naive(segment.end_utc) == datetime(2026, 11, 29, 18, 30)


def test_local_day_segments_zone_behind_utc_without_a_change_in_the_window():
    segments = local_day_segments(ZoneInfo("America/Santiago"), date(2026, 11, 29), 7)

    assert len(segments) == 1
    assert segments[0].offset_minutes == -180
    assert _utc_naive(segments[0].start_utc) == datetime(2026, 11, 23, 3, 0)
    assert _utc_naive(segments[0].end_utc) == datetime(2026, 11, 30, 3, 0)


def test_local_day_segments_splits_where_clocks_fall_back():
    # New York leaves daylight time on 2026-11-01 at 02:00 local.
    segments = local_day_segments(ZoneInfo("America/New_York"), date(2026, 11, 3), 7)

    assert [
        (s.first_day, s.last_day, s.offset_minutes) for s in segments
    ] == [
        (date(2026, 10, 28), date(2026, 11, 1), -240),
        (date(2026, 11, 2), date(2026, 11, 3), -300),
    ]
    assert _utc_naive(segments[0].start_utc) == datetime(2026, 10, 28, 4, 0)
    # The change day is 25 hours long: it ends at the next midnight, now EST.
    assert _utc_naive(segments[0].end_utc) == datetime(2026, 11, 2, 5, 0)
    assert _utc_naive(segments[1].start_utc) == datetime(2026, 11, 2, 5, 0)
    assert _utc_naive(segments[1].end_utc) == datetime(2026, 11, 4, 5, 0)


def test_local_day_segments_splits_where_clocks_spring_forward():
    # New York enters daylight time on 2026-03-08 at 02:00 local.
    segments = local_day_segments(ZoneInfo("America/New_York"), date(2026, 3, 10), 5)

    assert [
        (s.first_day, s.last_day, s.offset_minutes) for s in segments
    ] == [
        (date(2026, 3, 6), date(2026, 3, 8), -300),
        (date(2026, 3, 9), date(2026, 3, 10), -240),
    ]
    assert _utc_naive(segments[0].start_utc) == datetime(2026, 3, 6, 5, 0)
    # The change day is 23 hours long.
    assert _utc_naive(segments[0].end_utc) == datetime(2026, 3, 9, 4, 0)
    assert _utc_naive(segments[1].start_utc) == datetime(2026, 3, 9, 4, 0)
    assert _utc_naive(segments[1].end_utc) == datetime(2026, 3, 11, 4, 0)


@pytest.mark.parametrize(
    ("zone_name", "today", "days", "expected_offsets"),
    [
        # Santiago changes AT local midnight: in September 00:00 on the 6th
        # does not exist, in April the last hour of the 4th happens twice.
        ("America/Santiago", date(2026, 9, 10), 10, [-240, -180]),
        ("America/Santiago", date(2026, 4, 9), 10, [-180, -240]),
        ("America/New_York", date(2026, 11, 29), 91, [-240, -300]),
        ("Asia/Kolkata", date(2026, 11, 29), 91, [330]),
        ("Australia/Lord_Howe", date(2026, 4, 9), 10, [660, 630]),
    ],
)
def test_local_day_segments_cover_the_window_without_gap_or_overlap(
    zone_name, today, days, expected_offsets
):
    zone = ZoneInfo(zone_name)

    segments = local_day_segments(zone, today, days)

    assert [s.offset_minutes for s in segments] == expected_offsets

    covered_days = []
    for segment in segments:
        day = segment.first_day
        while day <= segment.last_day:
            covered_days.append(day)
            assert segment.offset_minutes == _offset_minutes_at_local_midnight(day, zone)
            day += timedelta(days=1)
    assert covered_days == [
        today - timedelta(days=back) for back in range(days - 1, -1, -1)
    ]

    for segment in segments:
        assert _utc_naive(segment.start_utc) == _utc_of_local_midnight(
            segment.first_day, zone
        )
        assert _utc_naive(segment.end_utc) == _utc_of_local_midnight(
            segment.last_day + timedelta(days=1), zone
        )
    for earlier, later in itertools.pairwise(segments):
        assert _utc_naive(earlier.end_utc) == _utc_naive(later.start_utc)
        assert later.first_day == earlier.last_day + timedelta(days=1)


# --- actor_key_for ------------------------------------------------------------


def test_actor_key_for_human_is_the_user():
    user_id = uuid.uuid4()

    assert actor_key_for(user_id, None, "") == f"user:{user_id}"


def test_actor_key_for_agent_is_the_agent_not_the_key_owner():
    owner_id, agent_id = uuid.uuid4(), uuid.uuid4()

    assert actor_key_for(owner_id, agent_id, str(agent_id)) == f"agent:{agent_id}"


def test_actor_key_for_deleted_agent_falls_back_to_principal_key():
    owner_id, deleted_agent_id = uuid.uuid4(), uuid.uuid4()

    assert (
        actor_key_for(owner_id, None, str(deleted_agent_id))
        == f"agent:{deleted_agent_id}"
    )


def test_actor_key_for_legacy_row_with_agent_and_unknown_principal_is_the_agent():
    owner_id, agent_id = uuid.uuid4(), uuid.uuid4()

    assert actor_key_for(owner_id, agent_id, None) == f"agent:{agent_id}"


def test_actor_key_for_legacy_row_with_unknown_principal_is_the_user():
    user_id = uuid.uuid4()

    assert actor_key_for(user_id, None, None) == f"user:{user_id}"


# --- rank_actors --------------------------------------------------------------


def test_max_named_actors_is_twelve():
    assert MAX_NAMED_ACTORS == 12


def test_rank_actors_orders_by_total_descending():
    ranked = rank_actors({"user:a": 3, "agent:b": 40, "user:c": 7})

    assert list(ranked.named) == [("agent:b", 40), ("user:c", 7), ("user:a", 3)]
    assert folds_by_kind(ranked.folded, []) == []


def test_rank_actors_empty_input():
    ranked = rank_actors({})

    assert list(ranked.named) == []
    assert folds_by_kind(ranked.folded, []) == []


def test_rank_actors_exactly_at_the_cap_folds_nobody():
    totals = {f"user:{index:02d}": index + 1 for index in range(MAX_NAMED_ACTORS)}

    ranked = rank_actors(totals)

    assert len(ranked.named) == MAX_NAMED_ACTORS
    assert folds_by_kind(ranked.folded, []) == []


def test_rank_actors_folds_everyone_past_the_cap_into_others():
    totals = {f"user:{index:02d}": index + 1 for index in range(15)}

    ranked = rank_actors(totals)

    assert [key for key, _ in ranked.named] == [
        f"user:{index:02d}" for index in range(14, 2, -1)
    ]
    folds = folds_by_kind(ranked.folded, [])
    assert folds == [ActorFold(kind="user", total=1 + 2 + 3, member_count=3)]
    assert sum(total for _, total in ranked.named) + sum(
        fold.total for fold in folds
    ) == sum(totals.values())


def test_rank_actors_respects_an_explicit_limit():
    ranked = rank_actors({"user:a": 5, "user:b": 4, "user:c": 3, "user:d": 2}, limit=2)

    assert list(ranked.named) == [("user:a", 5), ("user:b", 4)]
    assert folds_by_kind(ranked.folded, []) == [
        ActorFold(kind="user", total=5, member_count=2)
    ]


def test_rank_actors_keeps_an_agent_and_its_key_owner_as_separate_entries():
    owner_id, agent_id = uuid.uuid4(), uuid.uuid4()
    totals = {
        actor_key_for(owner_id, None, ""): 4,
        actor_key_for(owner_id, agent_id, str(agent_id)): 9,
    }

    ranked = rank_actors(totals)

    assert list(ranked.named) == [(f"agent:{agent_id}", 9), (f"user:{owner_id}", 4)]


def test_rank_actors_breaks_ties_by_key_whatever_the_input_order():
    tied = {"user:c": 5, "agent:z": 5, "user:a": 5, "agent:b": 5}
    expected = [("agent:b", 5), ("agent:z", 5), ("user:a", 5), ("user:c", 5)]

    for permutation in itertools.permutations(tied.items()):
        assert list(rank_actors(dict(permutation)).named) == expected


def test_rank_actors_tie_at_the_cap_boundary_is_decided_by_key():
    ranked = rank_actors({"user:b": 2, "user:a": 2, "user:c": 9}, limit=2)

    assert list(ranked.named) == [("user:c", 9), ("user:a", 2)]
    assert folds_by_kind(ranked.folded, []) == [
        ActorFold(kind="user", total=2, member_count=1)
    ]
