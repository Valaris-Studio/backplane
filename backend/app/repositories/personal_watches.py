# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from uuid import UUID

from sqlalchemy import and_, delete, func, null, or_, select, true, tuple_, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board
from app.models.kanban.card import Card
from app.models.notes.note import Note
from app.models.notifications.notification import Notification
from app.models.personal_watch import (
    PersonalWatch as Watch,
    PersonalWatchCreateReceipt as Receipt,
)
from app.models.workspace import Workspace, WorkspaceMember
from app.repositories.dialect_insert import conflict_aware_insert
from app.repositories.personal_briefing import PersonalSources


def _source_details(refs, *, digest_only=False):
    content = func.coalesce(Note.content, Card.description)
    # The production list needs only the revision. Avoid transporting the full
    # source per selection (one long note may contain many tracked asks).
    digest = (
        func.encode(func.sha256(func.convert_to(content, "UTF8")), "hex")
        if digest_only
        else null()
    )
    return (
        select(
            refs,
            Workspace.slug.label("workspace"),
            func.coalesce(Note.title, Card.title).label("current_title"),
            (null() if digest_only else content).label("content"),
            digest.label("content_digest"),
            Note.history_revision,
            Note.card_id.label("parent_card_id"),
        )
        .select_from(refs)
        .join(Workspace, Workspace.id == refs.c.workspace_id)
        .outerjoin(
            Note, and_(refs.c.entity_type == "note", Note.id == refs.c.entity_id)
        )
        .outerjoin(
            Card, and_(refs.c.entity_type == "card", Card.id == refs.c.entity_id)
        )
    )


def _watch_refs(sources):
    refs = sources.mention_references().subquery()
    return (
        select(Watch.id.label("watch_id"), refs)
        .join(refs, refs.c.event_id == Watch.notification_id)
        .where(
            Watch.owner_id == sources.user_id,
            or_(
                and_(refs.c.entity_type == "note", refs.c.entity_id == Watch.note_id),
                and_(refs.c.entity_type == "card", refs.c.entity_id == Watch.card_id),
            ),
        )
    )


class PersonalWatchRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def source(self, sources: PersonalSources, notification_id: UUID):
        refs = (
            sources.mention_references()
            .where(Notification.id == notification_id)
            .subquery()
        )
        return (await self.db.execute(_source_details(refs))).one_or_none()

    async def lock_source(self, sources, source):
        # Keep authorization and selection stable through creation in PostgreSQL.
        # Other clients can concurrently select the same ask (shared locks).
        queries = [
            select(WorkspaceMember.user_id).where(
                WorkspaceMember.user_id == sources.user_id,
                WorkspaceMember.workspace_id == source.workspace_id,
            ),
            select(Notification.id).where(Notification.id == source.event_id),
        ]
        if source.board_id is not None:
            queries.append(select(Board.id).where(Board.id == source.board_id))
        card_id = (
            source.entity_id if source.entity_type == "card" else source.parent_card_id
        )
        if card_id is not None:
            queries.append(select(Card.id).where(Card.id == card_id))
        if source.entity_type == "note":
            queries.append(select(Note.id).where(Note.id == source.entity_id))
        for statement in queries:
            if await self.db.scalar(statement.with_for_update(read=True)) is None:
                return False
        return True

    async def get(self, sources, watch_id):
        refs = _watch_refs(sources).where(Watch.id == watch_id).subquery()
        return (await self.db.execute(self._watch_details(refs))).one_or_none()

    def _watch_details(self, refs):
        return (
            _source_details(
                refs, digest_only=self.db.get_bind().dialect.name == "postgresql"
            )
            .join(Watch, Watch.id == refs.c.watch_id)
            .add_columns(
                Watch.label,
                Watch.annotation,
                Watch.selection,
                Watch.occurrence,
                Watch.status,
                Watch.source_revision,
                Watch.created_at.label("watch_created_at"),
                Watch.updated_at,
            )
        )

    async def page(self, sources, status, position, limit):
        visible = (
            _watch_refs(sources)
            .add_columns(Watch.created_at.label("order_at"))
            .where(Watch.status == status)
            .cte()
        )
        page = select(visible)
        if position:
            page = page.where(
                tuple_(visible.c.order_at, visible.c.watch_id) < tuple_(*position)
            )
        page = page.order_by(
            visible.c.order_at.desc(), visible.c.watch_id.desc()
        ).limit(limit + 1)
        details = self._watch_details(page.subquery()).subquery()
        total = select(func.count().label("total")).select_from(visible).subquery()
        # Counts and rows share one visibility snapshot, even on an empty page.
        query = (
            select(total.c.total, details)
            .select_from(total)
            .outerjoin(details, true())
            .order_by(details.c.order_at.desc(), details.c.watch_id.desc())
        )
        return (await self.db.execute(query)).all()

    async def create(self, values):
        insert = (
            conflict_aware_insert(self.db, Watch)
            .values(**values)
            .on_conflict_do_nothing(index_elements=["owner_id", "selection_key"])
            .returning(Watch.id)
        )
        watch_id = await self.db.scalar(insert)
        if watch_id is not None:
            return watch_id
        return await self.db.scalar(
            select(Watch.id).where(
                Watch.owner_id == values["owner_id"],
                Watch.selection_key == values["selection_key"],
            )
        )

    async def receipt(self, owner_id, request_id):
        return (
            await self.db.execute(
                select(Receipt.fingerprint, Receipt.watch_id).where(
                    Receipt.owner_id == owner_id,
                    Receipt.client_request_id == request_id,
                )
            )
        ).one_or_none()

    async def reserve(self, owner_id, request_id, fingerprint):
        statement = (
            conflict_aware_insert(self.db, Receipt)
            .values(
                owner_id=owner_id,
                client_request_id=request_id,
                fingerprint=fingerprint,
            )
            .on_conflict_do_nothing(index_elements=["owner_id", "client_request_id"])
            .returning(Receipt.client_request_id)
        )
        return await self.db.scalar(statement) is not None

    async def finish_receipt(self, owner_id, request_id, watch_id):
        await self.db.execute(
            update(Receipt)
            .where(
                Receipt.owner_id == owner_id, Receipt.client_request_id == request_id
            )
            .values(watch_id=watch_id)
        )

    def _visible_watch_id(self, sources, watch_id):
        refs = _watch_refs(sources).where(Watch.id == watch_id).subquery()
        return select(refs.c.watch_id)

    async def update(self, sources, watch_id, values, expected):
        return await self.db.scalar(
            update(Watch)
            .where(
                Watch.id.in_(self._visible_watch_id(sources, watch_id)),
                *(
                    or_(
                        getattr(Watch, key).is_not_distinct_from(original),
                        getattr(Watch, key).is_not_distinct_from(values[key]),
                    )
                    for key, original in expected.items()
                ),
                or_(
                    *(
                        getattr(Watch, key).is_distinct_from(value)
                        for key, value in values.items()
                    )
                ),
            )
            .values(**values)
            .returning(Watch.id)
            .execution_options(synchronize_session=False)
        )

    async def delete(self, sources, watch_id):
        await self.db.execute(
            delete(Watch)
            .where(Watch.id.in_(self._visible_watch_id(sources, watch_id)))
            .execution_options(synchronize_session=False)
        )
