# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ResourceNotFoundError
from app.repositories.skills.skill import SkillAuditEventRepository
from app.schemas.skills.skill import (
    SkillAuditEventRead,
    SkillAuditPageRead,
    SkillBinaryFileDiffRead,
    SkillDiffRead,
    SkillFileDiffRead,
    SkillVersionPageRead,
)
from app.services.skills.file_entries import (
    entry_sha256,
    entry_size,
    is_binary,
    is_executable,
    text_content,
)
from app.services.skills.skill_service import SkillService, build_version_read


class SkillHistoryService:
    def __init__(self, db: AsyncSession):
        self.skills = SkillService(db)
        self.events = SkillAuditEventRepository(db)

    async def list_versions(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        *,
        limit: int = 50,
        before_version: int | None = None,
    ) -> SkillVersionPageRead:
        skill = await self.skills._get_skill(workspace_id, slug)
        versions = await self.skills.versions.list_history(
            skill.id, limit=limit + 1, before_version=before_version
        )
        page = versions[:limit]
        return SkillVersionPageRead(
            items=[build_version_read(version) for version in page],
            next_before_version=page[-1].version if len(versions) > limit else None,
        )

    async def diff(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        from_version: int,
        to_version: int,
    ) -> SkillDiffRead:
        before = await self.skills.get_version(workspace_id, slug, from_version)
        after = await self.skills.get_version(workspace_id, slug, to_version)
        before_files = {file["path"]: file for file in before.files}
        after_files = {file["path"]: file for file in after.files}
        changes = []
        for path in sorted(before_files.keys() | after_files.keys()):
            old_file = before_files.get(path)
            new_file = after_files.get(path)
            # Entries are compared whole: the executable bit is part of one.
            if old_file == new_file:
                continue
            if old_file is None:
                change = "added"
            elif new_file is None:
                change = "deleted"
            else:
                change = "modified"
            changed = {
                "path": path,
                "change": change,
                "before_executable": old_file and is_executable(old_file),
                "after_executable": new_file and is_executable(new_file),
            }
            # Text that became binary, or the reverse, has no line diff either.
            if any(is_binary(file) for file in (old_file, new_file) if file):
                changes.append(
                    SkillBinaryFileDiffRead(
                        **changed,
                        binary=True,
                        before=None,
                        after=None,
                        before_sha256=old_file and entry_sha256(old_file),
                        after_sha256=new_file and entry_sha256(new_file),
                        before_size=old_file and entry_size(old_file),
                        after_size=new_file and entry_size(new_file),
                    )
                )
            else:
                changes.append(
                    SkillFileDiffRead(
                        **changed,
                        before=old_file and text_content(old_file),
                        after=new_file and text_content(new_file),
                    )
                )
        return SkillDiffRead(
            from_version=from_version, to_version=to_version, files=changes
        )

    async def list_events(
        self,
        workspace_id: uuid.UUID,
        slug: str,
        *,
        limit: int = 50,
        before_id: uuid.UUID | None = None,
    ) -> SkillAuditPageRead:
        skill = await self.skills._get_skill(workspace_id, slug)
        if before_id is not None:
            cursor = await self.events.get_by_id(before_id)
            if cursor is None or cursor.skill_id != skill.id:
                raise ResourceNotFoundError("Skill history cursor not found")
        events = await self.events.list_history(
            skill.id, limit=limit + 1, before_id=before_id
        )
        page = events[:limit]
        return SkillAuditPageRead(
            items=[SkillAuditEventRead.model_validate(event) for event in page],
            next_before_id=page[-1].id if len(events) > limit else None,
        )
