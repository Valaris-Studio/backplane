# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

from sqlalchemy import Row, and_, delete, exists, func, inspect, or_, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased, defer, selectinload, undefer

from app.models.skills.skill import (
    SKILL_VERSION_MUTABLE_FIELDS,
    BoardSkill,
    Skill,
    SkillAuditEvent,
    SkillBlob,
    SkillVersion,
    SkillVersionStatus,
)
from app.repositories.base import BaseRepository
from app.repositories.dialect_insert import conflict_aware_insert


MAX_HISTORY_FETCH_SIZE = 101

_any_version = aliased(SkillVersion)
# An emptied skill: every version it had was a draft that was discarded. Its
# row is kept so its version numbers are never issued again, it reads as gone,
# and whatever is created at its slug next takes the row over.
IS_EMPTIED = and_(
    Skill.archived_at.is_(None),
    ~exists().where(_any_version.skill_id == Skill.id),
)


class SkillRepository(BaseRepository[Skill]):
    model = Skill

    async def list_with_resolving_version(
        self, workspace_id: uuid.UUID, include_archived: bool = False
    ) -> list[Row]:
        """Each skill with the version that speaks for it in a listing
        (latest published, else newest, else NULL), then the stored status of
        its newest version and whether any version is still `proposed`.

        The version rides WITHOUT its `files`: a bundle is megabytes and a
        listing only needs what is mirrored beside it.
        """
        newest_version = (
            select(func.max(SkillVersion.version))
            .where(SkillVersion.skill_id == Skill.id)
            .correlate(Skill)
            .scalar_subquery()
        )
        newest = aliased(SkillVersion)
        newest_version_status = (
            select(newest.status)
            .where(newest.skill_id == Skill.id, newest.version == newest_version)
            .correlate(Skill)
            .scalar_subquery()
        )
        proposed = aliased(SkillVersion)
        has_proposed_version = exists().where(
            proposed.skill_id == Skill.id,
            proposed.status == SkillVersionStatus.proposed.value,
        )
        query = (
            select(Skill, SkillVersion, newest_version_status, has_proposed_version)
            .outerjoin(
                SkillVersion,
                and_(
                    SkillVersion.skill_id == Skill.id,
                    SkillVersion.version
                    == func.coalesce(Skill.latest_published_version, newest_version),
                ),
            )
            .where(Skill.workspace_id == workspace_id, ~IS_EMPTIED)
            .options(defer(SkillVersion.files, raiseload=True))
            .order_by(Skill.slug.asc())
        )
        if not include_archived:
            query = query.where(Skill.archived_at.is_(None))
        result = await self.db.execute(query)
        return list(result.all())

    async def get_by_slug(
        self, workspace_id: uuid.UUID, slug: str
    ) -> Skill | None:
        result = await self.db.execute(
            select(Skill).where(
                Skill.workspace_id == workspace_id, Skill.slug == slug, ~IS_EMPTIED
            )
        )
        return result.scalar_one_or_none()

    async def get_row_by_slug(
        self, workspace_id: uuid.UUID, slug: str
    ) -> Skill | None:
        """The row holding the slug, emptied or not."""
        result = await self.db.execute(
            select(Skill).where(
                Skill.workspace_id == workspace_id, Skill.slug == slug
            )
        )
        return result.scalar_one_or_none()

    async def is_emptied(self, skill_id: uuid.UUID) -> bool:
        return bool(
            await self.db.scalar(select(IS_EMPTIED).where(Skill.id == skill_id))
        )

    async def get_for_update(self, skill_id: uuid.UUID) -> Skill | None:
        """The skill row, locked until the transaction ends. Every writer that
        decides from `latest_published_version` reads it through here, so two
        of them cannot both act on the same latest.

        The row comes back emptied or not: a discard may have emptied it
        while this waited, which only a read made after the lock can tell.

        `populate_existing`: a row this session loaded before the lock was
        granted must take the locked values, not keep the ones it had.
        """
        result = await self.db.execute(
            select(Skill)
            .where(Skill.id == skill_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def get_detail_by_slug(
        self, workspace_id: uuid.UUID, slug: str
    ) -> Skill | None:
        # SkillRead nests version metadata and everything is lazy="raise" —
        # the detail path must eager-load or serialization raises. Metadata
        # only: every version's `files` together is the whole history's bytes.
        result = await self.db.execute(
            select(Skill)
            .where(
                Skill.workspace_id == workspace_id, Skill.slug == slug, ~IS_EMPTIED
            )
            .options(
                selectinload(Skill.versions).defer(SkillVersion.files, raiseload=True)
            )
        )
        return result.scalar_one_or_none()

    async def get_detail_by_id(self, skill_id: uuid.UUID) -> Skill | None:
        """Loaded as `get_detail_by_slug` loads, emptied or not, and fresh:
        whatever this session loaded of the row before is replaced."""
        result = await self.db.execute(
            select(Skill)
            .where(Skill.id == skill_id)
            .options(
                selectinload(Skill.versions).defer(SkillVersion.files, raiseload=True)
            )
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def get_detail_by_origin(
        self, workspace_id: uuid.UUID, origin: str
    ) -> Skill | None:
        """Loaded as `get_detail_by_slug` loads. Nothing keeps an origin
        unique in a workspace: of several skills the oldest answers."""
        result = await self.db.execute(
            select(Skill)
            .where(Skill.workspace_id == workspace_id, Skill.origin == origin)
            .options(
                selectinload(Skill.versions).defer(SkillVersion.files, raiseload=True)
            )
            .order_by(Skill.created_at.asc(), Skill.id.asc())
            .limit(1)
        )
        return result.scalar_one_or_none()


class SkillVersionRepository(BaseRepository[SkillVersion]):
    model = SkillVersion

    async def update(self, instance: SkillVersion, **kwargs) -> SkillVersion:
        immutable_fields = kwargs.keys() - SKILL_VERSION_MUTABLE_FIELDS
        if immutable_fields:
            raise ValueError(f"Skill revision fields are immutable: {', '.join(sorted(immutable_fields))}")
        return await super().update(instance, **kwargs)

    async def delete(self, instance: SkillVersion) -> None:
        raise ValueError("Skill revisions are immutable")

    async def delete_by_id(self, id: uuid.UUID) -> None:
        raise ValueError("Skill revisions are immutable")

    async def discard_draft(self, draft: SkillVersion) -> bool:
        """The single exception to "revisions are immutable": a draft was
        never published, never served to a runner and never approved, so
        removing it rewrites no history anyone relied on. Its number is not
        issued again (`skills.version_high_water`).

        A Core DELETE that names the status, so it passes the ORM delete
        guard on purpose and can remove nothing but a row that is still a
        draft in the database. Returns whether a row went.
        """
        deleted = await self.db.execute(
            delete(SkillVersion)
            .where(
                SkillVersion.id == draft.id,
                SkillVersion.status == SkillVersionStatus.draft.value,
            )
            # The session is told below, and only when the database agreed.
            .execution_options(synchronize_session=False)
        )
        if deleted.rowcount == 0:
            return False
        self.db.expunge(draft)
        return True

    async def list_history(
        self, skill_id: uuid.UUID, *, limit: int = 50, before_version: int | None = None
    ) -> list[SkillVersion]:
        if not 1 <= limit <= MAX_HISTORY_FETCH_SIZE:
            raise ValueError(f"History limit must be between 1 and {MAX_HISTORY_FETCH_SIZE}")
        query = (
            select(SkillVersion)
            .where(SkillVersion.skill_id == skill_id)
            .options(defer(SkillVersion.files, raiseload=True))
        )
        if before_version is not None:
            query = query.where(SkillVersion.version < before_version)
        result = await self.db.scalars(query.order_by(SkillVersion.version.desc()).limit(limit))
        return list(result.all())

    async def load_files(self, versions: list[SkillVersion]) -> None:
        """Fill in `files` on the rows loaded without it, in one query."""
        without_files = [
            version.id for version in versions if "files" in inspect(version).unloaded
        ]
        if not without_files:
            return
        await self.db.scalars(
            select(SkillVersion)
            .where(SkillVersion.id.in_(without_files))
            .options(undefer(SkillVersion.files))
            .execution_options(populate_existing=True)
        )

    async def get_by_number(
        self, skill_id: uuid.UUID, version: int
    ) -> SkillVersion | None:
        result = await self.db.execute(
            select(SkillVersion).where(
                SkillVersion.skill_id == skill_id, SkillVersion.version == version
            )
        )
        return result.scalar_one_or_none()

    async def has_draft_by(self, skill_id: uuid.UUID, user_id: uuid.UUID) -> bool:
        return bool(
            await self.db.scalar(
                select(
                    exists().where(
                        SkillVersion.skill_id == skill_id,
                        SkillVersion.created_by_user_id == user_id,
                        SkillVersion.status == SkillVersionStatus.draft.value,
                    )
                )
            )
        )

    async def get_proposed_by_hash(
        self, skill_id: uuid.UUID, content_hash: str
    ) -> SkillVersion | None:
        result = await self.db.execute(
            select(SkillVersion)
            .where(
                SkillVersion.skill_id == skill_id,
                SkillVersion.content_hash == content_hash,
                SkillVersion.status == "proposed",
            )
            .order_by(SkillVersion.version.desc())
        )
        return result.scalars().first()

    async def max_version(self, skill_id: uuid.UUID) -> int:
        """The highest version number the skill ever issued, 0 when it issued
        none. A discarded draft's number counts: it is never issued again."""
        high_water = await self.db.scalar(
            select(Skill.version_high_water).where(Skill.id == skill_id)
        )
        # Not the mark alone: during a rolling deploy the previous release
        # issues numbers without raising it.
        newest_existing = await self.newest_version_below(skill_id)
        return max(high_water or 0, newest_existing or 0)

    async def newest_version_below(
        self, skill_id: uuid.UUID, version: int | None = None
    ) -> int | None:
        """The highest version number that exists, below `version` when one
        is given."""
        query = select(func.max(SkillVersion.version)).where(
            SkillVersion.skill_id == skill_id
        )
        if version is not None:
            query = query.where(SkillVersion.version < version)
        return await self.db.scalar(query)

    async def count_for_skill(self, skill_id: uuid.UUID) -> int:
        return await self.db.scalar(
            select(func.count())
            .select_from(SkillVersion)
            .where(SkillVersion.skill_id == skill_id)
        )


class SkillAuditEventRepository(BaseRepository[SkillAuditEvent]):
    model = SkillAuditEvent

    async def update(self, instance: SkillAuditEvent, **kwargs) -> SkillAuditEvent:
        raise ValueError("Skill audit history is append-only")

    async def delete(self, instance: SkillAuditEvent) -> None:
        raise ValueError("Skill audit history is append-only")

    async def delete_by_id(self, id: uuid.UUID) -> None:
        raise ValueError("Skill audit history is append-only")

    async def list_history(
        self, skill_id: uuid.UUID, *, limit: int = 50, before_id: uuid.UUID | None = None
    ) -> list[SkillAuditEvent]:
        if not 1 <= limit <= MAX_HISTORY_FETCH_SIZE:
            raise ValueError(f"History limit must be between 1 and {MAX_HISTORY_FETCH_SIZE}")
        query = select(SkillAuditEvent).where(SkillAuditEvent.skill_id == skill_id)
        if before_id is not None:
            cursor = await self.db.scalar(select(SkillAuditEvent).where(
                SkillAuditEvent.skill_id == skill_id, SkillAuditEvent.id == before_id
            ))
            if cursor is None:
                return []
            query = query.where(or_(
                SkillAuditEvent.created_at < cursor.created_at,
                and_(SkillAuditEvent.created_at == cursor.created_at, SkillAuditEvent.id < cursor.id),
            ))
        result = await self.db.scalars(query.order_by(
            SkillAuditEvent.created_at.desc(), SkillAuditEvent.id.desc()
        ).limit(limit))
        return list(result.all())


class SkillBlobRepository:
    """Binary skill files by (workspace, digest). Rows are only ever added."""

    def __init__(self, db: AsyncSession):
        self.db = db

    async def put(
        self, workspace_id: uuid.UUID, payloads_by_digest: dict[str, bytes]
    ) -> None:
        """Idempotent: a digest the workspace already holds is left as it is.

        Rows go in digest order, so two transactions storing the same blobs
        take their row locks in the same order and cannot deadlock."""
        if not payloads_by_digest:
            return
        await self.db.execute(
            conflict_aware_insert(self.db, SkillBlob).on_conflict_do_nothing(
                index_elements=["workspace_id", "sha256"]
            ),
            [
                {
                    "workspace_id": workspace_id,
                    "sha256": digest,
                    "size": len(payload),
                    "payload": payload,
                }
                for digest, payload in sorted(payloads_by_digest.items())
            ],
        )

    async def sizes_by_digest(
        self, workspace_id: uuid.UUID, digests: set[str]
    ) -> dict[str, int]:
        """The digests this workspace holds, with their sizes. Selects no
        `payload`: this answers listings and reference checks."""
        if not digests:
            return {}
        rows = await self.db.execute(
            select(SkillBlob.sha256, SkillBlob.size).where(
                SkillBlob.workspace_id == workspace_id, SkillBlob.sha256.in_(digests)
            )
        )
        return {digest: size for digest, size in rows}

    async def payloads_by_digest(
        self, workspace_id: uuid.UUID, digests: set[str]
    ) -> dict[str, bytes]:
        if not digests:
            return {}
        rows = await self.db.execute(
            select(SkillBlob.sha256, SkillBlob.payload).where(
                SkillBlob.workspace_id == workspace_id, SkillBlob.sha256.in_(digests)
            )
        )
        return {digest: payload for digest, payload in rows}


class BoardSkillRepository(BaseRepository[BoardSkill]):
    model = BoardSkill

    async def get_binding(
        self, board_id: uuid.UUID, skill_id: uuid.UUID
    ) -> BoardSkill | None:
        result = await self.db.execute(
            select(BoardSkill).where(
                BoardSkill.board_id == board_id, BoardSkill.skill_id == skill_id
            )
        )
        return result.scalar_one_or_none()

    async def delete_for_skill(self, skill_id: uuid.UUID) -> None:
        await self.db.execute(delete(BoardSkill).where(BoardSkill.skill_id == skill_id))

    async def list_for_board(self, board_id: uuid.UUID) -> list[Row]:
        """EVERY binding row with the version it WOULD resolve to.

        The outer join is the whole point: unlike the effective set, a binding
        that resolves to nothing (draft-only, unpinned, or pinned at a
        non-published version) still comes back, with a NULL resolved version
        row — an operator has to see the bind they made. The whole version row
        rides so the caller can read its manifest.
        """
        resolved = func.coalesce(
            BoardSkill.pinned_version, Skill.latest_published_version
        )
        result = await self.db.execute(
            select(Skill, BoardSkill, SkillVersion)
            .join(BoardSkill, BoardSkill.skill_id == Skill.id)
            .outerjoin(
                SkillVersion,
                and_(
                    SkillVersion.skill_id == Skill.id,
                    SkillVersion.version == resolved,
                    SkillVersion.status == SkillVersionStatus.published.value,
                ),
            )
            .where(BoardSkill.board_id == board_id, ~IS_EMPTIED)
            .order_by(Skill.slug.asc())
        )
        return list(result.all())

    async def list_effective_for_board(
        self, board_id: uuid.UUID
    ) -> list[Row]:
        """Enabled bindings resolved to their effective version row.

        The resolved version is `pinned_version` when set, else the skill's
        `latest_published_version`; the inner join to `skill_versions` is what
        excludes a binding that resolves to nothing (draft-only, unpinned).
        The join also requires a published row, so a pin at a non-published
        version drops out instead of falling back to another version.
        """
        resolved = func.coalesce(
            BoardSkill.pinned_version, Skill.latest_published_version
        )
        result = await self.db.execute(
            select(Skill, BoardSkill, SkillVersion)
            .join(BoardSkill, BoardSkill.skill_id == Skill.id)
            .join(
                SkillVersion,
                and_(
                    SkillVersion.skill_id == Skill.id,
                    SkillVersion.version == resolved,
                    SkillVersion.status == SkillVersionStatus.published.value,
                ),
            )
            .where(BoardSkill.board_id == board_id, BoardSkill.enabled.is_(True))
            .order_by(Skill.slug.asc())
        )
        return list(result.all())
