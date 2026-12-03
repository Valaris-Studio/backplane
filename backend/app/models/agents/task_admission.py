# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime, timedelta

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    Text,
    UniqueConstraint,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column
from sqlalchemy.types import JSON

from app.models.base import Base, UUIDMixin

# The role of a task's card hold, execution and context binding. Not
# reserved: a pipeline stage may carry the same name, so what makes a hold a
# task hold is the admission that names it, never the role alone.
TASK_ROLE = "task"

ADMISSION_ADMITTED = "admitted"
ADMISSION_STARTED = "started"
ADMISSION_EXPIRED = "expired"
# Reserved: no path in this slice writes it.
ADMISSION_SUPERSEDED = "superseded"

# Working phases are ordered: an attempt only ever moves forward through them.
ATTEMPT_NATIVE_TERMINAL = "native_terminal"
ATTEMPT_WORKING_PHASES = (
    "intent", "prepared", "spawned", "gateway", "session", "admission", "running",
    ATTEMPT_NATIVE_TERMINAL,
)
# The board considers a card worked on until the native turn ends or beats go quiet.
TASK_PRESENCE_WORKING_PHASES = frozenset(ATTEMPT_WORKING_PHASES) - {ATTEMPT_NATIVE_TERMINAL}
TASK_PRESENCE_FRESHNESS = timedelta(minutes=5)
ATTEMPT_UNRESOLVED = "unresolved"
ATTEMPT_QUARANTINED = "quarantined"
# Held: the native run's fate is unknown, so the lease and the execution stay.
ATTEMPT_HELD_PHASES = frozenset({ATTEMPT_UNRESOLVED, ATTEMPT_QUARANTINED})
ATTEMPT_SETTLED = "settled"
ATTEMPT_RESOLVED = "resolved"
ATTEMPT_ABANDONED_BEFORE_SPAWN = "abandoned_before_spawn"
ATTEMPT_REFUSED = "refused"
ATTEMPT_CLOSED_PHASES = frozenset(
    {ATTEMPT_SETTLED, ATTEMPT_RESOLVED, ATTEMPT_ABANDONED_BEFORE_SPAWN, ATTEMPT_REFUSED}
)

CANCEL_NONE = "none"
CANCEL_REQUESTED = "requested"
CANCEL_SENT_UNACKNOWLEDGED = "sent_unacknowledged"
CANCEL_ACKNOWLEDGED = "acknowledged"
CANCEL_FAILED = "failed"
# The attempt closed while a cancel was pending and nothing acknowledged it:
# the worker finished anyway, or a human resolved it. Never "cancelled".
CANCEL_SUPERSEDED = "superseded"
CANCEL_PENDING_STATES = frozenset({CANCEL_REQUESTED, CANCEL_SENT_UNACKNOWLEDGED})


def task_liveness_is_fresh(liveness_at: datetime, now: datetime) -> bool:
    return liveness_at >= now - TASK_PRESENCE_FRESHNESS


class TaskEnvironment(Base, UUIDMixin):
    """One physical place a task worker runs, registered by its operator.

    Container, checkout and runtime directory are each unique across the whole
    instance, not per workspace: two workspaces naming the same directory
    would otherwise run two tasks in it at once."""

    __tablename__ = "task_environments"
    __table_args__ = (
        UniqueConstraint("environment_key", name="uq_task_environments_key"),
        Index("uq_task_environments_container", "container", unique=True),
        Index("uq_task_environments_repo_host_path", "repo_host_path", unique=True),
        Index("uq_task_environments_runtime_dir", "runtime_dir", unique=True),
    )

    environment_key: Mapped[str] = mapped_column(String(128))
    # No cascade on purpose: deleting an agent must fail loudly rather than
    # silently destroy an environment that may be leased.
    agent_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("agents.id"), index=True
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    display_name: Mapped[str] = mapped_column(String(255))
    container: Mapped[str] = mapped_column(String(255))
    repo_host_path: Mapped[str] = mapped_column(String(1024))
    runtime_dir: Mapped[str] = mapped_column(String(1024))
    active: Mapped[bool] = mapped_column(Boolean, default=True, server_default="true")
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())


class TaskEnvironmentLease(Base, UUIDMixin):
    """Exclusive use of an environment by one admission until released.

    `admission_id` and `workspace_id` are evidence, not foreign keys, and the
    one-unreleased-lease rule is deliberately not workspace-scoped: the
    environment is one physical resource whoever asks for it."""

    __tablename__ = "task_environment_leases"
    __table_args__ = (
        UniqueConstraint("admission_id", name="uq_task_environment_leases_admission"),
        Index(
            "uq_task_environment_leases_unreleased",
            "environment_id",
            unique=True,
            postgresql_where=text("released_at IS NULL"),
            sqlite_where=text("released_at IS NULL"),
        ),
    )

    environment_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("task_environments.id"), index=True
    )
    admission_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    workspace_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    acquired_at: Mapped[datetime] = mapped_column(DateTime)
    released_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    release_reason: Mapped[str | None] = mapped_column(String(64), nullable=True)


