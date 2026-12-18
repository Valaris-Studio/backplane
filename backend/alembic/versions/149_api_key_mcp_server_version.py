# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Remember which backplane-mcp version last reported through each API key."""

import sqlalchemy as sa

from alembic import op

revision = "149"
down_revision = "148"
branch_labels = None
depends_on = None


def upgrade():
    # Nullable and additive: code from revision 148 runs unchanged on it.
    op.add_column(
        "api_keys", sa.Column("mcp_server_version", sa.String(32), nullable=True)
    )
    op.add_column(
        "api_keys",
        sa.Column("mcp_server_seen_at", sa.DateTime(timezone=True), nullable=True),
    )
