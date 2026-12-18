# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from sqlalchemy import and_, case, delete, func, or_, select, true, tuple_
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import aliased

from app.models.kanban.board import Board
from app.models.kanban.card import Card
from app.models.notes.note import Note
from app.models.shared_question import DecisionDelivery, DecisionSendReceipt
from app.models.shared_question import SharedQuestion as Q
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.repositories.personal_briefing import PersonalSources
from app.schemas.resolution_center import QuestionSection


def note_parent_matches():
    return or_(
        Note.card_id.is_(None),
        and_(
            Note.board_id.is_not(None),
            select(Card.id)
            .where(Card.id == Note.card_id, Card.board_id == Note.board_id)
            .correlate(Note)
            .exists(),
        ),
    )


def visible_questions(sources: PersonalSources):
    return (
        select(Q)
        .outerjoin(
            Board, and_(Board.id == Q.board_id, Board.workspace_id == Q.workspace_id)
        )
        .outerjoin(
            Card,
            and_(
                Q.source_type == "card",
                Card.id == Q.source_id,
                Card.board_id == Q.board_id,
            ),
        )
        .outerjoin(
            Note,
            and_(
                Q.source_type == "note",
                Note.id == Q.source_id,
                Note.board_id.is_not_distinct_from(Q.board_id),
                Note.workspace_id == Q.workspace_id,
                note_parent_matches(),
            ),
        )
        .where(
            Q.sent_at.is_not(None),
            or_(Q.board_id.is_(None), Board.id.is_not(None)),
            or_(Q.sender_id == sources.user_id, Q.responder_id == sources.user_id),
            Q.workspace_id.in_(sources.workspace_ids()),
            sources.board_scope(Q.workspace_id, Q.board_id),
            or_(Card.id.is_not(None), Note.id.is_not(None)),
            sources.decision_source_scope(Q.source_type, Note.card_id, Note.kind),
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
            func.coalesce(Board.is_frozen, False).label("board_frozen"),
            Q.source_type,
            Q.source_id,
            func.coalesce(Card.title, Note.title).label("source_title"),
            Q.sent_at,
            Q.question,
            Q.outcome,
            # Each terminal state has one text payload, attributed by its outcome.
            case((Q.outcome == "answered", Q.answer)).label("answer"),
            case((Q.outcome == "resolved", Q.answer)).label("resolution_note"),
            Q.responded_at,
            Q.origin,
            Q.requested_via,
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

    async def list(self, sources, board, limit, source_id, source_type, position):
        query = visible_questions(sources).where(Q.board_id == board)
        if source_id is not None:
            query = query.where(Q.source_id == source_id, Q.source_type == source_type)
        if position is not None:
            query = query.where(tuple_(Q.sent_at, Q.id) < tuple_(*position))
        rows = await self.db.execute(
            question_rows(query).order_by(Q.sent_at.desc(), Q.id.desc()).limit(limit + 1)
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
            Board.is_frozen.is_not(True),
        )

    async def pending_count(self, sources):
        return await self.db.scalar(
            select(func.count()).select_from(self.pending(sources).subquery())
        )

    async def pending_counts(self, sources: PersonalSources) -> dict[str, int]:
        pending = (
            self.pending(sources)
            .with_only_columns(Q.workspace_id, func.count().label("pending"))
            .group_by(Q.workspace_id)
            .subquery()
        )
        # Membership and the pending set share a snapshot, including zeroes.
        query = (
            select(Workspace.slug, func.coalesce(pending.c.pending, 0))
            .outerjoin(pending, pending.c.workspace_id == Workspace.id)
            .where(Workspace.id.in_(sources.workspace_ids()))
        )
        return dict((await self.db.execute(query)).all())

    async def question_page(self, sources, section: QuestionSection, position, limit):
        if section == "questions":
            query = self.pending(sources)
        elif section == "sent_questions":
            query = visible_questions(sources).where(
                Q.sender_id == sources.user_id, Q.outcome.is_(None)
            )
        elif section == "paused_questions":
            query = visible_questions(sources).where(
                Q.responder_id == sources.user_id,
                Q.outcome.is_(None),
                Board.is_frozen.is_(True),
            )
        else:
            query = visible_questions(sources).where(Q.outcome.is_not(None))
        ordered_at = Q.responded_at if section == "question_history" else Q.sent_at
        # Count and page narrow keys first. Old answers can be long; read their
        # text and participant names only for the requested page.
        visible = query.with_only_columns(Q.id, ordered_at.label("position_at")).cte()
        ids = select(visible.c.id)
        if position:
            ids = ids.where(
                tuple_(visible.c.position_at, visible.c.id) < tuple_(*position)
            )
        ids = ids.order_by(visible.c.position_at.desc(), visible.c.id.desc()).limit(
            limit + 1
        )
        page = (
            question_rows(query.where(Q.id.in_(ids)))
            .add_columns(ordered_at.label("position_at"))
            .subquery()
        )
        total = select(func.count().label("total")).select_from(visible).subquery()
        # One visibility snapshot for the count and rows, including empty continuation pages.
        query = (
            select(total.c.total, page)
            .select_from(total)
            .outerjoin(page, true())
            .order_by(page.c.position_at.desc(), page.c.id.desc())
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

    async def members(self, workspace):
        return (
            await self.db.execute(
                select(User.id, User.name, User.email)
                .join(WorkspaceMember, WorkspaceMember.user_id == User.id)
                .where(WorkspaceMember.workspace_id == workspace)
                .order_by(User.name, User.id)
            )
        ).all()

    async def add_request(self, request):
        self.db.add(request)
        await self.db.flush()

    async def send_receipt(self, sender, client_request_id):
        return await self.db.get(DecisionSendReceipt, (sender, client_request_id))

    async def bind_send_receipt(self, sender, client_request_id, question_id, fingerprint):
        """False when the key was taken while this send was under way."""
        try:
            # A savepoint: the refusal must not poison the caller's transaction.
            async with self.db.begin_nested():
                self.db.add(
                    DecisionSendReceipt(
                        sender_id=sender,
                        client_request_id=client_request_id,
                        question_id=question_id,
                        fingerprint=fingerprint,
                    )
                )
                await self.db.flush()
        except IntegrityError:
            # Only a taken key is the caller's to hear about.
            if await self.send_receipt(sender, client_request_id) is None:
                raise
            return False
        return True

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
                Q.workspace_id == preview.workspace_id,
                Q.board_id == preview.board_id,
                Q.source_type == preview.source_type,
                Q.source_id == preview.source_id,
                Q.anchor_key == preview.anchor_key,
                Q.sent_at.is_not(None),
                Q.outcome.is_(None),
            )
            .limit(1)
        )
