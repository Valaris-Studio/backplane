# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: the SKX-5 rails judge the bundle a save RESULTS in, not the files
that travelled.

RED phase. A save carries only what changed, so a request that looks small
and clean can still produce a bundle over a cap, with two paths a
case-insensitive filesystem cannot hold, or with a manifest nobody sent in
this request. Caps, path rules, header rules and `warnings` therefore all read
the merged bundle. A refusal writes nothing.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board

from tests.routers.skills.skx4_support import (
    PENDING_REVIEW,
    PUBLISHED,
    assert_save_shape,
    error_text,
    owner,  # noqa: F401
    people,  # noqa: F401
    runner,  # noqa: F401
    save,
    seed_published,
    version_detail,
    written_rows,
)
from tests.routers.skills.skx5_support import (
    MAX_BUNDLE_BYTES,
    MAX_FILE_BYTES,
    MAX_FILES,
    assert_warning_names,
    manifest,
    utf8_size,
    warnings_of,
)

SKILL_MD = manifest("name: capped\ndescription: Probes the rails on a merged bundle.")
SKILL_MD_FILE = {"path": "SKILL.md", "content": SKILL_MD}
FRONTMATTER_WITH_UNKNOWN_KEY = (
    "name: capped\ndescription: Probes the rails on a merged bundle.\n"
    "owner-team: platform\n"
)
ANCHORED_FRONTMATTER = "name: capped\ndescription: &text Reviews.\nlicense: *text"
BYTES_LEFT_UNDER_THE_CAP = 10


def _bundle_of(file_count: int) -> list[dict]:
    supporting = [
        {"path": f"references/note-{index:03d}.md", "content": f"note {index}\n"}
        for index in range(file_count - 1)
    ]
    return [SKILL_MD_FILE, *supporting]


def _bundle_totalling(total_bytes: int) -> list[dict]:
    files = [SKILL_MD_FILE]
    remaining = total_bytes - utf8_size(SKILL_MD)
    index = 0
    while remaining > 0:
        size = min(MAX_FILE_BYTES, remaining)
        files.append({"path": f"references/part-{index}.md", "content": "x" * size})
        remaining -= size
        index += 1
    assert sum(utf8_size(f["content"]) for f in files) == total_bytes
    return files


# --- file count -----------------------------------------------------------------------


async def test_save_adding_a_file_to_a_full_bundle_422_names_the_limit(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [_bundle_of(MAX_FILES)])
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        files=[{"path": "references/one-too-many.md", "content": "x"}],
        base_version=1,
    )

    assert response.status_code == 422, response.text[:500]
    assert "128" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_swapping_a_file_in_a_full_bundle_is_accepted(
    role_client: AsyncClient, owner
):
    await seed_published(role_client, owner, [_bundle_of(MAX_FILES)])

    response = await save(
        role_client,
        owner,
        files=[{"path": "references/replacement.md", "content": "x"}],
        delete_paths=["references/note-000.md"],
        base_version=1,
    )

    assert_save_shape(response, status=PUBLISHED, version=2)
    assert len((await version_detail(role_client, owner, 2))["files"]) == MAX_FILES


# --- bundle and file size -------------------------------------------------------------


async def test_save_adding_bytes_that_push_the_bundle_over_4_mib_413_names_the_limit(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(
        role_client, owner, [_bundle_totalling(MAX_BUNDLE_BYTES - BYTES_LEFT_UNDER_THE_CAP)]
    )
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        files=[
            {"path": "references/last-straw.md", "content": "x" * (BYTES_LEFT_UNDER_THE_CAP + 1)}
        ],
        base_version=1,
    )

    assert response.status_code == 413, response.text[:500]
    assert str(MAX_BUNDLE_BYTES) in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_filling_the_bundle_to_exactly_4_mib_is_accepted(
    role_client: AsyncClient, owner
):
    await seed_published(
        role_client, owner, [_bundle_totalling(MAX_BUNDLE_BYTES - BYTES_LEFT_UNDER_THE_CAP)]
    )

    response = await save(
        role_client,
        owner,
        files=[{"path": "references/exact-fit.md", "content": "x" * BYTES_LEFT_UNDER_THE_CAP}],
        base_version=1,
    )

    assert_save_shape(response, status=PUBLISHED, version=2)


async def test_save_changed_file_over_512_kib_413_names_the_file(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [_bundle_of(2)])
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        files=[{"path": "references/note-000.md", "content": "x" * (MAX_FILE_BYTES + 1)}],
        base_version=1,
    )

    assert response.status_code == 413, response.text[:500]
    assert "references/note-000.md" in error_text(response)
    assert await written_rows(db_session) == before


# --- paths: a new one against an inherited one ----------------------------------------


