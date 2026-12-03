# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4 review fixes: what the independent review found in the save route.

RED phase. Six rulings:

    race on a new slug       the skill appeared between the lookup and the
                             create: 409 `skill_already_exists`, never a
                             publish of somebody else's version 1
    patch base               `base_version` must be the latest PUBLISHED
                             version: a draft, proposed or rejected version
                             ahead of it is refused with 422
    retries                  a save whose resulting bundle is already the
                             latest published one is 200 `unchanged`, with or
                             without a base, stale or not
    viewer-owned agent key   403: the key cannot do what its owner cannot
    board gate first         a runner's board is checked before the unchanged
                             and stale answers
    non-writer message       "You do not have skill rights in this workspace"

Where a refusal is expected, the same call is first shown to succeed with
valid input, so a refusal cannot come from a broken setup.
"""

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.approvals.approval import ApprovalStatus
from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.repositories.skills.skill import SkillRepository

from tests.routers.skills.skx4_support import (
    AGENT_KEY,
    FIRST_BODY,
    FOURTH_BODY,
    HUMAN_CREDENTIALS,
    PENDING_REVIEW,
    POLICIES,
    PUBLISHED,
    REVIEWED,
    SECOND_BODY,
    STYLE_PATH,
    THIRD_BODY,
    TRUSTED_TEAM,
    UNCHANGED,
    Credential,
    add_draft,
    assert_save_shape,
    assert_stale_base,
    base_bundle,
    credential_for,
    decide,
    error_text,
    manifest_file,
    owner,  # noqa: F401
    people,  # noqa: F401
    read_form,
    runner,  # noqa: F401
    save,
    seed_published,
    session_of,
    stored_approval,
    stored_form,
    stored_skill,
    stored_version,
    switch_policy,
    version_detail,
    written_rows,
)

SKILL_ALREADY_EXISTS_ERROR_CODE = "skill_already_exists"
ANCHOR_SLUG = "anchor-skill"
NO_SKILL_RIGHTS = "you do not have skill rights in this workspace"
PROPOSALS_OFF = {"enabled": False, "skills_proposal_enabled": False}

DRAFT = "draft"
PROPOSED = "proposed"
REJECTED = "rejected"
UNPUBLISHED_STATES = [DRAFT, PROPOSED, REJECTED]

WRITER = "writer"
RUNNER = "runner"
SAVERS = [WRITER, RUNNER]


def _miss_the_first_slug_lookup(monkeypatch: pytest.MonkeyPatch) -> list[str]:
    """The race, made deterministic: the save's first lookup of the slug finds
    nothing, as if the other writer committed right after it. Every later
    lookup sees the skill that is really there. Returns the slugs looked up."""
    real_lookup = SkillRepository.get_by_slug
    looked_up: list[str] = []

    async def lookup(self, workspace_id, slug):
        looked_up.append(slug)
        if len(looked_up) == 1:
            return None
        return await real_lookup(self, workspace_id, slug)

    monkeypatch.setattr(SkillRepository, "get_by_slug", lookup)
    return looked_up


def _assert_skill_already_exists(response) -> None:
    assert response.status_code == 409, response.text[:2000]
    assert response.json()["error_code"] == SKILL_ALREADY_EXISTS_ERROR_CODE
    message = error_text(response)
    assert "read" in message, message
    assert "base_version" in message, message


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


async def _close_board_to_proposals(db: AsyncSession, board: Board) -> None:
    board.loop_config = dict(PROPOSALS_OFF)
    await db.flush()


# --- 1. race on a new slug -----------------------------------------------------------


async def test_save_new_skill_racing_a_runner_proposal_409_leaves_it_pending(
    role_client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    test_board: Board,
    owner,
    runner,
):
    proposed = await save(
        role_client, runner, files=[manifest_file(FIRST_BODY)], board_id=test_board.id
    )
    proposal = assert_save_shape(proposed, status=PENDING_REVIEW, version=1)
    before = await written_rows(db_session)
    looked_up = _miss_the_first_slug_lookup(monkeypatch)

    response = await save(role_client, owner, files=[manifest_file(SECOND_BODY)])

    assert looked_up, "the save never looked the slug up: the race was not simulated"
    _assert_skill_already_exists(response)
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version is None
    assert (await stored_version(db_session, 1)).status == "proposed"
    approval = await stored_approval(db_session, proposal["approval_id"])
    assert approval.status == ApprovalStatus.pending
    monkeypatch.undo()
    untouched = await version_detail(role_client, owner, 1)
    assert read_form(untouched["files"]) == stored_form([manifest_file(FIRST_BODY)])


async def test_save_new_skill_racing_another_writers_publish_409_leaves_it_untouched(
    role_client: AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
    people: dict[str, User],
    owner,
):
    other_writer = session_of(people["admin"])
    first = await save(role_client, other_writer, files=[manifest_file(FIRST_BODY)])
    assert_save_shape(first, status=PUBLISHED, version=1)
    before = await written_rows(db_session)
    looked_up = _miss_the_first_slug_lookup(monkeypatch)

    response = await save(role_client, owner, files=[manifest_file(SECOND_BODY)])

    assert looked_up, "the save never looked the slug up: the race was not simulated"
    _assert_skill_already_exists(response)
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version == 1
    monkeypatch.undo()
    untouched = await version_detail(role_client, owner, 1)
    assert untouched["status"] == "published"
    assert read_form(untouched["files"]) == stored_form([manifest_file(FIRST_BODY)])


async def test_save_new_skill_with_no_race_still_publishes_version_one(
    role_client: AsyncClient, db_session: AsyncSession, monkeypatch: pytest.MonkeyPatch, owner
):
    """Pin: a first lookup that misses because the slug really is free is the
    ordinary new-skill save, not a conflict."""
    looked_up = _miss_the_first_slug_lookup(monkeypatch)

    response = await save(role_client, owner, files=[manifest_file(FIRST_BODY)])

    assert looked_up
    assert_save_shape(response, status=PUBLISHED, version=1)
    assert (await stored_skill(db_session)).latest_published_version == 1


# --- 2. the patch base is the latest published version -------------------------------


async def _seed_two_published_and_an_unpublished_third(
    client: AsyncClient,
    owner_credential: Credential,
    runner_credential: Credential,
    board: Board,
    state: str,
) -> None:
    await seed_published(
        client,
        owner_credential,
        [[manifest_file(FIRST_BODY)], [manifest_file(SECOND_BODY)]],
    )
    third = [manifest_file(THIRD_BODY)]
    if state == DRAFT:
        assert await add_draft(client, owner_credential, third) == 3
        return
    proposed = await save(
        client, runner_credential, files=third, base_version=2, board_id=board.id
    )
    proposal = assert_save_shape(proposed, status=PENDING_REVIEW, version=3)
    if state == REJECTED:
        decided = await decide(
            client, owner_credential, proposal["approval_id"], "rejected"
        )
        assert decided.status_code == 200, decided.text


async def _save_as(
    client: AsyncClient,
    saver: str,
    owner_credential: Credential,
    runner_credential: Credential,
    board: Board,
    **body,
):
    if saver == RUNNER:
        return await save(client, runner_credential, board_id=board.id, **body)
    return await save(client, owner_credential, **body)


@pytest.mark.parametrize("saver", SAVERS)
@pytest.mark.parametrize("state", UNPUBLISHED_STATES)
async def test_save_on_unpublished_base_ahead_of_latest_422_writes_nothing(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
    state: str,
    saver: str,
):
    await _seed_two_published_and_an_unpublished_third(
        role_client, owner, runner, test_board, state
    )
    assert (await stored_version(db_session, 3)).status == state
    before = await written_rows(db_session)

    response = await _save_as(
        role_client,
        saver,
        owner,
        runner,
        test_board,
        files=[manifest_file(FOURTH_BODY)],
        base_version=3,
    )

    assert response.status_code == 422, response.text[:2000]
    assert "latest published" in error_text(response), error_text(response)
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version == 2
    assert (await stored_version(db_session, 3)).status == state


@pytest.mark.parametrize("saver", SAVERS)
@pytest.mark.parametrize("state", UNPUBLISHED_STATES)
async def test_save_on_latest_published_base_with_unpublished_version_ahead_is_accepted(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
    state: str,
    saver: str,
):
    """Pin, and the proof that the 422 above is about the base alone."""
    await _seed_two_published_and_an_unpublished_third(
        role_client, owner, runner, test_board, state
    )

    response = await _save_as(
        role_client,
        saver,
        owner,
        runner,
        test_board,
        files=[manifest_file(FOURTH_BODY)],
        base_version=2,
    )

    if saver == RUNNER:
        assert_save_shape(response, status=PENDING_REVIEW, version=4)
        assert (await stored_skill(db_session)).latest_published_version == 2
    else:
        assert_save_shape(response, status=PUBLISHED, version=4)
        assert (await stored_skill(db_session)).latest_published_version == 4


@pytest.mark.parametrize("saver", SAVERS)
async def test_save_on_base_below_latest_with_unpublished_version_ahead_stays_stale_409(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
    saver: str,
):
    """Pin."""
    await _seed_two_published_and_an_unpublished_third(
        role_client, owner, runner, test_board, DRAFT
    )
    before = await written_rows(db_session)

    response = await _save_as(
        role_client,
        saver,
        owner,
        runner,
        test_board,
        files=[manifest_file(FOURTH_BODY)],
        base_version=1,
    )

    assert_stale_base(response, current_version=2)
    assert await written_rows(db_session) == before


# --- 3. a retry whose result is already live is unchanged ----------------------------


async def test_save_new_skill_by_writer_repeated_is_unchanged_not_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    first = await save(role_client, owner, files=base_bundle(), reason="first cut")
    assert_save_shape(first, status=PUBLISHED, version=1)
    before = await written_rows(db_session)

    retried = await save(role_client, owner, files=base_bundle(), reason="first cut")

    assert_save_shape(retried, status=UNCHANGED, version=1)
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version == 1


async def test_save_existing_skill_without_base_and_different_content_stays_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    """Pin: only the bytes already live excuse a missing base_version."""
    first = await save(role_client, owner, files=[manifest_file(FIRST_BODY)])
    assert_save_shape(first, status=PUBLISHED, version=1)
    before = await written_rows(db_session)

    response = await save(role_client, owner, files=[manifest_file(SECOND_BODY)])

    assert response.status_code == 422, response.text[:2000]
    assert "base_version" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_partial_change_retried_on_replaced_base_is_unchanged(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    """The retry carries one changed file: it is the MERGED result, on the
    base named, that equals what is live."""
    await seed_published(role_client, owner, [base_bundle()])
    changed = [{"path": STYLE_PATH, "content": "Prefer tiny diffs.\n"}]
    first = await save(role_client, owner, files=changed, base_version=1)
    assert_save_shape(first, status=PUBLISHED, version=2)
    before = await written_rows(db_session)

    retried = await save(role_client, owner, files=changed, base_version=1)

    assert_save_shape(retried, status=UNCHANGED, version=2)
    assert await written_rows(db_session) == before


async def test_save_on_stale_base_with_a_different_result_stays_409(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    """Pin: the caller's manifest change on version 1 is not what version 2
    holds, so there is still something to rebase."""
    restyled = [{"path": STYLE_PATH, "content": "Prefer tiny diffs.\n"}]
    await seed_published(role_client, owner, [base_bundle()])
    moved_on = await save(role_client, owner, files=restyled, base_version=1)
    assert_save_shape(moved_on, status=PUBLISHED, version=2)
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert_stale_base(response, current_version=2)
    assert await written_rows(db_session) == before


async def test_save_new_skill_by_runner_repeated_after_approval_is_unchanged(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    first = await save(
        role_client, runner, files=[manifest_file()], board_id=test_board.id
    )
    proposal = assert_save_shape(first, status=PENDING_REVIEW, version=1)
    decided = await decide(role_client, owner, proposal["approval_id"])
    assert decided.status_code == 200, decided.text
    assert (await stored_skill(db_session)).latest_published_version == 1
    before = await written_rows(db_session)

    retried = await save(
        role_client, runner, files=[manifest_file()], board_id=test_board.id
    )

    assert_save_shape(retried, status=UNCHANGED, version=1)
    assert await written_rows(db_session) == before


async def test_save_existing_skill_by_runner_repeated_after_approval_is_unchanged(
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
    proposal = assert_save_shape(first, status=PENDING_REVIEW, version=2)
    decided = await decide(role_client, owner, proposal["approval_id"])
    assert decided.status_code == 200, decided.text
    before = await written_rows(db_session)

    retried = await save(
        role_client,
        runner,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        board_id=test_board.id,
    )

    assert_save_shape(retried, status=UNCHANGED, version=2)
    assert await written_rows(db_session) == before


# --- 4. an agent key owned by a viewer -----------------------------------------------


@pytest.mark.parametrize("policy", POLICIES)
async def test_save_new_skill_by_viewer_owned_agent_key_403_proposes_nothing(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    policy: str,
):
    await switch_policy(role_client, people["owner"], policy)
    member_runner = await credential_for(db_session, people["member"], AGENT_KEY)
    anchor = await save(
        role_client,
        member_runner,
        slug=ANCHOR_SLUG,
        files=[manifest_file()],
        board_id=test_board.id,
    )
    assert_save_shape(anchor, status=PENDING_REVIEW, version=1, slug=ANCHOR_SLUG)
    viewer_runner = await credential_for(db_session, people["viewer"], AGENT_KEY)
    before = await written_rows(db_session)

    response = await save(
        role_client, viewer_runner, files=[manifest_file()], board_id=test_board.id
    )

    assert response.status_code == 403, response.text[:2000]
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("policy", POLICIES)
async def test_save_existing_skill_by_viewer_owned_agent_key_403_proposes_nothing(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    owner,
    policy: str,
):
    await switch_policy(role_client, people["owner"], policy)
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    viewer_runner = await credential_for(db_session, people["viewer"], AGENT_KEY)
    before = await written_rows(db_session)

    response = await save(
        role_client,
        viewer_runner,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        board_id=test_board.id,
    )

    assert response.status_code == 403, response.text[:2000]
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version == 1


@pytest.mark.parametrize("policy", POLICIES)
async def test_save_by_member_owned_agent_key_still_proposes_under_either_policy(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    policy: str,
):
    """Pin: a member's runner proposes even under `reviewed`, where the
    member could not publish. A proposal is a request, not a write."""
    await switch_policy(role_client, people["owner"], policy)
    member_runner = await credential_for(db_session, people["member"], AGENT_KEY)

    response = await save(
        role_client, member_runner, files=[manifest_file()], board_id=test_board.id
    )

    assert_save_shape(response, status=PENDING_REVIEW, version=1)


# --- 5. the board gate comes first for a runner --------------------------------------


async def _seed_for(client: AsyncClient, owner_credential: Credential, situation: str) -> dict:
    """The skill and the runner's save body for a situation that, on an open
    board, answers before any proposal is made."""
    if situation == "unchanged":
        await seed_published(client, owner_credential, [[manifest_file(FIRST_BODY)]])
        return {"files": [manifest_file(FIRST_BODY)], "base_version": 1}
    await seed_published(
        client,
        owner_credential,
        [[manifest_file(FIRST_BODY)], [manifest_file(SECOND_BODY)]],
    )
    return {"files": [manifest_file(THIRD_BODY)], "base_version": 1}


def _assert_open_board_answer(response, situation: str) -> None:
    if situation == "unchanged":
        assert_save_shape(response, status=UNCHANGED, version=1)
    else:
        assert_stale_base(response, current_version=2)


BOARD_GATE_SITUATIONS = ["unchanged", "stale_base"]


@pytest.mark.parametrize("situation", BOARD_GATE_SITUATIONS)
async def test_save_by_runner_on_opted_out_board_403_before_unchanged_or_stale(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
    situation: str,
):
    body = await _seed_for(role_client, owner, situation)
    on_open_board = await save(role_client, runner, board_id=test_board.id, **body)
    _assert_open_board_answer(on_open_board, situation)
    await _close_board_to_proposals(db_session, test_board)
    before = await written_rows(db_session)

    response = await save(role_client, runner, board_id=test_board.id, **body)

    assert response.status_code == 403, response.text[:2000]
    assert "disabled for this board" in error_text(response)
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("board_kind", ["another_workspace", "nonexistent"])
@pytest.mark.parametrize("situation", BOARD_GATE_SITUATIONS)
async def test_save_by_runner_naming_unknown_board_404_before_unchanged_or_stale(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    owner,
    runner,
    situation: str,
    board_kind: str,
):
    body = await _seed_for(role_client, owner, situation)
    on_open_board = await save(role_client, runner, board_id=test_board.id, **body)
    _assert_open_board_answer(on_open_board, situation)
    if board_kind == "another_workspace":
        unknown_board_id = (
            await _board_in_another_workspace(db_session, people["owner"])
        ).id
    else:
        unknown_board_id = uuid.uuid4()
    before = await written_rows(db_session)

    response = await save(role_client, runner, board_id=unknown_board_id, **body)

    assert response.status_code == 404, response.text[:2000]
    assert "board not found" in error_text(response)
    assert await written_rows(db_session) == before


# --- 6. what a caller without skill rights is told -----------------------------------


@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
@pytest.mark.parametrize(
    ("policy", "role"),
    [(TRUSTED_TEAM, "viewer"), (REVIEWED, "member"), (REVIEWED, "viewer")],
)
async def test_save_by_non_writer_403_says_caller_has_no_skill_rights(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner,
    policy: str,
    role: str,
    kind: str,
):
    await switch_policy(role_client, people["owner"], policy)
    anchor = await save(role_client, owner, slug=ANCHOR_SLUG, files=[manifest_file()])
    assert_save_shape(anchor, status=PUBLISHED, version=1, slug=ANCHOR_SLUG)
    caller = await credential_for(db_session, people[role], kind)
    before = await written_rows(db_session)

    response = await save(role_client, caller, files=[manifest_file()])

    assert response.status_code == 403, response.text[:2000]
    message = error_text(response)
    assert NO_SKILL_RIGHTS in message, message
    # Under `trusted_team` members write too: naming admins and owners as the
    # ones who manage skills would be false.
    assert "admins" not in message and "owners" not in message, message
    assert await written_rows(db_session) == before
