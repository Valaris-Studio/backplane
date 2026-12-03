# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-9: everything around a version keeps working once it holds binaries.

RED phase. Listings, history pages and board effective sets answer for a skill
whose latest version has binary files and never carry or fetch their bytes.
The diff reports a binary by digest and size instead of text. The prose lint
and the manifest reader skip entries that have no `content`. Publish, restore
and the proposal path carry binaries through, behind the same write gates.
"""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from tests.routers.skills.conftest import mint_agent_key, skill_md
from tests.routers.skills.skx9_support import (
    APPROVALS_URL,
    ARCHIVE_BYTES,
    ARCHIVE_PATH,
    CONFIG_URL,
    FONT_BYTES,
    FONT_PATH,
    INVALID_UTF8,
    MANIFEST,
    OTHER_FONT_BYTES,
    PROPOSALS_URL,
    SKILL_NAME,
    SKILLS_URL,
    add_version,
    assert_carries_no_bytes,
    b64,
    blob_digests,
    blob_payload_reads,
    blob_reference,
    bytes_file,
    create_skill,
    files_by_path,
    font_bundle,
    get_version,
    manifest_file,
    post_skill,
    post_version,
    publish,
    raw_file_url,
    require_binary_uploads,
    sha256_hex,
    version_url,
)

SLUG = "poster-kit"
SECOND_BODY = "## Steps\n\n1. Set the headline.\n"
THIRD_BODY = "## Steps\n\n1. Set the headline.\n2. Export.\n"

REMOVED_PATH = "assets/removed.bin"
CHANGED_PATH = "assets/changed.bin"
ADDED_PATH = "assets/added.bin"
KEPT_PATH = "assets/kept.bin"
NOTES_PATH = "references/notes.md"

REMOVED_BYTES = b"\x00removed\xff"
CHANGED_BEFORE = b"\x00changed, before\xff"
CHANGED_AFTER = b"\x00changed, after and longer\xff"
ADDED_BYTES = b"\x00added\xff"
KEPT_BYTES = b"\x00kept\xff"

# `work-management` does not hold `create_note`, so prose naming it is linted.
LINTED_MANIFEST = skill_md(
    name=SKILL_NAME,
    extra_frontmatter="toolsets: [work-management]",
    body="## Steps\n\n1. Call create_note with the summary.\n",
)
TOOL_NAME_INSIDE_BINARY = b"\x00 create_resource \xff"


def board_skills_url(board: Board) -> str:
    return f"/api/workspaces/default/boards/{board.id}/skills"


def diff_by_path(diff: dict) -> dict[str, dict]:
    return {entry["path"]: entry for entry in diff["files"]}


async def get_diff(client: AsyncClient, from_version: int, to_version: int):
    return await client.get(
        f"{SKILLS_URL}/{SLUG}/diff",
        params={"from_version": from_version, "to_version": to_version},
    )


async def seed_two_binary_versions(client: AsyncClient) -> None:
    await create_skill(
        client,
        SLUG,
        [
            manifest_file(),
            {"path": NOTES_PATH, "content": "Ink first.\n"},
            bytes_file(REMOVED_PATH, REMOVED_BYTES),
            bytes_file(CHANGED_PATH, CHANGED_BEFORE),
            bytes_file(KEPT_PATH, KEPT_BYTES),
        ],
    )
    await add_version(
        client,
        SLUG,
        [
            manifest_file(SECOND_BODY),
            {"path": NOTES_PATH, "content": "Ink first.\n"},
            bytes_file(CHANGED_PATH, CHANGED_AFTER),
            bytes_file(ADDED_PATH, ADDED_BYTES),
            blob_reference(KEPT_PATH, KEPT_BYTES),
        ],
    )


async def add_person(
    db: AsyncSession, workspace: Workspace, role: WorkspaceRole
) -> dict[str, str]:
    user = User(email=f"{role.value}-skx9@valaris.dev", name=role.value)
    db.add(user)
    await db.flush()
    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=role))
    await db.flush()
    return {"X-User-Email": user.email}


# --- listings never carry or fetch bytes ----------------------------------------


async def test_list_skills_with_binary_latest_version_carries_no_bytes(
    client: AsyncClient, db_engine: AsyncEngine, test_workspace: Workspace
):
    created = await create_skill(client, SLUG, font_bundle())
    await publish(client, SLUG, 1)

    with blob_payload_reads(db_engine) as payload_reads:
        listing = await client.get(SKILLS_URL)
        detail = await client.get(f"{SKILLS_URL}/{SLUG}")

    assert listing.status_code == 200, listing.text
    item = next(i for i in listing.json()["skills"] if i["slug"] == SLUG)
    assert item["name"] == SKILL_NAME
    assert item["latest_published_version"] == 1
    assert detail.status_code == 200, detail.text
    assert detail.json()["versions"][0]["content_hash"] == (
        created["versions"][0]["content_hash"]
    )
    assert_carries_no_bytes(listing, FONT_BYTES)
    assert_carries_no_bytes(detail, FONT_BYTES)
    assert payload_reads == []


async def test_list_skill_versions_and_history_with_binary_versions_carry_no_bytes(
    client: AsyncClient, db_engine: AsyncEngine, test_workspace: Workspace
):
    await seed_two_binary_versions(client)
    await publish(client, SLUG, 2)

    with blob_payload_reads(db_engine) as payload_reads:
        versions = await client.get(f"{SKILLS_URL}/{SLUG}/versions")
        history = await client.get(f"{SKILLS_URL}/{SLUG}/history")

    assert versions.status_code == 200, versions.text
    assert [item["version"] for item in versions.json()["items"]] == [2, 1]
    assert history.status_code == 200, history.text
    assert {event["event_type"] for event in history.json()["items"]} >= {
        "authored",
        "published",
    }
    for response in (versions, history):
        assert_carries_no_bytes(response, CHANGED_BEFORE, CHANGED_AFTER, KEPT_BYTES)
    assert payload_reads == []


async def test_list_board_skills_effective_set_with_binary_version_carries_no_bytes(
    client: AsyncClient,
    db_engine: AsyncEngine,
    test_workspace: Workspace,
    test_board: Board,
):
    created = await create_skill(client, SLUG, font_bundle())
    await publish(client, SLUG, 1)
    bound = await client.put(f"{board_skills_url(test_board)}/{SLUG}", json={})
    assert bound.status_code == 200, bound.text

    with blob_payload_reads(db_engine) as payload_reads:
        effective = await client.get(board_skills_url(test_board))
        bindings = await client.get(f"{board_skills_url(test_board)}/bindings")

    assert effective.status_code == 200, effective.text
    (item,) = effective.json()["skills"]
    assert item["slug"] == SLUG
    assert item["version"] == 1
    assert item["content_hash"] == created["versions"][0]["content_hash"]
    assert bindings.status_code == 200, bindings.text
    assert bindings.json()["bindings"][0]["resolved_version"] == 1
    for response in (effective, bindings):
        assert_carries_no_bytes(response, FONT_BYTES)
    assert payload_reads == []


# --- diff -----------------------------------------------------------------------


async def test_diff_skill_versions_reports_binaries_by_digest_and_size(
    client: AsyncClient, db_engine: AsyncEngine, test_workspace: Workspace
):
    await seed_two_binary_versions(client)

    with blob_payload_reads(db_engine) as payload_reads:
        response = await get_diff(client, 1, 2)

    assert response.status_code == 200, response.text
    changes = diff_by_path(response.json())
    assert set(changes) == {"SKILL.md", REMOVED_PATH, CHANGED_PATH, ADDED_PATH}

    removed = changes[REMOVED_PATH]
    assert removed["change"] == "deleted"
    assert removed["binary"] is True
    assert (removed["before"], removed["after"]) == (None, None)
    assert removed["before_sha256"] == sha256_hex(REMOVED_BYTES)
    assert removed["after_sha256"] is None
    assert (removed["before_size"], removed["after_size"]) == (len(REMOVED_BYTES), None)
    assert (removed["before_executable"], removed["after_executable"]) == (False, None)

    changed = changes[CHANGED_PATH]
    assert changed["change"] == "modified"
    assert changed["binary"] is True
    assert (changed["before"], changed["after"]) == (None, None)
    assert changed["before_sha256"] == sha256_hex(CHANGED_BEFORE)
    assert changed["after_sha256"] == sha256_hex(CHANGED_AFTER)
    assert (changed["before_size"], changed["after_size"]) == (
        len(CHANGED_BEFORE),
        len(CHANGED_AFTER),
    )

    added = changes[ADDED_PATH]
    assert added["change"] == "added"
    assert added["binary"] is True
    assert (added["before"], added["after"]) == (None, None)
    assert added["before_sha256"] is None
    assert added["after_sha256"] == sha256_hex(ADDED_BYTES)
    assert (added["before_size"], added["after_size"]) == (None, len(ADDED_BYTES))

    assert_carries_no_bytes(
        response, REMOVED_BYTES, CHANGED_BEFORE, CHANGED_AFTER, ADDED_BYTES
    )
    assert payload_reads == []


async def test_diff_skill_versions_keeps_text_changes_as_text_beside_binaries(
    client: AsyncClient, test_workspace: Workspace
):
    await seed_two_binary_versions(client)

    response = await get_diff(client, 1, 2)

    assert response.status_code == 200, response.text
    manifest_change = diff_by_path(response.json())["SKILL.md"]
    assert manifest_change["change"] == "modified"
    assert manifest_change["before"] == MANIFEST
    assert manifest_change["after"] == manifest_file(SECOND_BODY)["content"]
    assert manifest_change.get("binary", False) is False


async def test_diff_skill_versions_reversed_swaps_added_and_deleted_binaries(
    client: AsyncClient, test_workspace: Workspace
):
    await seed_two_binary_versions(client)

    response = await get_diff(client, 2, 1)

    assert response.status_code == 200, response.text
    changes = diff_by_path(response.json())
    assert changes[REMOVED_PATH]["change"] == "added"
    assert changes[REMOVED_PATH]["after_sha256"] == sha256_hex(REMOVED_BYTES)
    assert changes[ADDED_PATH]["change"] == "deleted"
    assert changes[ADDED_PATH]["before_sha256"] == sha256_hex(ADDED_BYTES)
    assert KEPT_PATH not in changes


async def test_diff_skill_versions_reports_executable_flip_on_an_unchanged_binary(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())
    await add_version(
        client,
        SLUG,
        [manifest_file(), blob_reference(FONT_PATH, FONT_BYTES, executable=True)],
    )

    response = await get_diff(client, 1, 2)

    assert response.status_code == 200, response.text
    (change,) = response.json()["files"]
    assert change["path"] == FONT_PATH
    assert change["change"] == "modified"
    assert change["binary"] is True
    assert change["before_sha256"] == change["after_sha256"] == sha256_hex(FONT_BYTES)
    assert (change["before_executable"], change["after_executable"]) == (False, True)


async def test_diff_skill_versions_between_identical_binary_versions_is_empty(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())
    await add_version(
        client, SLUG, [manifest_file(), blob_reference(FONT_PATH, FONT_BYTES)]
    )

    response = await get_diff(client, 1, 2)

    assert response.status_code == 200, response.text
    assert response.json()["files"] == []


# --- lint and manifest reading --------------------------------------------------


async def test_create_skill_lint_reads_prose_and_skips_binary_entries(
    client: AsyncClient, test_workspace: Workspace
):
    files = [
        {"path": "SKILL.md", "content": LINTED_MANIFEST},
        bytes_file(ARCHIVE_PATH, TOOL_NAME_INSIDE_BINARY),
    ]

    created = await create_skill(client, SLUG, files)
    added = await add_version(client, SLUG, files)
    published = await publish(client, SLUG, 2)
    skill = await client.get(f"{SKILLS_URL}/{SLUG}")
    version = await get_version(client, SLUG, 2, binary="manifest")

    assert created["toolsets"] == ["work-management"]
    assert created["lint_warnings"] == ["create_note"]
    assert added["lint_warnings"] == ["create_note"]
    assert published["lint_warnings"] == ["create_note"]
    assert skill.status_code == 200, skill.text
    assert skill.json()["lint_warnings"] == ["create_note"]
    assert version["lint_warnings"] == ["create_note"]
    assert version["toolsets"] == ["work-management"]


async def test_create_skill_rejects_skill_md_whose_bytes_are_binary(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await require_binary_uploads(client)
    blobs_before = await blob_digests(db_session)

    response = await post_skill(
        client,
        SLUG,
        [
            bytes_file("SKILL.md", MANIFEST.encode("utf-8") + INVALID_UTF8),
            {"path": "references/notes.md", "content": "Ink first.\n"},
        ],
    )

    assert response.status_code == 422, response.text
    assert (await client.get(f"{SKILLS_URL}/{SLUG}")).status_code == 404
    assert await blob_digests(db_session) == blobs_before


async def test_create_skill_version_rejects_skill_md_sent_as_a_blob_reference(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())

    response = await post_version(
        client, SLUG, [blob_reference("SKILL.md", FONT_BYTES)]
    )

    assert response.status_code == 422, response.text
    assert isinstance(response.json()["detail"], str), response.text


async def test_create_skill_accepts_skill_md_sent_as_base64_of_clean_utf8(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(
        client,
        SLUG,
        [
            bytes_file("SKILL.md", MANIFEST.encode("utf-8")),
            bytes_file(FONT_PATH, FONT_BYTES),
        ],
    )

    assert data["name"] == SKILL_NAME
    served = files_by_path(await get_version(client, SLUG, binary="manifest"))
    assert served["SKILL.md"]["content"] == MANIFEST
    assert served["SKILL.md"]["binary"] is False


async def test_create_skill_nested_skill_md_may_be_binary(
    client: AsyncClient, test_workspace: Workspace
):
    # Only the root SKILL.md is the manifest; a nested one is a plain file.
    await create_skill(
        client,
        SLUG,
        [manifest_file(), bytes_file("vendor/kit/SKILL.md", INVALID_UTF8)],
    )

    served = files_by_path(await get_version(client, SLUG, binary="manifest"))
    assert served["vendor/kit/SKILL.md"]["binary"] is True


# --- publish, restore, proposals ------------------------------------------------


async def test_publish_skill_version_with_binaries_serves_them_to_runners(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())

    published = await publish(client, SLUG, 1)

    assert published["status"] == "published"
    detail = await client.get(f"{SKILLS_URL}/{SLUG}")
    assert detail.json()["latest_published_version"] == 1
    served = files_by_path(await get_version(client, SLUG, binary="base64"))
    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)


async def test_restore_version_with_binaries_reproduces_them(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    first = await create_skill(
        client,
        SLUG,
        [
            manifest_file(),
            bytes_file(FONT_PATH, FONT_BYTES),
            bytes_file(ARCHIVE_PATH, ARCHIVE_BYTES, executable=True),
        ],
    )
    await publish(client, SLUG, 1)
    await add_version(client, SLUG, font_bundle(OTHER_FONT_BYTES, body=SECOND_BODY))
    await publish(client, SLUG, 2)

    response = await client.post(
        f"{version_url(SLUG, 1)}/restore", json={"reason": "wrong font"}
    )

    assert response.status_code == 201, response.text
    restored = response.json()
    assert restored["version"] == 3
    assert restored["status"] == "published"
    assert restored["content_hash"] == first["versions"][0]["content_hash"]
    served = files_by_path(await get_version(client, SLUG, 3, binary="base64"))
    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)
    assert served[ARCHIVE_PATH]["content_base64"] == b64(ARCHIVE_BYTES)
    assert served[ARCHIVE_PATH]["executable"] is True
    assert served["SKILL.md"]["content"] == MANIFEST
    raw = await client.get(raw_file_url(SLUG, FONT_PATH, version=3))
    assert raw.content == FONT_BYTES
    assert await blob_digests(db_session) == sorted(
        sha256_hex(payload)
        for payload in (FONT_BYTES, ARCHIVE_BYTES, OTHER_FONT_BYTES)
    )


async def test_restore_version_to_a_text_only_version_drops_the_binaries(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, [manifest_file()])
    await publish(client, SLUG, 1)
    await add_version(client, SLUG, font_bundle(body=SECOND_BODY))
    await publish(client, SLUG, 2)

    response = await client.post(f"{version_url(SLUG, 1)}/restore")

    assert response.status_code == 201, response.text
    # No `binary` parameter: the restored version has no binary file to guard.
    restored = await get_version(client, SLUG, 3)
    assert [entry["path"] for entry in restored["files"]] == ["SKILL.md"]


async def test_approve_skill_proposal_with_binaries_publishes_them(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    owner_headers = {"X-User-Email": test_user.email}
    agent_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }
    proposed = await role_client.post(
        PROPOSALS_URL,
        json={
            "slug": SLUG,
            "files": [
                manifest_file(),
                bytes_file(FONT_PATH, FONT_BYTES),
                bytes_file("bin/render", ARCHIVE_BYTES, executable=True),
            ],
        },
        headers=agent_headers,
    )
    assert proposed.status_code == 201, proposed.text
    assert proposed.json()["status"] == "proposed"

    decided = await role_client.post(
        f"{APPROVALS_URL}/{proposed.json()['approval_id']}/decide",
        json={"decision": "approved", "reason": "fonts look right"},
        headers=owner_headers,
    )

    assert decided.status_code == 200, decided.text
    skill = await role_client.get(f"{SKILLS_URL}/{SLUG}", headers=owner_headers)
    assert skill.json()["latest_published_version"] == 1
    served = files_by_path(
        await get_version(role_client, SLUG, binary="base64", headers=agent_headers)
    )
    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)
    assert served["bin/render"]["content_base64"] == b64(ARCHIVE_BYTES)
    assert served["bin/render"]["executable"] is True


async def test_propose_skill_new_version_keeps_untouched_binary_by_reference(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    owner_headers = {"X-User-Email": test_user.email}
    await create_skill(role_client, SLUG, font_bundle(), headers=owner_headers)
    await publish(role_client, SLUG, 1, headers=owner_headers)
    agent_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }

    proposed = await role_client.post(
        PROPOSALS_URL,
        json={
            "slug": SLUG,
            "base_version": 1,
            "files": [manifest_file(THIRD_BODY), blob_reference(FONT_PATH, FONT_BYTES)],
        },
        headers=agent_headers,
    )

    assert proposed.status_code == 201, proposed.text
    assert proposed.json()["version"] == 2
    served = files_by_path(
        await get_version(role_client, SLUG, 2, binary="base64", headers=owner_headers)
    )
    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]


# --- the write gates are the same -----------------------------------------------


async def test_create_skill_with_binary_is_refused_for_member_viewer_and_agent_key(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    refused_callers = {
        "member": await add_person(db_session, test_workspace, WorkspaceRole.member),
        "viewer": await add_person(db_session, test_workspace, WorkspaceRole.viewer),
        "agent key of the owner": {
            "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
        },
    }

    for caller, headers in refused_callers.items():
        response = await post_skill(role_client, SLUG, font_bundle(), headers=headers)
        assert response.status_code == 403, f"{caller}: {response.text}"

    owner_headers = {"X-User-Email": test_user.email}
    assert (
        await role_client.get(f"{SKILLS_URL}/{SLUG}", headers=owner_headers)
    ).status_code == 404
    assert await blob_digests(db_session) == []


async def test_create_skill_with_binary_is_open_to_member_under_trusted_team(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    owner_headers = {"X-User-Email": test_user.email}
    switched = await role_client.patch(
        CONFIG_URL, json={"skills_policy": "trusted_team"}, headers=owner_headers
    )
    assert switched.status_code == 200, switched.text
    member_headers = await add_person(db_session, test_workspace, WorkspaceRole.member)
    viewer_headers = await add_person(db_session, test_workspace, WorkspaceRole.viewer)

    as_member = await post_skill(role_client, SLUG, font_bundle(), headers=member_headers)
    as_viewer = await post_skill(
        role_client, "viewer-kit", font_bundle(OTHER_FONT_BYTES), headers=viewer_headers
    )

    assert as_member.status_code == 201, as_member.text
    assert as_viewer.status_code == 403, as_viewer.text
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]
