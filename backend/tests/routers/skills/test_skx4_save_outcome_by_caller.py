# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: who calls POST /skills/{skill_slug}/save decides what it does.

RED phase. The rule table:

                         reviewed          trusted_team
      owner / admin      published         published        session or own key
      member             403               published        session or own key
      viewer             403               403              session or own key
      agent-linked key   pending_review    pending_review   whoever owns the key
      not a member       403               403

`published` is the version created AND published in one request, through the
shared publish path. `pending_review` is the existing proposal path: a
`proposed` version plus a pending approval that whoever may publish directly
can approve. A 403 leaves nothing behind.

An agent-linked key owned by a viewer is refused with 403 (the key cannot do
what its owner cannot); `test_skx4_review_gaps.py` covers it.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.approvals.approval import ApprovalStatus
from app.models.kanban.board import Board
from app.models.user import User
from app.services.approvals.risk import AUTO_APPROVE_THRESHOLD

from tests.routers.skills.skx4_support import (
    AGENT_KEY,
    FIRST_BODY,
    HUMAN_CREDENTIALS,
    INTERACTIVE_METHODS,
    PENDING_REVIEW,
    PLAIN_KEY,
    POLICIES,
    PUBLISHED,
    REVIEWED,
    SECOND_BODY,
    SESSION,
    SLUG,
    TRUSTED_TEAM,
    assert_save_shape,
    audit_events_of,
    bind,
    credential_for,
    decide,
    effective_versions,
    error_text,
    manifest_file,
    may_write,
    owner,  # noqa: F401
    people,  # noqa: F401
    publication_activities,
    runner,  # noqa: F401
    save,
    seed_published,
    session_of,
    stored_approval,
    stored_skill,
    stored_version,
    switch_policy,
    written_rows,
)

HUMAN_CALLERS = [
    (role, kind)
    for role in ("owner", "admin", "member", "viewer")
    for kind in HUMAN_CREDENTIALS
]
RUNNER_CALLERS = [(role, AGENT_KEY) for role in ("owner", "admin", "member")]
CALLERS = [
    pytest.param(role, kind, id=f"{role}-{kind}")
    for role, kind in HUMAN_CALLERS + RUNNER_CALLERS
]


def _expected_outcome(policy: str, role: str, kind: str) -> str:
    if kind == AGENT_KEY:
        return PENDING_REVIEW
    return PUBLISHED if may_write(policy, role) else "refused"


async def _assert_outcome(
    db: AsyncSession, response, outcome: str, *, version: int, latest_before: int | None
) -> None:
    if outcome == "refused":
        assert response.status_code == 403, response.text
        return
    assert_save_shape(response, status=outcome, version=version)
    row = await stored_version(db, version)
    skill = await stored_skill(db)
    if outcome == PUBLISHED:
        assert row.status == "published"
        assert skill.latest_published_version == version
    else:
        assert row.status == "proposed"
        assert skill.latest_published_version == latest_before


@pytest.mark.parametrize(("role", "kind"), CALLERS)
@pytest.mark.parametrize("policy", POLICIES)
async def test_save_new_skill_outcome_follows_caller_and_policy(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    policy: str,
    role: str,
    kind: str,
):
    await switch_policy(role_client, people["owner"], policy)
    caller = await credential_for(db_session, people[role], kind)
    before = await written_rows(db_session)

    response = await save(
        role_client, caller, files=[manifest_file()], board_id=test_board.id
    )

    outcome = _expected_outcome(policy, role, kind)
    if outcome == "refused":
        assert response.status_code == 403, (
            f"{role}/{kind} under {policy}: {response.status_code} {response.text}"
        )
        assert await written_rows(db_session) == before
        return
    await _assert_outcome(db_session, response, outcome, version=1, latest_before=None)


