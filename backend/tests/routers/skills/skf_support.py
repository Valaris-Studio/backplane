# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Shared helpers for the SKF tests: what the skills frontend reads and the
draft discard it offers.

Every test runs on `import_client`: real auth, and the fake GitHub behind the
import seam, so a hand-written skill and an imported one meet the same app.
"""

from httpx import AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import Activity, ActivityEntityType
from app.models.kanban.board import Board
from app.models.skills.skill import Skill, SkillAuditEvent

from tests.routers.skills.skx4_support import (
    PENDING_REVIEW,
    SKILLS_URL,
    SLUG,
    Credential,
    assert_save_shape,
    manifest_file,
    save,
    stored_skill,
)

SOURCES_URL = "/api/workspaces/default/skill-sources"
CONFIG_URL = "/api/workspaces/default/config"

DRAFT = "draft"
PROPOSED = "proposed"
REJECTED = "rejected"

NOT_A_DRAFT_ERROR_CODE = "skill_version_not_draft"
ARCHIVED_DRAFT_KEPT_ERROR_CODE = "archived_skill_draft_kept"
SOURCES_MISCONFIGURED_ERROR_CODE = "import_sources_misconfigured"
DISCARDED_EVENT = "discarded"
DRAFT_DISCARDED_MESSAGE_KEY = "activity.skill.draft_discarded"
# `skills.version_high_water`: the highest version number the skill ever
# issued. The next version is always one above it.
HIGH_WATER_ATTRIBUTE = "version_high_water"
AGENT_KEY_REFUSAL = "Agent keys cannot perform agent administration"


def version_url(slug: str, version: int) -> str:
    return f"{SKILLS_URL}/{slug}/versions/{version}"


async def discard(
    client: AsyncClient, credential: Credential, slug: str, version: int
) -> Response:
    return await client.delete(version_url(slug, version), headers=credential.headers)


async def publish(
    client: AsyncClient, credential: Credential, slug: str, version: int
) -> None:
    published = await client.post(
        f"{version_url(slug, version)}/publish", headers=credential.headers
    )
    assert published.status_code == 200, published.text[:1000]


async def propose(
    client: AsyncClient,
    runner: Credential,
    board: Board,
    body: str,
    *,
    slug: str = SLUG,
    base_version: int | None = None,
) -> dict:
    """An agent-linked key's save: a `proposed` version behind a pending
    approval. Returns the save answer, `approval_id` included."""
    change = {"files": [manifest_file(body)], "board_id": board.id}
    if base_version is not None:
        change["base_version"] = base_version
    response = await save(client, runner, slug, **change)
    assert response.status_code == 201, response.text[:1000]
    return assert_save_shape(
        response, status=PENDING_REVIEW, version=response.json()["version"], slug=slug
    )


async def listed_skills(
    client: AsyncClient, credential: Credential, **params
) -> dict[str, dict]:
    response = await client.get(SKILLS_URL, params=params, headers=credential.headers)
    assert response.status_code == 200, response.text[:1000]
    return {item["slug"]: item for item in response.json()["skills"]}


async def set_policy(client: AsyncClient, owner: Credential, policy: str) -> None:
    response = await client.patch(
        CONFIG_URL, json={"skills_policy": policy}, headers=owner.headers
    )
    assert response.status_code == 200, response.text[:1000]
    assert response.json()["skills_policy"] == policy


def discard_summary(slug: str, version: int) -> str:
    return f"skill {slug} version {version} discarded"


async def discard_activities(db: AsyncSession, slug: str, version: int) -> list[Activity]:
    return list(
        (
            await db.scalars(
                select(Activity)
                .where(
                    Activity.entity_type == ActivityEntityType.skill,
                    Activity.summary == discard_summary(slug, version),
                )
                .order_by(Activity.seq)
            )
        ).all()
    )


async def discarded_events(db: AsyncSession, skill: Skill) -> list[SkillAuditEvent]:
    return list(
        (
            await db.scalars(
                select(SkillAuditEvent).where(
                    SkillAuditEvent.skill_id == skill.id,
                    SkillAuditEvent.event_type == DISCARDED_EVENT,
                )
            )
        ).all()
    )


async def emptied_skill(db: AsyncSession, slug: str = SLUG) -> Skill:
    """The row of a skill whose last version was discarded. It is kept: the
    skill only reads as gone."""
    skill = (
        await db.execute(select(Skill).where(Skill.slug == slug))
    ).scalar_one_or_none()
    assert skill is not None, (
        f"discarding the last version removed the skill row of {slug}; the row "
        "must stay so its version numbers are never handed out again"
    )
    await db.refresh(skill)
    return skill


async def version_high_water(db: AsyncSession, slug: str = SLUG) -> int:
    skill = await stored_skill(db, slug)
    assert hasattr(skill, HIGH_WATER_ATTRIBUTE), (
        f"Skill maps no {HIGH_WATER_ATTRIBUTE} column"
    )
    return getattr(skill, HIGH_WATER_ATTRIBUTE)


async def history_events(
    client: AsyncClient, credential: Credential, slug: str
) -> list[tuple[str, int | None]]:
    response = await client.get(
        f"{SKILLS_URL}/{slug}/history", headers=credential.headers
    )
    assert response.status_code == 200, response.text[:1000]
    return [(item["event_type"], item["version"]) for item in response.json()["items"]]
