# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""add skills.upstream_check

SKF: the result of the last upstream check of an imported skill, kept on the
skill so everyone reads the same answer. NULL until a check ran.

Additive: one nullable column. Old code during a rolling deploy never reads
or writes it.

Revision ID: 138
Revises: 137
Create Date: 2026-11-29
"""

import sqlalchemy as sa
from alembic import op

revision = "138"
down_revision = "137"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("skills", sa.Column("upstream_check", sa.JSON(), nullable=True))


def downgrade():
    op.drop_column("skills", "upstream_check")
