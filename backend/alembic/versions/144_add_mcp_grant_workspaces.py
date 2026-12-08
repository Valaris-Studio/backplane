# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""add remote MCP grant workspaces and card receipts

Remote MCP v2: a connection may reach several workspaces, and in each either
every board (including boards created later) or exactly the chosen ones.
mcp_grants.workspace_id stays as the grant's primary workspace, so code that
predates this reads a v2 grant as its primary and that workspace's chosen
boards: always a subset of what the person consented to.

Every grant that exists now, revoked ones too, gets the one explicit workspace
it already had. Grants an older pod creates during the rollout have no row and
are read the same way until they are next changed.

Also adds the receipts that make a card created through a connection safe to
retry, the sibling of mcp_note_receipts.

Additive: two new tables, nothing existing is altered.

Revision ID: 144
Revises: 143
Create Date: 2026-12-08
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "144"
down_revision = "143"
branch_labels = None
depends_on = None


def _created_at_column() -> sa.Column:
    return sa.Column(
        "created_at",
        sa.DateTime(timezone=True),
        server_default=sa.func.now(),
        nullable=False,
    )


def upgrade():
    op.create_table(
        "mcp_grant_workspaces",
        sa.Column("grant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "all_boards", sa.Boolean(), server_default=sa.false(), nullable=False
        ),
        _created_at_column(),
        sa.ForeignKeyConstraint(["grant_id"], ["mcp_grants.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("grant_id", "workspace_id"),
    )
    op.create_index(
        "ix_mcp_grant_workspaces_workspace_id", "mcp_grant_workspaces", ["workspace_id"]
    )
    grants = sa.table("mcp_grants", sa.column("id"), sa.column("workspace_id"))
    grant_workspaces = sa.table(
        "mcp_grant_workspaces",
        sa.column("grant_id"),
        sa.column("workspace_id"),
        sa.column("all_boards"),
    )
    op.execute(
        grant_workspaces.insert().from_select(
            ["grant_id", "workspace_id", "all_boards"],
            sa.select(grants.c.id, grants.c.workspace_id, sa.false()),
        )
    )

    op.create_table(
        "mcp_card_receipts",
        sa.Column(
            "id",
            postgresql.UUID(as_uuid=True),
            server_default=sa.func.gen_random_uuid(),
            nullable=False,
        ),
        sa.Column("grant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("client_request_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("board_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("fingerprint", sa.CHAR(64), nullable=False),
        sa.Column("card_id", postgresql.UUID(as_uuid=True), nullable=True),
        _created_at_column(),
        sa.ForeignKeyConstraint(["grant_id"], ["mcp_grants.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["board_id"], ["boards.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["card_id"], ["cards.id"], ondelete="SET NULL"),
        sa.PrimaryKeyConstraint("id"),
        sa.UniqueConstraint(
            "grant_id", "client_request_id", name="uq_mcp_card_receipts_request"
        ),
    )
    op.create_index("ix_mcp_card_receipts_card_id", "mcp_card_receipts", ["card_id"])


def downgrade():
    op.drop_table("mcp_card_receipts")
    op.drop_table("mcp_grant_workspaces")
