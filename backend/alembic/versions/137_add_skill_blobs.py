# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""add skill_blobs

SKX-9: a skill bundle may hold binary files (fonts, archives, templates).
Their bytes live here once per workspace and digest; the version's `files`
entry keeps only the digest and size, so versions that share a font share
one row.

Additive: one new table, nothing else changes. Old code during a rolling
deploy never reads or writes it.

Revision ID: 137
Revises: 136
Create Date: 2026-11-29
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects import postgresql

revision = "137"
down_revision = "136"
branch_labels = None
depends_on = None


def upgrade():
    op.create_table(
        "skill_blobs",
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("sha256", sa.CHAR(64), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("payload", sa.LargeBinary(), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["workspace_id"], ["workspaces.id"], ondelete="CASCADE"
        ),
        sa.PrimaryKeyConstraint("workspace_id", "sha256"),
        # 524288 = 512 KiB, the per-file cap of a skill bundle.
        sa.CheckConstraint(
            "size > 0 AND size <= 524288", name="ck_skill_blobs_size"
        ),
    )


def downgrade():
    op.drop_table("skill_blobs")