class TaskAdmission(Base, UUIDMixin):
    """An operator's exact, frozen request to run one card as a task.

    `reservation_id` and `execution_id` are evidence, not foreign keys: the
    hold is swept and the execution may be reaped long after the admission
    recorded them, and neither may cascade into this record or be held alive
    by it. The rendered bodies are stored so an exact retry returns the same
    bytes even after the card or its notes changed."""

    __tablename__ = "task_admissions"
    __table_args__ = (
        UniqueConstraint("reservation_id", name="uq_task_admissions_reservation"),
        UniqueConstraint("execution_id", name="uq_task_admissions_execution"),
        UniqueConstraint(
            "created_by", "client_request_id", name="uq_task_admissions_request"
        ),
    )

    reservation_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    execution_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    workspace_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    board_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    card_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), index=True)
    git_repo_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    agent_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("agents.id"), index=True
    )
    created_by: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id")
    )
    # The agent linked to the calling key, NULL when its owner's own key called.
    caller_agent_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    environment_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("task_environments.id"), index=True
    )
    lease_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    base_branch: Mapped[str] = mapped_column(String(255))
    base_sha: Mapped[str] = mapped_column(String(40))
    # Same widths as agent_executions.provider and .model, which they become.
    provider: Mapped[str] = mapped_column(String(50))
    model: Mapped[str] = mapped_column(String(100))
    directive_paths: Mapped[list] = mapped_column(JSON)
    dependency_policy: Mapped[str] = mapped_column(String(32))
    card_effects: Mapped[str] = mapped_column(String(32))
    client_request_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    request_fingerprint: Mapped[str] = mapped_column(String(64))
    context_revision: Mapped[str] = mapped_column(String(64))
    # Identities and digests only; the bodies live in task_md and the bundle.
    context_manifest: Mapped[dict] = mapped_column(JSON)
    context_changed: Mapped[list | None] = mapped_column(JSON, nullable=True)
    task_md: Mapped[str] = mapped_column(Text)
    # The exact bytes the worker writes to disk, never re-serialized.
    context_bundle_json: Mapped[str] = mapped_column(Text)
    task_sha256: Mapped[str] = mapped_column(String(64))
    bundle_sha256: Mapped[str] = mapped_column(String(64))
    status: Mapped[str] = mapped_column(String(32))
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    expires_at: Mapped[datetime] = mapped_column(DateTime)
    started_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)

    @property
    def base(self) -> dict[str, str]:
        return {"branch": self.base_branch, "sha": self.base_sha}


class TaskAttempt(Base, UUIDMixin):
    """What one task execution's native worker run has durably reached, as the
    runner relayed it, and how it closed.

    Every id here is evidence, not a foreign key: the attempt is the record of
    what happened and must outlive, and never block the deletion of, the rows
    it names. At most one attempt exists per execution and per admission."""

    __tablename__ = "task_attempts"
    __table_args__ = (
        UniqueConstraint("execution_id", name="uq_task_attempts_execution"),
        UniqueConstraint("admission_id", name="uq_task_attempts_admission"),
        # One native run belongs to one attempt; attempts without one do not collide.
        Index(
            "uq_task_attempts_worker_run_id",
            "worker_run_id",
            unique=True,
            postgresql_where=text("worker_run_id IS NOT NULL"),
            sqlite_where=text("worker_run_id IS NOT NULL"),
        ),
    )

    execution_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    admission_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    # NULL only when a human resolved an execution whose runner never
    # recorded an intent: no launch ever identified itself.
    launch_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    workspace_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    board_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    card_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), index=True)
    agent_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), index=True)
    environment_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), index=True)
    lease_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))

    phase: Mapped[str] = mapped_column(String(32))
    phase_reason: Mapped[str | None] = mapped_column(String(64), nullable=True)

    # Copied from the admission at intent: what was delivered, not what the
    # runner later says it found.
    task_sha256: Mapped[str] = mapped_column(String(64))
    bundle_sha256: Mapped[str] = mapped_column(String(64))
    operator_config_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    query_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)

    # Native identities: written once, as the worker's marker first shows them.
    launch_pid: Mapped[int | None] = mapped_column(Integer, nullable=True)
    worker_run_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    gateway_instance_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    profile_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    authority_epoch: Mapped[int | None] = mapped_column(Integer, nullable=True)
    hermes_version: Mapped[str | None] = mapped_column(String(32), nullable=True)
    session_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    native_admission_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    execution_generation: Mapped[int | None] = mapped_column(Integer, nullable=True)

    settled_by: Mapped[str | None] = mapped_column(String(16), nullable=True)
    artifact_kind: Mapped[str | None] = mapped_column(String(32), nullable=True)
    artifact_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # The server's own digest of the stored artifact's canonical JSON, beside
    # the runner's digest of the file it read.
    artifact_stored_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    # Stored only once every host path in it is redacted.
    artifact: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    receipt: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    resolution_kind: Mapped[str | None] = mapped_column(String(32), nullable=True)
    # The worker's own word, kept as it came whatever status it maps to.
    outcome: Mapped[str | None] = mapped_column(String(64), nullable=True)
    patch_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    patch_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    status_sha256: Mapped[str | None] = mapped_column(String(64), nullable=True)
    status_bytes: Mapped[int | None] = mapped_column(Integer, nullable=True)
    acknowledgements: Mapped[list | None] = mapped_column(JSON, nullable=True)
    # Server-side facts about the close, e.g. an execution found already terminal.
    settlement: Mapped[dict | None] = mapped_column(JSON, nullable=True)

    cancel_state: Mapped[str] = mapped_column(
        String(24), default=CANCEL_NONE, server_default=CANCEL_NONE
    )
    cancel_requested_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
    cancel_requested_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    cancel_generation: Mapped[int | None] = mapped_column(Integer, nullable=True)
    cancel_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)

    evidence_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    resolver_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )

    # Server clock only; bumped by the liveness call alone.
    liveness_at: Mapped[datetime] = mapped_column(DateTime)
    created_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
    closed_at: Mapped[datetime | None] = mapped_column(DateTime, nullable=True)
