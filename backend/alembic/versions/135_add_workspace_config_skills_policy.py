# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""add workspace_configs.skills_policy

SKX-2: a workspace chooses who may author, publish and bind skills.
`reviewed` keeps those writes with admins, `trusted_team` opens them to
members.

Additive, NOT NULL with server_default 'reviewed': every existing row is
backfilled to the behaviour it already has, and old code inserting a config
row during a rolling deploy gets the default without knowing the column.

Revision ID: 135
Revises: 134
Create Date: 2026-11-29
"""

import sqlalchemy as sa
from alembic import op

revision = "135"
down_revision = "134"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "workspace_configs",
        sa.Column(
            "skills_policy",
            sa.String(length=32),
            nullable=False,
            server_default="reviewed",
        ),
    )


def downgrade():
    op.drop_column("workspace_configs", "skills_policy")
