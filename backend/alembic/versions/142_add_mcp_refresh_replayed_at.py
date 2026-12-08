# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""add replayed_at to remote MCP tokens

Remote MCP: a rotated refresh token may be answered once more inside the reuse
leeway (a lost response), and no more. The column records that one replay, so
a second one is treated as reuse and ends the connection.

Additive: one nullable column. Code that predates it keeps answering replays
inside the leeway as before, which is the behaviour this tightens.

Revision ID: 142
Revises: 141
Create Date: 2026-12-07
"""

import sqlalchemy as sa
from alembic import op

revision = "142"
down_revision = "141"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "mcp_oauth_tokens",
        sa.Column("replayed_at", sa.DateTime(timezone=True), nullable=True),
    )


def downgrade():
    op.drop_column("mcp_oauth_tokens", "replayed_at")
