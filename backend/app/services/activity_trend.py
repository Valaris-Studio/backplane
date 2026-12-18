# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import itertools
import re
import uuid
from collections import Counter
from collections.abc import Awaitable, Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ResourceNotFoundError
from app.models.activity import ActivityAction, ActivityEntityType
from app.models.user import User
from app.models.workspace import Workspace
from app.repositories.activity import ActivityRepository
from app.repositories.agents.agent import AgentRepository
from app.repositories.kanban.board import BoardRepository
from app.repositories.user import UserRepository
from app.repositories.workspace import WorkspaceMemberRepository
from app.schemas.activity import (
    ActivityTrendActor,
    ActivityTrendFamily,
    ActivityTrendPrevious,
    ActivityTrendRead,
)
from app.services.personal_briefing import require_personal_connection
from app.utils import utcnow

# Stack and legend order; cell family indexes point into this tuple.
FAMILY_KEYS = ("cards", "moves", "notes", "runs", "setup", "people", "other")
MAX_NAMED_ACTORS = 12
# 91 days is what the client folds into thirteen equal weeks for its 90-day view.
TREND_DAY_CHOICES = (7, 30, 91)

OTHERS_ACTOR_KEY = "others"
# Actors past the cap fold into one entry per kind, in this order.
FOLDED_KINDS = ("user", "agent")
_FALLBACK_FAMILY = "other"

_FAMILY_BY_ENTITY_VALUE = {
    entity_type.value: family
    for entity_type, family in {
        ActivityEntityType.card: "cards",
        ActivityEntityType.note: "notes",
        ActivityEntityType.definition: "notes",
        ActivityEntityType.resource: "notes",
        ActivityEntityType.board: "setup",
        ActivityEntityType.column: "setup",
        ActivityEntityType.git_repo: "setup",
        ActivityEntityType.loop_template: "setup",
        ActivityEntityType.skill: "setup",
        # Settings, git account connections and Companion device settings.
        ActivityEntityType.workspace: "setup",
        ActivityEntityType.channel: "setup",
        # Agent lifecycle (pause, resume, poll, restart, delete); a task run
        # claims "runs" by its action whatever the entity.
        ActivityEntityType.agent: "setup",
        ActivityEntityType.member: "people",
    }.items()
}

UTC_ZONE = ZoneInfo("UTC")
_MAX_TIMEZONE_NAME_LENGTH = 64
# ZoneInfo joins the name onto its data directories, so the name is a path
# fragment chosen by the caller: nothing that could leave them (dots, leading
# slash, NUL) may reach the lookup.
_TIMEZONE_NAME = re.compile(r"[A-Za-z0-9_+\-]+(/[A-Za-z0-9_+\-]+){0,2}")


def _raw_value(enum_or_raw) -> str:
    return getattr(enum_or_raw, "value", enum_or_raw)


def family_for(
    entity_type: ActivityEntityType | str, action: ActivityAction | str
) -> str:
    entity_value, action_value = _raw_value(entity_type), _raw_value(action)
    if action_value == ActivityAction.task_run.value:
        return "runs"
    if (
        entity_value == ActivityEntityType.card.value
        and action_value == ActivityAction.moved.value
    ):
        return "moves"
    return _FAMILY_BY_ENTITY_VALUE.get(entity_value, _FALLBACK_FAMILY)


def resolve_timezone(name: str | None) -> ZoneInfo:
    if (
        not name
        or len(name) > _MAX_TIMEZONE_NAME_LENGTH
        or not _TIMEZONE_NAME.fullmatch(name)
    ):
        return UTC_ZONE
    try:
        return ZoneInfo(name)
    # ZoneInfoNotFoundError is a KeyError; a name that is a directory of the
    # zone database ("America") surfaces as an OSError instead.
    except (KeyError, ValueError, OSError):
        return UTC_ZONE


@dataclass(frozen=True)
class LocalDaySegment:
    """A run of local days sharing one UTC offset at local midnight."""

    first_day: date
    last_day: date
    offset_minutes: int
    # Naive UTC, like `activities.created_at`.
    start_utc: datetime
    end_utc: datetime


def _local_midnight(day: date, zone: ZoneInfo) -> datetime:
    return datetime.combine(day, time.min, tzinfo=zone)


def _naive_utc(moment: datetime) -> datetime:
    return moment.astimezone(UTC).replace(tzinfo=None)


def _utc_of_local_midnight(day: date, zone: ZoneInfo) -> datetime:
    return _naive_utc(_local_midnight(day, zone))


