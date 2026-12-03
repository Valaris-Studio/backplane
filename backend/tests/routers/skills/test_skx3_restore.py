# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-3 — restore: an earlier version's bytes published as a new version.

RED phase. The contract:

    POST /api/workspaces/{slug}/skills/{skill_slug}/versions/{version}/restore
    body {"reason": "..."} — optional, as is the body itself

    201  a NEW published version (highest version number + 1) carrying the
         target's exact files and content hash, in the version-read schema.
         `base_version` is the latest published version it replaced, and
         `provenance.restored_from_version` names the target.
    200  the target's bytes already are the latest published version: nothing
         is written and that latest version is returned (safe to retry).
    422  the target is not a published version.
    404  unknown skill or version.
    403  the skill write gate (test_skx3_restore_gate.py).

Restore on an archived skill is refused (round 2, ruling 4:
test_skx3_review_gaps.py).

A restore writes a `restored` audit event (details.restored_from_version)
beside the normal `published` one, and never opens an approval.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board
from app.models.skills.skill import SkillVersion
from app.models.user import User
from app.models.workspace import Workspace

from tests.conftest import _raw_api_key
from tests.routers.skills.skx3_support import (
    BAD_BODY,
    GOOD_BODY,
    SKILLS_URL,
    SLUG,
    THIRD_BODY,
    add_unpublished_version,
    add_version,
    audit_events,
    restore,
    seed_published_versions,
    seeded_skill,
    skill_detail,
    version_detail,
    written_rows,
)

# What a non-key login is recorded as: `session` behind a cookie, `dev` in the
# header tier this test app runs.
INTERACTIVE_METHODS = {"session", "dev"}


@pytest.fixture
def owner_headers(test_workspace: Workspace, test_user: User) -> dict[str, str]:
    return {"X-User-Email": test_user.email}


def _board_skills_url(board: Board) -> str:
    return f"/api/workspaces/default/boards/{board.id}/skills"


async def _effective_versions(
    client: AsyncClient, headers: dict, board: Board
) -> list[tuple[str, int, str]]:
    response = await client.get(_board_skills_url(board), headers=headers)
    assert response.status_code == 200, response.text
    return [
        (item["slug"], item["version"], item["content_hash"])
        for item in response.json()["skills"]
    ]


# --- a restore is a new immutable published version ---------------------------


async def test_restore_version_creates_new_published_version_with_target_bytes(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    good = await version_detail(role_client, owner_headers, 1)

    response = await restore(role_client, owner_headers, 1, reason="v2 broke releases")

    assert response.status_code == 201, response.text
    restored = response.json()
    assert restored["version"] == 3
    assert restored["status"] == "published"
    assert restored["content_hash"] == good["content_hash"]
    assert restored["id"] != good["id"]
    stored = await version_detail(role_client, owner_headers, 3)
    assert stored["files"] == good["files"]
    assert stored["content_hash"] == good["content_hash"]


async def test_restore_version_moves_latest_published_version(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])

    response = await restore(role_client, owner_headers, 1)

    assert response.status_code == 201, response.text
    detail = await skill_detail(role_client, owner_headers)
    assert detail["latest_published_version"] == 3
    assert [(v["version"], v["status"]) for v in detail["versions"]] == [
        (1, "published"),
        (2, "published"),
        (3, "published"),
    ]


