# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import date, datetime, time, timedelta

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.activity import Activity, ActivityAction, ActivityEntityType
from app.models.workspace import WorkspaceMember


_TREND_GROUPING = (
    Activity.entity_type,
    Activity.action,
    Activity.actor_id,
    Activity.agent_id,
    Activity.principal_key,
)


def _in_a_workspace_of(user_id: uuid.UUID):
    # Membership is read in the same statement as the activity rows, so a
    # membership that ends never leaves a stale list behind.
    return Activity.workspace_id.in_(
        select(WorkspaceMember.workspace_id).where(WorkspaceMember.user_id == user_id)
    )


class ActivityRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def record(self, **kwargs) -> Activity:
        # Microsecond app-clock timestamp: the DB clock ties within a request
        # (Postgres now() is transaction-frozen; SQLite CURRENT_TIMESTAMP has 1s
        # resolution), which makes created_at-ordered reads of same-request
        # activities nondeterministic.
        kwargs.setdefault("created_at", datetime.utcnow())
        activity = Activity(**kwargs)
        self.db.add(activity)
        await self.db.flush()
        return activity

    async def list_by_workspace(
        self,
        workspace_id: uuid.UUID,
        limit: int = 50,
        before: datetime | None = None,
        entity_type: ActivityEntityType | None = None,
        action: ActivityAction | None = None,
        actor_id: uuid.UUID | None = None,
        search: str | None = None,
        agent_id: uuid.UUID | None = None,
    ) -> list[Activity]:
        stmt = (
            select(Activity)
            .options(selectinload(Activity.actor))
            .where(Activity.workspace_id == workspace_id)
            .order_by(Activity.created_at.desc())
            .limit(limit)
        )
        if before:
            stmt = stmt.where(Activity.created_at < before)
        if entity_type:
            stmt = stmt.where(Activity.entity_type == entity_type)
        if action:
            stmt = stmt.where(Activity.action == action)
        if actor_id:
            stmt = stmt.where(Activity.actor_id == actor_id)
        if agent_id:
            stmt = stmt.where(Activity.agent_id == agent_id)
        if search:
            stmt = stmt.where(Activity.summary.ilike(f"%{search}%"))
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def daily_counts_by_workspace(
        self, workspace_id: uuid.UUID, today: date, days: int
    ) -> list[tuple[date, int]]:
        """Activity volume per calendar day for the sparkline, oldest day first.

        Returns exactly `days` entries including today, zero-filled — the caller
        renders a fixed-width chart, so a day with no activity must be a zero
        point rather than a missing one.

        `func.date()` is used rather than `date_trunc` because it is the one
        spelling both Postgres and the SQLite test DB accept; the two disagree
        on the return type (SQLite yields a string), so rows are keyed back onto
        the pre-built day list by ISO string rather than by parsed value.
        """
        oldest_day = today - timedelta(days=days - 1)
        window_start = datetime.combine(oldest_day, time.min)

        result = await self.db.execute(
            select(func.date(Activity.created_at), func.count(Activity.id))
            .where(Activity.workspace_id == workspace_id)
            .where(Activity.created_at >= window_start)
            .group_by(func.date(Activity.created_at))
        )
        counts_by_iso_day = {str(row[0]): row[1] for row in result.all()}

        return [
            (day, counts_by_iso_day.get(day.isoformat(), 0))
            for day in (oldest_day + timedelta(days=offset) for offset in range(days))
        ]

    async def trend_counts(
        self,
        workspace_id: uuid.UUID,
        window_start_utc: datetime,
        window_end_utc: datetime,
        day_offset_minutes: int,
        board_id: uuid.UUID | None = None,
    ) -> list[
        tuple[str, ActivityEntityType, ActivityAction, uuid.UUID, uuid.UUID | None, str | None, int]
    ]:
        scope = [Activity.workspace_id == workspace_id]
        if board_id is not None:
            scope.append(Activity.board_id == board_id)
        return await self._trend_counts(
            scope, window_start_utc, window_end_utc, day_offset_minutes
        )

    async def member_trend_counts(
        self,
        user_id: uuid.UUID,
        window_start_utc: datetime,
        window_end_utc: datetime,
        day_offset_minutes: int,
    ) -> list[
        tuple[str, ActivityEntityType, ActivityAction, uuid.UUID, uuid.UUID | None, str | None, int]
    ]:
        return await self._trend_counts(
            [_in_a_workspace_of(user_id)],
            window_start_utc,
            window_end_utc,
            day_offset_minutes,
        )

    async def trend_totals(
        self,
        workspace_id: uuid.UUID,
        start_utc: datetime,
        end_utc: datetime,
        board_id: uuid.UUID | None = None,
    ) -> list[
        tuple[ActivityEntityType, ActivityAction, uuid.UUID, uuid.UUID | None, str | None, int]
    ]:
        scope = [Activity.workspace_id == workspace_id]
        if board_id is not None:
            scope.append(Activity.board_id == board_id)
        return await self._trend_totals(scope, start_utc, end_utc)

    async def member_trend_totals(
        self, user_id: uuid.UUID, start_utc: datetime, end_utc: datetime
    ) -> list[
        tuple[ActivityEntityType, ActivityAction, uuid.UUID, uuid.UUID | None, str | None, int]
    ]:
        return await self._trend_totals([_in_a_workspace_of(user_id)], start_utc, end_utc)

    async def _trend_counts(
        self, scope, window_start_utc: datetime, window_end_utc: datetime, day_offset_minutes: int
    ):
        local_day = self._local_day(Activity.created_at, day_offset_minutes).label("local_day")
        stmt = (
            select(local_day, *_TREND_GROUPING, func.count(Activity.id))
            .where(*scope)
            .where(Activity.created_at >= window_start_utc)
            .where(Activity.created_at < window_end_utc)
            # By label name: repeating the expression would bind the offset a
            # second time, and Postgres does not see two parameters as one
            # grouped expression.
            .group_by("local_day", *_TREND_GROUPING)
        )
        result = await self.db.execute(stmt)
        # Postgres yields a date, SQLite a string.
        return [(str(row[0]), *row[1:]) for row in result.all()]

    async def _trend_totals(self, scope, start_utc: datetime, end_utc: datetime):
        stmt = (
            select(*_TREND_GROUPING, func.count(Activity.id))
            .where(*scope)
            .where(Activity.created_at >= start_utc)
            .where(Activity.created_at < end_utc)
            .group_by(*_TREND_GROUPING)
        )
        result = await self.db.execute(stmt)
        return [tuple(row) for row in result.all()]

    def _local_day(self, utc_column, offset_minutes: int):
        # No shared spelling: Postgres adds an interval, SQLite takes a modifier string.
        if self.db.get_bind().dialect.name == "postgresql":
            return func.date(utc_column + func.make_interval(0, 0, 0, 0, 0, offset_minutes))
        return func.date(utc_column, f"{offset_minutes:+d} minutes")

    async def list_board_timeline(
        self, board_id: uuid.UUID, limit: int = 5000
    ) -> list[Activity]:
        """Full board activity log in insertion order for the timeline simulator.

        Ordered by the monotonic `seq` key, NOT created_at: created_at has 1s
        resolution and `id` is a random uuid4, so a same-second burst would sort
        randomly and corrupt the FE forward fold. `seq` is strictly increasing in
        insertion order. Fetches `limit + 1` so the service can detect truncation.
        """
        stmt = (
            select(Activity)
            .options(selectinload(Activity.actor))
            .where(Activity.board_id == board_id)
            .order_by(Activity.seq.asc())
            .limit(limit + 1)
        )
        result = await self.db.execute(stmt)
        return list(result.scalars().all())

    async def list_by_board(
        self,
        board_id: uuid.UUID,
        limit: int = 50,
        before: datetime | None = None,
        entity_type: ActivityEntityType | None = None,
        action: ActivityAction | None = None,
        actor_id: uuid.UUID | None = None,
        search: str | None = None,
        agent_id: uuid.UUID | None = None,
    ) -> list[Activity]:
        stmt = (
            select(Activity)
            .options(selectinload(Activity.actor))
            .where(Activity.board_id == board_id)
            .order_by(Activity.created_at.desc())
            .limit(limit)
        )
        if before:
            stmt = stmt.where(Activity.created_at < before)
        if entity_type:
            stmt = stmt.where(Activity.entity_type == entity_type)
        if action:
            stmt = stmt.where(Activity.action == action)
        if actor_id:
            stmt = stmt.where(Activity.actor_id == actor_id)
        if agent_id:
            stmt = stmt.where(Activity.agent_id == agent_id)
        if search:
            stmt = stmt.where(Activity.summary.ilike(f"%{search}%"))
        result = await self.db.execute(stmt)
        return list(result.scalars().all())