def _offset_minutes_at_local_midnight(day: date, zone: ZoneInfo) -> int:
    return int(_local_midnight(day, zone).utcoffset().total_seconds() // 60)


def local_day_segments(zone: ZoneInfo, today: date, days: int) -> list[LocalDaySegment]:
    """The `days` local days ending today, split wherever the zone's offset changes."""
    window_days = [today - timedelta(days=back) for back in range(days - 1, -1, -1)]
    segments = []
    for offset_minutes, same_offset_days in itertools.groupby(
        window_days, key=lambda day: _offset_minutes_at_local_midnight(day, zone)
    ):
        segment_days = list(same_offset_days)
        segments.append(
            LocalDaySegment(
                first_day=segment_days[0],
                last_day=segment_days[-1],
                offset_minutes=offset_minutes,
                start_utc=_utc_of_local_midnight(segment_days[0], zone),
                end_utc=_utc_of_local_midnight(segment_days[-1] + timedelta(days=1), zone),
            )
        )
    return segments


def actor_key_for(
    actor_id: uuid.UUID, agent_id: uuid.UUID | None, principal_key: str | None
) -> str:
    if agent_id is not None:
        return f"agent:{agent_id}"
    # The agent row is gone (agent_id was SET NULL) but the principal still names it.
    if principal_key:
        return f"agent:{principal_key}"
    return f"user:{actor_id}"


def actor_kind(actor_key: str) -> str:
    return actor_key.partition(":")[0]


@dataclass(frozen=True)
class RankedActors:
    named: tuple[tuple[str, int], ...]
    folded: tuple[tuple[str, int], ...]


def rank_actors(totals: Mapping[str, int], limit: int = MAX_NAMED_ACTORS) -> RankedActors:
    busiest_first = sorted(totals.items(), key=lambda entry: (-entry[1], entry[0]))
    return RankedActors(
        named=tuple(busiest_first[:limit]), folded=tuple(busiest_first[limit:])
    )


@dataclass(frozen=True)
class ActorFold:
    kind: str
    total: int
    member_count: int


def folds_by_kind(
    folded: Iterable[tuple[str, int]], previous_unnamed_keys: Iterable[str]
) -> list[ActorFold]:
    """One fold per kind that has an actor past the cap, or an unnamed actor
    the previous window still has to point at."""
    totals: Counter[str] = Counter()
    member_counts: Counter[str] = Counter()
    for actor_key, total in folded:
        totals[actor_kind(actor_key)] += total
        member_counts[actor_kind(actor_key)] += 1
    kinds_needed = set(member_counts) | {actor_kind(key) for key in previous_unnamed_keys}
    return [
        ActorFold(kind=kind, total=totals[kind], member_count=member_counts[kind])
        for kind in FOLDED_KINDS
        if kind in kinds_needed
    ]


def _uuid_or_none(raw: str) -> uuid.UUID | None:
    try:
        return uuid.UUID(raw)
    except ValueError:
        return None


class ActivityTrendService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.activity_repo = ActivityRepository(db)

    async def get_trend(
        self,
        workspace: Workspace,
        *,
        days: int,
        tz: str | None,
        board_id: uuid.UUID | None = None,
    ) -> ActivityTrendRead:
        if board_id is not None:
            await self._require_board_in_workspace(board_id, workspace.id)

        return await self._build_trend(
            days=days,
            tz=tz,
            scope_created_at=workspace.created_at,
            counts_in=lambda segment: self.activity_repo.trend_counts(
                workspace.id,
                segment.start_utc,
                segment.end_utc,
                segment.offset_minutes,
                board_id,
            ),
            totals_between=lambda start_utc, end_utc: self.activity_repo.trend_totals(
                workspace.id, start_utc, end_utc, board_id
            ),
        )

    async def get_member_trend(
        self, user: User, *, days: int, tz: str | None
    ) -> ActivityTrendRead:
        """Every workspace the user belongs to, as one trend."""
        # It adds up the person's whole reach: a runner key or a delegated
        # grant stands for less than that.
        require_personal_connection()
        return await self._build_trend(
            days=days,
            tz=tz,
            scope_created_at=await WorkspaceMemberRepository(
                self.db
            ).earliest_created_at_for_member(user.id),
            counts_in=lambda segment: self.activity_repo.member_trend_counts(
                user.id, segment.start_utc, segment.end_utc, segment.offset_minutes
            ),
            totals_between=lambda start_utc, end_utc: self.activity_repo.member_trend_totals(
                user.id, start_utc, end_utc
            ),
        )

    async def _build_trend(
        self,
        *,
        days: int,
        tz: str | None,
        # Naive UTC; None when the scope holds no workspace yet.
        scope_created_at: datetime | None,
        counts_in: Callable[[LocalDaySegment], Awaitable[list[tuple]]],
        totals_between: Callable[[datetime, datetime], Awaitable[list[tuple]]],
    ) -> ActivityTrendRead:
        zone = resolve_timezone(tz)
        now_local = utcnow().replace(tzinfo=UTC).astimezone(zone)
        today = now_local.date()
        segments = local_day_segments(zone, today, days)
        first_day = segments[0].first_day
        previous_first_day = first_day - timedelta(days=days)
        # Today is only partly over, so the previous window stops at this wall-clock
        # time N days back, not at midnight (aware minus timedelta keeps wall time).
        previous_end_utc = _naive_utc(now_local - timedelta(days=days))

        counts_by_day_family_actor: Counter[tuple[int, int, str]] = Counter()
        for segment in segments:
            rows = await counts_in(segment)
            for iso_day, entity_type, action, actor_id, agent_id, principal_key, count in rows:
                # The segment's offset is wrong for the hours after a clock
                # change on its last day; those rows were selected by this
                # segment's UTC range, so they belong inside it.
                local_day = min(
                    max(date.fromisoformat(iso_day), segment.first_day), segment.last_day
                )
                counts_by_day_family_actor[
                    (
                        (local_day - first_day).days,
                        FAMILY_KEYS.index(family_for(entity_type, action)),
                        actor_key_for(actor_id, agent_id, principal_key),
                    )
                ] += count

        previous_by_family_actor: Counter[tuple[int, str]] = Counter()
        for entity_type, action, actor_id, agent_id, principal_key, count in (
            await totals_between(
                _utc_of_local_midnight(previous_first_day, zone), previous_end_utc
            )
        ):
            previous_by_family_actor[
                (
                    FAMILY_KEYS.index(family_for(entity_type, action)),
                    actor_key_for(actor_id, agent_id, principal_key),
                )
            ] += count

        totals_by_actor: Counter[str] = Counter()
        for (_, _, actor_key), count in counts_by_day_family_actor.items():
            totals_by_actor[actor_key] += count
        ranked = rank_actors(totals_by_actor)
        index_by_named_actor = {key: index for index, (key, _) in enumerate(ranked.named)}
        folds = folds_by_kind(
            ranked.folded,
            (key for _, key in previous_by_family_actor if key not in index_by_named_actor),
        )
        index_by_fold_kind = {
            fold.kind: len(ranked.named) + position for position, fold in enumerate(folds)
        }

        def actor_index(actor_key: str) -> int:
            if actor_key in index_by_named_actor:
                return index_by_named_actor[actor_key]
            return index_by_fold_kind[actor_kind(actor_key)]

        cells: Counter[tuple[int, int, int]] = Counter()
        for (day_index, family_index, actor_key), count in counts_by_day_family_actor.items():
            cells[(day_index, family_index, actor_index(actor_key))] += count

        previous_cells: Counter[tuple[int, int]] = Counter()
        for (family_index, actor_key), count in previous_by_family_actor.items():
            previous_cells[(family_index, actor_index(actor_key))] += count

        actors = await self._named_actors(ranked.named)
        actors.extend(
            ActivityTrendActor(
                key=f"{OTHERS_ACTOR_KEY}:{fold.kind}",
                kind="others",
                name=None,
                total=fold.total,
                member_count=fold.member_count,
                folded_kind=fold.kind,
            )
            for fold in folds
        )

        return ActivityTrendRead(
            timezone=zone.key,
            days=[first_day + timedelta(days=index) for index in range(days)],
            workspace_created_on=(
                scope_created_at.replace(tzinfo=UTC).astimezone(zone).date()
                if scope_created_at is not None
                else today
            ),
            families=[ActivityTrendFamily(key=key) for key in FAMILY_KEYS],
            actors=actors,
            cells=[(*cell, count) for cell, count in sorted(cells.items())],
            previous=ActivityTrendPrevious(
                start=previous_first_day,
                end=today - timedelta(days=days),
                cells=[(*cell, count) for cell, count in sorted(previous_cells.items())],
            ),
            total=sum(cells.values()),
        )

    async def _require_board_in_workspace(
        self, board_id: uuid.UUID, workspace_id: uuid.UUID
    ) -> None:
        board = await BoardRepository(self.db).get_by_id(board_id)
        # Another workspace's board answers exactly like a missing one.
        if board is None or board.workspace_id != workspace_id:
            raise ResourceNotFoundError("Board not found")

    async def _named_actors(
        self, ranked_named: tuple[tuple[str, int], ...]
    ) -> list[ActivityTrendActor]:
        identities = [
            (key, *key.split(":", 1), total) for key, total in ranked_named
        ]
        user_ids = {
            user_id
            for _, kind, raw_id, _ in identities
            if kind == "user" and (user_id := _uuid_or_none(raw_id))
        }
        agent_ids = {
            agent_id
            for _, kind, raw_id, _ in identities
            if kind == "agent" and (agent_id := _uuid_or_none(raw_id))
        }
        names_and_emails = await UserRepository(self.db).names_and_emails_by_ids(user_ids)
        agent_names = await AgentRepository(self.db).names_by_ids(agent_ids)

        actors = []
        for key, kind, raw_id, total in identities:
            actor_uuid = _uuid_or_none(raw_id)
            if kind == "agent":
                name = agent_names.get(actor_uuid)
            else:
                user_name, email = names_and_emails.get(actor_uuid, ("", ""))
                name = user_name or email.partition("@")[0] or None
            actors.append(ActivityTrendActor(key=key, kind=kind, name=name, total=total))
        return actors
