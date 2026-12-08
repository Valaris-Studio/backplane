# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""add remote MCP note receipts

Remote MCP: a note left through a connection is saved once per request id that
connection's client chose, so a retry after a lost response returns the same
note instead of writing a second one. The receipt is written in the note's own
transaction. These live apart from note_save_receipts, whose keys belong to a
person's own excerpt saves.

Also records when a connection first read a board it was granted, which is
what tells a connection that is working from one that only holds tokens.

Additive: one new table and one nullable column on mcp_grants, which only code
that knows the remote MCP reads or writes.

Revision ID: 141
Revises: 140
Create Date: 2026-12-07
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "141"
down_revision = "140"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "mcp_note_receipts",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.text("gen_random_uuid()"),
            nullable=False,
        ),
        sa.Column("grant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("client_request_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("board_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("card_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("fingerprint", sa.CHAR(64), nullable=False),
        sa.Column("note_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(["grant_id"], ["mcp_grants.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["board_id"], ["boards.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["card_id"], ["cards.id"], ondelete="SET NULL"),
        sa.ForeignKeyConstraint(["note_id"], ["notes.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "grant_id", "client_request_id", name="uq_mcp_note_receipts_request"
        ),
    )
    op.create_index("ix_mcp_note_receipts_note_id", "mcp_note_receipts", ["note_id"])
    op.add_column(
        "mcp_grants",
        sa.Column("first_board_read_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade():
    op.drop_column("mcp_grants", "first_board_read_at")
    op.drop_table("mcp_note_receipts")
