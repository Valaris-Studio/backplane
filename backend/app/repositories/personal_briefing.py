# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from dataclasses import dataclass
from uuid import UUID

from sqlalchemy import and_, case, func, or_, select, true, tuple_

from app.models.approvals.approval import (
    ApprovalCategory,
    ApprovalRequest,
    ApprovalStatus,
)
from app.models.kanban.board import Board
from app.models.kanban.card import Card
from app.models.notes.kinds import USER_NOTE
from app.models.notes.note import Note
from app.models.notifications.notification import Notification
from app.models.workspace import Workspace, WorkspaceMember
from app.repositories.workspace_config import skill_writer_predicate
from app.schemas.personal_briefing import BRIEFING_EXCERPT_LENGTH, BriefingQuery

# Bound legacy and card rich-text parsing per result. Larger bodies can be
# opened at their authorized destination.
MAX_BRIEFING_PREVIEW_INPUT = 8192


@dataclass(frozen=True)
class PersonalSources:
    user_id: UUID
    workspace: str | None = None

    def board_scope(self, workspace_id, board_id):
        return True

    def decision_source_scope(self, source_type, note_card_id, note_kind):
        return true()

    def workspace_ids(self):
        # A selectable, not a cached list. Every page and aggregate checks
        # membership in the same statement that reads its source rows.
        query = select(WorkspaceMember.workspace_id).where(
            WorkspaceMember.user_id == self.user_id
        )
        if self.workspace is not None:
            query = query.join(
                Workspace, Workspace.id == WorkspaceMember.workspace_id
            ).where(Workspace.slug == self.workspace)
        return query.correlate(None)

    def mention_references(self):
        # The event's cached link and display params may describe an old or
        # deleted source. Authorize against the current source and its parents.
        card = (
            select(Card.id)
            .join(Board, Board.id == Card.board_id)
            .correlate(Notification)
            .where(
                Card.id == Notification.entity_id,
                Board.id == Notification.board_id,
                Board.workspace_id == Notification.workspace_id,
            )
        )
        note_board = select(Board.id).where(
            Board.id == Note.board_id, Board.workspace_id == Note.workspace_id
        )
        note_card = select(Card.id).where(
            Card.id == Note.card_id, Card.board_id == Note.board_id
        )
        note = (
            select(Note.id)
            .correlate(Notification)
            .where(
                Note.id == Notification.entity_id,
                Note.workspace_id == Notification.workspace_id,
                Note.board_id.is_not_distinct_from(Notification.board_id),
                or_(Note.board_id.is_(None), note_board.exists()),
                or_(Note.card_id.is_(None), note_card.exists()),
            )
        )
        return select(
            Notification.id.label("event_id"),
            Notification.workspace_id,
            Notification.board_id,
            Notification.entity_type,
            Notification.entity_id,
            Notification.created_at,
        ).where(
            Notification.workspace_id.in_(self.workspace_ids()),
            Notification.recipient_user_id == self.user_id,
            Notification.category == "mention",
            or_(
                and_(Notification.entity_type == "card", card.exists()),
                and_(Notification.entity_type == "note", note.exists()),
            ),
        )

    def approvals(self):
        approval = ApprovalRequest
        return (
            select(
                approval.id.label("event_id"),
                approval.created_at,
                approval.workspace_id,
                approval.board_id,
                Workspace.slug,
                approval.status,
                approval.category,
                func.substr(approval.action_description, 1, 500).label("description"),
            )
            .join(Workspace, Workspace.id == approval.workspace_id)
            .join(WorkspaceMember, WorkspaceMember.workspace_id == Workspace.id)
            .where(
                approval.workspace_id.in_(self.workspace_ids()),
                WorkspaceMember.user_id == self.user_id,
                approval.status == ApprovalStatus.pending,
                or_(
                    approval.category != ApprovalCategory.skill_publication,
                    skill_writer_predicate(WorkspaceMember.role, Workspace.id),
                ),
                or_(
                    approval.board_id.is_(None),
                    select(Board.id)
                    .where(
                        Board.id == approval.board_id,
                        Board.workspace_id == approval.workspace_id,
                    )
                    .exists(),
                ),
            )
        )


