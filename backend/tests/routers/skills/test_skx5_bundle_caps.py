# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-5: text bundle caps are 128 files, 512 KiB per file, 4 MiB per bundle.

Every cap is probed on both sides of its boundary. The "one over" cases are
already rejected today by the older, smaller caps, so they also assert that
the message names the NEW limit: that is what makes them fail before the raise.
Sizes are UTF-8 bytes, never characters.
"""

import pytest
from httpx import AsyncClient

from app.models.workspace import Workspace
from tests.routers.skills.skx5_support import (
    ECOSYSTEM_FIXTURES,
    KIB,
    MAX_BUNDLE_BYTES,
    MAX_FILE_BYTES,
    MAX_FILES,
    SKILLS_URL,
    PROPOSALS_URL,
    canonical_hash,
    create_skill,
    error_detail,
    fixture_bundle,
    fixture_text,
    get_version,
    manifest,
    post_skill,
    utf8_size,
)

SKILL_MD = manifest("name: capped\ndescription: Probes the bundle caps.")
TWO_BYTE_CHAR = "é"


def bundle_of(file_count: int) -> list[dict]:
    supporting = [
        {"path": f"references/note-{index:03d}.md", "content": f"note {index}\n"}
        for index in range(file_count - 1)
    ]
    return [{"path": "SKILL.md", "content": SKILL_MD}, *supporting]


def bundle_totalling(total_bytes: int) -> list[dict]:
    """SKILL.md plus full-size files, the last one trimmed to hit the total exactly."""
    files = [{"path": "SKILL.md", "content": SKILL_MD}]
    remaining = total_bytes - utf8_size(SKILL_MD)
    index = 0
    while remaining > 0:
        size = min(MAX_FILE_BYTES, remaining)
        files.append({"path": f"references/part-{index}.md", "content": "x" * size})
        remaining -= size
        index += 1
    assert sum(utf8_size(f["content"]) for f in files) == total_bytes
    return files


def many_files_listing() -> list[tuple[str, int]]:
    rows = (ECOSYSTEM_FIXTURES / "synthetic-many-files" / "file-list.tsv").read_text().splitlines()
    return [(path, int(size)) for path, size in (row.split("\t") for row in rows)]


def many_files_bundle(file_count: int | None = None) -> list[dict]:
    """The listed paths at their listed sizes; only the root SKILL.md has real text."""
    root_first = sorted(many_files_listing(), key=lambda row: row[0] != "SKILL.md")
    return [
        {
            "path": path,
            "content": fixture_text("synthetic-many-files", "SKILL.md") if path == "SKILL.md" else "x" * size,
        }
        for path, size in root_first[:file_count]
    ]


# --- file count ---------------------------------------------------------------


async def test_create_skill_accepts_exactly_128_files(
    client: AsyncClient, test_workspace: Workspace
):
    files = bundle_of(MAX_FILES)

    data = await create_skill(client, "capped", files)

    assert data["versions"][0]["content_hash"] == canonical_hash(files)
    assert len((await get_version(client, "capped"))["files"]) == MAX_FILES


async def test_create_skill_rejects_129_files_naming_the_limit(
    client: AsyncClient, test_workspace: Workspace
):
    response = await post_skill(client, "capped", bundle_of(MAX_FILES + 1))

    assert response.status_code == 422, response.text
    assert "128" in error_detail(response)


# --- per-file size ------------------------------------------------------------


async def test_create_skill_accepts_file_of_exactly_512_kib(
    client: AsyncClient, test_workspace: Workspace
):
    big = {"path": "references/big.md", "content": "x" * MAX_FILE_BYTES}

    await create_skill(client, "capped", [{"path": "SKILL.md", "content": SKILL_MD}, big])

    stored = (await get_version(client, "capped"))["files"]
    assert next(f for f in stored if f["path"] == big["path"])["content"] == big["content"]


async def test_create_skill_rejects_file_one_byte_over_512_kib_naming_file_and_limit(
    client: AsyncClient, test_workspace: Workspace
):
    big = {"path": "references/big.md", "content": "x" * (MAX_FILE_BYTES + 1)}

    response = await post_skill(client, "capped", [{"path": "SKILL.md", "content": SKILL_MD}, big])

    assert response.status_code == 413, response.text
    detail = error_detail(response)
    assert "references/big.md" in detail
    assert str(MAX_FILE_BYTES) in detail


async def test_create_skill_accepts_multibyte_file_of_exactly_512_kib_in_utf8(
    client: AsyncClient, test_workspace: Workspace
):
    content = TWO_BYTE_CHAR * (MAX_FILE_BYTES // 2)
    assert utf8_size(content) == MAX_FILE_BYTES

    await create_skill(
        client,
        "capped",
        [{"path": "SKILL.md", "content": SKILL_MD}, {"path": "references/accents.md", "content": content}],
    )


async def test_create_skill_rejects_multibyte_file_over_512_kib_in_utf8_but_not_in_characters(
    client: AsyncClient, test_workspace: Workspace
):
    content = TWO_BYTE_CHAR * (MAX_FILE_BYTES // 2 + 1)
    assert len(content) < MAX_FILE_BYTES < utf8_size(content)

    response = await post_skill(
        client,
        "capped",
        [{"path": "SKILL.md", "content": SKILL_MD}, {"path": "references/accents.md", "content": content}],
    )

    assert response.status_code == 413, response.text
    assert str(MAX_FILE_BYTES) in error_detail(response)


async def test_create_skill_accepts_skill_md_of_exactly_512_kib(
    client: AsyncClient, test_workspace: Workspace
):
    padding = "x" * (MAX_FILE_BYTES - utf8_size(SKILL_MD))
    content = SKILL_MD + padding
    assert utf8_size(content) == MAX_FILE_BYTES

    data = await create_skill(client, "capped", [{"path": "SKILL.md", "content": content}])

    assert data["description"] == "Probes the bundle caps."


# --- bundle total -------------------------------------------------------------


async def test_create_skill_accepts_bundle_of_exactly_4_mib(
    client: AsyncClient, test_workspace: Workspace
):
    files = bundle_totalling(MAX_BUNDLE_BYTES)

    data = await create_skill(client, "capped", files)

    assert data["versions"][0]["content_hash"] == canonical_hash(files)


async def test_create_skill_rejects_bundle_one_byte_over_4_mib_naming_the_limit(
    client: AsyncClient, test_workspace: Workspace
):
    response = await post_skill(client, "capped", bundle_totalling(MAX_BUNDLE_BYTES + 1))

    assert response.status_code == 413, response.text
    assert str(MAX_BUNDLE_BYTES) in error_detail(response)


# --- the same rails on the other two write routes ------------------------------


async def test_create_skill_version_applies_raised_caps(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, "capped", [{"path": "SKILL.md", "content": SKILL_MD}])

    accepted = await client.post(
        f"{SKILLS_URL}/capped/versions",
        json={"files": [*bundle_of(MAX_FILES - 1), {"path": "references/big.md", "content": "x" * MAX_FILE_BYTES}]},
    )
    assert accepted.status_code == 201, accepted.text[:2000]

    too_many = await client.post(
        f"{SKILLS_URL}/capped/versions", json={"files": bundle_of(MAX_FILES + 1)}
    )
    assert too_many.status_code == 422, too_many.text
    assert "128" in error_detail(too_many)


async def test_propose_skill_applies_raised_caps(
    agent_client: AsyncClient, test_workspace: Workspace
):
    accepted = await agent_client.post(
        PROPOSALS_URL,
        json={
            "slug": "capped",
            "files": [*bundle_of(MAX_FILES - 1), {"path": "references/big.md", "content": "x" * MAX_FILE_BYTES}],
        },
    )
    assert accepted.status_code == 201, accepted.text[:2000]

    too_large = await agent_client.post(
        PROPOSALS_URL,
        json={
            "slug": "capped-over",
            "files": [
                {"path": "SKILL.md", "content": SKILL_MD},
                {"path": "references/big.md", "content": "x" * (MAX_FILE_BYTES + 1)},
            ],
        },
    )
    assert too_large.status_code == 413, too_large.text
    assert str(MAX_FILE_BYTES) in error_detail(too_large)


# --- fixture shapes -----------------------------------------------------------


async def test_create_skill_claude_api_fixture_with_105_kb_skill_md(
    client: AsyncClient, test_workspace: Workspace
):
    files = fixture_bundle("claude-api", ["SKILL.md", "LICENSE.txt"])
    assert 64 * KIB < utf8_size(files[0]["content"]) < MAX_FILE_BYTES

    data = await create_skill(client, "claude-api", files)

    assert data["versions"][0]["content_hash"] == canonical_hash(files)
    stored = (await get_version(client, "claude-api"))["files"]
    assert {f["path"]: f["content"] for f in stored} == {f["path"]: f["content"] for f in files}


async def test_create_skill_claude_api_shaped_bundle_of_96_files_and_2_mib(
    client: AsyncClient, test_workspace: Workspace
):
    # Upstream claude-api: 96 files, 2,031 KiB in total, largest file 338 KiB.
    real = fixture_bundle("claude-api", ["SKILL.md", "LICENSE.txt"])
    largest = {"path": "shared/models-reference.md", "content": "x" * (338 * KIB)}
    filler_count = 96 - len(real) - 1
    filler_bytes = (2031 * KIB - sum(utf8_size(f["content"]) for f in [*real, largest])) // filler_count
    fillers = [
        {"path": f"languages/topic-{index:02d}/README.md", "content": "x" * filler_bytes}
        for index in range(filler_count)
    ]

    await create_skill(client, "claude-api", [*real, largest, *fillers])

    assert len((await get_version(client, "claude-api"))["files"]) == 96


async def test_create_skill_docx_fixture_with_237_kib_schema_at_depth_five(
    client: AsyncClient, test_workspace: Workspace
):
    real = fixture_bundle(
        "docx",
        [
            "SKILL.md",
            "LICENSE.txt",
            "scripts/__init__.py",
            "scripts/office/validators/__init__.py",
            "scripts/templates/people.xml",
            "scripts/office/schemas/ISO-IEC29500-4_2016/vml-presentationDrawing.xsd",
        ],
    )
    # Stands in for upstream `wml.xsd` (237 KiB), which the fixture set omits.
    schema = {
        "path": "scripts/office/schemas/ISO-IEC29500-4_2016/wml.xsd",
        "content": "<xsd:schema/>\n" * (237 * KIB // 14),
    }

    await create_skill(client, "docx", [*real, schema])

    stored = {f["path"]: f["content"] for f in (await get_version(client, "docx"))["files"]}
    assert stored[schema["path"]] == schema["content"]
    assert stored["scripts/__init__.py"] == real[2]["content"]


async def test_create_skill_many_files_fixture_of_157_files_is_rejected_naming_the_limit(
    client: AsyncClient, test_workspace: Workspace
):
    files = many_files_bundle()
    assert len(files) == 157
    assert sum(utf8_size(f["content"]) for f in files) == 745_509

    response = await post_skill(client, "synthetic-many-files", files)

    assert response.status_code == 422, response.text
    assert "128" in error_detail(response)
    assert (await client.get(f"{SKILLS_URL}/synthetic-many-files")).status_code == 404


async def test_create_skill_many_files_fixture_cut_to_128_files_keeps_nested_skill_md_as_plain_files(
    client: AsyncClient, test_workspace: Workspace
):
    files = many_files_bundle(MAX_FILES)
    nested_manifests = [f["path"] for f in files if f["path"].endswith("/SKILL.md")]
    assert len(nested_manifests) >= 5

    data = await create_skill(client, "synthetic-many-files", files)

    assert data["name"] == "assemble-paper-kite-kit"
    stored_paths = {f["path"] for f in (await get_version(client, "synthetic-many-files"))["files"]}
    assert stored_paths == {f["path"] for f in files}


@pytest.mark.parametrize("file_count", [1, 32])
async def test_create_skill_bundle_within_the_old_caps_is_still_accepted(
    client: AsyncClient, test_workspace: Workspace, file_count: int
):
    files = bundle_of(file_count)

    data = await create_skill(client, "capped", files)

    assert data["versions"][0]["content_hash"] == canonical_hash(files)
