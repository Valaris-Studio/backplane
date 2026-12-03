# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: what a direct save records, and the routes it must not disturb.

The first half is RED: `reason`, `base_version` and `board_id` (stored as
`source_board_id`) land on the published version with the caller's snapshot.
For a writer the board is provenance only: it must be a board of this
workspace, and its `skills_proposal_enabled` switch does not apply, because a
person publishing directly is not proposing.

The second half pins the four routes the save is built from. Those tests are
green before any implementation and must stay green after it.
"""

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole

from tests.routers.skills.skx4_support import (
    FIRST_BODY,
    INTERACTIVE_METHODS,
    PLAIN_KEY,
    PROPOSALS_URL,
    PUBLISHED,
    SECOND_BODY,
    SESSION,
    SKILLS_URL,
    SLUG,
    assert_save_shape,
    credential_for,
    error_text,
    manifest_file,
    owner,  # noqa: F401
    people,  # noqa: F401
    runner,  # noqa: F401
    save,
    seed_published,
    skill_detail,
    stored_skill,
    stored_version,
    version_detail,
    written_rows,
)


# --- provenance of a published save ---------------------------------------------------


@pytest.mark.parametrize("kind", [SESSION, PLAIN_KEY])
async def test_save_by_writer_records_reason_base_board_and_caller_on_the_version(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    owner,
    kind: str,
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    admin = await credential_for(db_session, people["admin"], kind)

    response = await save(
        role_client,
        admin,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        board_id=test_board.id,
        reason="add the smoke suite",
    )

    assert_save_shape(response, status=PUBLISHED, version=2)
    detail = await version_detail(role_client, owner, 2)
    assert detail["reason"] == "add the smoke suite"
    assert detail["base_version"] == 1
    assert detail["source_board_id"] == str(test_board.id)
    assert detail["created_by_user_id"] == str(people["admin"].id)
    assert detail["created_by_agent_id"] is None
    assert detail["approval_id"] is None
    provenance = detail["provenance"]
    assert provenance["user_id"] == str(people["admin"].id)
    assert provenance["agent_id"] is None
    if kind == SESSION:
        assert provenance["authentication_method"] in INTERACTIVE_METHODS
        assert provenance["credential_id"] is None
    else:
        assert provenance["authentication_method"] == "api_key"
        assert provenance["credential_id"] is not None


async def test_save_new_skill_by_writer_without_board_or_reason_records_neither(
    role_client: AsyncClient, owner
):
    response = await save(role_client, owner, files=[manifest_file()])

    assert_save_shape(response, status=PUBLISHED, version=1)
    detail = await version_detail(role_client, owner, 1)
    assert detail["reason"] is None
    assert detail["base_version"] is None
    assert detail["source_board_id"] is None


async def test_save_new_skill_by_writer_is_not_marked_as_a_proposal(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    response = await save(role_client, owner, files=[manifest_file()])

    assert_save_shape(response, status=PUBLISHED, version=1)
    assert not ((await stored_skill(db_session)).origin or "").startswith("proposal:")


async def test_save_by_writer_ignores_the_boards_proposal_switch(
    role_client: AsyncClient, db_session: AsyncSession, test_board: Board, owner
):
    test_board.loop_config = {"enabled": False, "skills_proposal_enabled": False}
    await db_session.flush()

    response = await save(
        role_client, owner, files=[manifest_file()], board_id=test_board.id
    )

    assert_save_shape(response, status=PUBLISHED, version=1)
    assert (await stored_version(db_session, 1)).source_board_id == test_board.id


async def test_save_by_writer_naming_another_workspaces_board_refused(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner,
):
    anchor = await save(role_client, owner, slug="anchor-skill", files=[manifest_file()])
    assert_save_shape(anchor, status=PUBLISHED, version=1, slug="anchor-skill")
    other = Workspace(name="Other", slug="other", created_by=people["owner"].id)
    db_session.add(other)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(
            workspace_id=other.id, user_id=people["owner"].id, role=WorkspaceRole.owner
        )
    )
    foreign_board = Board(
        workspace_id=other.id,
        name="Elsewhere",
        slug="elsewhere",
        created_by=people["owner"].id,
    )
    db_session.add(foreign_board)
    await db_session.flush()
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[manifest_file()], board_id=foreign_board.id
    )

    assert response.status_code == 404, response.text
    assert "board not found" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_by_writer_naming_a_board_that_does_not_exist_refused(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    anchor = await save(role_client, owner, slug="anchor-skill", files=[manifest_file()])
    assert_save_shape(anchor, status=PUBLISHED, version=1, slug="anchor-skill")
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[manifest_file()], board_id=uuid.uuid4()
    )

    assert response.status_code == 404, response.text
    assert "board not found" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_with_board_id_that_is_not_a_uuid_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[manifest_file()], board_id="test-board"
    )

    assert response.status_code == 422, response.text
    assert await written_rows(db_session) == before


# --- pins: the routes the save is built from behave as before -------------------------


async def test_create_skill_still_leaves_a_draft_nothing_published(
    role_client: AsyncClient, owner
):
    response = await role_client.post(
        SKILLS_URL, json={"slug": SLUG, "files": [manifest_file()]}, headers=owner.headers
    )

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["latest_published_version"] is None
    assert [(v["version"], v["status"]) for v in data["versions"]] == [(1, "draft")]
    assert "status" not in data


async def test_create_skill_version_still_drafts_without_a_base_and_moves_nothing(
    role_client: AsyncClient, owner
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])

    response = await role_client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={"files": [manifest_file(SECOND_BODY)]},
        headers=owner.headers,
    )

    assert response.status_code == 201, response.text
    assert response.json()["status"] == "draft"
    assert response.json()["base_version"] is None
    assert (await skill_detail(role_client, owner))["latest_published_version"] == 1


async def test_create_skill_version_still_takes_the_whole_bundle_not_a_change_set(
    role_client: AsyncClient, owner
):
    """Only the save route merges onto a base."""
    await seed_published(
        role_client,
        owner,
        [[manifest_file(FIRST_BODY), {"path": "references/kept.md", "content": "x"}]],
    )

    response = await role_client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={"files": [manifest_file(SECOND_BODY)], "base_version": 1},
        headers=owner.headers,
    )

    assert response.status_code == 201, response.text
    drafted = await version_detail(role_client, owner, 2)
    assert [f["path"] for f in drafted["files"]] == ["SKILL.md"]


async def test_publish_skill_version_still_publishes_a_draft_in_its_own_request(
    role_client: AsyncClient, owner
):
    created = await role_client.post(
        SKILLS_URL, json={"slug": SLUG, "files": [manifest_file()]}, headers=owner.headers
    )
    assert created.status_code == 201, created.text

    response = await role_client.post(
        f"{SKILLS_URL}/{SLUG}/versions/1/publish", headers=owner.headers
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "published"
    assert (await skill_detail(role_client, owner))["latest_published_version"] == 1


async def test_propose_skill_still_answers_proposed_and_needs_no_board(
    role_client: AsyncClient, runner
):
    response = await role_client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": [manifest_file()]},
        headers=runner.headers,
    )

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["status"] == "proposed"
    assert data["version"] == 1
    uuid.UUID(data["approval_id"])


async def test_propose_skill_still_takes_the_whole_bundle_and_needs_no_base_version(
    role_client: AsyncClient, owner, runner
):
    await seed_published(
        role_client,
        owner,
        [[manifest_file(FIRST_BODY), {"path": "references/kept.md", "content": "x"}]],
    )

    response = await role_client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": [manifest_file(SECOND_BODY)]},
        headers=runner.headers,
    )

    assert response.status_code == 201, response.text
    proposed = await version_detail(role_client, owner, 2)
    assert [f["path"] for f in proposed["files"]] == ["SKILL.md"]


async def test_propose_skill_still_refuses_a_person(role_client: AsyncClient, owner):
    response = await role_client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": [manifest_file()]},
        headers=owner.headers,
    )

    assert response.status_code == 403, response.text


@pytest.mark.parametrize("route", ["create", "add_version", "publish"])
async def test_direct_authoring_routes_still_refuse_an_agent_linked_key(
    role_client: AsyncClient, owner, runner, route: str
):
    """The save route is the only write an agent-linked key reaches, and there
    it can only propose."""
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    send = {
        "create": lambda: role_client.post(
            SKILLS_URL,
            json={"slug": "another-skill", "files": [manifest_file()]},
            headers=runner.headers,
        ),
        "add_version": lambda: role_client.post(
            f"{SKILLS_URL}/{SLUG}/versions",
            json={"files": [manifest_file(SECOND_BODY)]},
            headers=runner.headers,
        ),
        "publish": lambda: role_client.post(
            f"{SKILLS_URL}/{SLUG}/versions/1/publish", headers=runner.headers
        ),
    }[route]

    response = await send()

    assert response.status_code == 403, response.text