async def test_restore_version_leaves_target_and_replaced_versions_untouched(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    before = [await version_detail(role_client, owner_headers, n) for n in (1, 2)]

    response = await restore(role_client, owner_headers, 1, reason="undo")

    assert response.status_code == 201, response.text
    after = [await version_detail(role_client, owner_headers, n) for n in (1, 2)]
    assert after == before


async def test_restore_version_records_base_reason_and_restored_from_provenance(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
):
    await seed_published_versions(
        role_client, owner_headers, [GOOD_BODY, BAD_BODY, THIRD_BODY]
    )

    response = await restore(role_client, owner_headers, 1, reason="v3 is not ready")

    assert response.status_code == 201, response.text
    restored = response.json()
    assert restored["base_version"] == 3
    assert restored["reason"] == "v3 is not ready"
    assert restored["created_by_user_id"] == str(test_user.id)
    assert restored["provenance"]["user_id"] == str(test_user.id)
    assert restored["provenance"]["authentication_method"] in INTERACTIVE_METHODS
    assert restored["provenance"]["restored_from_version"] == 1
    row = (
        await db_session.execute(select(SkillVersion).where(SkillVersion.version == 4))
    ).scalar_one()
    assert row.provenance["restored_from_version"] == 1
    assert row.base_version == 3


async def test_restore_version_without_body_succeeds_with_null_reason(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])

    response = await role_client.post(
        f"{SKILLS_URL}/{SLUG}/versions/1/restore", headers=owner_headers
    )

    assert response.status_code == 201, response.text
    assert response.json()["reason"] is None


