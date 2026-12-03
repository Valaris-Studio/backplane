# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""add skill_versions.declared_toolsets

SKX-5: the library list derives each skill's `toolsets` from its resolving
version. Mirroring the declared ids beside the bundle lets that query leave
the file bodies in the database.

Additive and nullable, no backfill: a row written before this column (or by
old code during a rolling deploy) stays NULL and is read from its manifest.

Revision ID: 136
Revises: 135
Create Date: 2026-11-29
"""

import sqlalchemy as sa
from alembic import op

revision = "136"
down_revision = "135"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column(
        "skill_versions", sa.Column("declared_toolsets", sa.JSON(), nullable=True)
    )


def downgrade():
    op.drop_column("skill_versions", "declared_toolsets")
