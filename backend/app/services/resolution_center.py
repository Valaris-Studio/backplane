# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import UTC, datetime
from typing import get_args

from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ResourceNotFoundError, ServiceUnavailableError
from app.models.user import User
from app.repositories.personal_briefing import PersonalSources, keyset_page
from app.repositories.shared_questions import SharedQuestionRepository
from app.schemas.personal_briefing import (
    CompleteSection,
    ContinuedSection,
    PendingApproval,
    UnavailableSection,
)
from app.schemas.resolution_center import (
    CenterQuery,
    CenterWatchPage,
    QuestionCounts,
    QuestionPage,
    QuestionSection,
    ResolutionCenter,
    UnsupportedQuestions,
)
from app.services.briefing_cursor import ScopedCursor
from app.services.personal_briefing import (
    optional_personal_section,
    pending_approval_item,
    require_personal_connection,
)
from app.services.personal_watches import PersonalWatchService
from app.services.shared_questions import decision_for_viewer


class ResolutionCenterService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def _check_membership(self, sources: PersonalSources):
        membership = await self.db.scalar(sources.workspace_ids().limit(1))
        if sources.workspace is not None and membership is None:
            raise ResourceNotFoundError("Workspace not found")

    async def question_count(self, user: User, workspace: str | None = None):
        require_personal_connection()
        sources = PersonalSources(user.id, workspace)
        if workspace is not None:
            await self._check_membership(sources)
        return await SharedQuestionRepository(self.db).pending_count(sources)

    async def question_counts(self, user: User) -> QuestionCounts:
        require_personal_connection()
        sources = PersonalSources(user.id)
        checked_at = datetime.now(UTC)
        try:
            counts = await SharedQuestionRepository(self.db).pending_counts(sources)
        except OperationalError as exc:
            raise ServiceUnavailableError() from exc
        return QuestionCounts(
            status="complete",
            checked_at=checked_at,
            counts=counts,
            total=sum(counts.values()),
        )

    async def read(self, user: User, query: CenterQuery) -> ResolutionCenter:
        require_personal_connection()
        sources = PersonalSources(user.id, query.workspace)
        return await self.read_authorized(sources, query, question_sources=sources)

    async def read_authorized(
        self,
        sources: PersonalSources,
        query: CenterQuery,
        *,
        cursor_binding: tuple[str, ...] = (),
        question_sources: PersonalSources | None = None,
    ) -> ResolutionCenter:
        """The caller has already established it may read `sources`, which
        decide whose items these are and how far they reach.
        `cursor_binding` ties continuations to that caller.
        `question_sources` is how far its decision requests reach; None for a
        caller that was never allowed them."""
        await self._check_membership(sources)

        center = ResolutionCenter(checked_at=datetime.now(UTC))
        if question_sources is None:
            # A remote grant reads decision requests only once its person
            # allowed them: reading the center alone was consented to as
            # watches and approvals.
            center.questions = UnsupportedQuestions()
        else:
            for section in get_args(QuestionSection):
                if query.section in (None, section):
                    page = UnavailableSection()
                    async with optional_personal_section(self.db, section):
                        page = await self._questions(
                            question_sources, query, cursor_binding, section
                        )
                    setattr(center, section, page)
        if query.section in (None, "watches"):
            center.watches = UnavailableSection()
            async with optional_personal_section(self.db, "watches"):
                page = await PersonalWatchService(self.db).list_authorized(
                    sources,
                    status=query.status,
                    limit=query.limit,
                    cursor=query.cursor,
                    cursor_binding=cursor_binding,
                )
                center.watches = CenterWatchPage(
                    **page.model_dump(),
                    status="truncated" if page.next_cursor else "complete",
                )
        if query.section in (None, "approvals"):
            center.approvals = UnavailableSection()
            async with optional_personal_section(self.db, "approvals"):
                center.approvals = await self._approvals(sources, query, cursor_binding)
        return center

    async def _questions(self, sources, query, binding, section: QuestionSection):
        cursor = ScopedCursor(
            [f"center-{section}-v1", str(sources.user_id), query.workspace, *binding]
        )
        position = cursor.decode(query.cursor) if query.cursor else None
        total, rows = await SharedQuestionRepository(self.db).question_page(
            sources, section, position, query.limit
        )
        next_cursor = None
        if len(rows) > query.limit:
            last = rows[query.limit - 1]
            next_cursor = cursor.encode(last.position_at, last.id)
        return QuestionPage(
            status="truncated" if next_cursor else "complete",
            total=total,
            items=[
                decision_for_viewer(row, sources.user_id) for row in rows[: query.limit]
            ],
            next_cursor=next_cursor,
        )

    async def _approvals(
        self,
        sources: PersonalSources,
        query: CenterQuery,
        cursor_binding: tuple[str, ...],
    ):
        cursor = ScopedCursor(
            [
                "center-approvals-v1",
                str(sources.user_id),
                query.workspace,
                query.status,
                *cursor_binding,
            ]
        )
        position = cursor.decode(query.cursor) if query.cursor else None
        rows = (
            await self.db.execute(
                keyset_page(sources.approvals(), position, query.limit)
            )
        ).all()
        items = [pending_approval_item(row) for row in rows[: query.limit]]
        if len(rows) > query.limit:
            last = rows[query.limit - 1]
            return ContinuedSection[PendingApproval](
                items=items, next_cursor=cursor.encode(last.created_at, last.event_id)
            )
        return CompleteSection[PendingApproval](items=items)
