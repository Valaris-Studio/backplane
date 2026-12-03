# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""add skills.version_high_water

SKF: the highest version number a skill ever issued, so the number of a
discarded draft is never handed out again. Existing skills start at their
highest version, 0 for a skill with none. During a rolling deploy an older
replica, which does not know the mark, can still issue a number at or below
it: that is why the next number is taken above both the mark and the newest
version.

From here on an unarchived skill with no version reads as gone (emptied), so
such a skill gets what emptying does: its origin is cleared and its board
bindings are deleted. An archived one is left as it is; unarchiving it is what
empties it.

Additive: one NOT NULL column with a server default. Old code during a
rolling deploy never reads or writes it, and its inserts take the default.

Revision ID: 139
Revises: 138
Create Date: 2026-11-29
"""

import sqlalchemy as sa
from alembic import op

revision = "139"
down_revision = "138"
branch_labels = None
depends_on = None

UNARCHIVED_WITHOUT_VERSIONS = """
    skills.archived_at IS NULL
    AND NOT EXISTS (
        SELECT 1 FROM skill_versions WHERE skill_versions.skill_id = skills.id
    )
"""


def upgrade():
    op.add_column(
        "skills",
        sa.Column(
            "version_high_water", sa.Integer(), nullable=False, server_default="0"
        ),
    )
    op.execute(
        """
        UPDATE skills
        SET version_high_water = COALESCE(
            (
                SELECT MAX(skill_versions.version)
                FROM skill_versions
                WHERE skill_versions.skill_id = skills.id
            ),
            0
        )
        """
    )
    op.execute(
        f"""
        DELETE FROM board_skills
        WHERE skill_id IN (SELECT skills.id FROM skills WHERE {UNARCHIVED_WITHOUT_VERSIONS})
        """
    )
    op.execute(f"UPDATE skills SET origin = NULL WHERE {UNARCHIVED_WITHOUT_VERSIONS}")


def downgrade():
    op.drop_column("skills", "version_high_water")
