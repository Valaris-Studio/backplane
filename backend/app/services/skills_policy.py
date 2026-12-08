# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

from sqlalchemy import literal, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.workspace import WorkspaceRole
from app.repositories.workspace_config import skill_writer_predicate


async def role_may_write_skills(
    db: AsyncSession, workspace_id: uuid.UUID, role: WorkspaceRole
) -> bool:
    """The one answer to "may this role author, publish, bind or approve
    skills here": admins always, members only while the workspace's skills
    policy is `trusted_team`, viewers never. Says nothing about the
    credential: agent-linked keys are refused by the callers."""
    return bool(
        await db.scalar(select(skill_writer_predicate(literal(role), workspace_id)))
    )
