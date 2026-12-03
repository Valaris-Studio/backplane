# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""extend activity action enum with task_run

A task run leaves rows on its card so every member sees the
work begin, need attention, be asked to stop and finish, and the agent is
named by its credential. Those rows need a `task_run` member on
`activityaction`: a flat `updated` would erase what happened to the run.

ADDITIVE, and safe under Cloud Run rolling updates. `ALTER TYPE ... ADD VALUE`
is a metadata-only catalog change: it rewrites no table data and takes no lock
on `activities`. During a rolling update both code versions run against the
widened enum: the OLD code never emits the new value, and it reads no rows
carrying it because only the NEW code writes them. The reverse direction
(new code, old enum) never occurs: migrations run at container start, before
the new revision serves traffic.

Mirrors 097_add_loop_template_activity_enums.py, which mirrors 092, 066
and 008; all ran in production without incident. Non-transactional in
Postgres but idempotent on re-run via IF NOT EXISTS.

No dialect guard: like every activity-enum migration before it, this file is
Postgres-only by construction and the SQLite test suite builds its schema from
`Base.metadata.create_all`, never from alembic.

Revision ID: 134
Revises: 133
Create Date: 2026-11-06
"""

from alembic import op

revision = "134"
down_revision = "133"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("ALTER TYPE activityaction ADD VALUE IF NOT EXISTS 'task_run'")


def downgrade() -> None:
    # PostgreSQL cannot drop an enum value without rewriting every dependent
    # column, and rows already written with it would be orphaned. Leaving the
    # value in place is harmless: nothing emits it once the code is rolled
    # back. Same choice as 008, 066, 092 and 097.
    pass
