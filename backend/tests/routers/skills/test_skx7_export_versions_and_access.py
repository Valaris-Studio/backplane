# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-7: which version an export holds, and who may ask for one.

RED phase. The version in the path is the version exported, whatever its
status and whether or not the skill is archived. The read gate is the one
version detail has: any workspace member, viewers and agent-linked keys
included; a non-member gets what version detail gives.

Text-only bundles throughout, so nothing here waits on binary uploads.

Tests that expect a 404 first prove the route answers 200 for a version that
exists: before the route is built EVERY export is a 404.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from tests.routers.skills.conftest import mint_agent_key
from tests.routers.skills.skx7_support import (
    POSTGRES_INTEGER_MAX,
    SKILLS_URL,
    Folder,
    FolderFile,
    add_version,
    create_skill,
    export,
    export_url,
    exported_folder,
    git_tree_id,
    manifest_bytes,
    publish,
    seed_version,
)

SLUG = "poster-kit"
OTHER_SKILLS_URL = "/api/workspaces/other/skills"


def folder_with(body: str, **extra: FolderFile) -> Folder:
    return {
        "SKILL.md": FolderFile(manifest_bytes(SLUG, body=body)),
        "scripts/render.sh": FolderFile(b"#!/bin/sh\necho render\n", executable=True),
        **extra,
    }


FIRST_FOLDER = folder_with(
    "First edition.\n", **{"references/first-only.md": FolderFile(b"only in v1\r\n")}
)
SECOND_FOLDER = folder_with(
    "Second edition.\n", **{"references/second-only.md": FolderFile(b"only in v2\n")}
)


async def add_person(
    db: AsyncSession, workspace: Workspace, role: WorkspaceRole
) -> dict[str, str]:
    user = User(email=f"{role.value}-skx7@valaris.dev", name=role.value)
    db.add(user)
    await db.flush()
    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=role))
    await db.flush()
    return {"X-User-Email": user.email}


async def add_other_workspace(db: AsyncSession, owner: User) -> None:
    other = Workspace(name="Other", slug="other", created_by=owner.id)
    db.add(other)
    await db.flush()
    db.add(
        WorkspaceMember(
            workspace_id=other.id, user_id=owner.id, role=WorkspaceRole.owner
        )
    )
    await db.flush()


# --- which version ----------------------------------------------------------------


async def test_export_skill_older_version_holds_its_own_files(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FIRST_FOLDER)
    await add_version(client, SLUG, SECOND_FOLDER)

    first = await export(client, SLUG, version=1)
    second = await export(client, SLUG, version=2)

    assert exported_folder(first, SLUG) == FIRST_FOLDER
    assert exported_folder(second, SLUG) == SECOND_FOLDER
    assert first.headers["content-disposition"] == (
        f'attachment; filename="{SLUG}-v1.zip"'
    )
    assert second.headers["content-disposition"] == (
        f'attachment; filename="{SLUG}-v2.zip"'
    )


async def test_export_skill_older_version_is_unchanged_by_a_later_publish(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FIRST_FOLDER)
    before = await export(client, SLUG, version=1)
    await add_version(client, SLUG, SECOND_FOLDER)
    await publish(client, SLUG, 2)

    after = await export(client, SLUG, version=1)

    assert after.content == before.content


async def test_export_skill_draft_version_works(
    client: AsyncClient, test_workspace: Workspace
):
    created = await create_skill(client, SLUG, FIRST_FOLDER)
    assert created["versions"][0]["status"] == "draft"

    response = await export(client, SLUG, version=1)

    assert git_tree_id(exported_folder(response, SLUG)) == git_tree_id(FIRST_FOLDER)


async def test_export_skill_published_version_works(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FIRST_FOLDER)
    await publish(client, SLUG, 1)

    response = await export(client, SLUG, version=1)

    assert git_tree_id(exported_folder(response, SLUG)) == git_tree_id(FIRST_FOLDER)


@pytest.mark.parametrize("status", ["proposed", "rejected"])
async def test_export_skill_unpublished_version_works(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    status: str,
):
    await create_skill(client, SLUG, FIRST_FOLDER)
    await seed_version(db_session, SLUG, version=2, status=status, folder=SECOND_FOLDER)

    response = await export(client, SLUG, version=2)

    assert exported_folder(response, SLUG) == SECOND_FOLDER


async def test_export_skill_of_archived_skill_works(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FIRST_FOLDER)
    await publish(client, SLUG, 1)
    live = await export(client, SLUG, version=1)
    archived = await client.post(f"{SKILLS_URL}/{SLUG}/archive")
    assert archived.status_code == 200, archived.text

    response = await export(client, SLUG, version=1)

    assert response.content == live.content


