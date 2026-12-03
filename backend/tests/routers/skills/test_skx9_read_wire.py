# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-9: reading a version that may hold binary files.

RED phase. Version detail takes `binary`:

    omitted, no binary file   today's response, plus `binary: false` per file
    omitted, a binary file    409 `binary_files_need_newer_client`
    binary=manifest           digest and size, `content` null, no bytes
    binary=base64             the same, plus `content_base64`

The 409 is deliberate: a runner or MCP client older than this change would
write empty files for the fonts and report success.

`GET .../versions/{n}/files/{path}` serves one file's exact bytes, text or
binary, as a download, behind the same gate as version detail.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from tests.routers.skills.skx9_support import (
    ARCHIVE_BYTES,
    ARCHIVE_PATH,
    BINARY_NEEDS_NEWER_CLIENT,
    FONT_BYTES,
    FONT_PATH,
    MANIFEST,
    b64,
    blob_payload_reads,
    bytes_file,
    create_skill,
    files_by_path,
    get_version,
    manifest_file,
    raw_file_url,
    sha256_hex,
    version_url,
)

SLUG = "poster-kit"
TEXT_SLUG = "plain-kit"
NOTES_PATH = "references/notes.md"
NOTES = "﻿Ink first.\r\nThen paper, café.\r\n"
SCRIPT_PATH = "scripts/render.sh"
SCRIPT = "#!/bin/sh\necho render\n"

FILE_READ_KEYS_BEFORE_SKX9 = {"path", "content", "sha256", "size", "executable"}


def text_bundle() -> list[dict]:
    return [
        manifest_file(),
        {"path": NOTES_PATH, "content": NOTES},
        {"path": SCRIPT_PATH, "content": SCRIPT, "executable": True},
    ]


def mixed_bundle() -> list[dict]:
    return [
        *text_bundle(),
        bytes_file(FONT_PATH, FONT_BYTES),
        bytes_file(ARCHIVE_PATH, ARCHIVE_BYTES, executable=True),
    ]


def expected_text_reads() -> dict[str, dict]:
    return {
        entry["path"]: {
            "path": entry["path"],
            "content": entry["content"],
            "sha256": sha256_hex(entry["content"].encode("utf-8")),
            "size": len(entry["content"].encode("utf-8")),
            "executable": entry.get("executable", False),
        }
        for entry in text_bundle()
    }


def before_skx9(entry: dict) -> dict:
    return {key: entry[key] for key in FILE_READ_KEYS_BEFORE_SKX9}


async def add_person(
    db: AsyncSession, workspace: Workspace, role: WorkspaceRole
) -> dict[str, str]:
    user = User(email=f"{role.value}-skx9@valaris.dev", name=role.value)
    db.add(user)
    await db.flush()
    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=role))
    await db.flush()
    return {"X-User-Email": user.email}


async def add_outsider(db: AsyncSession) -> dict[str, str]:
    user = User(email="outsider-skx9@valaris.dev", name="outsider")
    db.add(user)
    await db.flush()
    return {"X-User-Email": user.email}


# --- version detail, `binary` omitted -------------------------------------------


async def test_get_skill_version_text_only_without_binary_param_is_unchanged(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, TEXT_SLUG, text_bundle())

    detail = await get_version(client, TEXT_SLUG)

    served = files_by_path(detail)
    assert {path: before_skx9(entry) for path, entry in served.items()} == (
        expected_text_reads()
    )
    assert [entry["path"] for entry in detail["files"]] == [
        entry["path"] for entry in text_bundle()
    ]


async def test_get_skill_version_text_only_marks_every_file_not_binary(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, TEXT_SLUG, text_bundle())

    served = files_by_path(await get_version(client, TEXT_SLUG))

    for path, entry in served.items():
        assert entry["binary"] is False, path
        assert entry.get("content_base64") is None, path


async def test_get_skill_version_with_binary_file_and_no_binary_param_is_409(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, mixed_bundle())

    response = await client.get(version_url(SLUG))

    assert response.status_code == 409, response.text
    body = response.json()
    assert body["error_code"] == BINARY_NEEDS_NEWER_CLIENT
    assert any(word in body["detail"].lower() for word in ("runner", "mcp", "client"))
    assert "files" not in body
    assert b64(FONT_BYTES) not in response.text


async def test_get_skill_version_409_is_per_version_not_per_skill(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, text_bundle())
    added = await client.post(
        f"/api/workspaces/default/skills/{SLUG}/versions", json={"files": mixed_bundle()}
    )
    assert added.status_code == 201, added.text

    text_version = await client.get(version_url(SLUG, 1))
    binary_version = await client.get(version_url(SLUG, 2))

    assert text_version.status_code == 200, text_version.text
    assert binary_version.status_code == 409, binary_version.text
    assert binary_version.json()["error_code"] == BINARY_NEEDS_NEWER_CLIENT


# --- version detail, binary=manifest --------------------------------------------


