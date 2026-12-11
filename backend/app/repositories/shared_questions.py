# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from sqlalchemy import and_, case, delete, func, or_, select, true, tuple_
from sqlalchemy.orm import aliased

from app.models.kanban.board import Board
from app.models.kanban.card import Card
from app.models.notes.note import Note
from app.models.shared_question import DecisionDelivery
from app.models.shared_question import SharedQuestion as Q
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.repositories.personal_briefing import PersonalSources


def note_parent_matches():
    return or_(
        Note.card_id.is_(None),
        select(Card.id)
        .where(Card.id == Note.card_id, Card.board_id == Note.board_id)
        .correlate(Note)
        .exists(),
    )


def visible_questions(sources: PersonalSources):
    live_card = (
        select(Card.id)
        .where(Card.id == Q.source_id, Card.board_id == Q.board_id)
        .exists()
    )
    live_note = (
        select(Note.id)
        .where(
            Note.id == Q.source_id,
            Note.board_id == Q.board_id,
            Note.workspace_id == Q.workspace_id,
            note_parent_matches(),
        )
        .exists()
    )
    return (
        select(Q)
        .join(Board, and_(Board.id == Q.board_id, Board.workspace_id == Q.workspace_id))
        .where(
            Q.sent_at.is_not(None),
            or_(Q.sender_id == sources.user_id, Q.responder_id == sources.user_id),
            Q.workspace_id.in_(sources.workspace_ids()),
            sources.board_scope(Q.workspace_id, Q.board_id),
            or_(
                and_(Q.source_type == "card", live_card),
                and_(Q.source_type == "note", live_note),
            ),
        )
    )


def question_rows(query):
    sender, responder = aliased(User), aliased(User)
    return (
        query.with_only_columns(
            Q.id,
            Q.sender_id,
            Q.responder_id,
            Q.board_id,
            Board.is_frozen.label("board_frozen"),
            Q.source_type,
            Q.source_id,
            Q.question,
            Q.outcome,
            # Each terminal state has one text payload, attributed by its outcome.
            case((Q.outcome == "answered", Q.answer)).label("answer"),
            case((Q.outcome == "resolved", Q.answer)).label("resolution_note"),
            Q.responded_at,
            Workspace.slug.label("workspace"),
            sender.name.label("sender_name"),
            responder.name.label("responder_name"),
            maintain_column_froms=True,
        )
        .join(Workspace, Workspace.id == Q.workspace_id)
        .join(sender, sender.id == Q.sender_id)
        .join(responder, responder.id == Q.responder_id)
    )


