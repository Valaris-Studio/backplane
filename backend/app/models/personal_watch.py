# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, Index, String, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, TimestampMixin, UUIDMixin


class PersonalWatch(Base, UUIDMixin, TimestampMixin):
    __tablename__ = "personal_watches"
    __table_args__ = (
        CheckConstraint(
            "(note_id IS NULL) <> (card_id IS NULL)", name="ck_watch_one_source"
        ),
        CheckConstraint("status IN ('active', 'closed')", name="ck_watch_status"),
        UniqueConstraint("owner_id", "selection_key", name="uq_watch_owner_selection"),
        Index(
            "ix_watch_owner_status_created", "owner_id", "status", "created_at", "id"
        ),
    )

    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    notification_id: Mapped[UUID] = mapped_column(
        ForeignKey("notifications.id", ondelete="CASCADE"), index=True
    )
    note_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("notes.id", ondelete="CASCADE"), index=True
    )
    card_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("cards.id", ondelete="CASCADE"), index=True
    )
    source_revision: Mapped[str] = mapped_column(String(64))
    selection_key: Mapped[str] = mapped_column(String(64))
    selection: Mapped[str] = mapped_column(String(500))
    occurrence: Mapped[int]
    label: Mapped[str] = mapped_column(String(200))
    annotation: Mapped[str | None] = mapped_column(String(2000))
    status: Mapped[str] = mapped_column(String(6), server_default="active")


class PersonalWatchCreateReceipt(Base):
    __tablename__ = "personal_watch_create_receipts"

    owner_id: Mapped[UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    client_request_id: Mapped[UUID] = mapped_column(primary_key=True)
    fingerprint: Mapped[str] = mapped_column(String(64))
    # An old network retry must not recreate a deliberately deleted watch.
    watch_id: Mapped[UUID | None] = mapped_column(
        ForeignKey("personal_watches.id", ondelete="SET NULL"), index=True
    )
