# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UUIDMixin


class SharedQuestion(Base, UUIDMixin, TimestampMixin):
    """An owner-only review becomes a shared question only at confirmed delivery."""

    __tablename__ = "shared_questions"
    __table_args__ = (
        Index("ix_questions_responder_sent", "responder_id", "sent_at"),
        CheckConstraint(
            "board_id IS NOT NULL OR source_type = 'note'",
            name="ck_shared_questions_workspace_note",
        ),
    )
    sender_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    responder_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE")
    )
    workspace_id: Mapped[UUID] = mapped_column(
        ForeignKey("workspaces.id", ondelete="CASCADE")
    )
    board_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("boards.id", ondelete="CASCADE")
    )
    source_type: Mapped[str] = mapped_column(String(8))
    source_id: Mapped[UUID]
    source_revision: Mapped[str] = mapped_column(String(64))
    anchor_key: Mapped[str] = mapped_column(String(64))
    question: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[datetime]
    sent_at: Mapped[datetime | None]
    duplicate_of: Mapped[UUID | None] = mapped_column(
        ForeignKey("shared_questions.id", ondelete="CASCADE")
    )
    outcome: Mapped[str | None] = mapped_column(String(16))
    answer: Mapped[str | None] = mapped_column(Text)
    responded_at: Mapped[datetime | None]


class DecisionDelivery(Base):
    """A rolling delivery charge survives deletion of its source. Contains no shared text."""

    __tablename__ = "decision_deliveries"
    __table_args__ = (Index("ix_delivery_recipient_at", "responder_id", "sent_at"),)
    question_id: Mapped[UUID] = mapped_column(primary_key=True)
    sender_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL")
    )
    responder_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE")
    )
    sent_at: Mapped[datetime]
