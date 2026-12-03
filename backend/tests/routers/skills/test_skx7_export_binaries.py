# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-7: export carries binary files, and the acceptance round trip.

RED phase, and red until BOTH cards land: every test here uploads a binary
(SKX-9 write wire, `content_base64`) before it exports (SKX-7). A failure at
the create step means SKX-9 is not in yet; a failure at the export step is
this card.

The acceptance test: a synthetic folder with nested directories, an
executable script, binaries, a CRLF file, an empty file and the sidecar
`agents/openai.yaml` is created through the API, exported, unzipped, and its
git tree id compared with the tree id of the source files.

Blob payloads are read once per export and only for the exported version.
"""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from tests.routers.skills.conftest import mint_agent_key
from tests.routers.skills.skx7_support import (
    SKILLS_URL,
    UNIX_EXECUTABLE_FILE,
    UNIX_REGULAR_FILE,
    WARNINGS_HEADER,
    ZIP_EPOCH,
    Folder,
    FolderFile,
    blob_payload_reads,
    create_skill,
    export,
    export_url,
    exported_folder,
    git_tree_id,
    manifest_bytes,
    open_zip,
    unix_mode,
)
from tests.routers.skills.skx9_support import b64, blob_reference

SLUG = "poster-kit"
OTHER_SLUG = "flyer-kit"
OTHER_SKILLS_URL = "/api/workspaces/other/skills"

ICON_PATH = "assets/icon.png"
FONT_PATH = "canvas-fonts/Display-Regular.ttf"
TOOL_PATH = "bin/render"

ICON_BYTES = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR synthetic icon \xff\xd9"
FONT_BYTES = b"\x00\x01\x00\x00\x00\x0c\x80\x00\xffsynthetic font table\xfe"
NEWER_FONT_BYTES = b"\x00\x01\x00\x00\x00\x0c\x80\x00\xffsynthetic font tablE\xfe"
TOOL_BYTES = b"\x7fELF\x02\x01\x01\x00 synthetic tool \x00\xfe\xff"
FOREIGN_BYTES = b"\x00belongs to another skill\xff"
BOM_AND_CRLF = "﻿Ink first.\r\nThen paper, café.\r\n".encode("utf-8")

FULL_FOLDER: Folder = {
    "SKILL.md": FolderFile(manifest_bytes(SLUG)),
    "LICENSE.txt": FolderFile(b"Synthetic licence text for a test fixture.\n"),
    "agents/openai.yaml": FolderFile(
        b"interface:\n"
        b'  display_name: "Poster Kit"\n'
        b'  icon_small: "./assets/icon.png"\n'
    ),
    ICON_PATH: FolderFile(ICON_BYTES),
    FONT_PATH: FolderFile(FONT_BYTES),
    TOOL_PATH: FolderFile(TOOL_BYTES, executable=True),
    "evals/evals.json": FolderFile(b'{"evals": []}\n'),
    "references/notes.md": FolderFile(BOM_AND_CRLF),
    "references/deep/nested/SKILL.md": FolderFile(
        manifest_bytes("Nested Helper", body="Runs inside the kit.\n")
    ),
    "scripts.md": FolderFile(b"# Scripts\n"),
    "scripts/__init__.py": FolderFile(b""),
    "scripts/render.sh": FolderFile(b"#!/bin/sh\necho render\n", executable=True),
}

SCRAMBLED_ORDER = sorted(FULL_FOLDER, reverse=True)


def font_folder(font: bytes, body: str = "First edition.\n") -> Folder:
    return {
        "SKILL.md": FolderFile(manifest_bytes(SLUG, body=body)),
        FONT_PATH: FolderFile(font),
    }


async def add_other_workspace(db: AsyncSession, owner: User) -> None:
    other = Workspace(name="Other", slug="other", created_by=owner.id)
    db.add(other)
    await db.flush()
    db.add(
        WorkspaceMember(
            workspace_id=other.id, user_id=owner.id, role=WorkspaceRole.owner
        )
    )
    await db.flush()


# --- the acceptance test ----------------------------------------------------------


async def test_export_skill_folder_with_binaries_round_trips_to_the_same_git_tree_id(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FULL_FOLDER, order=SCRAMBLED_ORDER)

    response = await export(client, SLUG)

    exported = exported_folder(response, SLUG)
    assert git_tree_id(exported) == git_tree_id(FULL_FOLDER)
    assert WARNINGS_HEADER not in response.headers


async def test_export_skill_returns_binary_bytes_and_modes_exactly(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FULL_FOLDER, order=SCRAMBLED_ORDER)

    response = await export(client, SLUG)

    assert exported_folder(response, SLUG) == FULL_FOLDER
    with open_zip(response) as archive:
        entries = {entry.filename: entry for entry in archive.infolist()}
    assert list(entries) == [
        f"{SLUG}/{path}"
        for path in sorted(FULL_FOLDER, key=lambda path: path.encode("utf-8"))
    ]
    assert unix_mode(entries[f"{SLUG}/{TOOL_PATH}"]) == UNIX_EXECUTABLE_FILE
    assert unix_mode(entries[f"{SLUG}/{FONT_PATH}"]) == UNIX_REGULAR_FILE
    assert unix_mode(entries[f"{SLUG}/{ICON_PATH}"]) == UNIX_REGULAR_FILE
    assert {entry.date_time for entry in entries.values()} == {ZIP_EPOCH}


async def test_export_skill_with_binaries_twice_gives_byte_identical_zips(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, FULL_FOLDER, order=SCRAMBLED_ORDER)

    first = await export(client, SLUG)
    second = await export(client, SLUG)

    assert first.content == second.content


async def test_export_skill_binary_kept_by_reference_exports_its_bytes(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_folder(FONT_BYTES))
    second_manifest = manifest_bytes(SLUG, body="Second edition.\n")
    added = await client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={
            "files": [
                {"path": "SKILL.md", "content": second_manifest.decode("utf-8")},
                blob_reference(FONT_PATH, FONT_BYTES),
            ]
        },
    )
    assert added.status_code == 201, added.text

    response = await export(client, SLUG, version=2)

    assert exported_folder(response, SLUG) == {
        "SKILL.md": FolderFile(second_manifest),
        FONT_PATH: FolderFile(FONT_BYTES),
    }


async def test_export_skill_older_version_holds_its_own_binary(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_folder(FONT_BYTES))
    newer = font_folder(NEWER_FONT_BYTES, body="Second edition.\n")
    added = await client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={
            "files": [
                {"path": "SKILL.md", "content": newer["SKILL.md"].data.decode("utf-8")},
                {
                    "path": FONT_PATH,
                    "content_base64": b64(NEWER_FONT_BYTES),
                },
            ]
        },
    )
    assert added.status_code == 201, added.text

    first = await export(client, SLUG, version=1)
    second = await export(client, SLUG, version=2)

    assert exported_folder(first, SLUG)[FONT_PATH].data == FONT_BYTES
    assert exported_folder(second, SLUG)[FONT_PATH].data == NEWER_FONT_BYTES


async def test_export_skill_with_binaries_by_viewer_and_agent_key(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    await create_skill(
        role_client,
        SLUG,
        FULL_FOLDER,
        headers={"X-User-Email": test_user.email},
    )
    viewer = User(email="viewer-skx7@valaris.dev", name="viewer")
    db_session.add(viewer)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(
            workspace_id=test_workspace.id, user_id=viewer.id, role=WorkspaceRole.viewer
        )
    )
    await db_session.flush()
    agent_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }

    by_viewer = await export(role_client, SLUG, headers={"X-User-Email": viewer.email})
    by_agent = await export(role_client, SLUG, headers=agent_headers)

    assert exported_folder(by_viewer, SLUG) == FULL_FOLDER
    assert by_agent.content == by_viewer.content


async def test_export_skill_same_slug_in_two_workspaces_exports_each_ones_binary(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    await add_other_workspace(db_session, test_user)
    await create_skill(client, SLUG, font_folder(FONT_BYTES))
    await create_skill(
        client, SLUG, font_folder(NEWER_FONT_BYTES), skills_url=OTHER_SKILLS_URL
    )

    here = await client.get(export_url(SLUG, 1))
    elsewhere = await client.get(export_url(SLUG, 1, skills_url=OTHER_SKILLS_URL))

    assert here.status_code == 200, here.text
    assert elsewhere.status_code == 200, elsewhere.text
    assert exported_folder(here, SLUG)[FONT_PATH].data == FONT_BYTES
    assert exported_folder(elsewhere, SLUG)[FONT_PATH].data == NEWER_FONT_BYTES


# --- blob payload reads -----------------------------------------------------------


async def test_export_skill_reads_only_the_payloads_of_that_version(
    client: AsyncClient, db_engine: AsyncEngine, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_folder(FONT_BYTES))
    added = await client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={
            "files": [
                {
                    "path": "SKILL.md",
                    "content": manifest_bytes(SLUG, body="Second edition.\n").decode(),
                },
                {
                    "path": FONT_PATH,
                    "content_base64": b64(NEWER_FONT_BYTES),
                },
            ]
        },
    )
    assert added.status_code == 201, added.text
    await create_skill(
        client,
        OTHER_SLUG,
        {
            "SKILL.md": FolderFile(manifest_bytes(OTHER_SLUG)),
            "assets/foreign.bin": FolderFile(FOREIGN_BYTES),
        },
    )

    with blob_payload_reads(db_engine) as payload_reads:
        response = await export(client, SLUG, version=1)

    assert exported_folder(response, SLUG)[FONT_PATH].data == FONT_BYTES
    assert payload_reads, "the font bytes came from somewhere other than skill_blobs"
    # Each read must ask for digests by value. A read with no digest bound
    # (the whole workspace's blobs, say) is the failure this guards against.
    for read in payload_reads:
        assert read.names(FONT_BYTES), read.statement
        assert not read.names(NEWER_FONT_BYTES), read.statement
        assert not read.names(FOREIGN_BYTES), read.statement


async def test_export_skill_reads_blob_payloads_in_one_query(
    client: AsyncClient, db_engine: AsyncEngine, test_workspace: Workspace
):
    await create_skill(client, SLUG, FULL_FOLDER, order=SCRAMBLED_ORDER)

    with blob_payload_reads(db_engine) as payload_reads:
        response = await export(client, SLUG)

    assert exported_folder(response, SLUG) == FULL_FOLDER
    assert len(payload_reads) == 1, [read.statement for read in payload_reads]
    for data in (ICON_BYTES, FONT_BYTES, TOOL_BYTES):
        assert payload_reads[0].names(data)
