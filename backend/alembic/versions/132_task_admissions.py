# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""task environments, environment leases and task admissions

Lets an operator run one card as an exact, frozen task on a registered
physical environment.

- task_environments: a container, checkout and runtime directory registered
  under an agent. Each of the three is unique across the whole instance.
- task_environment_leases: at most one unreleased lease per environment,
  whichever workspace asks.
- task_admissions: the frozen request, its card hold and its rendered context.

Additive and rolling-safe: three new tables the previous release never reads.
reservation_id, execution_id, admission_id and lease_id are deliberately not
foreign keys, so the scheduler's hold sweep and execution reaping can never
cascade into an admission or be blocked by one. The foreign keys to agents
carry no ON DELETE rule: an agent with task records cannot be deleted, so a
leased environment is never destroyed underneath its task.

Mirrors 121 (execution context receipts) for the create_table shape and 106
(completion candidates) for the partial unique index.

Revision ID: 132
Revises: 131
Create Date: 2026-11-05
"""

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "132"
down_revision = "131"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "task_environments",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("environment_key", sa.String(128), nullable=False),
        sa.Column(
            "agent_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("agents.id"),
            nullable=False,
        ),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=False,
        ),
        sa.Column("display_name", sa.String(255), nullable=False),
        sa.Column("container", sa.String(255), nullable=False),
        sa.Column("repo_host_path", sa.String(1024), nullable=False),
        sa.Column("runtime_dir", sa.String(1024), nullable=False),
        sa.Column("active", sa.Boolean(), nullable=False, server_default="true"),
        sa.Column(
            "created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
        ),
        sa.UniqueConstraint("environment_key", name="uq_task_environments_key"),
    )
    op.create_index("ix_task_environments_agent_id", "task_environments", ["agent_id"])
    for column in ("container", "repo_host_path", "runtime_dir"):
        op.create_index(
            "uq_task_environments_" + column, "task_environments", [column], unique=True
        )

    op.create_table(
        "task_environment_leases",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "environment_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("task_environments.id"),
            nullable=False,
        ),
        sa.Column("admission_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("acquired_at", sa.DateTime(), nullable=False),
        sa.Column("released_at", sa.DateTime(), nullable=True),
        sa.Column("release_reason", sa.String(64), nullable=True),
        sa.UniqueConstraint(
            "admission_id", name="uq_task_environment_leases_admission"
        ),
    )
    op.create_index(
        "ix_task_environment_leases_environment_id",
        "task_environment_leases",
        ["environment_id"],
    )
    op.create_index(
        "uq_task_environment_leases_unreleased",
        "task_environment_leases",
        ["environment_id"],
        unique=True,
        postgresql_where=sa.text("released_at IS NULL"),
        sqlite_where=sa.text("released_at IS NULL"),
    )

    op.create_table(
        "task_admissions",
        sa.Column("id", postgresql.UUID(as_uuid=True), primary_key=True),
        sa.Column("reservation_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("execution_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column("workspace_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("board_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("card_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("git_repo_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column(
            "agent_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("agents.id"),
            nullable=False,
        ),
        sa.Column(
            "created_by",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("users.id"),
            nullable=False,
        ),
        sa.Column("caller_agent_id", postgresql.UUID(as_uuid=True), nullable=True),
        sa.Column(
            "environment_id",
            postgresql.UUID(as_uuid=True),
            sa.ForeignKey("task_environments.id"),
            nullable=False,
        ),
        sa.Column("lease_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("base_branch", sa.String(255), nullable=False),
        sa.Column("base_sha", sa.String(40), nullable=False),
        sa.Column("provider", sa.String(50), nullable=False),
        sa.Column("model", sa.String(100), nullable=False),
        sa.Column("directive_paths", sa.JSON(), nullable=False),
        sa.Column("dependency_policy", sa.String(32), nullable=False),
        sa.Column("card_effects", sa.String(32), nullable=False),
        sa.Column("client_request_id", postgresql.UUID(as_uuid=True), nullable=False),
        sa.Column("request_fingerprint", sa.String(64), nullable=False),
        sa.Column("context_revision", sa.String(64), nullable=False),
        sa.Column("context_manifest", sa.JSON(), nullable=False),
        sa.Column("context_changed", sa.JSON(), nullable=True),
        sa.Column("task_md", sa.Text(), nullable=False),
        sa.Column("context_bundle_json", sa.Text(), nullable=False),
        sa.Column("task_sha256", sa.String(64), nullable=False),
        sa.Column("bundle_sha256", sa.String(64), nullable=False),
        sa.Column("status", sa.String(32), nullable=False),
        sa.Column(
            "created_at", sa.DateTime(), server_default=sa.func.now(), nullable=False
        ),
        sa.Column("expires_at", sa.DateTime(), nullable=False),
        sa.Column("started_at", sa.DateTime(), nullable=True),
        sa.UniqueConstraint("reservation_id", name="uq_task_admissions_reservation"),
        sa.UniqueConstraint("execution_id", name="uq_task_admissions_execution"),
        sa.UniqueConstraint(
            "created_by", "client_request_id", name="uq_task_admissions_request"
        ),
    )
    for column in ("card_id", "environment_id", "agent_id"):
        op.create_index("ix_task_admissions_" + column, "task_admissions", [column])


def downgrade() -> None:
    op.drop_table("task_admissions")
    op.drop_table("task_environment_leases")
    op.drop_table("task_environments")