async def test_restore_version_reason_over_limit_422_writes_nothing(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    before = await written_rows(db_session)

    response = await restore(role_client, owner_headers, 1, reason="x" * 1025)

    assert response.status_code == 422, response.text
    assert await written_rows(db_session) == before


async def test_restore_version_numbers_past_a_trailing_draft(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    drafted = await add_version(role_client, owner_headers, THIRD_BODY)
    assert drafted.status_code == 201, drafted.text

    response = await restore(role_client, owner_headers, 1)

    assert response.status_code == 201, response.text
    assert response.json()["version"] == 4
    assert response.json()["base_version"] == 2
    detail = await skill_detail(role_client, owner_headers)
    assert detail["latest_published_version"] == 4
    assert detail["versions"][2]["status"] == "draft"


async def test_restore_version_does_not_open_an_approval(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])

    response = await restore(role_client, owner_headers, 1)

    assert response.status_code == 201, response.text
    assert response.json()["approval_id"] is None
    assert (await written_rows(db_session)).approvals == 0


# --- boards -----------------------------------------------------------------------


async def test_restore_version_reaches_boards_following_latest_but_not_pinned_boards(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_board: Board,
    test_user: User,
):
    pinned_board = Board(
        workspace_id=test_board.workspace_id,
        name="Pinned Board",
        slug="pinned-board",
        description="pinned at the bad version on purpose",
        created_by=test_user.id,
    )
    db_session.add(pinned_board)
    await db_session.flush()
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    good_hash = (await version_detail(role_client, owner_headers, 1))["content_hash"]
    bad_hash = (await version_detail(role_client, owner_headers, 2))["content_hash"]
    followed = await role_client.put(
        f"{_board_skills_url(test_board)}/{SLUG}", json={}, headers=owner_headers
    )
    assert followed.status_code == 200, followed.text
    pinned = await role_client.put(
        f"{_board_skills_url(pinned_board)}/{SLUG}",
        json={"pinned_version": 2},
        headers=owner_headers,
    )
    assert pinned.status_code == 200, pinned.text
    assert await _effective_versions(role_client, owner_headers, test_board) == [
        (SLUG, 2, bad_hash)
    ]

    response = await restore(role_client, owner_headers, 1, reason="bad edit")

    assert response.status_code == 201, response.text
    assert await _effective_versions(role_client, owner_headers, test_board) == [
        (SLUG, 3, good_hash)
    ]
    assert await _effective_versions(role_client, owner_headers, pinned_board) == [
        (SLUG, 2, bad_hash)
    ]


# --- audit --------------------------------------------------------------------------


async def test_restore_version_writes_restored_and_published_audit_events(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    events_before = {event.id for event in await audit_events(db_session)}

    response = await restore(role_client, owner_headers, 1, reason="v2 broke releases")

    assert response.status_code == 201, response.text
    new_events = [
        event
        for event in await audit_events(db_session)
        if event.id not in events_before
    ]
    assert {event.version for event in new_events} == {3}
    by_type = {event.event_type: event for event in new_events}
    assert sorted(
        event.event_type
        for event in new_events
        if event.event_type in ("restored", "published")
    ) == ["published", "restored"]
    restored = by_type["restored"]
    assert restored.details["restored_from_version"] == 1
    assert restored.reason == "v2 broke releases"
    for event in (restored, by_type["published"]):
        assert event.actor["user_id"] == str(test_user.id)
        assert event.actor["agent_id"] is None
        assert event.actor["credential_id"] is None
        assert event.actor["authentication_method"] in INTERACTIVE_METHODS


async def test_restore_version_with_personal_key_records_the_key_in_audit(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    key, raw_key = _raw_api_key(test_user, "personal-restore-key")
    db_session.add(key)
    await db_session.flush()

    response = await restore(
        role_client, {"Authorization": f"Bearer {raw_key}"}, 1, reason="from a script"
    )

    assert response.status_code == 201, response.text
    assert response.json()["provenance"]["credential_id"] == str(key.id)
    assert response.json()["provenance"]["authentication_method"] == "api_key"
    by_type = {
        event.event_type: event
        for event in await audit_events(db_session)
        if event.version == 3
    }
    for event_type in ("restored", "published"):
        assert by_type[event_type].actor["credential_id"] == str(key.id)
        assert by_type[event_type].actor["authentication_method"] == "api_key"
        assert raw_key not in str(by_type[event_type].actor)


async def test_restore_version_appears_in_the_history_endpoint(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    restored = await restore(role_client, owner_headers, 1, reason="undo")
    assert restored.status_code == 201, restored.text

    history = await role_client.get(
        f"{SKILLS_URL}/{SLUG}/history", headers=owner_headers
    )

    assert history.status_code == 200, history.text
    restored_events = [
        item for item in history.json()["items"] if item["event_type"] == "restored"
    ]
    assert len(restored_events) == 1
    assert restored_events[0]["version"] == 3
    assert restored_events[0]["details"]["restored_from_version"] == 1
    assert restored_events[0]["reason"] == "undo"


# --- content-hash idempotency must not swallow a real restore ------------------------


async def test_restore_version_whose_hash_already_exists_on_an_older_version_still_creates(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    """v1 and v3 share bytes, v4 is the latest: restoring v1 is a real change
    for every board, however many older versions carry the same hash."""
    await seed_published_versions(
        role_client, owner_headers, [GOOD_BODY, BAD_BODY, GOOD_BODY, THIRD_BODY]
    )
    good = await version_detail(role_client, owner_headers, 1)
    assert (await version_detail(role_client, owner_headers, 3))[
        "content_hash"
    ] == good["content_hash"]
    before = await written_rows(db_session)

    response = await restore(role_client, owner_headers, 1)

    assert response.status_code == 201, response.text
    assert response.json()["version"] == 5
    assert response.json()["content_hash"] == good["content_hash"]
    assert (await written_rows(db_session)).versions == before.versions + 1
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 5


async def test_restore_latest_published_version_is_a_noop_200(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    before = await written_rows(db_session)

    response = await restore(role_client, owner_headers, 2, reason="nothing to undo")

    assert response.status_code == 200, response.text
    assert response.json()["version"] == 2
    assert response.json()["status"] == "published"
    assert await written_rows(db_session) == before
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 2


async def test_restore_older_version_with_the_latest_bytes_is_a_noop_200(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(
        role_client, owner_headers, [GOOD_BODY, BAD_BODY, GOOD_BODY]
    )
    before = await written_rows(db_session)

    response = await restore(role_client, owner_headers, 1)

    assert response.status_code == 200, response.text
    assert response.json()["version"] == 3
    assert await written_rows(db_session) == before


async def test_restore_version_retry_returns_the_first_restore_and_writes_nothing(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    first = await restore(role_client, owner_headers, 1, reason="undo")
    assert first.status_code == 201, first.text
    after_first = await written_rows(db_session)

    retry = await restore(role_client, owner_headers, 1, reason="undo")

    assert retry.status_code == 200, retry.text
    assert retry.json()["version"] == first.json()["version"] == 3
    assert retry.json()["id"] == first.json()["id"]
    assert await written_rows(db_session) == after_first
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 3


async def test_restore_version_after_restore_can_swing_back_to_the_other_bytes(
    role_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    bad_hash = (await version_detail(role_client, owner_headers, 2))["content_hash"]
    undone = await restore(role_client, owner_headers, 1)
    assert undone.status_code == 201, undone.text

    redone = await restore(role_client, owner_headers, 2)

    assert redone.status_code == 201, redone.text
    assert redone.json()["version"] == 4
    assert redone.json()["content_hash"] == bad_hash
    assert redone.json()["base_version"] == 3
    assert redone.json()["provenance"]["restored_from_version"] == 2


# --- what cannot be restored ----------------------------------------------------------


async def test_restore_draft_version_422_writes_nothing(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    drafted = await add_version(role_client, owner_headers, THIRD_BODY)
    assert drafted.status_code == 201, drafted.text
    before = await written_rows(db_session)

    response = await restore(role_client, owner_headers, 3)

    assert response.status_code == 422, response.text
    assert "published" in str(response.json()["detail"]).lower()
    assert await written_rows(db_session) == before
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 2


@pytest.mark.parametrize("unpublished_status", ["proposed", "rejected"])
async def test_restore_unpublished_version_422_writes_nothing(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    unpublished_status: str,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    skill = await seeded_skill(db_session)
    await add_unpublished_version(db_session, skill.id, 3, unpublished_status)
    before = await written_rows(db_session)

    response = await restore(role_client, owner_headers, 3)

    assert response.status_code == 422, response.text
    assert "published" in str(response.json()["detail"]).lower()
    assert await written_rows(db_session) == before
    row = (
        await db_session.execute(select(SkillVersion).where(SkillVersion.version == 3))
    ).scalar_one()
    assert row.status == unpublished_status


async def test_restore_only_draft_of_never_published_skill_422(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    created = await role_client.post(
        SKILLS_URL,
        json={
            "slug": SLUG,
            "files": [
                {
                    "path": "SKILL.md",
                    "content": "---\nname: Draft Only\ndescription: Never published.\n---\n\nbody\n",
                }
            ],
        },
        headers=owner_headers,
    )
    assert created.status_code == 201, created.text
    before = await written_rows(db_session)

    response = await restore(role_client, owner_headers, 1)

    assert response.status_code == 422, response.text
    assert await written_rows(db_session) == before
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] is None


async def test_restore_unknown_version_404(
    role_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    before = await written_rows(db_session)

    response = await restore(role_client, owner_headers, 9)

    assert response.status_code == 404, response.text
    # A bare unrouted 404 says "Not Found"; this one must come from the service.
    assert "version" in str(response.json()["detail"]).lower()
    assert await written_rows(db_session) == before


async def test_restore_version_of_unknown_skill_404(
    role_client: AsyncClient, owner_headers: dict
):
    response = await restore(role_client, owner_headers, 1, slug="no-such-skill")

    assert response.status_code == 404, response.text
    assert "skill" in str(response.json()["detail"]).lower()


async def test_restore_version_of_skill_in_another_workspace_404(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
):
    from app.models.workspace import WorkspaceMember, WorkspaceRole

    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    other = Workspace(name="Other", slug="other", created_by=test_user.id)
    db_session.add(other)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(
            workspace_id=other.id, user_id=test_user.id, role=WorkspaceRole.owner
        )
    )
    await db_session.flush()
    before = await written_rows(db_session)

    response = await role_client.post(
        f"/api/workspaces/other/skills/{SLUG}/versions/1/restore",
        headers=owner_headers,
    )

    assert response.status_code == 404, response.text
    assert "skill" in str(response.json()["detail"]).lower()
    assert await written_rows(db_session) == before
