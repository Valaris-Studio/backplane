# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Record which decision requests a person's agent sent, and through what."""

import sqlalchemy as sa

from alembic import op

revision = "148"
down_revision = "147"
branch_labels = None
depends_on = None


def upgrade():
    # The default keeps code from before this revision writing person requests
    # while both versions serve.
    op.add_column(
        "shared_questions",
        sa.Column(
            "origin", sa.String(16), nullable=False, server_default=sa.text("'person'")
        ),
    )
    op.add_column("shared_questions", sa.Column("requested_via", sa.String(255)))
    op.add_column(
        "shared_questions",
        sa.Column(
            "via_api_key_id", sa.Uuid, sa.ForeignKey("api_keys.id", ondelete="SET NULL")
        ),
    )
    op.add_column(
        "shared_questions",
        sa.Column(
            "via_mcp_grant_id",
            sa.Uuid,
            sa.ForeignKey("mcp_grants.id", ondelete="SET NULL"),
        ),
    )
    op.create_index("ix_questions_via_api_key", "shared_questions", ["via_api_key_id"])
    op.create_index(
        "ix_questions_via_mcp_grant", "shared_questions", ["via_mcp_grant_id"]
    )
    op.create_table(
        "decision_send_receipts",
        sa.Column(
            "sender_id",
            sa.Uuid,
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("client_request_id", sa.Uuid, primary_key=True),
        sa.Column(
            "question_id",
            sa.Uuid,
            sa.ForeignKey("shared_questions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("fingerprint", sa.String(64), nullable=False),
    )
    op.create_index(
        "ix_send_receipts_question", "decision_send_receipts", ["question_id"]
    )


def downgrade():
    # Without the origin, a request an agent sent would read as one its person
    # reviewed and confirmed.
    if op.get_bind().scalar(
        sa.text(
            "SELECT EXISTS (SELECT 1 FROM shared_questions WHERE origin <> 'person')"
        )
    ):
        raise RuntimeError(
            "Agent decision requests exist and need schema 148. Code from "
            "revision 147 runs unchanged on it: roll back the code, keep the schema."
        )
    op.drop_table("decision_send_receipts")
    op.drop_index("ix_questions_via_mcp_grant", table_name="shared_questions")
    op.drop_index("ix_questions_via_api_key", table_name="shared_questions")
    for column in ("via_mcp_grant_id", "via_api_key_id", "requested_via", "origin"):
        op.drop_column("shared_questions", column)
