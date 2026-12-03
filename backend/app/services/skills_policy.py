# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.workspace import WorkspaceRole
from app.models.workspace_config import SKILLS_POLICY_TRUSTED_TEAM, WorkspaceConfig


async def role_may_write_skills(
    db: AsyncSession, workspace_id: uuid.UUID, role: WorkspaceRole
) -> bool:
    """The one answer to "may this role author, publish, bind or approve
    skills here": admins always, members only while the workspace's skills
    policy is `trusted_team`, viewers never. Says nothing about the
    credential: agent-linked keys are refused by the callers."""
    if role in (WorkspaceRole.owner, WorkspaceRole.admin):
        return True
    if role != WorkspaceRole.member:
        return False
    # A workspace with no config row is on the default policy, `reviewed`.
    skills_policy = await db.scalar(
        select(WorkspaceConfig.skills_policy).where(
            WorkspaceConfig.workspace_id == workspace_id
        )
    )
    return skills_policy == SKILLS_POLICY_TRUSTED_TEAM
