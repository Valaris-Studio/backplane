# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: a save from an agent-linked key is a proposal, with the board's
switch always consulted.

RED phase. For these callers `board_id` is required, so
`loop_config.skills_proposal_enabled` can never be skipped by leaving the
board out (the proposals route still lets it be omitted). Everything else is
the proposals path: same board refusals, same idempotency while pending, same
content rules as a direct save.

Trap note: the foreign-board refusal is a 404, which is also what an unrouted
path answers. Those tests anchor on a save that succeeds first.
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
    PENDING_REVIEW,
    SECOND_BODY,
    SKILLS_URL,
    SLUG,
    STYLE_PATH,
    THIRD_BODY,
    UNCHANGED,
    assert_save_shape,
    assert_stale_base,
    base_bundle,
    error_text,
    manifest_file,
    merged,
    owner,  # noqa: F401
    people,  # noqa: F401
    read_form,
    runner,  # noqa: F401
    save,
    seed_published,
    stored_approval,
    stored_form,
    stored_skill,
    stored_version,
    version_detail,
    written_rows,
)


async def _board_in_another_workspace(db: AsyncSession, owner_user: User) -> Board:
    other = Workspace(name="Other", slug="other", created_by=owner_user.id)
    db.add(other)
    await db.flush()
    db.add(
        WorkspaceMember(
            workspace_id=other.id, user_id=owner_user.id, role=WorkspaceRole.owner
        )
    )
    board = Board(
        workspace_id=other.id, name="Elsewhere", slug="elsewhere", created_by=owner_user.id
    )
    db.add(board)
    await db.flush()
    return board


# --- board_id is required ------------------------------------------------------------


