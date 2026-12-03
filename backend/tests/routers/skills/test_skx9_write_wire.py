# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-9: how a file's bytes reach a skill version, and where they are kept.

RED phase. A file entry on a write is exactly one of `content` (text),
`content_base64` (bytes) or a `sha256` reference to a blob this workspace
already holds. What decides text or binary is the bytes, never the field that
carried them: strict UTF-8 without a NUL is a text entry stored as before;
anything else is stored as `{path, sha256, size, binary}` with its bytes in
`skill_blobs`, one row per (workspace, digest).
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from tests.routers.skills.skx9_support import (
    ARCHIVE_BYTES,
    ARCHIVE_PATH,
    FONT_BYTES,
    FONT_PATH,
    INVALID_UTF8,
    MANIFEST,
    NUL_BEARING,
    OTHER_FONT_BYTES,
    PROPOSALS_URL,
    add_version,
    b64,
    blob_digests,
    blob_payload,
    blob_reference,
    bytes_file,
    create_skill,
    error_detail,
    files_by_path,
    font_bundle,
    get_version,
    manifest_file,
    post_skill,
    post_version,
    require_binary_uploads,
    sha256_hex,
    stored_binary_entry,
    stored_files,
    stored_text_entry,
    without_digests,
)

SLUG = "poster-kit"
NOTES_PATH = "references/notes.md"
OVERLONG_SLASH = b"\xc0\xaf"
UTF8_ENCODED_SURROGATE = b"\xed\xa0\x80"


async def other_workspace(db: AsyncSession, owner: User) -> str:
    """A second workspace the same person owns: membership passes in both, so
    only tenancy scoping can keep their blobs apart."""
    other = Workspace(name="Other", slug="other", created_by=owner.id)
    db.add(other)
    await db.flush()
    db.add(
        WorkspaceMember(
            workspace_id=other.id, user_id=owner.id, role=WorkspaceRole.owner
        )
    )
    await db.flush()
    return "/api/workspaces/other/skills"


# --- classification by bytes --------------------------------------------------


@pytest.mark.parametrize(
    "text",
    [
        pytest.param("plain ascii\n", id="ascii"),
        pytest.param("café, 日本語 \U0001f600\n", id="multibyte"),
        pytest.param("line one\r\nline two\r\n", id="crlf"),
        pytest.param("﻿starts with a byte order mark\n", id="bom"),
        pytest.param("no newline at end", id="no_final_newline"),
    ],
)
async def test_create_skill_base64_of_clean_utf8_is_stored_as_plain_text(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    text: str,
):
    as_bytes = await create_skill(
        client, SLUG, [manifest_file(), bytes_file(NOTES_PATH, text.encode("utf-8"))]
    )
    as_text = await create_skill(
        client, "poster-kit-text", [manifest_file(), {"path": NOTES_PATH, "content": text}]
    )

    assert (
        as_bytes["versions"][0]["content_hash"] == as_text["versions"][0]["content_hash"]
    )
    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG)}
    assert stored[NOTES_PATH] == stored_text_entry(NOTES_PATH, text)
    assert await blob_digests(db_session) == []
    served = files_by_path(await get_version(client, SLUG))[NOTES_PATH]
    assert served["content"] == text
    assert served["binary"] is False


async def test_create_skill_empty_base64_is_an_empty_text_file(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(client, SLUG, [manifest_file(), bytes_file("scripts/__init__.py", b"")])

    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG)}
    assert stored["scripts/__init__.py"] == stored_text_entry("scripts/__init__.py", "")
    assert await blob_digests(db_session) == []


