# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Add human-origin shared questions and their private confirmation receipts."""

import sqlalchemy as sa

from alembic import op

revision = "145"
down_revision = "144"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "shared_questions",
        sa.Column(
            "id", sa.Uuid, primary_key=True, server_default=sa.text("gen_random_uuid()")
        ),
        sa.Column(
            "created_at", sa.DateTime, nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "updated_at", sa.DateTime, nullable=False, server_default=sa.func.now()
        ),
        sa.Column(
            "sender_id",
            sa.Uuid,
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "responder_id",
            sa.Uuid,
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "workspace_id",
            sa.Uuid,
            sa.ForeignKey("workspaces.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column(
            "board_id",
            sa.Uuid,
            sa.ForeignKey("boards.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("source_type", sa.String(8), nullable=False),
        sa.Column("source_id", sa.Uuid, nullable=False),
        sa.Column("source_revision", sa.String(64), nullable=False),
        sa.Column("anchor_key", sa.String(64), nullable=False),
        sa.Column("question", sa.Text, nullable=False),
        sa.Column("expires_at", sa.DateTime, nullable=False),
        sa.Column("sent_at", sa.DateTime),
        sa.Column(
            "duplicate_of",
            sa.Uuid,
            sa.ForeignKey("shared_questions.id", ondelete="CASCADE"),
        ),
        sa.Column("outcome", sa.String(16)),
        sa.Column("answer", sa.Text),
        sa.Column("responded_at", sa.DateTime),
    )
    op.create_table(
        "decision_deliveries",
        sa.Column("question_id", sa.Uuid, primary_key=True),
        sa.Column(
            "sender_id",
            sa.Uuid,
            sa.ForeignKey("users.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column(
            "responder_id",
            sa.Uuid,
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("sent_at", sa.DateTime, nullable=False),
    )
    op.create_index(
        "ix_delivery_recipient_at", "decision_deliveries", ["responder_id", "sent_at"]
    )
    op.create_index(
        "ix_questions_responder_sent", "shared_questions", ["responder_id", "sent_at"]
    )


def downgrade():
    op.drop_table("decision_deliveries")
    op.drop_table("shared_questions")
