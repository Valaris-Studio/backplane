# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-7: export a skill folder exactly as stored (text-only bundles).

RED phase. `GET /skills/{slug}/versions/{n}/export` answers with a zip of the
version's files rooted at `<slug>/`:

    entries        every stored file and nothing else, sorted by path bytes
    bytes          exact (CRLF, BOM, trailing whitespace, empty files)
    timestamps     1980-01-01 00:00:00 on every entry
    modes          0100755 for executable files, 0100644 otherwise
    determinism    the same version exports to the same bytes every time

The round trip is judged the way an upstream repository would judge it: the
git tree id of the unzipped folder equals the tree id of the source folder.

Nothing here uploads a binary, so these go green on the export route alone.
The binary half of the acceptance test is in test_skx7_export_binaries.py.
"""

import zipfile

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.workspace import Workspace
from tests.routers.skills.skx7_support import (
    INCOMPLETE_IMPORT,
    NAME_DIFFERS_FROM_FOLDER,
    UNIX_EXECUTABLE_FILE,
    UNIX_REGULAR_FILE,
    WARNINGS_HEADER,
    ZIP_CREATED_ON_UNIX,
    ZIP_EPOCH,
    Folder,
    FolderFile,
    blob_payload_reads,
    create_skill,
    export,
    export_warnings,
    exported_folder,
    git_tree_id,
    import_provenance,
    manifest_bytes,
    open_zip,
    seed_version,
    unix_mode,
)

SLUG = "poster-kit"

MANIFEST = manifest_bytes(SLUG)
NESTED_MANIFEST = manifest_bytes("Nested Helper", body="Runs inside the kit.\n")
BOM_AND_CRLF = "﻿Ink first.\r\nThen paper, café.\r\n".encode("utf-8")
TRAILING_WHITESPACE = b"keep the spaces   \n\t\n\n\nno newline at the end"
OPENAI_SIDECAR = (
    b"interface:\n"
    b'  display_name: "Poster Kit"\n'
    b'  short_description: "Lays out posters"\n'
    b"policy:\n"
    b"  allow_implicit_invocation: false\n"
    b"dependencies:\n"
    b"  tools:\n"
    b'    - type: "mcp"\n'
    b'      value: "synthetic"\n'
)
RENDER_SCRIPT = b"#!/bin/sh\necho render\n"

TEXT_FOLDER: Folder = {
    "SKILL.md": FolderFile(MANIFEST),
    "LICENSE.txt": FolderFile(b"Synthetic licence text for a test fixture.\n"),
    "agents/openai.yaml": FolderFile(OPENAI_SIDECAR),
    "evals/evals.json": FolderFile(b'{"evals": [{"prompt": "lay out a poster"}]}\n'),
    "references/notes.md": FolderFile(BOM_AND_CRLF),
    "references/trailing.txt": FolderFile(TRAILING_WHITESPACE),
    "references/deep/nested/SKILL.md": FolderFile(NESTED_MANIFEST),
    # `scripts.md` beside the directory `scripts` is where git's tree order
    # and a plain sort by name disagree.
    "scripts.md": FolderFile(b"# Scripts\n\nSee `scripts/render.sh`.\n"),
    "scripts/__init__.py": FolderFile(b""),
    "scripts/render.sh": FolderFile(RENDER_SCRIPT, executable=True),
}

# Uploaded back to front, so the stored order is not the exported order.
SCRAMBLED_ORDER = sorted(TEXT_FOLDER, reverse=True)

EXPECTED_ENTRY_NAMES = [
    f"{SLUG}/{path}"
    for path in sorted(TEXT_FOLDER, key=lambda path: path.encode("utf-8"))
]


async def create_text_skill(client: AsyncClient, slug: str = SLUG) -> None:
    await create_skill(client, slug, TEXT_FOLDER, order=SCRAMBLED_ORDER)


# --- the round-trip invariant -----------------------------------------------------


async def test_export_skill_text_folder_round_trips_to_the_same_git_tree_id(
    client: AsyncClient, test_workspace: Workspace
):
    await create_text_skill(client)

    response = await export(client, SLUG)

    exported = exported_folder(response, SLUG)
    assert git_tree_id(exported) == git_tree_id(TEXT_FOLDER)


async def test_export_skill_returns_exactly_the_stored_files_byte_for_byte(
    client: AsyncClient, test_workspace: Workspace
):
    await create_text_skill(client)

    exported = exported_folder(await export(client, SLUG), SLUG)

    assert sorted(exported) == sorted(TEXT_FOLDER)
    for path, source in TEXT_FOLDER.items():
        assert exported[path].data == source.data, path
        assert exported[path].executable is source.executable, path


@pytest.mark.parametrize(
    "path",
    [
        pytest.param("references/notes.md", id="bom_and_crlf"),
        pytest.param("references/trailing.txt", id="trailing_whitespace"),
        pytest.param("scripts/__init__.py", id="empty_file"),
        pytest.param("agents/openai.yaml", id="openai_sidecar"),
        pytest.param("references/deep/nested/SKILL.md", id="nested_manifest"),
        pytest.param("evals/evals.json", id="evals"),
        pytest.param("LICENSE.txt", id="licence"),
    ],
)
async def test_export_skill_keeps_file_bytes_exact(
    client: AsyncClient, test_workspace: Workspace, path: str
):
    await create_text_skill(client)

    with open_zip(await export(client, SLUG)) as archive:
        assert archive.read(f"{SLUG}/{path}") == TEXT_FOLDER[path].data


# --- zip shape --------------------------------------------------------------------


async def test_export_skill_zip_lists_files_under_the_slug_sorted_by_path(
    client: AsyncClient, test_workspace: Workspace
):
    await create_text_skill(client)

    with open_zip(await export(client, SLUG)) as archive:
        names = archive.namelist()
        assert archive.testzip() is None

    # No directory entries, no manifest, no lockfile, no provenance file.
    assert names == EXPECTED_ENTRY_NAMES


async def test_export_skill_zip_entries_carry_the_fixed_timestamp(
    client: AsyncClient, test_workspace: Workspace
):
    await create_text_skill(client)

    with open_zip(await export(client, SLUG)) as archive:
        timestamps = {entry.filename: entry.date_time for entry in archive.infolist()}

    assert timestamps == {name: ZIP_EPOCH for name in EXPECTED_ENTRY_NAMES}


async def test_export_skill_zip_entries_carry_unix_modes_from_the_executable_flag(
    client: AsyncClient, test_workspace: Workspace
):
    await create_text_skill(client)

    with open_zip(await export(client, SLUG)) as archive:
        entries = archive.infolist()

    modes = {entry.filename: oct(unix_mode(entry)) for entry in entries}
    assert modes == {
        f"{SLUG}/{path}": oct(
            UNIX_EXECUTABLE_FILE if file.executable else UNIX_REGULAR_FILE
        )
        for path, file in TEXT_FOLDER.items()
    }
    # `unzip` only applies the mode bits of entries marked as made on Unix.
    assert {entry.create_system for entry in entries} == {ZIP_CREATED_ON_UNIX}


async def test_export_skill_zip_entries_are_deflated(
    client: AsyncClient, test_workspace: Workspace
):
    await create_text_skill(client)

    with open_zip(await export(client, SLUG)) as archive:
        methods = {entry.compress_type for entry in archive.infolist()}

    assert methods == {zipfile.ZIP_DEFLATED}


async def test_export_skill_twice_gives_byte_identical_zips(
    client: AsyncClient, test_workspace: Workspace
):
    await create_text_skill(client)

    first = await export(client, SLUG)
    second = await export(client, SLUG)

    assert first.content == second.content


async def test_export_skill_text_only_version_reads_no_blob_payload(
    client: AsyncClient, db_engine: AsyncEngine, test_workspace: Workspace
):
    await create_text_skill(client)

    with blob_payload_reads(db_engine) as payload_reads:
        await export(client, SLUG)

    assert payload_reads == []


# --- headers ----------------------------------------------------------------------


async def test_export_skill_is_served_as_a_zip_download(
    client: AsyncClient, test_workspace: Workspace
):
    await create_text_skill(client)

    response = await export(client, SLUG)

    assert response.headers["content-type"] == "application/zip"
    assert response.headers["content-disposition"] == (
        f'attachment; filename="{SLUG}-v1.zip"'
    )
    assert response.headers["x-content-type-options"] == "nosniff"


async def test_export_skill_whose_name_is_the_slug_has_no_warnings_header(
    client: AsyncClient, test_workspace: Workspace
):
    await create_text_skill(client)

    response = await export(client, SLUG)

    assert WARNINGS_HEADER not in response.headers


async def test_export_skill_name_not_equal_to_slug_warns_and_rewrites_nothing(
    client: AsyncClient, test_workspace: Workspace
):
    display_named_manifest = manifest_bytes("Poster Kit")
    folder = {**TEXT_FOLDER, "SKILL.md": FolderFile(display_named_manifest)}
    await create_skill(client, SLUG, folder)

    response = await export(client, SLUG)

    assert export_warnings(response) == [NAME_DIFFERS_FROM_FOLDER]
    exported = exported_folder(response, SLUG)
    assert exported["SKILL.md"].data == display_named_manifest
    assert sorted(exported) == sorted(folder)
    assert git_tree_id(exported) == git_tree_id(folder)


async def test_export_skill_nested_manifest_name_does_not_warn(
    client: AsyncClient, test_workspace: Workspace
):
    # TEXT_FOLDER's nested SKILL.md is named "Nested Helper"; only the root
    # manifest names the folder.
    await create_text_skill(client)

    response = await export(client, SLUG)

    assert WARNINGS_HEADER not in response.headers


async def test_export_skill_incomplete_import_warns(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_text_skill(client)
    # Seeded on the row: SKX-6 (import) is what writes `provenance.source`.
    await seed_version(
        db_session,
        SLUG,
        version=2,
        status="draft",
        folder=TEXT_FOLDER,
        provenance=import_provenance(incomplete=True),
    )

    response = await export(client, SLUG, version=2)

    assert export_warnings(response) == [INCOMPLETE_IMPORT]
    assert git_tree_id(exported_folder(response, SLUG)) == git_tree_id(TEXT_FOLDER)


async def test_export_skill_complete_import_has_no_warnings_header(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_text_skill(client)
    await seed_version(
        db_session,
        SLUG,
        version=2,
        status="draft",
        folder=TEXT_FOLDER,
        provenance=import_provenance(incomplete=False),
    )

    response = await export(client, SLUG, version=2)

    assert WARNINGS_HEADER not in response.headers


async def test_export_skill_incomplete_import_with_other_name_reports_both_warnings(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_text_skill(client)
    folder = {**TEXT_FOLDER, "SKILL.md": FolderFile(manifest_bytes("Poster Kit"))}
    await seed_version(
        db_session,
        SLUG,
        version=2,
        status="draft",
        folder=folder,
        provenance=import_provenance(incomplete=True),
    )

    response = await export(client, SLUG, version=2)

    assert sorted(export_warnings(response)) == sorted(
        [NAME_DIFFERS_FROM_FOLDER, INCOMPLETE_IMPORT]
    )
    # The warning stays in the header: nothing about it lands in the folder.
    assert sorted(exported_folder(response, SLUG)) == sorted(folder)