@pytest.mark.parametrize(
    "payload",
    [
        pytest.param(INVALID_UTF8, id="invalid_utf8"),
        pytest.param(NUL_BEARING, id="nul_inside_valid_utf8"),
        pytest.param(b"\x00", id="single_nul"),
        pytest.param(b"ok " + OVERLONG_SLASH, id="overlong_encoding"),
        pytest.param(b"ok " + UTF8_ENCODED_SURROGATE, id="utf8_encoded_surrogate"),
        pytest.param("truncated é".encode("utf-8")[:-1], id="truncated_multibyte"),
    ],
)
async def test_create_skill_bytes_that_are_not_clean_utf8_become_a_binary_entry(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    payload: bytes,
):
    await create_skill(client, SLUG, [manifest_file(), bytes_file(ARCHIVE_PATH, payload)])

    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG)}
    assert stored[ARCHIVE_PATH] == stored_binary_entry(ARCHIVE_PATH, payload)
    assert "content" not in stored[ARCHIVE_PATH]
    assert stored["SKILL.md"] == stored_text_entry("SKILL.md", MANIFEST)
    assert await blob_digests(db_session) == [sha256_hex(payload)]
    assert await blob_payload(db_session, payload) == payload


async def test_create_skill_text_content_carrying_a_nul_becomes_a_binary_entry(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    # The rule reads the bytes, not the field: a NUL sent through `content`
    # cannot live in a Postgres json column either.
    text = NUL_BEARING.decode("utf-8")

    await create_skill(
        client, SLUG, [manifest_file(), {"path": ARCHIVE_PATH, "content": text}]
    )

    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG)}
    assert stored[ARCHIVE_PATH] == stored_binary_entry(ARCHIVE_PATH, NUL_BEARING)
    assert await blob_payload(db_session, NUL_BEARING) == NUL_BEARING


async def test_create_skill_executable_binary_is_stored_and_served_with_the_bit(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(
        client,
        SLUG,
        [
            manifest_file(),
            bytes_file("bin/render", FONT_BYTES, executable=True),
            bytes_file("bin/data", ARCHIVE_BYTES, executable=False),
        ],
    )

    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG)}
    assert stored["bin/render"] == stored_binary_entry(
        "bin/render", FONT_BYTES, executable=True
    )
    assert "executable" not in stored["bin/data"]
    served = files_by_path(await get_version(client, SLUG, binary="manifest"))
    assert served["bin/render"]["executable"] is True
    assert served["bin/data"]["executable"] is False


async def test_create_skill_version_accepts_bytes_on_the_add_version_route(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(client, SLUG, [manifest_file()])

    await add_version(client, SLUG, font_bundle())

    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG, 2)}
    assert stored[FONT_PATH] == stored_binary_entry(FONT_PATH, FONT_BYTES)
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]


async def test_propose_skill_accepts_bytes_on_the_proposal_route(
    agent_client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    response = await agent_client.post(
        PROPOSALS_URL, json={"slug": SLUG, "files": font_bundle()}
    )

    assert response.status_code == 201, response.text
    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG)}
    assert stored[FONT_PATH] == stored_binary_entry(FONT_PATH, FONT_BYTES)
    assert await blob_payload(db_session, FONT_BYTES) == FONT_BYTES


# --- exactly one of content / content_base64 / sha256 --------------------------


@pytest.mark.parametrize(
    "entry_fields",
    [
        pytest.param(
            {"content": "text", "content_base64": b64(FONT_BYTES)},
            id="content_and_base64",
        ),
        pytest.param(
            {"content": "text", "sha256": sha256_hex(FONT_BYTES), "binary": True},
            id="content_and_reference",
        ),
        pytest.param(
            {
                "content_base64": b64(FONT_BYTES),
                "sha256": sha256_hex(FONT_BYTES),
                "binary": True,
            },
            id="base64_and_reference",
        ),
        pytest.param(
            {
                "content": "text",
                "content_base64": b64(FONT_BYTES),
                "sha256": sha256_hex(FONT_BYTES),
                "binary": True,
            },
            id="all_three",
        ),
        pytest.param({}, id="none_of_them"),
        pytest.param({"binary": True}, id="binary_flag_alone"),
    ],
)
async def test_create_skill_rejects_entry_that_is_not_exactly_one_form(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    entry_fields: dict,
):
    await require_binary_uploads(client)
    # The digest names a blob that exists, so only the combination is wrong.
    await create_skill(client, "holds-the-font", font_bundle())
    blobs_before = await blob_digests(db_session)

    response = await post_skill(
        client, SLUG, [manifest_file(), {"path": FONT_PATH, **entry_fields}]
    )

    assert response.status_code == 422, response.text
    assert (await client.get(f"/api/workspaces/default/skills/{SLUG}")).status_code == 404
    assert await blob_digests(db_session) == blobs_before


