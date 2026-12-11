# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import logging
from contextlib import asynccontextmanager
from datetime import UTC, datetime
from itertools import groupby
from urllib.parse import quote

from sqlalchemy.exc import DBAPIError, OperationalError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import current_agent_id, current_authentication_method
from app.core.time import as_utc
from app.exceptions import ForbiddenError, ResourceNotFoundError
from app.models.user import User
from app.repositories.briefing_changes import group_activity, visible_activity
from app.repositories.personal_briefing import BriefingSources, keyset_page
from app.schemas.personal_briefing import (
    BRIEFING_EXCERPT_LENGTH,
    BriefingQuery,
    BriefingSourceRef,
    CompleteSection,
    ContinuedSection,
    DeliveredMention,
    PendingApproval,
    PersonalBriefing,
    RecordedChange,
    UnavailableSection,
    WorkspaceChanges,
)
from app.services.briefing_cursor import BriefingCursor
from app.services.notes.content_text import build_preview

logger = logging.getLogger(__name__)


@asynccontextmanager
async def optional_personal_section(db: AsyncSession, section: str):
    try:
        async with db.begin_nested():
            yield
    except DBAPIError as exc:
        # Permission and programming errors propagate; only transient source
        # failures can become an unavailable section.
        state = getattr(exc.orig, "sqlstate", None)
        transient = state in {"57014", "55P03"} or (
            state is None and isinstance(exc, OperationalError)
        )
        if exc.connection_invalidated or not transient:
            raise
        logger.warning("Could not read personal section %s", section)


def require_personal_connection() -> None:
    # Only authentication methods with the full personal read contract.
    # A newly introduced scoped credential must opt in independently.
    if (
        current_agent_id.get() is not None
        or current_authentication_method.get()
        not in {
            "api_key",
            "session",
            "iap",
            "trusted_proxy",
            "dev",
        }
    ):
        raise ForbiddenError("Personal briefing requires a personal connection")


class PersonalBriefingService:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def authorize(self, user: User, query: BriefingQuery) -> BriefingSources:
        require_personal_connection()
        sources = BriefingSources(user.id, query)
        # Establish that membership is readable before isolating optional source failures.
        membership = await self.db.scalar(sources.workspace_ids().limit(1))
        if query.workspace is not None and membership is None:
            raise ResourceNotFoundError("Workspace not found")
        return sources

    async def read(self, user: User, query: BriefingQuery) -> PersonalBriefing:
        return await self.read_authorized(await self.authorize(user, query))

    async def read_authorized(self, sources: BriefingSources) -> PersonalBriefing:
        query = sources.window
        result = PersonalBriefing(
            start=query.start, end=query.end, checked_at=datetime.now(UTC)
        )
        if query.section in (None, "mentions"):
            result.mentions = await self._page(
                sources, "mentions", sources.mentions(), _mention
            )
        if query.section in (None, "approvals"):
            result.approvals = await self._page(
                sources, "approvals", sources.approvals(), pending_approval_item
            )
        if query.section in (None, "changes"):
            events = visible_activity(sources)
            result.changes = await self._page(
                sources, "changes", events, _change, grouped=query.workspace is None
            )
        return result

    async def _page(self, sources, section, statement, make_item, *, grouped=False):
        query = sources.window
        cursor = BriefingCursor(sources.user_id, query, section)
        position = cursor.decode(query.cursor) if query.cursor else None
        if grouped:
            page = group_activity(statement, position, query.limit)
        else:
            page = keyset_page(statement, position, query.limit)
        data = None
        async with optional_personal_section(self.db, section):
            data = (await self.db.execute(page)).all()
        if data is None:
            return UnavailableSection()
        if grouped:
            groups = [
                list(group)
                for _, group in groupby(data, key=lambda row: row.workspace_id)
            ]
            items = [_workspace_changes(group) for group in groups[: query.limit]]
            boundaries = [
                (group[0].group_at, group[0].workspace_id) for group in groups
            ]
        else:
            items = [make_item(row) for row in data[: query.limit]]
            boundaries = [(row.created_at, row.event_id) for row in data]
        if len(boundaries) > query.limit:
            return ContinuedSection(
                items=items, next_cursor=cursor.encode(*boundaries[query.limit - 1])
            )
        return CompleteSection(items=items)


def _mention(row):
    base = f"/api/workspaces/{quote(row.slug, safe='')}"
    if row.board_id:
        base += f"/boards/{row.board_id}"
    return DeliveredMention(
        notification_id=row.event_id,
        occurred_at=as_utc(row.created_at),
        workspace=row.slug,
        source=BriefingSourceRef.model_validate(row),
        current_title=row.current_title,
        current_excerpt=build_preview(
            row.preview_input, row.plain_preview, limit=BRIEFING_EXCERPT_LENGTH
        )
        or None,
        destination=f"{base}/{row.entity_type}s/{row.entity_id}",
    )


def pending_approval_item(row):
    return PendingApproval(
        approval_id=row.event_id,
        created_at=as_utc(row.created_at),
        workspace=row.slug,
        source=BriefingSourceRef(
            workspace_id=row.workspace_id,
            board_id=row.board_id,
            entity_type="approval",
            entity_id=row.event_id,
        ),
        destination=f"/api/workspaces/{quote(row.slug, safe='')}/approvals/{row.event_id}",
        status=row.status,
        category=row.category,
        description=row.description,
    )


def _change(row):
    base = f"/api/workspaces/{quote(row.slug, safe='')}"
    if row.board_id:
        base += f"/boards/{row.board_id}"
    if row.entity_type.value in ("card", "note"):
        destination = f"{base}/{row.entity_type.value}s/{row.entity_id}"
    else:
        destination = f"{base}/history?entity_type={row.entity_type.value}&summary=true"
    return RecordedChange(
        activity_id=row.event_id,
        workspace=row.slug,
        occurred_at=as_utc(row.created_at),
        source=BriefingSourceRef.model_validate(row),
        action=row.action.value,
        summary=row.summary,
        destination=destination,
    )


def _workspace_changes(group):
    first = group[0]
    return WorkspaceChanges(
        workspace=first.slug,
        workspace_id=first.workspace_id,
        count=first.event_count,
        latest_at=as_utc(first.group_at),
        examples=[_change(row) for row in group],
    )
