# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import enum
import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    CHAR,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    LargeBinary,
    String,
    Text,
    UniqueConstraint,
    event,
    func,
    inspect,
    true,
)
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column, object_session, relationship
from sqlalchemy.types import JSON

from app.models.base import Base, TimestampMixin, UUIDMixin


class SkillVersionStatus(str, enum.Enum):
    """Service-layer vocabulary for `SkillVersion.status`.

    The column stays VARCHAR + CHECK rather than a native enum: widening the
    set later costs an in-place constraint swap instead of an ALTER TYPE,
    which is not transactional-rollback friendly on PostgreSQL.
    """

    draft = "draft"
    proposed = "proposed"
    published = "published"
    rejected = "rejected"


SKILL_VERSION_STATUSES = tuple(s.value for s in SkillVersionStatus)

MAX_SKILL_FILE_BYTES = 512 * 1024


class Skill(Base, UUIDMixin, TimestampMixin):
    """A workspace-scoped SKILL.md bundle identity.

    The registry stores bundles verbatim (open standard — Backplane defines no
    frontmatter keys of its own) and only answers "which skills, which
    version"; it never executes, renders, or interprets them. `name` and
    `description` mirror the root SKILL.md frontmatter, which is authoritative.
    """

    __tablename__ = "skills"
    __table_args__ = (
        UniqueConstraint("workspace_id", "slug", name="uq_skills_workspace_slug"),
        Index("ix_skills_workspace", "workspace_id"),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("workspaces.id", ondelete="CASCADE")
    )
    slug: Mapped[str] = mapped_column(String(255))
    name: Mapped[str] = mapped_column(String(255))
    description: Mapped[str] = mapped_column(Text, default="")
    # NULL until the first publish — what an unpinned binding resolves to.
    latest_published_version: Mapped[int | None] = mapped_column(
        Integer, nullable=True
    )
    # Catalog/initial-proposal origin hint, never an authorization grant.
    origin: Mapped[str | None] = mapped_column(String(255), nullable=True)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # Soft-archive (house rule: a skill row is never hard-deleted). Set = hidden
    # from the default listing and closed to NEW attachment points; existing
    # bindings, detail, and history keep working.
    archived_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    archived_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # The last on-demand comparison of an imported skill with its source.
    # NULL until one ran.
    upstream_check: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # The highest version number this skill ever issued. A discarded draft's
    # number stays at or below it, so it is not issued again. During a rolling
    # deploy an older replica, which does not know the mark, can still issue a
    # number at or below it: the next number is taken above both the mark and
    # the newest version.
    version_high_water: Mapped[int] = mapped_column(
        Integer, default=0, server_default="0"
    )

    # passive_deletes: the DB CASCADE owns removal, so a delete never
    # force-loads this lazy="raise" collection during flush.
    versions: Mapped[list["SkillVersion"]] = relationship(
        "SkillVersion",
        lazy="raise",
        order_by="SkillVersion.version",
        cascade="all, delete-orphan",
        passive_deletes=True,
    )


class SkillVersion(Base, UUIDMixin, TimestampMixin):
    """An immutable snapshot of a skill's files at one version number.

    Only `status` and `approval_id` ever change. A draft is the one row that
    can be removed (`SkillVersionRepository.discard_draft`), and its number is
    never issued again.
    """

    __tablename__ = "skill_versions"
    __table_args__ = (
        UniqueConstraint("skill_id", "version", name="uq_skill_versions_skill_version"),
        CheckConstraint(
            "status IN ('draft', 'proposed', 'published', 'rejected')",
            name="ck_skill_versions_status",
        ),
    )

    skill_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("skills.id", ondelete="CASCADE"), index=True
    )
    version: Mapped[int] = mapped_column(Integer)
    # The verbatim bundle: [{"path": ..., "content": ...}, ...]; an entry
    # also carries `"executable": true` when the file is to be run directly.
    # A binary file has no `content`: its entry is {"path", "sha256", "size",
    # "binary": true} and its bytes are the `skill_blobs` row of that digest.
    files: Mapped[list] = mapped_column(JSON)
    # The manifest's `toolsets` ids as declared, mirrored at write so a
    # listing never opens `files`. NULL on rows written before the column:
    # those are read from their manifest.
    declared_toolsets: Mapped[list | None] = mapped_column(JSON, nullable=True)
    status: Mapped[str] = mapped_column(String(16))
    created_by_user_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    created_by_agent_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("agents.id", ondelete="SET NULL"), nullable=True
    )
    # Bare UUID, no FK — approvals arrive with the proposals flow (W2) and the
    # reference must survive approval-row cleanup.
    approval_id: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), nullable=True
    )
    content_hash: Mapped[str] = mapped_column(String(64))
    base_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    provenance: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    # Snapshot references survive cleanup of their source rows.
    source_board_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    source_card_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    source_execution_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)
    delegation_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True), nullable=True)