async def test_get_skill_version_manifest_gives_digest_and_size_without_bytes(
    client: AsyncClient,
    db_engine: AsyncEngine,
    test_workspace: Workspace,
):
    created = await create_skill(client, SLUG, mixed_bundle())

    with blob_payload_reads(db_engine) as payload_reads:
        response = await client.get(version_url(SLUG), params={"binary": "manifest"})

    assert response.status_code == 200, response.text
    detail = response.json()
    assert detail["content_hash"] == created["versions"][0]["content_hash"]
    served = files_by_path(detail)
    font = dict(served[FONT_PATH])
    assert font.pop("content_base64", None) is None
    assert font == {
        "path": FONT_PATH,
        "content": None,
        "sha256": sha256_hex(FONT_BYTES),
        "size": len(FONT_BYTES),
        "binary": True,
        "executable": False,
    }
    assert served[ARCHIVE_PATH]["executable"] is True
    assert served[ARCHIVE_PATH]["sha256"] == sha256_hex(ARCHIVE_BYTES)
    assert b64(FONT_BYTES) not in response.text
    assert b64(ARCHIVE_BYTES) not in response.text
    assert payload_reads == []


async def test_get_skill_version_manifest_keeps_text_files_whole(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, mixed_bundle())

    served = files_by_path(await get_version(client, SLUG, binary="manifest"))

    text_reads = {
        path: before_skx9(entry)
        for path, entry in served.items()
        if not entry["binary"]
    }
    assert text_reads == expected_text_reads()
    assert [path for path, entry in served.items() if entry["binary"]] == [
        FONT_PATH,
        ARCHIVE_PATH,
    ]


async def test_get_skill_version_manifest_on_text_only_version_matches_the_default_read(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, TEXT_SLUG, text_bundle())

    default_read = await get_version(client, TEXT_SLUG)
    manifest_read = await get_version(client, TEXT_SLUG, binary="manifest")
    base64_read = await get_version(client, TEXT_SLUG, binary="base64")

    assert manifest_read == default_read
    assert base64_read == default_read
    assert all(entry["binary"] is False for entry in default_read["files"])


# --- version detail, binary=base64 ----------------------------------------------


async def test_get_skill_version_base64_round_trips_the_exact_bytes(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, mixed_bundle())

    served = files_by_path(await get_version(client, SLUG, binary="base64"))

    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)
    assert served[FONT_PATH]["content"] is None
    assert served[FONT_PATH]["binary"] is True
    assert served[FONT_PATH]["sha256"] == sha256_hex(FONT_BYTES)
    assert served[FONT_PATH]["size"] == len(FONT_BYTES)
    assert served[ARCHIVE_PATH]["content_base64"] == b64(ARCHIVE_BYTES)
    assert served[NOTES_PATH]["content"] == NOTES
    assert served[NOTES_PATH].get("content_base64") is None
    assert served["SKILL.md"]["content"] == MANIFEST


async def test_get_skill_version_base64_round_trips_every_byte_value(
    client: AsyncClient, test_workspace: Workspace
):
    every_byte = bytes(range(256)) * 3
    await create_skill(
        client, SLUG, [manifest_file(), bytes_file("assets/every-byte.bin", every_byte)]
    )

    served = files_by_path(await get_version(client, SLUG, binary="base64"))

    assert served["assets/every-byte.bin"]["content_base64"] == b64(every_byte)


@pytest.mark.parametrize("value", ["raw", "true", "BASE64"])
async def test_get_skill_version_rejects_unknown_binary_value(
    client: AsyncClient, test_workspace: Workspace, value: str
):
    await create_skill(client, TEXT_SLUG, text_bundle())

    response = await client.get(version_url(TEXT_SLUG), params={"binary": value})

    assert response.status_code == 422, response.text


async def test_get_skill_version_agent_key_reads_binaries_as_base64(
    client: AsyncClient, agent_client: AsyncClient, test_workspace: Workspace
):
    # A runner materializing a board's skills reads with an agent-linked key.
    await create_skill(client, SLUG, mixed_bundle())

    served = files_by_path(await get_version(agent_client, SLUG, binary="base64"))

    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)


# --- raw bytes of one file ------------------------------------------------------


async def test_get_skill_file_returns_exact_bytes_of_a_binary_as_a_download(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, mixed_bundle())

    response = await client.get(raw_file_url(SLUG, FONT_PATH))

    assert response.status_code == 200, response.text
    assert response.content == FONT_BYTES
    assert response.headers["content-type"].split(";")[0] == "application/octet-stream"
    assert response.headers["content-disposition"].lower().startswith("attachment")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert int(response.headers["content-length"]) == len(FONT_BYTES)


async def test_get_skill_file_returns_exact_bytes_of_a_text_file_as_a_download(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, mixed_bundle())

    response = await client.get(raw_file_url(SLUG, NOTES_PATH))

    assert response.status_code == 200, response.text
    # Byte order mark and CRLF included: nothing is normalized on the way out.
    assert response.content == NOTES.encode("utf-8")
    assert response.headers["content-type"].split(";")[0] == "application/octet-stream"
    assert response.headers["content-disposition"].lower().startswith("attachment")
    assert response.headers["x-content-type-options"] == "nosniff"


