# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-3 — behaviour that restore, the stale-base check and the race mapping
must leave exactly as it is. Every test here is green before the card.

The stale-base pins (equal, omitted, ahead, unknown base) live beside the rule
in test_skx3_stale_base.py.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace

from tests.routers.skills.conftest import mint_agent_key
from tests.routers.skills.skx3_support import (
    BAD_BODY,
    GOOD_BODY,
    PROPOSALS_URL,
    SKILLS_URL,
    SLUG,
    THIRD_BODY,
    add_version,
    audit_events,
    bundle,
    publish,
    seed_published_versions,
    skill_detail,
    version_url,
    written_rows,
)
from tests.routers.skills.test_skills_policy import (  # noqa: F401 — `people` is a fixture
    TRUSTED_TEAM,
    _session_of,
    _switch_policy,
    people,
)


@pytest.fixture
def owner_headers(test_workspace: Workspace, test_user: User) -> dict[str, str]:
    return {"X-User-Email": test_user.email}


async def test_publish_version_without_body_or_base_version_still_200(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    created = await role_client.post(
        SKILLS_URL, json={"slug": SLUG, "files": bundle(GOOD_BODY)}, headers=owner_headers
    )
    assert created.status_code == 201, created.text

    response = await role_client.post(
        f"{version_url(1)}/publish", headers=owner_headers
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "published"
    assert response.json()["base_version"] is None
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 1
    published = [
        event
        for event in await audit_events(db_session)
        if event.event_type == "published"
    ]
    assert len(published) == 1
    assert published[0].reason is None


async def test_publish_version_twice_is_idempotent_and_writes_nothing_more(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    before = await written_rows(db_session)

    again = await publish(role_client, owner_headers, 1)

    assert again.status_code == 200, again.text
    assert await written_rows(db_session) == before


async def test_create_skill_retry_on_slug_returns_existing_without_stacking_versions(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    first = await role_client.post(
        SKILLS_URL, json={"slug": SLUG, "files": bundle(GOOD_BODY)}, headers=owner_headers
    )
    assert first.status_code == 201, first.text
    before = await written_rows(db_session)

    retry = await role_client.post(
        SKILLS_URL, json={"slug": SLUG, "files": bundle(BAD_BODY)}, headers=owner_headers
    )

    assert retry.status_code == 200, retry.text
    assert retry.json()["id"] == first.json()["id"]
    assert await written_rows(db_session) == before


async def test_propose_skill_same_bytes_while_pending_returns_the_same_proposal(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
):
    """The content-hash idempotency that exists today: a pending proposal with
    the same bytes is returned, not stacked."""
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    runner_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }
    proposal = {"slug": SLUG, "files": bundle(BAD_BODY), "base_version": 1}
    first = await role_client.post(PROPOSALS_URL, json=proposal, headers=runner_headers)
    assert first.status_code == 201, first.text
    before = await written_rows(db_session)

    retry = await role_client.post(PROPOSALS_URL, json=proposal, headers=runner_headers)

    assert retry.status_code == 200, retry.text
    assert retry.json()["approval_id"] == first.json()["approval_id"]
    assert retry.json()["version"] == first.json()["version"] == 2
    assert await written_rows(db_session) == before


async def test_create_version_content_hash_ignores_upload_order(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    notes = {"path": "notes.md", "content": "remember the changelog\n"}
    manifest = bundle(BAD_BODY)[0]

    forward = await role_client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={"files": [manifest, notes]},
        headers=owner_headers,
    )
    backward = await role_client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={"files": [notes, manifest]},
        headers=owner_headers,
    )

    assert forward.status_code == 201, forward.text
    assert backward.status_code == 201, backward.text
    assert forward.json()["content_hash"] == backward.json()["content_hash"]


async def test_create_version_on_archived_skill_still_201(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    archived = await role_client.post(
        f"{SKILLS_URL}/{SLUG}/archive", headers=owner_headers
    )
    assert archived.status_code == 200, archived.text

    response = await add_version(role_client, owner_headers, BAD_BODY)

    assert response.status_code == 201, response.text


# --- SKX-1 --------------------------------------------------------------------------


async def test_pin_board_to_draft_version_still_422(
    role_client: AsyncClient, owner_headers: dict, test_board: Board
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(role_client, owner_headers, BAD_BODY, base_version=1)
    assert drafted.status_code == 201, drafted.text

    response = await role_client.put(
        f"/api/workspaces/default/boards/{test_board.id}/skills/{SLUG}",
        json={"pinned_version": 2},
        headers=owner_headers,
    )

    assert response.status_code == 422, response.text


async def test_effective_set_still_ignores_a_draft_on_the_current_base(
    role_client: AsyncClient, owner_headers: dict, test_board: Board
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    board_skills_url = f"/api/workspaces/default/boards/{test_board.id}/skills"
    bound = await role_client.put(
        f"{board_skills_url}/{SLUG}", json={}, headers=owner_headers
    )
    assert bound.status_code == 200, bound.text
    drafted = await add_version(role_client, owner_headers, THIRD_BODY, base_version=2)
    assert drafted.status_code == 201, drafted.text

    effective = await role_client.get(board_skills_url, headers=owner_headers)

    assert [item["version"] for item in effective.json()["skills"]] == [2]


# --- SKX-2 --------------------------------------------------------------------------


@pytest.mark.parametrize("role", ["member", "viewer"])
async def test_add_and_publish_version_still_refused_below_admin_under_reviewed(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],  # noqa: F811
    role: str,
):
    owner_headers = _session_of(people["owner"]).headers
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(role_client, owner_headers, BAD_BODY, base_version=1)
    assert drafted.status_code == 201, drafted.text
    headers = _session_of(people[role]).headers
    before = await written_rows(db_session)

    added = await add_version(role_client, headers, THIRD_BODY, base_version=1)
    published = await publish(role_client, headers, 2, reason="not mine to publish")

    assert added.status_code == 403, added.text
    assert published.status_code == 403, published.text
    assert await written_rows(db_session) == before


async def test_member_adds_and_publishes_on_current_base_under_trusted_team(
    role_client: AsyncClient,
    people: dict[str, User],  # noqa: F811
):
    owner_headers = _session_of(people["owner"]).headers
    member_headers = _session_of(people["member"]).headers
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])

    added = await add_version(role_client, member_headers, BAD_BODY, base_version=1)
    assert added.status_code == 201, added.text
    published = await publish(role_client, member_headers, 2)

    assert published.status_code == 200, published.text
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 2


async def test_agent_key_still_cannot_add_or_publish_a_version_directly(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(role_client, owner_headers, BAD_BODY, base_version=1)
    assert drafted.status_code == 201, drafted.text
    runner_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }
    before = await written_rows(db_session)

    added = await add_version(role_client, runner_headers, THIRD_BODY, base_version=1)
    published = await publish(role_client, runner_headers, 2)

    assert added.status_code == 403, added.text
    assert published.status_code == 403, published.text
    assert await written_rows(db_session) == before