class SkillBlob(Base):
    """The bytes of a binary skill file, stored once per workspace and digest.

    Never updated or deleted: blobs are shared by digest, so a row a
    discarded draft referenced may be referenced by another version too.
    """

    __tablename__ = "skill_blobs"
    __table_args__ = (
        CheckConstraint(
            f"size > 0 AND size <= {MAX_SKILL_FILE_BYTES}",
            name="ck_skill_blobs_size",
        ),
    )

    workspace_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("workspaces.id", ondelete="CASCADE"),
        primary_key=True,
    )
    sha256: Mapped[str] = mapped_column(CHAR(64), primary_key=True)
    size: Mapped[int] = mapped_column(Integer)
    payload: Mapped[bytes] = mapped_column(LargeBinary)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )


SKILL_VERSION_MUTABLE_FIELDS = frozenset({"status", "approval_id"})


@event.listens_for(SkillVersion, "before_update")
def prevent_revision_rewrite(mapper, connection, revision):
    state = inspect(revision)
    for attribute in state.mapper.column_attrs:
        if (
            attribute.key not in SKILL_VERSION_MUTABLE_FIELDS
            and state.attrs[attribute.key].history.has_changes()
        ):
            raise ValueError(f"Skill revision {attribute.key} is immutable")


@event.listens_for(SkillVersion, "before_delete")
def prevent_revision_delete(mapper, connection, revision):
    session = object_session(revision)
    if session is not None and any(
        isinstance(parent, Skill) and parent.id == revision.skill_id
        for parent in session.deleted
    ):
        return
    raise ValueError("Skill revisions are immutable")


class SkillAuditEvent(Base, UUIDMixin):
    __tablename__ = "skill_audit_events"
    __table_args__ = (
        Index("ix_skill_audit_events_history", "skill_id", "created_at", "id"),
    )

    skill_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True), ForeignKey("skills.id", ondelete="CASCADE")
    )
    version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    event_type: Mapped[str] = mapped_column(String(64))
    actor: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    details: Mapped[dict | None] = mapped_column(JSON, nullable=True)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        default=lambda: datetime.now(timezone.utc),
        server_default=func.now(),
    )


@event.listens_for(SkillAuditEvent, "before_update")
@event.listens_for(SkillAuditEvent, "before_delete")
def prevent_audit_mutation(mapper, connection, audit):
    raise ValueError("Skill audit history is append-only")


class BoardSkill(Base):
    """A "board uses skill" binding.

    Composite PK = natural key + idempotency: a board binds a skill at most
    once, and a second PUT updates the row in place. CASCADE both sides so
    deleting either parent removes the binding.
    """

    __tablename__ = "board_skills"

    board_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("boards.id", ondelete="CASCADE"),
        primary_key=True,
    )
    skill_id: Mapped[uuid.UUID] = mapped_column(
        UUID(as_uuid=True),
        ForeignKey("skills.id", ondelete="CASCADE"),
        primary_key=True,
        index=True,
    )
    enabled: Mapped[bool] = mapped_column(
        Boolean, default=True, server_default=true()
    )
    # NULL = track the skill's latest published version.
    pinned_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    # RESERVED for v2 role-scoped bindings — carried, never populated by v1.
    role: Mapped[str | None] = mapped_column(String(64), nullable=True)
    bound_by: Mapped[uuid.UUID | None] = mapped_column(
        UUID(as_uuid=True), ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    bound_at: Mapped[datetime] = mapped_column(DateTime, server_default=func.now())