@pytest.mark.parametrize(
    ("inherited_path", "new_path"),
    [
        pytest.param("docs/Guide.md", "docs/guide.md", id="differ_only_by_case"),
        pytest.param("notes", "notes/today.md", id="inherited_file_where_a_directory_is_needed"),
        pytest.param("notes/today.md", "notes", id="new_file_where_a_directory_exists"),
    ],
)
async def test_save_new_path_colliding_with_an_inherited_path_422_names_both(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner,
    inherited_path: str,
    new_path: str,
):
    await seed_published(
        role_client, owner, [[SKILL_MD_FILE, {"path": inherited_path, "content": "x"}]]
    )
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[{"path": new_path, "content": "y"}], base_version=1
    )

    assert response.status_code == 422, response.text[:500]
    message = error_text(response)
    assert inherited_path.lower() in message and new_path.lower() in message, message
    assert await written_rows(db_session) == before


async def test_save_new_path_is_accepted_once_the_colliding_inherited_path_is_deleted(
    role_client: AsyncClient, owner
):
    await seed_published(
        role_client, owner, [[SKILL_MD_FILE, {"path": "notes", "content": "x"}]]
    )

    response = await save(
        role_client,
        owner,
        files=[{"path": "notes/today.md", "content": "y"}],
        delete_paths=["notes"],
        base_version=1,
    )

    assert_save_shape(response, status=PUBLISHED, version=2)


@pytest.mark.parametrize(
    "path",
    [
        pytest.param("../escape.md", id="parent_segment"),
        pytest.param("/etc/passwd", id="absolute"),
        pytest.param("docs\\guide.md", id="backslash"),
        pytest.param("docs/‮gpj.md", id="bidi_override"),
    ],
)
async def test_save_changed_file_with_unsafe_path_422(
    role_client: AsyncClient, db_session: AsyncSession, owner, path: str
):
    await seed_published(role_client, owner, [[SKILL_MD_FILE]])
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[{"path": path, "content": "x"}], base_version=1
    )

    assert response.status_code == 422, response.text[:500]
    assert await written_rows(db_session) == before


async def test_save_same_path_sent_twice_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [[SKILL_MD_FILE]])
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        files=[
            {"path": "references/twice.md", "content": "first"},
            {"path": "references/twice.md", "content": "second"},
        ],
        base_version=1,
    )

    assert response.status_code == 422, response.text[:500]
    assert "references/twice.md" in error_text(response)
    assert await written_rows(db_session) == before


# --- the header -----------------------------------------------------------------------


async def test_save_new_skill_with_anchors_in_the_header_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        files=[{"path": "SKILL.md", "content": manifest(ANCHORED_FRONTMATTER)}],
    )

    assert response.status_code == 422, response.text[:500]
    message = error_text(response)
    assert "anchor" in message and "not supported" in message, message
    assert await written_rows(db_session) == before


async def test_save_replacing_skill_md_with_anchors_in_the_header_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [[SKILL_MD_FILE]])
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        files=[{"path": "SKILL.md", "content": manifest(ANCHORED_FRONTMATTER)}],
        base_version=1,
    )

    assert response.status_code == 422, response.text[:500]
    message = error_text(response)
    assert "anchor" in message and "not supported" in message, message
    assert await written_rows(db_session) == before


async def test_save_replacing_skill_md_without_a_header_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [[SKILL_MD_FILE]])
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        files=[{"path": "SKILL.md", "content": "# No frontmatter here\n"}],
        base_version=1,
    )

    assert response.status_code == 422, response.text[:500]
    assert await written_rows(db_session) == before


# --- warnings -------------------------------------------------------------------------


async def test_save_new_skill_returns_the_bundle_warnings(
    role_client: AsyncClient, owner
):
    response = await save(
        role_client,
        owner,
        files=[{"path": "SKILL.md", "content": manifest(FRONTMATTER_WITH_UNKNOWN_KEY)}],
    )

    data = assert_save_shape(response, status=PUBLISHED, version=1)
    assert_warning_names(warnings_of(data), "owner-team")


async def test_save_returns_warnings_of_an_inherited_skill_md_it_did_not_send(
    role_client: AsyncClient, owner
):
    await seed_published(
        role_client,
        owner,
        [[{"path": "SKILL.md", "content": manifest(FRONTMATTER_WITH_UNKNOWN_KEY)}]],
    )

    response = await save(
        role_client,
        owner,
        files=[{"path": "references/added.md", "content": "x"}],
        base_version=1,
    )

    data = assert_save_shape(response, status=PUBLISHED, version=2)
    assert_warning_names(warnings_of(data), "owner-team")


async def test_save_clean_bundle_returns_empty_warnings(
    role_client: AsyncClient, owner
):
    response = await save(role_client, owner, files=[SKILL_MD_FILE])

    data = assert_save_shape(response, status=PUBLISHED, version=1)
    assert warnings_of(data) == []


async def test_save_by_runner_returns_the_bundle_warnings(
    role_client: AsyncClient, test_board: Board, runner
):
    response = await save(
        role_client,
        runner,
        files=[{"path": "SKILL.md", "content": manifest(FRONTMATTER_WITH_UNKNOWN_KEY)}],
        board_id=test_board.id,
    )

    data = assert_save_shape(response, status=PENDING_REVIEW, version=1)
    assert_warning_names(warnings_of(data), "owner-team")
