# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Allow confirmed questions and their previews on workspace notes."""

import sqlalchemy as sa
from alembic import op

revision = "147"
down_revision = "146"
branch_labels = None
depends_on = None


def upgrade():
    op.alter_column(
        "shared_questions", "board_id", existing_type=sa.Uuid(), nullable=True
    )
    op.create_check_constraint(
        "ck_shared_questions_workspace_note",
        "shared_questions",
        "board_id IS NOT NULL OR source_type = 'note'",
    )


def downgrade():
    # Preserve every preview and delivered question on a workspace note.
    if op.get_bind().scalar(
        sa.text("SELECT EXISTS (SELECT 1 FROM shared_questions WHERE board_id IS NULL)")
    ):
        raise RuntimeError(
            "Workspace note decisions require schema 147. Use the compatible recovery reader."
        )
    op.alter_column(
        "shared_questions", "board_id", existing_type=sa.Uuid(), nullable=False
    )
    op.drop_constraint(
        "ck_shared_questions_workspace_note", "shared_questions", type_="check"
    )
