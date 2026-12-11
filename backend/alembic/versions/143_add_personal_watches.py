# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Owner-only watches for individual asks in delivered mentions."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import UUID

revision = "143"
down_revision = "142"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "personal_watches",
        sa.Column(
            "id", UUID, primary_key=True, server_default=sa.text("gen_random_uuid()")
        ),
        sa.Column(
            "owner_id",
            UUID,
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "notification_id",
            UUID,
            sa.ForeignKey("notifications.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("note_id", UUID, sa.ForeignKey("notes.id", ondelete="CASCADE")),
        sa.Column("card_id", UUID, sa.ForeignKey("cards.id", ondelete="CASCADE")),
        sa.Column("source_revision", sa.String(64), nullable=False),
        sa.Column("selection_key", sa.String(64), nullable=False),
        sa.Column("selection", sa.String(500), nullable=False),
        sa.Column("occurrence", sa.Integer, nullable=False),
        sa.Column("label", sa.String(200), nullable=False),
        sa.Column("annotation", sa.String(2000)),
        sa.Column("status", sa.String(6), server_default="active", nullable=False),
        sa.Column(
            "created_at", sa.DateTime, server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime, server_default=sa.func.now(), nullable=False
        ),
        sa.CheckConstraint(
            "(note_id IS NULL) <> (card_id IS NULL)", name="ck_watch_one_source"
        ),
        sa.CheckConstraint("status IN ('active', 'closed')", name="ck_watch_status"),
        sa.UniqueConstraint(
            "owner_id", "selection_key", name="uq_watch_owner_selection"
        ),
    )
    for field in ("notification_id", "note_id", "card_id"):
        op.create_index(f"ix_personal_watches_{field}", "personal_watches", [field])
    op.create_index(
        "ix_watch_owner_status_created",
        "personal_watches",
        ["owner_id", "status", "created_at", "id"],
    )
    op.create_table(
        "personal_watch_create_receipts",
        sa.Column(
            "owner_id",
            UUID,
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("client_request_id", UUID, primary_key=True),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column(
            "watch_id", UUID, sa.ForeignKey("personal_watches.id", ondelete="SET NULL")
        ),
    )
    op.create_index(
        "ix_personal_watch_create_receipts_watch_id",
        "personal_watch_create_receipts",
        ["watch_id"],
    )


def downgrade():
    op.drop_table("personal_watch_create_receipts")
    op.drop_table("personal_watches")
