# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""add remote MCP authorization tables

Remote MCP: the clients that may ask for a connection, the grants people gave
them (one person, one client, one workspace, an explicit set of boards and
scopes), and the one-use codes and tokens of those grants. Codes and tokens
are stored as SHA-256 digests only.

Additive: five new tables, nothing existing is touched. Code that predates the
feature never reads them, and with REMOTE_MCP_ENABLED off no route writes them.

Revision ID: 140
Revises: 139
Create Date: 2026-12-07
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "140"
down_revision = "139"
branch_labels = None
depends_on = None


def _id_column() -> sa.Column:
    return sa.Column(
        "id",
        postgresql.UUID(as_uuid=True),
        server_default=sa.text("gen_random_uuid()"),
        nullable=False,
    )


def _created_at_column() -> sa.Column:
    return sa.Column(
        "created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
    )


def _updated_at_column() -> sa.Column:
    return sa.Column(
        "updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
    )


def upgrade():
    op.create_table(
        "mcp_oauth_clients",
        _id_column(),
        sa.Column("client_id", sa.String(1024), nullable=False),
        sa.Column("registration", sa.String(32), nullable=False),
        sa.Column("client_name", sa.String(255), nullable=True),
        sa.Column("client_uri", sa.String(1024), nullable=True),
        sa.Column("logo_uri", sa.String(1024), nullable=True),
        sa.Column("redirect_uris", sa.JSON(), nullable=False),
        sa.Column("grant_types", sa.JSON(), nullable=False),
        sa.Column("metadata_expires_at", sa.DateTime(timezone=True), nullable=True),
        _created_at_column(),
        _updated_at_column(),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_mcp_oauth_clients_client_id", "mcp_oauth_clients", ["client_id"], unique=True
    )

    op.create_table(
        "mcp_grants",
        _id_column(),
        sa.Column("user_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("client_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("scopes", sa.JSON(), nullable=False),
        sa.Column("resource", sa.String(1024), nullable=False),
        sa.Column("revoked_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("revoked_reason", sa.String(64), nullable=True),
        sa.Column("last_used_at", sa.DateTime(timezone=True), nullable=True),
        _created_at_column(),
        _updated_at_column(),
        sa.ForeignKeyConstraint(["user_id"], ["users.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(
            ["client_id"], ["mcp_oauth_clients.id"], ondelete="CASCADE"
        ),
        sa.ForeignKeyConstraint(["workspace_id"], ["workspaces.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index("ix_mcp_grants_user_id", "mcp_grants", ["user_id"])

    op.create_table(
        "mcp_grant_boards",
        sa.Column("grant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("board_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.ForeignKeyConstraint(["grant_id"], ["mcp_grants.id"], ondelete="CASCADE"),
        sa.ForeignKeyConstraint(["board_id"], ["boards.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("grant_id", "board_id"),
    )
    op.create_index("ix_mcp_grant_boards_board_id", "mcp_grant_boards", ["board_id"])

    op.create_table(
        "mcp_oauth_codes",
        _id_column(),
        sa.Column("code_hash", sa.String(64), nullable=False),
        sa.Column("grant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("redirect_uri", sa.String(2048), nullable=False),
        sa.Column("code_challenge", sa.String(128), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("consumed_at", sa.DateTime(timezone=True), nullable=True),
        _created_at_column(),
        sa.ForeignKeyConstraint(["grant_id"], ["mcp_grants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_mcp_oauth_codes_code_hash", "mcp_oauth_codes", ["code_hash"], unique=True
    )
    op.create_index("ix_mcp_oauth_codes_grant_id", "mcp_oauth_codes", ["grant_id"])

    op.create_table(
        "mcp_oauth_tokens",
        _id_column(),
        sa.Column("token_hash", sa.String(64), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("grant_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("rotated_at", sa.DateTime(timezone=True), nullable=True),
        _created_at_column(),
        sa.ForeignKeyConstraint(["grant_id"], ["mcp_grants.id"], ondelete="CASCADE"),
        sa.PrimaryKeyConstraint("id"),
    )
    op.create_index(
        "ix_mcp_oauth_tokens_token_hash", "mcp_oauth_tokens", ["token_hash"], unique=True
    )
    op.create_index("ix_mcp_oauth_tokens_grant_id", "mcp_oauth_tokens", ["grant_id"])
    op.create_index("ix_mcp_oauth_tokens_expires_at", "mcp_oauth_tokens", ["expires_at"])


def downgrade():
    op.drop_table("mcp_oauth_tokens")
    op.drop_table("mcp_oauth_codes")
    op.drop_table("mcp_grant_boards")
    op.drop_table("mcp_grants")
    op.drop_table("mcp_oauth_clients")
