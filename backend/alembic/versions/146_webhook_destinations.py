# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Add a display name and payload format to webhook destinations."""

import sqlalchemy as sa
from alembic import op

revision = "146"
down_revision = "145"
branch_labels = None
depends_on = None


def upgrade():
    op.add_column("webhooks", sa.Column("name", sa.String(255), nullable=True))
    op.add_column(
        "webhooks",
        sa.Column("payload_format", sa.String(16), nullable=False, server_default="generic"),
    )


def downgrade():
    op.drop_column("webhooks", "payload_format")
    op.drop_column("webhooks", "name")
