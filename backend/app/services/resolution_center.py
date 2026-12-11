# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import UTC, datetime

from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ResourceNotFoundError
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
    QuestionPage,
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


class ResolutionCenterService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def question_count(self, user):
        require_personal_connection()
        return await SharedQuestionRepository(self.db).pending_count(
            PersonalSources(user.id)
        )

    async def read(self, user: User, query: CenterQuery) -> ResolutionCenter:
        require_personal_connection()
        return await self.read_authorized(
            PersonalSources(user.id, query.workspace), query, include_questions=True
        )

    async def read_authorized(
        self,
        sources: PersonalSources,
        query: CenterQuery,
        *,
        cursor_binding: tuple[str, ...] = (),
        include_questions: bool = False,
    ) -> ResolutionCenter:
        """The caller has already established it may read `sources`, which
        decide whose items these are and how far they reach.
        `cursor_binding` ties continuations to that caller."""
        membership = await self.db.scalar(sources.workspace_ids().limit(1))
        if query.workspace is not None and membership is None:
            raise ResourceNotFoundError("Workspace not found")

        center = ResolutionCenter(checked_at=datetime.now(UTC))
        if not include_questions:
            # Hosted grants were issued for watches and approvals only.
            center.questions = UnsupportedQuestions()
        elif query.section in (None, "questions"):
            center.questions = UnavailableSection()
            async with optional_personal_section(self.db, "questions"):
                center.questions = await self._questions(sources, query, cursor_binding)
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

    async def _questions(self, sources, query, binding):
        cursor = ScopedCursor(
            ["center-questions-v1", str(sources.user_id), query.workspace, *binding]
        )
        position = cursor.decode(query.cursor) if query.cursor else None
        total, rows = await SharedQuestionRepository(self.db).pending_page(
            sources, position, query.limit
        )
        next_cursor = None
        if len(rows) > query.limit:
            last = rows[query.limit - 1]
            next_cursor = cursor.encode(last.sent_at, last.id)
        return QuestionPage(
            status="truncated" if next_cursor else "complete",
            total=total,
            items=rows[: query.limit],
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
