# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import datetime
from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UUIDMixin


PERSON_ORIGIN = "person"
AGENT_ORIGIN = "agent"


class SharedQuestion(Base, UUIDMixin, TimestampMixin):
    """An owner-only review becomes a shared question only at confirmed delivery."""

    __tablename__ = "shared_questions"
    __table_args__ = (
        Index("ix_questions_responder_sent", "responder_id", "sent_at"),
        CheckConstraint(
            "board_id IS NOT NULL OR source_type = 'note'",
            name="ck_shared_questions_workspace_note",
        ),
        # Deleting a key or a connection clears its mark here.
        Index("ix_questions_via_api_key", "via_api_key_id"),
        Index("ix_questions_via_mcp_grant", "via_mcp_grant_id"),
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
    # "person": reviewed and confirmed in the app. "agent": sent by the sender's
    # own agent, with no confirmation anyone clicked.
    origin: Mapped[str] = mapped_column(
        String(16), default=PERSON_ORIGIN, server_default=text("'person'")
    )
    # The key or connection an agent sent through, as activity names it. Kept
    # as text so it still reads after that key or connection is gone.
    requested_via: Mapped[str | None] = mapped_column(String(255))
    via_api_key_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("api_keys.id", ondelete="SET NULL")
    )
    via_mcp_grant_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("mcp_grants.id", ondelete="SET NULL")
    )


class DecisionSendReceipt(Base):
    """An agent's retry key and the request it stands for: one it sent, or one
    already open that its send was answered with. Contains no shared text."""

    __tablename__ = "decision_send_receipts"
    __table_args__ = (Index("ix_send_receipts_question", "question_id"),)
    sender_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    client_request_id: Mapped[UUID] = mapped_column(primary_key=True)
    question_id: Mapped[UUID] = mapped_column(
        ForeignKey("shared_questions.id", ondelete="CASCADE")
    )
    # What was asked, of whom and about what, as the agent sent it.
    fingerprint: Mapped[str] = mapped_column(String(64))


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