@pytest.mark.parametrize(("role", "kind"), CALLERS)
@pytest.mark.parametrize("policy", POLICIES)
async def test_save_existing_skill_outcome_follows_caller_and_policy(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    owner,
    policy: str,
    role: str,
    kind: str,
):
    await switch_policy(role_client, people["owner"], policy)
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    caller = await credential_for(db_session, people[role], kind)
    before = await written_rows(db_session)

    response = await save(
        role_client,
        caller,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        board_id=test_board.id,
    )

    outcome = _expected_outcome(policy, role, kind)
    if outcome == "refused":
        assert response.status_code == 403, (
            f"{role}/{kind} under {policy}: {response.status_code} {response.text}"
        )
        assert await written_rows(db_session) == before
        assert (await stored_skill(db_session)).latest_published_version == 1
        return
    await _assert_outcome(db_session, response, outcome, version=2, latest_before=1)


# --- published: one request authors and publishes ------------------------------------


@pytest.mark.parametrize(
    ("kind", "credential_kind"),
    [(SESSION, "session"), (PLAIN_KEY, "api_key")],
)
async def test_save_by_writer_publishes_with_one_audit_event_and_one_activity(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner,
    kind: str,
    credential_kind: str,
):
    await switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    member = await credential_for(db_session, people["member"], kind)
    activities_before = len(await publication_activities(db_session))

    response = await save(
        role_client,
        member,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        reason="add the smoke suite",
    )

    assert_save_shape(response, status=PUBLISHED, version=2)
    events = await audit_events_of(db_session, version=2)
    published_events = [e for e in events if e.event_type == "published"]
    assert len(published_events) == 1, [e.event_type for e in events]
    assert "authored" in {e.event_type for e in events}
    event = published_events[0]
    assert event.reason == "add the smoke suite"
    assert event.actor["user_id"] == str(people["member"].id)
    assert event.actor["agent_id"] is None
    if kind == SESSION:
        assert event.actor["authentication_method"] in INTERACTIVE_METHODS
    else:
        assert event.actor["authentication_method"] == "api_key"

    activities = (await publication_activities(db_session))[activities_before:]
    assert len(activities) == 1
    params = activities[0].message_params
    assert activities[0].actor_id == people["member"].id
    assert params["skill_slug"] == SLUG
    assert params["skill_version"] == 2
    assert params["credential_kind"] == credential_kind
    assert params["change_reason"] == "add the smoke suite"
    assert params["diff_from_version"] == 1
    assert params["diff_to_version"] == 2


async def test_save_new_skill_by_writer_is_served_to_a_board_that_binds_it(
    role_client: AsyncClient, test_board: Board, owner
):
    response = await save(role_client, owner, files=[manifest_file()])

    assert_save_shape(response, status=PUBLISHED, version=1)
    await bind(role_client, owner, test_board)
    assert await effective_versions(role_client, owner, test_board) == {SLUG: 1}


