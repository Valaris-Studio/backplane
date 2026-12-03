# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF review 2, finding 5: skills that already had no version.

RED phase unless a test says PIN.

Before the discard there was no way to leave a skill without a version, yet
such rows can exist. Migration 139 empties the unarchived ones (pinned in
tests/services/skills/test_skf_version_high_water_migration.py). An archived
one is left as it is and stays readable, and unarchiving it must not answer
404: it answers 200 with the skill as the unarchive left it (not archived, no
version), and from then on it is an emptied skill like any other. It reads as
gone, it is bound to no board, it has no origin, and its slug is free.

Such a row is written straight into the database here.
"""

from datetime import datetime, timezone

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board
from app.models.skills.skill import Skill
from app.models.workspace import Workspace

from tests.routers.skills.skf_review2_support import (
    add_stale_binding,
    audit_events_of_type,
    skill_row,
    stored_bindings,
)
from tests.routers.skills.skf_support import listed_skills
from tests.routers.skills.skx4_support import (  # noqa: F401  (fixtures)
    SECOND_BODY,
    SKILL_NAME,
    SKILLS_URL,
    SLUG,
    manifest_file,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    Credential,
    github,
    import_client,
    owner,
    people,
)

CATALOG_ORIGIN = "catalog:deploy-checklist@1"


async def _archived_without_versions(
    db: AsyncSession, workspace: Workspace, owner: Credential, board: Board
) -> Skill:
    """An archived skill with no version, an origin and a board binding."""
    skill = Skill(
        workspace_id=workspace.id,
        slug=SLUG,
        name=SKILL_NAME,
        description="",
        origin=CATALOG_ORIGIN,
        created_by=owner.user.id,
        archived_at=datetime.now(timezone.utc),
        archived_by=owner.user.id,
    )
    db.add(skill)
    await db.flush()
    await add_stale_binding(db, board, skill.id)
    return skill


async def _unarchive(client: AsyncClient, owner: Credential):
    return await client.post(f"{SKILLS_URL}/{SLUG}/unarchive", headers=owner.headers)


async def test_get_skill_archived_without_versions_is_still_readable(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_workspace: Workspace,
    test_board: Board,
):
    """PIN: only an unarchived skill without versions reads as gone."""
    await _archived_without_versions(db_session, test_workspace, owner, test_board)

    detail = await import_client.get(f"{SKILLS_URL}/{SLUG}", headers=owner.headers)

    assert detail.status_code == 200, detail.text[:1000]
    assert detail.json()["archived_at"] is not None
    assert detail.json()["versions"] == []
    assert SLUG in await listed_skills(import_client, owner, include_archived=True)


async def test_unarchive_skill_without_versions_answers_200_with_it_unarchived_and_empty(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_workspace: Workspace,
    test_board: Board,
):
    skill = await _archived_without_versions(db_session, test_workspace, owner, test_board)

    response = await _unarchive(import_client, owner)

    assert response.status_code == 200, response.text[:1000]
    body = response.json()
    assert body["id"] == str(skill.id)
    assert (body["archived_at"], body["versions"]) == (None, [])
    assert len(await audit_events_of_type(db_session, skill.id, "unarchived")) == 1


async def test_unarchive_skill_without_versions_leaves_an_emptied_skill(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_workspace: Workspace,
    test_board: Board,
):
    await _archived_without_versions(db_session, test_workspace, owner, test_board)
    unarchived = await _unarchive(import_client, owner)
    assert unarchived.status_code == 200, unarchived.text[:1000]

    gone = await import_client.get(f"{SKILLS_URL}/{SLUG}", headers=owner.headers)

    assert gone.status_code == 404, gone.text[:1000]
    assert SLUG not in await listed_skills(import_client, owner, include_archived=True)
    row = await skill_row(db_session, SLUG)
    assert (row.archived_at, row.origin) == (None, None)
    assert await stored_bindings(db_session) == []


async def test_unarchive_skill_without_versions_frees_its_slug_for_the_next_skill(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_workspace: Workspace,
    test_board: Board,
):
    skill = await _archived_without_versions(db_session, test_workspace, owner, test_board)
    unarchived = await _unarchive(import_client, owner)
    assert unarchived.status_code == 200, unarchived.text[:1000]

    created = await import_client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(SECOND_BODY)]},
        headers=owner.headers,
    )

    assert created.status_code == 201, created.text[:1000]
    assert created.json()["id"] == str(skill.id)
    assert created.json()["origin"] is None
