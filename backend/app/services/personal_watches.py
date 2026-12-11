# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import hashlib
import json
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import as_utc
from app.exceptions import ConflictError, ResourceNotFoundError, ValidationError
from app.models.user import User
from app.repositories.personal_briefing import PersonalSources
from app.repositories.personal_watches import PersonalWatchRepository
from app.schemas.personal_briefing import BriefingSourceRef
from app.schemas.personal_watches import (
    WatchCreate,
    WatchPage,
    WatchRead,
    WatchSource,
    WatchStatus,
    WatchUpdate,
)
from app.services.briefing_cursor import ScopedCursor
from app.services.notes.content_text import extract_plain_text
from app.services.personal_briefing import require_personal_connection


def _digest(data) -> str:
    return hashlib.sha256(
        json.dumps(data, separators=(",", ":"), sort_keys=True).encode()
    ).hexdigest()


def _revision(row):
    content_digest = (
        row.content_digest or hashlib.sha256(row.content.encode()).hexdigest()
    )
    return _digest(
        [str(row.entity_id), row.history_revision, row.current_title, content_digest]
    )


def _watch(row):
    return WatchRead(
        id=row.watch_id,
        notification_id=row.event_id,
        workspace=row.workspace,
        source=BriefingSourceRef.model_validate(row),
        current_title=row.current_title,
        source_revision=row.source_revision,
        selection=row.selection,
        occurrence=row.occurrence,
        needs_review=row.source_revision != _revision(row),
        label=row.label,
        annotation=row.annotation,
        status=row.status,
        created_at=as_utc(row.watch_created_at),
        updated_at=as_utc(row.updated_at),
    )


class PersonalWatchService:
    def __init__(self, db: AsyncSession):
        self.db = db
        self.repo = PersonalWatchRepository(db)

    async def _sources(self, user, workspace=None):
        require_personal_connection()
        sources = PersonalSources(user.id, workspace)
        if (
            workspace is not None
            and await self.db.scalar(sources.workspace_ids().limit(1)) is None
        ):
            raise ResourceNotFoundError("Workspace not found")
        return sources

    async def _source_row(self, sources, notification_id, *, lock=False):
        row = await self.repo.source(sources, notification_id)
        if row is not None and lock:
            if await self.repo.lock_source(sources, row):
                row = await self.repo.source(sources, notification_id)
            else:
                row = None
        if row is None:
            raise ResourceNotFoundError("Mention not found")
        return row

    async def source(self, user: User, notification_id: UUID) -> WatchSource:
        row = await self._source_row(await self._sources(user), notification_id)
        return WatchSource(
            notification_id=row.event_id,
            workspace=row.workspace,
            current_title=row.current_title,
            source=BriefingSourceRef.model_validate(row),
            source_revision=_revision(row),
            text=extract_plain_text(row.content),
        )

    async def _replay(self, user, receipt, fingerprint):
        if receipt is None or receipt.watch_id is None:
            raise ConflictError("This tracking request has already been consumed")
        watch = await self.get(user, receipt.watch_id)
        if receipt.fingerprint != fingerprint:
            raise ConflictError(
                "The request ID was used for a different selection or payload"
            )
        return watch

    async def create(self, user: User, data: WatchCreate) -> WatchRead:
        sources = await self._sources(user)
        row = await self._source_row(sources, data.notification_id, lock=True)
        request_id = data.client_request_id
        fingerprint = _digest(
            data.model_dump(mode="json", exclude={"client_request_id"})
        )
        if request_id is not None:
            receipt = await self.repo.receipt(user.id, request_id)
            if receipt is not None:
                return await self._replay(user, receipt, fingerprint)

        if _revision(row) != data.source_revision:
            raise ConflictError("The mention changed. Select the ask again.")
        matches = extract_plain_text(row.content).count(data.selection)
        if matches == 0 or (matches != 1 and data.occurrence is None):
            raise ConflictError(
                "Select an exact occurrence of the ask in the current mention."
            )
        occurrence = data.occurrence or 0
        if occurrence >= matches:
            raise ConflictError(
                "The selected occurrence is missing from the current mention."
            )

        if request_id is not None and not await self.repo.reserve(
            user.id, request_id, fingerprint
        ):
            return await self._replay(
                user, await self.repo.receipt(user.id, request_id), fingerprint
            )
        watch_id = await self.repo.create(
            dict(
                owner_id=user.id,
                notification_id=row.event_id,
                note_id=row.entity_id if row.entity_type == "note" else None,
                card_id=row.entity_id if row.entity_type == "card" else None,
                source_revision=data.source_revision,
                selection_key=_digest(
                    [
                        row.entity_type,
                        str(row.entity_id),
                        data.source_revision,
                        data.selection,
                        occurrence,
                    ]
                ),
                selection=data.selection,
                occurrence=occurrence,
                label=data.label,
                annotation=data.annotation,
            )
        )
        watch = await self.get(user, watch_id)
        if request_id is not None:
            await self.repo.finish_receipt(user.id, request_id, watch_id)
        return watch

    async def list(
        self,
        user: User,
        *,
        workspace: str | None = None,
        status: WatchStatus = "active",
        limit: int = 20,
        cursor: str | None = None,
    ) -> WatchPage:
        sources = await self._sources(user, workspace)
        return await self.list_authorized(
            sources, status=status, limit=limit, cursor=cursor
        )

    async def list_authorized(
        self,
        sources: PersonalSources,
        *,
        status: WatchStatus,
        limit: int,
        cursor: str | None,
        cursor_binding: tuple[str, ...] = (),
    ) -> WatchPage:
        """The caller has already established it may read `sources`.
        `cursor_binding` ties continuations to that caller."""
        if not 1 <= limit <= 100 or status not in {"active", "closed"}:
            raise ValidationError("Invalid watch page")
        paging = ScopedCursor(
            [
                "private-watches-v1",
                str(sources.user_id),
                sources.workspace,
                status,
                *cursor_binding,
            ]
        )
        rows = await self.repo.page(
            sources,
            status,
            paging.decode(cursor) if cursor is not None else None,
            limit,
        )
        total = rows[0].total
        items = [_watch(row) for row in rows[:limit] if row.watch_id is not None]
        next_cursor = (
            paging.encode(rows[limit - 1].order_at, rows[limit - 1].watch_id)
            if len(rows) > limit
            else None
        )
        return WatchPage(items=items, total=total, next_cursor=next_cursor)

    async def get(self, user: User, watch_id: UUID) -> WatchRead:
        row = await self.repo.get(await self._sources(user), watch_id)
        if row is None:
            raise ResourceNotFoundError("Watch not found")
        return _watch(row)

    async def update(self, user: User, watch_id: UUID, data: WatchUpdate) -> WatchRead:
        sources = await self._sources(user)
        values = data.model_dump(exclude_unset=True)
        expected = {
            field: values.pop("expected_" + field)
            for field in ("label", "annotation")
            if "expected_" + field in values
        }
        updated_id = await self.repo.update(sources, watch_id, values, expected)
        current = await self.get(user, watch_id)
        if (
            updated_id is None
            and expected
            and any(getattr(current, key) != value for key, value in values.items())
        ):
            raise ConflictError(
                "This watch changed. Review the current values before saving."
            )
        return current

    async def delete(self, user: User, watch_id: UUID) -> None:
        await self.repo.delete(await self._sources(user), watch_id)