async def test_create_skill_version_rejects_content_alongside_base64(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, [manifest_file()])

    response = await post_version(
        client,
        SLUG,
        [manifest_file(), {"path": FONT_PATH, "content": "text", "content_base64": b64(FONT_BYTES)}],
    )

    assert response.status_code == 422, response.text


async def test_propose_skill_rejects_content_alongside_base64(
    agent_client: AsyncClient, test_workspace: Workspace
):
    response = await agent_client.post(
        PROPOSALS_URL,
        json={
            "slug": SLUG,
            "files": [
                manifest_file(),
                {"path": FONT_PATH, "content": "text", "content_base64": b64(FONT_BYTES)},
            ],
        },
    )

    assert response.status_code == 422, response.text


# --- strict base64 --------------------------------------------------------------


@pytest.mark.parametrize(
    "not_strict_base64",
    [
        pytest.param("not base64!!", id="illegal_characters"),
        pytest.param("AAE", id="missing_padding"),
        pytest.param("AAEC\nAwQF", id="embedded_newline"),
        pytest.param(" AAEC", id="leading_space"),
        pytest.param("__8A", id="urlsafe_alphabet"),
        pytest.param("AAEC====", id="excess_padding"),
    ],
)
async def test_create_skill_rejects_base64_that_is_not_strict(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    not_strict_base64: str,
):
    await require_binary_uploads(client)
    blobs_before = await blob_digests(db_session)

    response = await post_skill(
        client,
        SLUG,
        [manifest_file(), {"path": FONT_PATH, "content_base64": not_strict_base64}],
    )

    assert response.status_code == 422, response.text
    assert await blob_digests(db_session) == blobs_before


# --- references to a blob already held ------------------------------------------


async def test_create_skill_version_by_reference_reuses_the_blob_without_resending_bytes(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())

    await add_version(
        client,
        SLUG,
        [manifest_file("## Steps\n\n1. Set the headline.\n"), blob_reference(FONT_PATH, FONT_BYTES)],
    )

    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG, 2)}
    assert stored[FONT_PATH] == stored_binary_entry(FONT_PATH, FONT_BYTES)
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]
    served = files_by_path(await get_version(client, SLUG, 2, binary="base64"))
    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)


async def test_create_skill_version_by_reference_ignores_read_only_size(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())

    await add_version(
        client,
        SLUG,
        [
            manifest_file("## Steps\n\n1. Set the headline.\n"),
            blob_reference(FONT_PATH, FONT_BYTES, size=len(FONT_BYTES)),
        ],
    )

    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG, 2)}
    assert stored[FONT_PATH] == stored_binary_entry(FONT_PATH, FONT_BYTES)


async def test_create_skill_by_reference_may_move_the_blob_to_another_path_and_set_executable(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())

    await create_skill(
        client,
        "second-kit",
        [manifest_file(), blob_reference("bin/tool", FONT_BYTES, executable=True)],
    )

    stored = {
        entry["path"]: entry for entry in await stored_files(db_session, "second-kit")
    }
    assert stored["bin/tool"] == stored_binary_entry("bin/tool", FONT_BYTES, executable=True)
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]


async def test_propose_skill_by_reference_reuses_the_blob(
    client: AsyncClient,
    agent_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
):
    await create_skill(client, SLUG, font_bundle())

    response = await agent_client.post(
        PROPOSALS_URL,
        json={
            "slug": "proposed-kit",
            "files": [manifest_file(), blob_reference(FONT_PATH, FONT_BYTES)],
        },
    )

    assert response.status_code == 201, response.text
    stored = {
        entry["path"]: entry for entry in await stored_files(db_session, "proposed-kit")
    }
    assert stored[FONT_PATH] == stored_binary_entry(FONT_PATH, FONT_BYTES)
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]