async def test_save_new_skill_by_runner_without_board_id_422(
    role_client: AsyncClient, db_session: AsyncSession, runner
):
    before = await written_rows(db_session)

    response = await save(role_client, runner, files=[manifest_file()])

    assert response.status_code == 422, response.text
    assert "board_id" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_existing_skill_by_runner_without_board_id_422(
    role_client: AsyncClient, db_session: AsyncSession, owner, runner
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    before = await written_rows(db_session)

    response = await save(
        role_client, runner, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert response.status_code == 422, response.text
    assert "board_id" in error_text(response)
    assert await written_rows(db_session) == before


# --- the board's switch --------------------------------------------------------------


async def test_save_by_runner_on_board_with_proposals_disabled_403_leaves_nothing(
    role_client: AsyncClient, db_session: AsyncSession, test_board: Board, runner
):
    test_board.loop_config = {"enabled": False, "skills_proposal_enabled": False}
    await db_session.flush()
    before = await written_rows(db_session)

    response = await save(
        role_client, runner, files=[manifest_file()], board_id=test_board.id
    )

    assert response.status_code == 403, response.text
    assert "disabled for this board" in error_text(response)
    assert await written_rows(db_session) == before


@pytest.mark.parametrize(
    "loop_config",
    [
        pytest.param(None, id="no_loop_config"),
        pytest.param({"enabled": True}, id="flag_absent"),
        pytest.param({"enabled": False, "skills_proposal_enabled": True}, id="flag_on"),
    ],
)
async def test_save_by_runner_on_board_with_proposals_open_is_accepted(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    runner,
    loop_config: dict | None,
):
    test_board.loop_config = loop_config
    await db_session.flush()

    response = await save(
        role_client, runner, files=[manifest_file()], board_id=test_board.id
    )

    assert_save_shape(response, status=PENDING_REVIEW, version=1)


async def test_save_by_runner_naming_another_workspaces_board_refused(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    runner,
):
    anchor = await save(
        role_client,
        runner,
        slug="anchor-skill",
        files=[manifest_file()],
        board_id=test_board.id,
    )
    assert_save_shape(anchor, status=PENDING_REVIEW, version=1, slug="anchor-skill")
    foreign_board = await _board_in_another_workspace(db_session, people["owner"])
    before = await written_rows(db_session)

    response = await save(
        role_client, runner, files=[manifest_file()], board_id=foreign_board.id
    )

    assert response.status_code == 404, response.text
    assert "board not found" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_by_runner_naming_a_board_that_does_not_exist_refused(
    role_client: AsyncClient, db_session: AsyncSession, test_board: Board, runner
):
    anchor = await save(
        role_client,
        runner,
        slug="anchor-skill",
        files=[manifest_file()],
        board_id=test_board.id,
    )
    assert_save_shape(anchor, status=PENDING_REVIEW, version=1, slug="anchor-skill")
    before = await written_rows(db_session)

    response = await save(
        role_client, runner, files=[manifest_file()], board_id=uuid.uuid4()
    )

    assert response.status_code == 404, response.text
    assert "board not found" in error_text(response)
    assert await written_rows(db_session) == before


# --- idempotency while pending -------------------------------------------------------


async def test_save_new_skill_by_runner_repeated_returns_the_same_pending_proposal(
    role_client: AsyncClient, db_session: AsyncSession, test_board: Board, runner
):
    first = await save(
        role_client, runner, files=[manifest_file()], board_id=test_board.id
    )
    first_data = assert_save_shape(first, status=PENDING_REVIEW, version=1)
    after_first = await written_rows(db_session)

    second = await save(
        role_client, runner, files=[manifest_file()], board_id=test_board.id
    )

    # Nothing was created, so the repeat is a 200 like the proposals route's.
    assert second.status_code == 200, second.text
    second_data = second.json()
    assert second_data["status"] == PENDING_REVIEW
    assert second_data["approval_id"] == first_data["approval_id"]
    assert second_data["version"] == 1
    assert await written_rows(db_session) == after_first


async def test_save_existing_skill_by_runner_repeated_returns_the_same_pending_proposal(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    """Idempotency is on the RESULTING bundle: the same changed file on the
    same base is the same proposal."""
    await seed_published(role_client, owner, [base_bundle()])
    changed = [{"path": STYLE_PATH, "content": "Prefer tiny diffs.\n"}]
    first = await save(
        role_client, runner, files=changed, base_version=1, board_id=test_board.id
    )
    first_data = assert_save_shape(first, status=PENDING_REVIEW, version=2)
    after_first = await written_rows(db_session)

    second = await save(
        role_client, runner, files=changed, base_version=1, board_id=test_board.id
    )

    assert second.status_code == 200, second.text
    assert second.json()["status"] == PENDING_REVIEW
    assert second.json()["approval_id"] == first_data["approval_id"]
    assert second.json()["version"] == 2
    assert await written_rows(db_session) == after_first


async def test_save_by_runner_with_different_content_opens_a_second_proposal(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    first = await save(
        role_client,
        runner,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        board_id=test_board.id,
    )
    first_data = assert_save_shape(first, status=PENDING_REVIEW, version=2)

    second = await save(
        role_client,
        runner,
        files=[manifest_file(THIRD_BODY)],
        base_version=1,
        board_id=test_board.id,
    )

    second_data = assert_save_shape(second, status=PENDING_REVIEW, version=3)
    assert second_data["approval_id"] != first_data["approval_id"]
    assert (await stored_skill(db_session)).latest_published_version == 1


# --- the content rules are the same as a direct save ---------------------------------


async def test_save_by_runner_proposes_the_merged_bundle_not_only_the_changed_file(
    role_client: AsyncClient, test_board: Board, owner, runner
):
    await seed_published(role_client, owner, [base_bundle()])
    changed = [{"path": STYLE_PATH, "content": "Prefer tiny diffs.\n"}]

    response = await save(
        role_client, runner, files=changed, base_version=1, board_id=test_board.id
    )

    assert_save_shape(response, status=PENDING_REVIEW, version=2)
    proposed = await version_detail(role_client, owner, 2)
    assert proposed["status"] == "proposed"
    assert read_form(proposed["files"]) == stored_form(merged(base_bundle(), changed))


async def test_save_existing_skill_by_runner_without_base_version_422(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    before = await written_rows(db_session)

    response = await save(
        role_client, runner, files=[manifest_file(SECOND_BODY)], board_id=test_board.id
    )

    assert response.status_code == 422, response.text
    assert "base_version" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_by_runner_on_stale_base_409_carries_current_version(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    await seed_published(
        role_client, owner, [[manifest_file(FIRST_BODY)], [manifest_file(SECOND_BODY)]]
    )
    before = await written_rows(db_session)

    response = await save(
        role_client,
        runner,
        files=[manifest_file(THIRD_BODY)],
        base_version=1,
        board_id=test_board.id,
    )

    assert_stale_base(response, current_version=2)
    assert await written_rows(db_session) == before


async def test_save_by_runner_matching_latest_published_is_unchanged_without_approval(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    before = await written_rows(db_session)

    response = await save(
        role_client,
        runner,
        files=[manifest_file(FIRST_BODY)],
        base_version=1,
        board_id=test_board.id,
    )

    assert_save_shape(response, status=UNCHANGED, version=1)
    assert await written_rows(db_session) == before


async def test_save_by_runner_to_archived_skill_422_as_the_proposals_route(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    archived = await role_client.post(
        f"{SKILLS_URL}/{SLUG}/archive", headers=owner.headers
    )
    assert archived.status_code == 200, archived.text
    before = await written_rows(db_session)

    response = await save(
        role_client,
        runner,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        board_id=test_board.id,
    )

    assert response.status_code == 422, response.text
    assert "archived" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_by_runner_records_the_agent_and_board_on_the_proposed_version(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])

    response = await save(
        role_client,
        runner,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        board_id=test_board.id,
        reason="the smoke step was missing",
    )

    data = assert_save_shape(response, status=PENDING_REVIEW, version=2)
    row = await stored_version(db_session, 2)
    assert row.reason == "the smoke step was missing"
    assert row.base_version == 1
    assert row.source_board_id == test_board.id
    assert row.created_by_agent_id is not None
    assert row.provenance["agent_id"] == str(row.created_by_agent_id)
    assert row.provenance["authentication_method"] == "api_key"
    approval = await stored_approval(db_session, data["approval_id"])
    assert approval.agent_id == row.created_by_agent_id
