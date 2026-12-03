# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-9: binary files through POST /skills/{skill_slug}/save.

A patch that does not mention a binary inherits it from the base version, a
patch may add or replace a file with `content_base64`, a whole-bundle save may
carry bytes and references, and a runner's save of a binary-bearing bundle is
a proposal that publishes with its binaries once approved.
"""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board
from tests.routers.skills.skx4_support import (
    PENDING_REVIEW,
    PUBLISHED,
    UNCHANGED,
    Credential,
    assert_save_shape,
    decide,
    error_text,
    owner,  # noqa: F401
    people,  # noqa: F401
    runner,  # noqa: F401
    save,
    skill_detail,
    written_rows,
)
from tests.routers.skills.skx9_support import (
    ARCHIVE_BYTES,
    ARCHIVE_PATH,
    FONT_BYTES,
    FONT_PATH,
    OTHER_FONT_BYTES,
    b64,
    blob_digests,
    blob_reference,
    bytes_file,
    create_skill,
    files_by_path,
    font_bundle,
    get_version,
    manifest_file,
    publish,
    sha256_hex,
    stored_binary_entry,
    stored_files,
)

SLUG = "poster-kit"
SECOND_BODY = "## Steps\n\n1. Set the headline.\n"


async def seed_published_font_bundle(client: AsyncClient, owner: Credential) -> None:
    await create_skill(client, SLUG, font_bundle(), headers=owner.headers)
    await publish(client, SLUG, 1, headers=owner.headers)


async def served_files(
    client: AsyncClient, credential: Credential, version: int
) -> dict[str, dict]:
    return files_by_path(
        await get_version(
            client, SLUG, version, binary="base64", headers=credential.headers
        )
    )


async def test_save_patch_that_leaves_a_binary_untouched_inherits_it(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published_font_bundle(role_client, owner)

    response = await save(
        role_client, owner, SLUG, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert_save_shape(response, status=PUBLISHED, version=2, slug=SLUG)
    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG, 2)}
    assert stored[FONT_PATH] == stored_binary_entry(FONT_PATH, FONT_BYTES)
    served = await served_files(role_client, owner, 2)
    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)
    assert served["SKILL.md"]["content"] == manifest_file(SECOND_BODY)["content"]
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]


async def test_save_patch_adds_and_replaces_files_with_content_base64(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published_font_bundle(role_client, owner)

    response = await save(
        role_client,
        owner,
        SLUG,
        files=[
            bytes_file(FONT_PATH, OTHER_FONT_BYTES),
            bytes_file(ARCHIVE_PATH, ARCHIVE_BYTES, executable=True),
        ],
        base_version=1,
    )

    assert_save_shape(response, status=PUBLISHED, version=2, slug=SLUG)
    served = await served_files(role_client, owner, 2)
    assert served[FONT_PATH]["content_base64"] == b64(OTHER_FONT_BYTES)
    assert served[ARCHIVE_PATH]["content_base64"] == b64(ARCHIVE_BYTES)
    assert served[ARCHIVE_PATH]["executable"] is True
    assert await blob_digests(db_session) == sorted(
        sha256_hex(payload) for payload in (FONT_BYTES, OTHER_FONT_BYTES, ARCHIVE_BYTES)
    )


async def test_save_patch_replacing_a_binary_keeps_its_executable_bit_when_omitted(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await create_skill(
        role_client,
        SLUG,
        [manifest_file(), bytes_file("bin/render", FONT_BYTES, executable=True)],
        headers=owner.headers,
    )
    await publish(role_client, SLUG, 1, headers=owner.headers)

    response = await save(
        role_client,
        owner,
        SLUG,
        files=[bytes_file("bin/render", OTHER_FONT_BYTES)],
        base_version=1,
    )

    assert_save_shape(response, status=PUBLISHED, version=2, slug=SLUG)
    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG, 2)}
    assert stored["bin/render"] == stored_binary_entry(
        "bin/render", OTHER_FONT_BYTES, executable=True
    )


async def test_save_resending_the_published_binary_as_a_reference_is_unchanged(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published_font_bundle(role_client, owner)
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        SLUG,
        files=[blob_reference(FONT_PATH, FONT_BYTES)],
        base_version=1,
    )

    assert_save_shape(response, status=UNCHANGED, version=1, slug=SLUG)
    assert await written_rows(db_session) == before


async def test_save_whole_bundle_carries_bytes_and_references(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    # Another skill of this workspace already holds the font.
    await create_skill(role_client, "holds-the-font", font_bundle(), headers=owner.headers)

    response = await save(
        role_client,
        owner,
        SLUG,
        files=[
            manifest_file(),
            blob_reference(FONT_PATH, FONT_BYTES),
            bytes_file(ARCHIVE_PATH, ARCHIVE_BYTES),
        ],
    )

    assert_save_shape(response, status=PUBLISHED, version=1, slug=SLUG)
    served = await served_files(role_client, owner, 1)
    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)
    assert served[ARCHIVE_PATH]["content_base64"] == b64(ARCHIVE_BYTES)
    assert await blob_digests(db_session) == sorted(
        sha256_hex(payload) for payload in (FONT_BYTES, ARCHIVE_BYTES)
    )


async def test_save_reference_to_a_binary_the_workspace_does_not_hold_422_writes_nothing(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published_font_bundle(role_client, owner)
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        SLUG,
        files=[blob_reference(ARCHIVE_PATH, ARCHIVE_BYTES)],
        base_version=1,
    )

    assert response.status_code == 422, response.text[:500]
    assert ARCHIVE_PATH.lower() in error_text(response)
    assert await written_rows(db_session) == before
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]


async def test_save_binary_bundle_by_runner_is_a_proposal_that_publishes_its_binaries(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    owner,
    runner,
):
    response = await save(
        role_client,
        runner,
        SLUG,
        files=[
            manifest_file(),
            bytes_file(FONT_PATH, FONT_BYTES),
            bytes_file("bin/render", ARCHIVE_BYTES, executable=True),
        ],
        board_id=test_board.id,
    )

    proposal = assert_save_shape(response, status=PENDING_REVIEW, version=1, slug=SLUG)
    assert (await skill_detail(role_client, owner, SLUG))["latest_published_version"] is None

    decided = await decide(role_client, owner, proposal["approval_id"])

    assert decided.status_code == 200, decided.text
    assert (await skill_detail(role_client, owner, SLUG))["latest_published_version"] == 1
    served = await served_files(role_client, runner, 1)
    assert served[FONT_PATH]["content_base64"] == b64(FONT_BYTES)
    assert served["bin/render"]["content_base64"] == b64(ARCHIVE_BYTES)
    assert served["bin/render"]["executable"] is True