async def test_save_existing_skill_by_writer_moves_what_a_bound_board_is_served(
    role_client: AsyncClient, test_board: Board, owner
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    await bind(role_client, owner, test_board)

    response = await save(
        role_client, owner, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert_save_shape(response, status=PUBLISHED, version=2)
    assert await effective_versions(role_client, owner, test_board) == {SLUG: 2}


# --- pending_review: a runner's save waits for one click ------------------------------


async def test_save_by_runner_waits_as_pending_approval_and_serves_nothing_new(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    await bind(role_client, owner, test_board)
    publications_before = len(await publication_activities(db_session))

    response = await save(
        role_client,
        runner,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        board_id=test_board.id,
    )

    data = assert_save_shape(response, status=PENDING_REVIEW, version=2)
    approval = await stored_approval(db_session, data["approval_id"])
    assert approval.status == ApprovalStatus.pending
    assert approval.category.value == "skill_publication"
    assert approval.risk_score > AUTO_APPROVE_THRESHOLD
    assert approval.board_id == test_board.id
    assert approval.action_payload["slug"] == SLUG
    assert approval.action_payload["version"] == 2
    row = await stored_version(db_session, 2)
    assert row.status == "proposed"
    assert row.approval_id == approval.id
    assert row.created_by_agent_id is not None
    assert "published" not in {
        e.event_type for e in await audit_events_of(db_session, version=2)
    }
    assert len(await publication_activities(db_session)) == publications_before
    assert await effective_versions(role_client, owner, test_board) == {SLUG: 1}


@pytest.mark.parametrize(
    ("policy", "approver_role"),
    [(REVIEWED, "admin"), (TRUSTED_TEAM, "member")],
)
async def test_save_by_runner_is_published_when_a_writer_approves(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    owner,
    runner,
    policy: str,
    approver_role: str,
):
    await switch_policy(role_client, people["owner"], policy)
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    await bind(role_client, owner, test_board)
    saved = await save(
        role_client,
        runner,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        board_id=test_board.id,
    )
    data = assert_save_shape(saved, status=PENDING_REVIEW, version=2)

    decided = await decide(
        role_client, session_of(people[approver_role]), data["approval_id"]
    )

    assert decided.status_code == 200, decided.text
    assert (await stored_version(db_session, 2)).status == "published"
    assert (await stored_skill(db_session)).latest_published_version == 2
    assert await effective_versions(role_client, owner, test_board) == {SLUG: 2}


async def test_save_new_skill_by_runner_stays_unpublished_until_approved(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    saved = await save(
        role_client, runner, files=[manifest_file()], board_id=test_board.id
    )
    data = assert_save_shape(saved, status=PENDING_REVIEW, version=1)
    assert (await stored_skill(db_session)).latest_published_version is None

    decided = await decide(role_client, owner, data["approval_id"])

    assert decided.status_code == 200, decided.text
    assert (await stored_skill(db_session)).latest_published_version == 1


async def test_save_by_runner_rejected_by_a_writer_publishes_nothing(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    saved = await save(
        role_client,
        runner,
        files=[manifest_file(SECOND_BODY)],
        base_version=1,
        board_id=test_board.id,
    )
    data = assert_save_shape(saved, status=PENDING_REVIEW, version=2)

    decided = await decide(role_client, owner, data["approval_id"], "rejected")

    assert decided.status_code == 200, decided.text
    assert (await stored_version(db_session, 2)).status == "rejected"
    assert (await stored_skill(db_session)).latest_published_version == 1


# --- refusals ------------------------------------------------------------------------


@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
@pytest.mark.parametrize(
    ("policy", "role"),
    [(REVIEWED, "member"), (REVIEWED, "viewer"), (TRUSTED_TEAM, "viewer")],
)
async def test_save_by_non_writer_403_says_caller_has_no_skill_rights(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    policy: str,
    role: str,
    kind: str,
):
    await switch_policy(role_client, people["owner"], policy)
    caller = await credential_for(db_session, people[role], kind)

    response = await save(role_client, caller, files=[manifest_file()])

    assert response.status_code == 403, response.text
    message = error_text(response)
    assert "you do not have skill rights in this workspace" in message, message
    assert "admins" not in message and "owners" not in message, message


@pytest.mark.parametrize("kind", [SESSION, PLAIN_KEY, AGENT_KEY])
@pytest.mark.parametrize("policy", POLICIES)
async def test_save_by_non_member_refused_leaves_nothing(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    policy: str,
    kind: str,
):
    await switch_policy(role_client, people["owner"], policy)
    stranger = User(email="stranger-skx4@valaris.dev", name="stranger")
    db_session.add(stranger)
    await db_session.flush()
    caller = await credential_for(db_session, stranger, kind)
    before = await written_rows(db_session)

    response = await save(
        role_client, caller, files=[manifest_file()], board_id=test_board.id
    )

    assert response.status_code == 403, response.text
    assert await written_rows(db_session) == before


async def test_save_by_member_refused_again_once_policy_returns_to_reviewed(
    role_client: AsyncClient, db_session: AsyncSession, people: dict[str, User], owner
):
    await switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    member = session_of(people["member"])
    first = await save(role_client, member, files=[manifest_file(FIRST_BODY)])
    assert_save_shape(first, status=PUBLISHED, version=1)
    restored = await role_client.patch(
        "/api/workspaces/default/config",
        json={"skills_policy": REVIEWED},
        headers=owner.headers,
    )
    assert restored.status_code == 200, restored.text
    before = await written_rows(db_session)

    response = await save(
        role_client, member, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert response.status_code == 403, response.text
    assert await written_rows(db_session) == before