async def test_create_skill_rejects_reference_to_unknown_digest_naming_the_path(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await require_binary_uploads(client)
    blobs_before = await blob_digests(db_session)

    response = await post_skill(
        client, SLUG, [manifest_file(), blob_reference(FONT_PATH, OTHER_FONT_BYTES)]
    )

    assert response.status_code == 422, response.text
    # A ValarisError detail is one sentence; a schema error would be a list
    # echoing the whole entry, path included, and prove nothing.
    assert isinstance(response.json()["detail"], str), response.text
    assert FONT_PATH.lower() in error_detail(response)
    assert await blob_digests(db_session) == blobs_before


@pytest.mark.parametrize(
    "digest",
    [
        pytest.param("abc123", id="too_short"),
        pytest.param("z" * 64, id="not_hex"),
        pytest.param("", id="empty"),
    ],
)
async def test_create_skill_rejects_reference_with_malformed_digest(
    client: AsyncClient, test_workspace: Workspace, digest: str
):
    await require_binary_uploads(client)

    response = await post_skill(
        client,
        SLUG,
        [manifest_file(), {"path": FONT_PATH, "sha256": digest, "binary": True}],
    )

    assert response.status_code == 422, response.text


async def test_create_skill_rejects_reference_to_blob_of_another_workspace(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    other_skills_url = await other_workspace(db_session, test_user)
    elsewhere = await client.post(
        other_skills_url, json={"slug": "elsewhere", "files": font_bundle()}
    )
    assert elsewhere.status_code == 201, elsewhere.text
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]

    foreign = await post_skill(
        client, SLUG, [manifest_file(), blob_reference(FONT_PATH, FONT_BYTES)]
    )
    never_seen = await post_skill(
        client, SLUG, [manifest_file(), blob_reference(FONT_PATH, OTHER_FONT_BYTES)]
    )

    assert foreign.status_code == 422, foreign.text
    assert isinstance(foreign.json()["detail"], str), foreign.text
    assert FONT_PATH.lower() in error_detail(foreign)
    # Refused word for word like a digest nobody holds: the answer must not
    # reveal that another workspace has these bytes.
    assert never_seen.status_code == 422, never_seen.text
    assert without_digests(error_detail(foreign)) == without_digests(
        error_detail(never_seen)
    )
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]


async def test_create_skill_same_bytes_in_two_workspaces_keep_one_blob_each(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    other_skills_url = await other_workspace(db_session, test_user)
    elsewhere = await client.post(
        other_skills_url, json={"slug": "elsewhere", "files": font_bundle()}
    )
    assert elsewhere.status_code == 201, elsewhere.text

    await create_skill(client, SLUG, font_bundle())

    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)] * 2


# --- one blob per (workspace, digest) -------------------------------------------


async def test_create_skill_version_reuploading_the_same_bytes_keeps_one_blob(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())

    await add_version(client, SLUG, font_bundle(body="## Steps\n\n1. Set the headline.\n"))
    await add_version(client, SLUG, font_bundle(body="## Steps\n\n1. Set the footer.\n"))

    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]
    assert await blob_payload(db_session, FONT_BYTES) == FONT_BYTES


async def test_create_skill_two_skills_sharing_a_binary_keep_one_blob(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())
    await create_skill(
        client, "second-kit", [manifest_file(), bytes_file("fonts/copy.ttf", FONT_BYTES)]
    )

    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]


async def test_create_skill_same_bytes_at_two_paths_keep_one_blob(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(
        client,
        SLUG,
        [
            manifest_file(),
            bytes_file(FONT_PATH, FONT_BYTES),
            bytes_file("canvas-fonts/Display-Copy.ttf", FONT_BYTES),
        ],
    )

    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]
    served = files_by_path(await get_version(client, SLUG, binary="base64"))
    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)
    assert served["canvas-fonts/Display-Copy.ttf"]["content_base64"] == b64(FONT_BYTES)


async def test_create_skill_version_with_a_changed_binary_adds_a_second_blob(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())

    await add_version(client, SLUG, font_bundle(OTHER_FONT_BYTES))

    assert await blob_digests(db_session) == sorted(
        [sha256_hex(FONT_BYTES), sha256_hex(OTHER_FONT_BYTES)]
    )
    # The first version still reads its own bytes.
    first = files_by_path(await get_version(client, SLUG, 1, binary="base64"))
    assert first[FONT_PATH]["content_base64"] == b64(FONT_BYTES)