async def test_export_skill_unknown_version_is_404(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FIRST_FOLDER)
    await export(client, SLUG, version=1)

    response = await client.get(export_url(SLUG, 7))

    assert response.status_code == 404, response.text


async def test_export_skill_unknown_skill_is_404(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FIRST_FOLDER)
    await export(client, SLUG, version=1)

    response = await client.get(export_url("no-such-skill", 1))

    assert response.status_code == 404, response.text


@pytest.mark.parametrize("version", [0, -1, POSTGRES_INTEGER_MAX + 1, 10**20])
async def test_export_skill_version_out_of_range_is_422(
    client: AsyncClient, test_workspace: Workspace, version: int
):
    await create_skill(client, SLUG, FIRST_FOLDER)

    response = await client.get(export_url(SLUG, version))

    assert response.status_code == 422, response.text


async def test_export_skill_version_at_the_integer_maximum_is_a_plain_404(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FIRST_FOLDER)
    await export(client, SLUG, version=1)

    response = await client.get(export_url(SLUG, POSTGRES_INTEGER_MAX))

    assert response.status_code == 404, response.text


async def test_export_skill_version_not_a_number_is_422(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FIRST_FOLDER)

    response = await client.get(f"{SKILLS_URL}/{SLUG}/versions/latest/export")

    assert response.status_code == 422, response.text


async def test_export_skill_route_is_read_only(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FIRST_FOLDER)
    await export(client, SLUG, version=1)

    response = await client.post(export_url(SLUG, 1))

    assert response.status_code == 405, response.text


# --- who may export ---------------------------------------------------------------


@pytest.mark.parametrize(
    "role", [WorkspaceRole.viewer, WorkspaceRole.member, WorkspaceRole.admin]
)
async def test_export_skill_any_member_role_may_export(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
    role: WorkspaceRole,
):
    await create_skill(
        role_client, SLUG, FIRST_FOLDER, headers={"X-User-Email": test_user.email}
    )
    headers = await add_person(db_session, test_workspace, role)

    response = await export(role_client, SLUG, headers=headers)

    assert exported_folder(response, SLUG) == FIRST_FOLDER


async def test_export_skill_agent_linked_key_may_export(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    await create_skill(
        role_client, SLUG, FIRST_FOLDER, headers={"X-User-Email": test_user.email}
    )
    agent_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }

    response = await export(role_client, SLUG, headers=agent_headers)

    assert exported_folder(response, SLUG) == FIRST_FOLDER


async def test_export_skill_non_member_gets_what_version_detail_gives(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    owner_headers = {"X-User-Email": test_user.email}
    await create_skill(role_client, SLUG, FIRST_FOLDER, headers=owner_headers)
    await export(role_client, SLUG, headers=owner_headers)
    outsider = User(email="outsider-skx7@valaris.dev", name="outsider")
    db_session.add(outsider)
    await db_session.flush()
    outsider_headers = {"X-User-Email": outsider.email}

    detail = await role_client.get(
        f"{SKILLS_URL}/{SLUG}/versions/1", headers=outsider_headers
    )
    exported = await role_client.get(export_url(SLUG, 1), headers=outsider_headers)

    assert detail.status_code == 403, detail.text
    assert exported.status_code == detail.status_code, exported.text
    assert exported.json()["error_code"] == detail.json()["error_code"]
    assert b"First edition." not in exported.content
    assert not exported.content.startswith(b"PK")


async def test_export_skill_of_another_workspace_is_404(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    await add_other_workspace(db_session, test_user)
    await create_skill(client, SLUG, FIRST_FOLDER, skills_url=OTHER_SKILLS_URL)
    elsewhere = await client.get(export_url(SLUG, 1, skills_url=OTHER_SKILLS_URL))
    assert elsewhere.status_code == 200, elsewhere.text

    response = await client.get(export_url(SLUG, 1))

    assert response.status_code == 404, response.text


async def test_export_skill_same_slug_in_two_workspaces_exports_each_ones_files(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    await add_other_workspace(db_session, test_user)
    await create_skill(client, SLUG, FIRST_FOLDER)
    await create_skill(client, SLUG, SECOND_FOLDER, skills_url=OTHER_SKILLS_URL)

    here = await client.get(export_url(SLUG, 1))
    elsewhere = await client.get(export_url(SLUG, 1, skills_url=OTHER_SKILLS_URL))

    assert here.status_code == 200, here.text
    assert elsewhere.status_code == 200, elsewhere.text
    assert exported_folder(here, SLUG) == FIRST_FOLDER
    assert exported_folder(elsewhere, SLUG) == SECOND_FOLDER