class SharedQuestionRepository:
    def __init__(self, db):
        self.db = db

    async def prepare(self, now, **fields):
        await self.db.execute(
            delete(Q).where(
                Q.sender_id == fields["sender_id"],
                Q.sent_at.is_(None),
                Q.duplicate_of.is_(None),
                Q.expires_at < now,
            )
        )
        preview = Q(**fields)
        self.db.add(preview)
        await self.db.flush()
        return preview

    async def get(self, sources, board, question_id):
        query = visible_questions(sources).where(
            Q.board_id == board, Q.id == question_id
        )
        return (await self.db.execute(question_rows(query))).one_or_none()

    async def list(self, sources, board, limit, source_id, source_type):
        query = visible_questions(sources).where(Q.board_id == board)
        if source_id is not None:
            query = query.where(Q.source_id == source_id, Q.source_type == source_type)
        rows = await self.db.execute(
            question_rows(query).order_by(Q.sent_at.desc(), Q.id.desc()).limit(limit)
        )
        return list(rows)

    async def lock_for_outcome(self, sources, board, question_id, *, by_requester):
        participant = Q.sender_id if by_requester else Q.responder_id
        return await self.db.scalar(
            visible_questions(sources)
            .where(
                Q.board_id == board,
                Q.id == question_id,
                participant == sources.user_id,
            )
            .with_for_update(of=Q)
        )

    async def record_duplicate(self, preview, canonical_id):
        preview.duplicate_of = canonical_id
        await self.db.flush()

    async def record_delivery(self, preview, now):
        self.db.add(
            DecisionDelivery(
                question_id=preview.id,
                sender_id=preview.sender_id,
                responder_id=preview.responder_id,
                sent_at=now,
            )
        )
        preview.sent_at = now
        await self.db.flush()

    async def record_response(self, question, outcome, answer, now):
        question.outcome, question.answer, question.responded_at = outcome, answer, now
        await self.db.flush()

    def pending(self, sources):
        return visible_questions(sources).where(
            Q.responder_id == sources.user_id,
            Q.outcome.is_(None),
            Board.is_frozen.is_(False),
        )

    async def pending_count(self, sources):
        return await self.db.scalar(
            select(func.count()).select_from(self.pending(sources).subquery())
        )

    async def pending_page(self, sources, position, limit):
        visible = question_rows(self.pending(sources)).add_columns(Q.sent_at).cte()
        page = select(visible)
        if position:
            page = page.where(
                tuple_(visible.c.sent_at, visible.c.id) < tuple_(*position)
            )
        page = (
            page.order_by(visible.c.sent_at.desc(), visible.c.id.desc())
            .limit(limit + 1)
            .subquery()
        )
        total = select(func.count().label("total")).select_from(visible).subquery()
        # One visibility snapshot for the count and rows, including empty continuation pages.
        query = (
            select(total.c.total, page)
            .select_from(total)
            .outerjoin(page, true())
            .order_by(page.c.sent_at.desc(), page.c.id.desc())
        )
        rows = (await self.db.execute(query)).all()
        return rows[0].total, [row for row in rows if row.id is not None]

    def owned_preview(self, actor, workspace, board, preview_id):
        return select(Q).where(
            Q.sender_id == actor,
            Q.workspace_id == workspace,
            Q.board_id == board,
            Q.id == preview_id,
        )

    async def lock_for_confirmation(self, actor, workspace, board, preview_id):
        review = self.owned_preview(actor, workspace, board, preview_id)
        recipient = await self.db.scalar(review.with_only_columns(Q.responder_id))
        if recipient is None:
            return None
        # Serialize by recipient before taking any question row lock, including on replay.
        await self.lock_recipient(recipient)
        return await self.db.scalar(review.with_for_update())

    async def cancel(self, actor, workspace, board, preview_id):
        owned = self.owned_preview(
            actor, workspace, board, preview_id
        ).with_only_columns(Q.id)
        await self.db.execute(
            delete(Q).where(
                Q.id.in_(owned), Q.sent_at.is_(None), Q.duplicate_of.is_(None)
            )
        )

    async def board_frozen(self, workspace, board):
        return await self.db.scalar(
            select(Board.is_frozen)
            .where(Board.id == board, Board.workspace_id == workspace)
            .with_for_update(read=True)
        )

    async def source(self, workspace, board, kind, source_id):
        model = Card if kind == "card" else Note
        query = select(model).where(model.id == source_id, model.board_id == board)
        if model is Note:
            query = query.where(Note.workspace_id == workspace, note_parent_matches())
        return await self.db.scalar(query.with_for_update(read=True))

    async def roles(self, workspace, people):
        return dict(
            (
                await self.db.execute(
                    select(WorkspaceMember.user_id, WorkspaceMember.role)
                    .where(
                        WorkspaceMember.workspace_id == workspace,
                        WorkspaceMember.user_id.in_(people),
                    )
                    .with_for_update(read=True)
                )
            ).all()
        )

    async def lock_recipient(self, user_id):
        # One lock across all workspaces; released by the owning transaction.
        if self.db.get_bind().dialect.name == "postgresql":
            await self.db.execute(
                select(func.pg_advisory_xact_lock(user_id.int % (1 << 63)))
            )

    async def counts(self, preview, since):
        await self.db.execute(
            delete(DecisionDelivery).where(
                DecisionDelivery.responder_id == preview.responder_id,
                DecisionDelivery.sent_at <= since,
            )
        )
        return (
            await self.db.execute(
                select(
                    func.count(),
                    func.count().filter(
                        DecisionDelivery.sender_id == preview.sender_id
                    ),
                )
                .select_from(DecisionDelivery)
                .where(DecisionDelivery.responder_id == preview.responder_id)
            )
        ).one()

    async def pending_duplicate(self, preview):
        return await self.db.scalar(
            select(Q)
            .where(
                Q.sender_id == preview.sender_id,
                Q.responder_id == preview.responder_id,
                Q.board_id == preview.board_id,
                Q.source_type == preview.source_type,
                Q.source_id == preview.source_id,
                Q.anchor_key == preview.anchor_key,
                Q.sent_at.is_not(None),
                Q.outcome.is_(None),
            )
            .limit(1)
        )