@dataclass(frozen=True)
class GrantScopedSources(PersonalSources):
    """The person's own sources as far as one remote connection reaches: its
    workspaces, and in each every board or only the chosen ones. Applied in
    the statement itself, so counts and pages never see anything beyond it.
    Empty by default: an unshaped reach reads nothing."""

    granted_workspace_ids: frozenset[UUID] = frozenset()
    all_boards_workspace_ids: frozenset[UUID] = frozenset()
    # The chosen boards of the other granted workspaces.
    chosen_board_ids: frozenset[UUID] = frozenset()

    def workspace_ids(self):
        return (
            super()
            .workspace_ids()
            .where(WorkspaceMember.workspace_id.in_(sorted(self.granted_workspace_ids)))
        )

    def board_scope(self, workspace_id, board_id):
        # An item on no board belongs to its workspace as a whole: only a
        # connection to every board there reaches it.
        return or_(
            workspace_id.in_(sorted(self.all_boards_workspace_ids)),
            board_id.in_(sorted(self.chosen_board_ids)),
        )

    def decision_source_scope(self, source_type, note_card_id, note_kind):
        # A decision request names its source: only one this connection can
        # open, a card or an ordinary note on a card.
        return or_(
            source_type == "card",
            and_(note_card_id.is_not(None), note_kind == USER_NOTE),
        )

    def mention_references(self):
        return (
            super()
            .mention_references()
            .where(
                self.board_scope(Notification.workspace_id, Notification.board_id)
            )
        )

    def approvals(self):
        return (
            super()
            .approvals()
            .where(
                self.board_scope(
                    ApprovalRequest.workspace_id, ApprovalRequest.board_id
                )
            )
        )


@dataclass(frozen=True)
class BriefingSources:
    user_id: UUID
    window: BriefingQuery

    @property
    def personal(self) -> PersonalSources:
        return PersonalSources(self.user_id, self.window.workspace)

    def workspace_ids(self):
        return self.personal.workspace_ids()

    def approvals(self):
        return self.personal.approvals()

    def within_window(self, timestamp):
        # Activity and notification timestamps are stored as naive UTC on PG.
        start = self.window.start.replace(tzinfo=None)
        end = self.window.end.replace(tzinfo=None)
        return and_(timestamp >= start, timestamp < end)

    def mention_references(self):
        return self.personal.mention_references().where(
            self.within_window(Notification.created_at)
        )

    def mentions(self):
        refs = self.mention_references().subquery()
        content = func.coalesce(Note.content, Card.description)
        return (
            select(
                refs,
                Workspace.slug,
                func.coalesce(Note.title, Card.title).label("current_title"),
                func.substr(Note.content_text, 1, BRIEFING_EXCERPT_LENGTH + 1).label(
                    "plain_preview"
                ),
                case(
                    (
                        and_(
                            Note.content_text.is_(None),
                            func.length(content) <= MAX_BRIEFING_PREVIEW_INPUT,
                        ),
                        content,
                    )
                ).label("preview_input"),
            )
            .join(Workspace, Workspace.id == refs.c.workspace_id)
            .outerjoin(
                Note, and_(refs.c.entity_type == "note", Note.id == refs.c.entity_id)
            )
            .outerjoin(
                Card, and_(refs.c.entity_type == "card", Card.id == refs.c.entity_id)
            )
        )


def keyset_page(statement, position, limit):
    rows = statement.subquery()
    page = select(rows)
    if position:
        page = page.where(
            tuple_(rows.c.created_at, rows.c.event_id) < tuple_(*position)
        )
    return page.order_by(rows.c.created_at.desc(), rows.c.event_id.desc()).limit(
        limit + 1
    )