async def test_get_skill_file_serves_root_manifest_and_deeply_nested_paths(
    client: AsyncClient, test_workspace: Workspace
):
    nested_path = "assets/fonts/display/regular/Display-Regular.ttf"
    await create_skill(
        client, SLUG, [manifest_file(), bytes_file(nested_path, FONT_BYTES)]
    )

    root = await client.get(raw_file_url(SLUG, "SKILL.md"))
    nested = await client.get(raw_file_url(SLUG, nested_path))

    assert root.status_code == 200, root.text
    assert root.content == MANIFEST.encode("utf-8")
    assert nested.status_code == 200, nested.text
    assert nested.content == FONT_BYTES


async def test_get_skill_file_reads_the_requested_version(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, [manifest_file(), bytes_file(FONT_PATH, FONT_BYTES)])
    added = await client.post(
        f"/api/workspaces/default/skills/{SLUG}/versions",
        json={"files": [manifest_file(), bytes_file(FONT_PATH, ARCHIVE_BYTES)]},
    )
    assert added.status_code == 201, added.text

    first = await client.get(raw_file_url(SLUG, FONT_PATH, version=1))
    second = await client.get(raw_file_url(SLUG, FONT_PATH, version=2))

    assert first.content == FONT_BYTES
    assert second.content == ARCHIVE_BYTES


@pytest.mark.parametrize(
    "missing_path",
    [
        pytest.param("canvas-fonts/Missing.ttf", id="no_such_file"),
        pytest.param("canvas-fonts", id="directory_of_a_file"),
        pytest.param(FONT_PATH.upper(), id="differs_by_case"),
    ],
)
async def test_get_skill_file_unknown_path_is_404(
    client: AsyncClient, test_workspace: Workspace, missing_path: str
):
    await create_skill(client, SLUG, mixed_bundle())
    assert (await client.get(raw_file_url(SLUG, FONT_PATH))).status_code == 200

    response = await client.get(raw_file_url(SLUG, missing_path))

    assert response.status_code == 404, response.text


async def test_get_skill_file_unknown_version_or_skill_is_404(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, mixed_bundle())
    assert (await client.get(raw_file_url(SLUG, FONT_PATH))).status_code == 200

    no_version = await client.get(raw_file_url(SLUG, FONT_PATH, version=7))
    no_skill = await client.get(raw_file_url("no-such-skill", FONT_PATH))

    assert no_version.status_code == 404, no_version.text
    assert no_skill.status_code == 404, no_skill.text


async def test_get_skill_file_viewer_may_read(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    await create_skill(
        role_client, SLUG, mixed_bundle(), headers={"X-User-Email": test_user.email}
    )
    viewer_headers = await add_person(db_session, test_workspace, WorkspaceRole.viewer)

    binary = await role_client.get(raw_file_url(SLUG, FONT_PATH), headers=viewer_headers)
    text = await role_client.get(raw_file_url(SLUG, NOTES_PATH), headers=viewer_headers)
    manifest = await role_client.get(
        version_url(SLUG), params={"binary": "base64"}, headers=viewer_headers
    )

    assert binary.status_code == 200, binary.text
    assert binary.content == FONT_BYTES
    assert text.status_code == 200, text.text
    assert manifest.status_code == 200, manifest.text


async def test_get_skill_file_non_member_gets_what_version_detail_gives(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    owner_headers = {"X-User-Email": test_user.email}
    await create_skill(role_client, SLUG, mixed_bundle(), headers=owner_headers)
    assert (
        await role_client.get(raw_file_url(SLUG, FONT_PATH), headers=owner_headers)
    ).status_code == 200
    outsider_headers = await add_outsider(db_session)

    detail = await role_client.get(
        version_url(SLUG), params={"binary": "manifest"}, headers=outsider_headers
    )
    raw = await role_client.get(raw_file_url(SLUG, FONT_PATH), headers=outsider_headers)

    assert detail.status_code == 403, detail.text
    assert raw.status_code == detail.status_code, raw.text
    assert raw.json()["error_code"] == detail.json()["error_code"]
    assert FONT_BYTES not in raw.content


async def test_get_skill_file_of_another_workspace_is_404(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    other = Workspace(name="Other", slug="other", created_by=test_user.id)
    db_session.add(other)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(
            workspace_id=other.id, user_id=test_user.id, role=WorkspaceRole.owner
        )
    )
    await db_session.flush()
    elsewhere = await client.post(
        "/api/workspaces/other/skills", json={"slug": SLUG, "files": mixed_bundle()}
    )
    assert elsewhere.status_code == 201, elsewhere.text
    assert (
        await client.get(f"/api/workspaces/other/skills/{SLUG}/versions/1/files/{FONT_PATH}")
    ).status_code == 200

    response = await client.get(raw_file_url(SLUG, FONT_PATH))

    assert response.status_code == 404, response.text
