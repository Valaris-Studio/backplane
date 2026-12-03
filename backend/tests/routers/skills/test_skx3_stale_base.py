# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-3 — an edit made against an outdated version is refused, not stacked.

RED phase. `base_version` stays optional. When it is given and strictly lower
than the skill's `latest_published_version`, the request is a 409:

    {"detail": "...", "error_code": "stale_base_version",
     "context": {"current_version": <latest published>, ...}}

Checked when a version is created with a `base_version` (direct add and agent
proposal alike) and again when a version is published, against the
`base_version` stored on it: a draft that was current when written and fell
behind since stays a draft. Omitting `base_version` opts out of the check at
creation; at publish a draft numbered below the latest published version is
refused the same way even without a base (round 2, ruling 3).
"""

import uuid

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.approvals.approval import ApprovalRequest, ApprovalStatus
from app.models.skills.skill import SkillVersion
from app.models.user import User
from app.models.workspace import Workspace

from tests.routers.skills.conftest import mint_agent_key
from tests.routers.skills.skx3_support import (
    APPROVALS_URL,
    BAD_BODY,
    GOOD_BODY,
    PROPOSALS_URL,
    SKILLS_URL,
    SLUG,
    STALE_BASE_ERROR_CODE,
    THIRD_BODY,
    add_version,
    audit_events,
    bundle,
    publish,
    seed_published_versions,
    skill_detail,
    written_rows,
)

FOURTH_BODY = "## Steps\n\n1. Tag the release.\n2. Announce it.\n3. Rest.\n"


@pytest.fixture
def owner_headers(test_workspace: Workspace, test_user: User) -> dict[str, str]:
    return {"X-User-Email": test_user.email}


def _assert_stale_base_conflict(response: Response, current_version: int) -> None:
    assert response.status_code == 409, response.text
    body = response.json()
    assert body["error_code"] == STALE_BASE_ERROR_CODE
    assert body["context"]["current_version"] == current_version
    assert isinstance(body["detail"], str) and body["detail"]


async def _version_status(db: AsyncSession, version: int) -> str:
    return (
        await db.execute(
            select(SkillVersion.status).where(SkillVersion.version == version)
        )
    ).scalar_one()


async def _propose(client: AsyncClient, headers: dict, body: str, **fields) -> Response:
    return await client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": bundle(body), **fields},
        headers=headers,
    )


# --- at creation ----------------------------------------------------------------


async def test_create_version_base_behind_latest_409_carries_current_version(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    before = await written_rows(db_session)

    response = await add_version(role_client, owner_headers, THIRD_BODY, base_version=1)

    _assert_stale_base_conflict(response, current_version=2)
    assert await written_rows(db_session) == before
    detail = await skill_detail(role_client, owner_headers)
    assert [v["version"] for v in detail["versions"]] == [1, 2]


async def test_create_version_base_far_behind_latest_409_names_latest_not_base_plus_one(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(
        role_client, owner_headers, [GOOD_BODY, BAD_BODY, THIRD_BODY]
    )

    response = await add_version(
        role_client, owner_headers, FOURTH_BODY, base_version=1
    )

    _assert_stale_base_conflict(response, current_version=3)


async def test_create_version_base_behind_is_measured_against_published_not_drafts(
    role_client: AsyncClient, owner_headers: dict
):
    """v3 is only a draft: v2 is still what everyone runs, so an edit based
    on v2 is current."""
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    drafted = await add_version(role_client, owner_headers, THIRD_BODY)
    assert drafted.status_code == 201, drafted.text

    stale = await add_version(role_client, owner_headers, FOURTH_BODY, base_version=1)

    _assert_stale_base_conflict(stale, current_version=2)


async def test_create_version_stale_base_retry_on_current_base_succeeds(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    refused = await add_version(role_client, owner_headers, THIRD_BODY, base_version=1)
    _assert_stale_base_conflict(refused, current_version=2)

    retried = await add_version(
        role_client,
        owner_headers,
        THIRD_BODY,
        base_version=refused.json()["context"]["current_version"],
    )

    assert retried.status_code == 201, retried.text
    assert retried.json()["version"] == 3
    assert retried.json()["base_version"] == 2


async def test_propose_skill_base_behind_latest_409_leaves_no_version_or_approval(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    runner_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }
    before = await written_rows(db_session)

    response = await _propose(role_client, runner_headers, THIRD_BODY, base_version=1)

    _assert_stale_base_conflict(response, current_version=2)
    assert await written_rows(db_session) == before


# --- at publish -------------------------------------------------------------------


async def test_publish_draft_whose_base_fell_behind_409_and_stays_draft(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    slow_draft = await add_version(role_client, owner_headers, BAD_BODY, base_version=1)
    assert slow_draft.status_code == 201, slow_draft.text
    fast_draft = await add_version(
        role_client, owner_headers, THIRD_BODY, base_version=1
    )
    assert fast_draft.status_code == 201, fast_draft.text
    fast_published = await publish(role_client, owner_headers, 3)
    assert fast_published.status_code == 200, fast_published.text
    before = await written_rows(db_session)

    response = await publish(role_client, owner_headers, 2)

    _assert_stale_base_conflict(response, current_version=3)
    assert await _version_status(db_session, 2) == "draft"
    assert await written_rows(db_session) == before
    assert not [
        event
        for event in await audit_events(db_session)
        if event.version == 2 and event.event_type == "published"
    ]
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 3


async def test_publish_fresh_draft_on_current_base_after_a_stale_refusal_succeeds(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    for body in (BAD_BODY, THIRD_BODY):
        drafted = await add_version(role_client, owner_headers, body, base_version=1)
        assert drafted.status_code == 201, drafted.text
    assert (await publish(role_client, owner_headers, 3)).status_code == 200
    refused = await publish(role_client, owner_headers, 2)
    _assert_stale_base_conflict(refused, current_version=3)

    rebased = await add_version(role_client, owner_headers, FOURTH_BODY, base_version=3)
    assert rebased.status_code == 201, rebased.text
    response = await publish(role_client, owner_headers, rebased.json()["version"])

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "published"
    assert response.json()["base_version"] == 3
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 4


async def test_approve_proposal_whose_base_fell_behind_409_and_stays_pending(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
):
    """Approving publishes, so it meets the same check: one click must not
    overwrite an edit the proposal never saw."""
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    runner_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }
    proposed = await _propose(role_client, runner_headers, BAD_BODY, base_version=1)
    assert proposed.status_code == 201, proposed.text
    newer = await add_version(role_client, owner_headers, THIRD_BODY, base_version=1)
    assert newer.status_code == 201, newer.text
    assert (await publish(role_client, owner_headers, 3)).status_code == 200

    response = await role_client.post(
        f"{APPROVALS_URL}/{proposed.json()['approval_id']}/decide",
        json={"decision": "approved", "reason": "one click"},
        headers=owner_headers,
    )

    _assert_stale_base_conflict(response, current_version=3)
    assert await _version_status(db_session, 2) == "proposed"
    approval = (
        await db_session.execute(
            select(ApprovalRequest).where(
                ApprovalRequest.id == uuid.UUID(proposed.json()["approval_id"])
            )
        )
    ).scalar_one()
    assert approval.status == ApprovalStatus.pending
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 3


# --- pins: what the check must not start refusing ------------------------------------


async def test_create_version_base_equal_to_latest_accepted(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])

    response = await add_version(role_client, owner_headers, THIRD_BODY, base_version=2)

    assert response.status_code == 201, response.text
    assert response.json()["base_version"] == 2
    assert response.json()["status"] == "draft"


async def test_create_version_without_base_accepted_whatever_the_latest(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(
        role_client, owner_headers, [GOOD_BODY, BAD_BODY, THIRD_BODY]
    )

    response = await add_version(role_client, owner_headers, FOURTH_BODY)

    assert response.status_code == 201, response.text
    assert response.json()["base_version"] is None


async def test_create_version_base_on_a_draft_ahead_of_latest_accepted(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(role_client, owner_headers, BAD_BODY, base_version=1)
    assert drafted.status_code == 201, drafted.text

    response = await add_version(role_client, owner_headers, THIRD_BODY, base_version=2)

    assert response.status_code == 201, response.text
    assert response.json()["base_version"] == 2


async def test_create_version_base_on_never_published_skill_accepted(
    role_client: AsyncClient, owner_headers: dict
):
    created = await role_client.post(
        SKILLS_URL, json={"slug": SLUG, "files": bundle(GOOD_BODY)}, headers=owner_headers
    )
    assert created.status_code == 201, created.text

    response = await add_version(role_client, owner_headers, BAD_BODY, base_version=1)

    assert response.status_code == 201, response.text


async def test_create_version_unknown_base_still_422(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])

    response = await add_version(role_client, owner_headers, BAD_BODY, base_version=7)

    assert response.status_code == 422, response.text


@pytest.mark.parametrize("draft_base", [None, 1])
async def test_publish_draft_numbered_below_latest_409_stays_draft_and_latest_never_moves_down(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    draft_base: int | None,
):
    """Round 2 ruling 3, reversing the earlier pin: an older draft is refused
    whether or not it named a base, so publishing v3 and then v2 can neither
    lower the pointer nor leave a "published" version nobody runs."""
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    fields = {} if draft_base is None else {"base_version": draft_base}
    older = await add_version(role_client, owner_headers, BAD_BODY, **fields)
    assert older.status_code == 201, older.text
    newer = await add_version(role_client, owner_headers, THIRD_BODY)
    assert newer.status_code == 201, newer.text
    assert (await publish(role_client, owner_headers, 3)).status_code == 200
    before = await written_rows(db_session)

    response = await publish(role_client, owner_headers, 2, reason="late")

    _assert_stale_base_conflict(response, current_version=3)
    assert await _version_status(db_session, 2) == "draft"
    assert await written_rows(db_session) == before
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 3


async def test_publish_draft_on_current_base_publishes(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(role_client, owner_headers, BAD_BODY, base_version=1)
    assert drafted.status_code == 201, drafted.text

    response = await publish(role_client, owner_headers, 2)

    assert response.status_code == 200, response.text
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 2


async def test_republish_published_version_whose_base_is_now_behind_stays_200(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    """Publish is idempotent: a retry of a publish that already happened is
    not a stale edit, however far the skill has moved since."""
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    for body, base in ((BAD_BODY, 1), (THIRD_BODY, 2)):
        drafted = await add_version(role_client, owner_headers, body, base_version=base)
        assert drafted.status_code == 201, drafted.text
        published = await publish(role_client, owner_headers, drafted.json()["version"])
        assert published.status_code == 200, published.text
    before = await written_rows(db_session)

    response = await publish(role_client, owner_headers, 2)

    assert response.status_code == 200, response.text
    assert await written_rows(db_session) == before
