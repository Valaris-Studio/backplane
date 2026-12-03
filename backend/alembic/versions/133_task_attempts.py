# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""task attempts

One fenced, forward-only record per task execution of what the native worker
run has durably reached, the intent to cancel it, and how it closed.

Additive and rolling-safe: one new table the previous release never reads.
No column is a foreign key: every id is evidence of what happened, so the
attempt outlives the rows it names and never blocks or cascades from their
deletion. execution_id and admission_id are each unique: one execution, one
admission, at most one attempt; and one native run id belongs to one attempt.

Mirrors 132 (task admissions) for the create_table shape.

Revision ID: 133
Revises: 132
Create Date: 2026-11-06
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "133"
down_revision = "132"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "task_attempts",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("execution_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("admission_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("launch_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("board_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("card_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("agent_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("environment_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("lease_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("phase", sa.String(32), nullable=False),
        sa.Column("phase_reason", sa.String(64), nullable=True),
        sa.Column("task_sha256", sa.String(64), nullable=False),
        sa.Column("bundle_sha256", sa.String(64), nullable=False),
        sa.Column("operator_config_sha256", sa.String(64), nullable=True),
        sa.Column("query_sha256", sa.String(64), nullable=True),
        sa.Column("launch_pid", sa.Integer(), nullable=True),
        sa.Column("worker_run_id", sa.String(64), nullable=True),
        sa.Column("gateway_instance_id", sa.String(128), nullable=True),
        sa.Column("profile_id", sa.String(128), nullable=True),
        sa.Column("authority_epoch", sa.Integer(), nullable=True),
        sa.Column("hermes_version", sa.String(32), nullable=True),
        sa.Column("session_id", sa.String(128), nullable=True),
        sa.Column("native_admission_id", sa.String(128), nullable=True),
        sa.Column("execution_generation", sa.Integer(), nullable=True),
        sa.Column("settled_by", sa.String(16), nullable=True),
        sa.Column("artifact_kind", sa.String(32), nullable=True),
        sa.Column("artifact_sha256", sa.String(64), nullable=True),
        sa.Column("artifact_stored_sha256", sa.String(64), nullable=True),
        sa.Column("artifact", sa.JSON(), nullable=True),
        sa.Column("receipt", sa.JSON(), nullable=True),
        sa.Column("resolution_kind", sa.String(32), nullable=True),
        sa.Column("outcome", sa.String(64), nullable=True),
        sa.Column("patch_sha256", sa.String(64), nullable=True),
        sa.Column("patch_bytes", sa.Integer(), nullable=True),
        sa.Column("status_sha256", sa.String(64), nullable=True),
        sa.Column("status_bytes", sa.Integer(), nullable=True),
        sa.Column("acknowledgements", sa.JSON(), nullable=True),
        sa.Column("settlement", sa.JSON(), nullable=True),
        sa.Column("cancel_state", sa.String(24), nullable=False, server_default="none"),
        sa.Column("cancel_requested_at", sa.DateTime(), nullable=True),
        sa.Column("cancel_requested_by", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("cancel_generation", sa.Integer(), nullable=True),
        sa.Column("cancel_reason", sa.String(255), nullable=True),
        sa.Column("evidence_note", sa.Text(), nullable=True),
        sa.Column("resolver_user_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("liveness_at", sa.DateTime(), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
        ),
        sa.Column(
            "updated_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("closed_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("execution_id", name="uq_task_attempts_execution"),
        sa.UniqueConstraint("admission_id", name="uq_task_attempts_admission"),
    )
    for column in ("card_id", "agent_id", "environment_id"):
        op.create_index("ix_task_attempts_" + column, "task_attempts", [column])
    op.create_index(
        "uq_task_attempts_worker_run_id",
        "task_attempts",
        ["worker_run_id"],
        unique=True,
        postgresql_where=sa.text("worker_run_id IS NOT NULL"),
        sqlite_where=sa.text("worker_run_id IS NOT NULL"),
    )


def downgrade() -> None:
    op.drop_table("task_attempts")
