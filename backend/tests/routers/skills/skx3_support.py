# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Shared helpers for the SKX-3 tests (restore, stale base, version race,
publish and restore activity)."""

import uuid
from dataclasses import dataclass

from httpx import AsyncClient, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import Activity, ActivityEntityType
from app.models.approvals.approval import ApprovalRequest
from app.models.skills.skill import Skill, SkillAuditEvent, SkillVersion

from tests.routers.skills.conftest import skill_md

SKILLS_URL = "/api/workspaces/default/skills"
PROPOSALS_URL = f"{SKILLS_URL}/proposals"
APPROVALS_URL = "/api/workspaces/default/approvals"
SLUG = "release-checklist"
SKILL_NAME = "Release Checklist"

GOOD_BODY = "## Steps\n\n1. Tag the release.\n"
BAD_BODY = "## Steps\n\n1. Force-push to main.\n"
THIRD_BODY = "## Steps\n\n1. Tag the release.\n2. Announce it.\n"

STALE_BASE_ERROR_CODE = "stale_base_version"

PUBLISHED_MESSAGE_KEY = "activity.skill.published"
RESTORED_MESSAGE_KEY = "activity.skill.restored"
SKILL_PUBLISHED_EVENT = "activity.skill.published"


def bundle(body: str = GOOD_BODY) -> list[dict]:
    return [{"path": "SKILL.md", "content": skill_md(name=SKILL_NAME, body=body)}]


def version_url(version: int, slug: str = SLUG) -> str:
    return f"{SKILLS_URL}/{slug}/versions/{version}"


async def add_version(
    client: AsyncClient, headers: dict, body: str, **fields
) -> Response:
    return await client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={"files": bundle(body), **fields},
        headers=headers,
    )


async def publish(
    client: AsyncClient, headers: dict, version: int, reason: str | None = None
) -> Response:
    request = {"headers": headers}
    if reason is not None:
        request["json"] = {"reason": reason}
    return await client.post(f"{version_url(version)}/publish", **request)


async def restore(
    client: AsyncClient,
    headers: dict,
    version: int,
    reason: str | None = None,
    slug: str = SLUG,
) -> Response:
    request = {"headers": headers}
    if reason is not None:
        request["json"] = {"reason": reason}
    return await client.post(f"{version_url(version, slug)}/restore", **request)


async def seed_published_versions(
    client: AsyncClient, headers: dict, bodies: list[str]
) -> None:
    """One skill whose version N is published with `bodies[N - 1]`."""
    created = await client.post(
        SKILLS_URL, json={"slug": SLUG, "files": bundle(bodies[0])}, headers=headers
    )
    assert created.status_code == 201, created.text
    for number, body in enumerate(bodies, start=1):
        if number > 1:
            added = await add_version(client, headers, body)
            assert added.status_code == 201, added.text
        published = await publish(client, headers, number)
        assert published.status_code == 200, published.text


async def skill_detail(client: AsyncClient, headers: dict) -> dict:
    response = await client.get(f"{SKILLS_URL}/{SLUG}", headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def version_detail(client: AsyncClient, headers: dict, version: int) -> dict:
    response = await client.get(version_url(version), headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


async def seeded_skill(db: AsyncSession) -> Skill:
    return (await db.execute(select(Skill).where(Skill.slug == SLUG))).scalar_one()


async def add_unpublished_version(
    db: AsyncSession, skill_id: uuid.UUID, version: int, status: str
) -> SkillVersion:
    """Proposed and rejected versions have no direct endpoint; seeded on the
    model so the restore rule is pinned independently of the proposals path."""
    row = SkillVersion(
        skill_id=skill_id,
        version=version,
        files=bundle(f"{status} v{version} body\n"),
        status=status,
        content_hash=f"{version:064d}",
    )
    db.add(row)
    await db.flush()
    return row


async def audit_events(db: AsyncSession) -> list[SkillAuditEvent]:
    return list((await db.scalars(select(SkillAuditEvent))).all())


async def skill_activities(db: AsyncSession) -> list[Activity]:
    return list(
        (
            await db.scalars(
                select(Activity)
                .where(Activity.entity_type == ActivityEntityType.skill)
                .order_by(Activity.seq)
            )
        ).all()
    )


@dataclass(frozen=True)
class WrittenRows:
    versions: int
    audit_events: int
    activities: int
    approvals: int


async def written_rows(db: AsyncSession) -> WrittenRows:
    """Counts only, read as scalars: safe to call after a rolled-back request
    has expired every loaded object."""

    async def count(model) -> int:
        return await db.scalar(select(func.count()).select_from(model))

    return WrittenRows(
        versions=await count(SkillVersion),
        audit_events=await count(SkillAuditEvent),
        activities=await count(Activity),
        approvals=await count(ApprovalRequest),
    )
