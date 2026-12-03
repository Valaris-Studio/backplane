# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-9 rulings after independent review (spec section 7, R2 to R5).

R2: bytes leave uncompressed and the raw file route is hardened like a stored
resource. R3: the caps are checked before any work is done on a bundle, and a
save accepts its bundle once. R4: blobs are inserted in digest order. R5: a
patch save carries the files it does not name exactly as they are stored.
"""

import math
import sys
from contextlib import contextmanager

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import event, update
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.kanban.board import Board
from app.models.skills.skill import SkillVersion
from app.models.workspace import Workspace
from app.repositories.skills.skill import SkillBlobRepository
from app.services.skills import file_entries
from app.services.skills.skill_service import compute_content_hash
from app.services.storage.local import STORED_FILE_CSP
from tests.routers.skills.skx4_support import (
    PENDING_REVIEW,
    PUBLISHED,
    Credential,
    assert_save_shape,
    owner,  # noqa: F401
    people,  # noqa: F401
    runner,  # noqa: F401
    save,
    stored_version,
)
from tests.routers.skills.skx9_support import (
    ARCHIVE_BYTES,
    ARCHIVE_PATH,
    FONT_BYTES,
    FONT_PATH,
    MAX_FILE_BYTES,
    MAX_FILES,
    SHA256_HEX,
    SKILLS_URL,
    b64,
    binary_filler,
    blob_digests,
    blob_payload_reads,
    bytes_file,
    create_skill,
    error_detail,
    files_by_path,
    font_bundle,
    manifest_file,
    post_skill,
    publish,
    raw_file_url,
    require_binary_uploads,
    sha256_hex,
    stored_binary_entry,
    stored_files,
    version_url,
)

SLUG = "poster-kit"
SECOND_BODY = "## Steps\n\n1. Set the headline.\n"

NOTES_PATH = "references/notes.md"
OVERSIZED_PATH = "assets/oversized.bin"

# GZipMiddleware leaves anything under 1024 bytes alone, so only a body above
# that can show whether a response opted out of compression.
ABOVE_GZIP_MINIMUM = 4096
LONG_NOTES = "A line of layout notes.\n" * 200
LARGE_BINARY = binary_filler(ABOVE_GZIP_MINIMUM)
LARGE_BINARY_PATH = "assets/large-glyphs.bin"

ACCEPTS_GZIP = {"Accept-Encoding": "gzip"}

MAX_BASE64_CHARS = 4 * math.ceil(MAX_FILE_BYTES / 3)
# "!" is outside the base64 alphabet: a server that answers about the length
# of such a string cannot have decoded it.
NOT_BASE64 = "!"


# --- R2: no compression, hardened raw route -----------------------------------


async def seed_large_text_and_binary(client: AsyncClient) -> None:
    await create_skill(
        client,
        SLUG,
        [
            manifest_file(),
            {"path": NOTES_PATH, "content": LONG_NOTES},
            bytes_file(LARGE_BINARY_PATH, LARGE_BINARY),
        ],
    )


async def test_get_skill_version_binary_base64_is_served_with_identity_encoding(
    client: AsyncClient, test_workspace: Workspace
):
    await seed_large_text_and_binary(client)

    response = await client.get(
        version_url(SLUG), params={"binary": "base64"}, headers=ACCEPTS_GZIP
    )

    assert response.status_code == 200, response.text[:500]
    assert response.headers.get("content-encoding") == "identity"
    served = files_by_path(response.json())
    assert served[LARGE_BINARY_PATH]["content_base64"] == b64(LARGE_BINARY)


@pytest.mark.parametrize(
    ("path", "expected_bytes"),
    [
        pytest.param(NOTES_PATH, LONG_NOTES.encode("utf-8"), id="text"),
        pytest.param(LARGE_BINARY_PATH, LARGE_BINARY, id="binary"),
    ],
)
async def test_get_skill_version_file_is_served_with_identity_encoding(
    client: AsyncClient, test_workspace: Workspace, path: str, expected_bytes: bytes
):
    await seed_large_text_and_binary(client)

    response = await client.get(raw_file_url(SLUG, path), headers=ACCEPTS_GZIP)

    assert response.status_code == 200, response.text[:500]
    assert response.headers.get("content-encoding") == "identity"
    assert response.headers.get("content-length") == str(len(expected_bytes))
    assert response.content == expected_bytes


@pytest.mark.parametrize(
    "path",
    [
        pytest.param(NOTES_PATH, id="text"),
        pytest.param(LARGE_BINARY_PATH, id="binary"),
    ],
)
async def test_get_skill_version_file_carries_the_stored_file_hardening_headers(
    client: AsyncClient, test_workspace: Workspace, path: str
):
    await seed_large_text_and_binary(client)

    response = await client.get(raw_file_url(SLUG, path))

    assert response.status_code == 200, response.text[:500]
    assert response.headers.get("content-security-policy") == STORED_FILE_CSP
    assert response.headers.get("x-content-type-options") == "nosniff"
    assert response.headers.get("content-disposition", "").startswith("attachment")


# --- R3: caps before work -----------------------------------------------------


async def post_create(client: AsyncClient, files: list[dict]) -> Response:
    return await post_skill(client, SLUG, files)


async def post_new_version(client: AsyncClient, files: list[dict]) -> Response:
    await create_skill(client, SLUG, [manifest_file()])
    return await client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={"files": [manifest_file(SECOND_BODY), *files[1:]]},
    )


async def post_save(client: AsyncClient, files: list[dict]) -> Response:
    return await client.post(f"{SKILLS_URL}/{SLUG}/save", json={"files": files})


WRITE_ROUTES = [
    pytest.param(post_create, id="create"),
    pytest.param(post_new_version, id="new-version"),
    pytest.param(post_save, id="save"),
]


@pytest.mark.parametrize("write", WRITE_ROUTES)
async def test_write_skill_refuses_overlong_content_base64_with_413_without_decoding_it(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, write
):
    await require_binary_uploads(client)
    held_before = await blob_digests(db_session)
    overlong = NOT_BASE64 * (MAX_BASE64_CHARS + 1)

    response = await write(
        client,
        [manifest_file(), {"path": OVERSIZED_PATH, "content_base64": overlong}],
    )

    assert response.status_code == 413, response.text[:500]
    assert OVERSIZED_PATH.lower() in error_detail(response)
    assert "base64" not in error_detail(response).replace("content_base64", "")
    assert await blob_digests(db_session) == held_before


async def test_create_skill_accepts_content_base64_of_exactly_the_longest_encoding(
    client: AsyncClient, test_workspace: Workspace
):
    largest = binary_filler(MAX_FILE_BYTES)
    assert len(b64(largest)) == MAX_BASE64_CHARS

    response = await post_skill(
        client, SLUG, [manifest_file(), bytes_file(OVERSIZED_PATH, largest)]
    )

    assert response.status_code == 201, response.text[:500]


async def test_create_skill_refuses_a_request_far_over_the_bundle_cap_before_decoding(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await require_binary_uploads(client)
    held_before = await blob_digests(db_session)
    # Every file is within the per-file cap; together they are four times the
    # longest encoding an 8 MiB bundle can have.
    undecodable_at_the_file_cap = NOT_BASE64 * MAX_BASE64_CHARS
    files = [
        manifest_file(),
        *(
            {"path": f"assets/part-{index:02d}.bin", "content_base64": undecodable_at_the_file_cap}
            for index in range(64)
        ),
    ]

    response = await post_skill(client, SLUG, files)

    assert response.status_code == 413, response.text[:500]
    assert await blob_digests(db_session) == held_before


@pytest.mark.parametrize("write", WRITE_ROUTES)
async def test_write_skill_refuses_129_files_before_normalising_any_of_them(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, write
):
    await require_binary_uploads(client)
    held_before = await blob_digests(db_session)
    files = [
        manifest_file(),
        {"path": "assets/undecodable.bin", "content_base64": NOT_BASE64 * 8},
        *(
            bytes_file(f"assets/glyph-{index:03d}.bin", binary_filler(16, seed=index))
            for index in range(MAX_FILES - 1)
        ),
    ]
    assert len(files) == MAX_FILES + 1

    response = await write(client, files)

    assert response.status_code == 422, response.text[:500]
    assert isinstance(response.json()["detail"], str), response.text[:500]
    assert str(MAX_FILES) in error_detail(response)
    assert "undecodable" not in error_detail(response)
    assert await blob_digests(db_session) == held_before


@pytest.fixture
def normalised_paths(monkeypatch) -> list[str]:
    """The path of every file handed to `normalise_file`, in call order. The
    spy replaces the name wherever it was imported, not only where it lives."""
    original = file_entries.normalise_file
    calls: list[str] = []

    def spy(file, *args, **kwargs):
        calls.append(file.path)
        return original(file, *args, **kwargs)

    for name, module in list(sys.modules.items()):
        if name.startswith("app.") and getattr(module, "normalise_file", None) is original:
            monkeypatch.setattr(module, "normalise_file", spy)
    return calls


async def test_save_whole_bundle_by_a_writer_normalises_each_sent_file_once(
    role_client: AsyncClient, owner: Credential, normalised_paths: list[str]
):
    response = await save(role_client, owner, SLUG, files=font_bundle())

    assert_save_shape(response, status=PUBLISHED, version=1, slug=SLUG)
    assert sorted(normalised_paths) == sorted(["SKILL.md", FONT_PATH])


async def test_save_whole_bundle_by_a_runner_normalises_each_sent_file_once(
    role_client: AsyncClient,
    test_board: Board,
    runner: Credential,
    normalised_paths: list[str],
):
    response = await save(
        role_client, runner, SLUG, files=font_bundle(), board_id=test_board.id
    )

    assert_save_shape(response, status=PENDING_REVIEW, version=1, slug=SLUG)
    assert sorted(normalised_paths) == sorted(["SKILL.md", FONT_PATH])


async def test_save_patch_normalises_only_the_file_it_sends_and_only_once(
    role_client: AsyncClient, owner: Credential, normalised_paths: list[str]
):
    await create_skill(
        role_client,
        SLUG,
        [*font_bundle(), {"path": NOTES_PATH, "content": "Keep margins wide.\n"}],
        headers=owner.headers,
    )
    await publish(role_client, SLUG, 1, headers=owner.headers)
    normalised_paths.clear()

    response = await save(
        role_client, owner, SLUG, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert_save_shape(response, status=PUBLISHED, version=2, slug=SLUG)
    assert normalised_paths == ["SKILL.md"]


# --- R4: blob inserts in digest order -----------------------------------------


@contextmanager
def blob_insert_digests(engine: AsyncEngine):
    """The digests of every row inserted into `skill_blobs` while the block
    runs, in the order the driver was given them. Holds for one statement per
    row, an executemany and a single multi-row statement alike."""
    inserted: list[str] = []

    def bound_values(parameters):
        if isinstance(parameters, dict):
            for value in parameters.values():
                yield from bound_values(value)
        elif isinstance(parameters, (list, tuple)):
            for value in parameters:
                yield from bound_values(value)
        else:
            yield parameters

    def record(_conn, _cursor, statement, parameters, _context, _executemany):
        normalized = statement.lower().lstrip()
        if normalized.startswith("insert") and "skill_blobs" in normalized:
            inserted.extend(
                value
                for value in bound_values(parameters)
                if isinstance(value, str) and SHA256_HEX.fullmatch(value)
            )

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        yield inserted
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)


def payloads_in_descending_digest_order(count: int = 6) -> list[bytes]:
    payloads = [binary_filler(32, seed=seed) for seed in range(count)]
    return sorted(payloads, key=sha256_hex, reverse=True)


async def test_put_skill_blobs_inserts_in_sorted_digest_order_whatever_the_given_order(
    db_session: AsyncSession, db_engine: AsyncEngine, test_workspace: Workspace
):
    payloads = payloads_in_descending_digest_order()
    descending = {sha256_hex(payload): payload for payload in payloads}

    with blob_insert_digests(db_engine) as inserted:
        await SkillBlobRepository(db_session).put(test_workspace.id, descending)
        await db_session.flush()

    assert inserted == sorted(descending)
    assert await blob_digests(db_session) == sorted(descending)


async def test_create_skill_inserts_its_binaries_in_sorted_digest_order(
    client: AsyncClient, db_engine: AsyncEngine, test_workspace: Workspace
):
    payloads = payloads_in_descending_digest_order()
    files = [
        manifest_file(),
        *(
            bytes_file(f"assets/glyph-{index}.bin", payload)
            for index, payload in enumerate(payloads)
        ),
    ]

    with blob_insert_digests(db_engine) as inserted:
        await create_skill(client, SLUG, files)

    assert inserted == sorted(sha256_hex(payload) for payload in payloads)


# --- R5: inherited entries are carried as stored ------------------------------


TEXT_WITH_NUL = "stored as text before the NUL rule\x00 and still text\n"


async def seed_published_version_holding_a_text_entry_with_a_nul(
    client: AsyncClient, db: AsyncSession, owner: Credential
) -> dict:
    """Version 1, published, whose stored notes entry is text with a NUL: a
    row no write route produces any more, yet one a database may hold."""
    await create_skill(
        client,
        SLUG,
        [*font_bundle(), {"path": NOTES_PATH, "content": "placeholder\n"}],
        headers=owner.headers,
    )
    await publish(client, SLUG, 1, headers=owner.headers)
    version = await stored_version(db, 1, SLUG)
    nul_entry = {"path": NOTES_PATH, "content": TEXT_WITH_NUL}
    files = [
        nul_entry if entry["path"] == NOTES_PATH else entry for entry in version.files
    ]
    # A Core update: the ORM refuses to rewrite a revision's files.
    await db.execute(
        update(SkillVersion)
        .where(SkillVersion.id == version.id)
        .values(files=files, content_hash=compute_content_hash(files))
    )
    await db.refresh(version)
    assert version.files == files
    return nul_entry


async def test_save_patch_carries_an_unnamed_text_entry_with_a_nul_as_stored(
    role_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    nul_entry = await seed_published_version_holding_a_text_entry_with_a_nul(
        role_client, db_session, owner
    )

    response = await save(
        role_client, owner, SLUG, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert_save_shape(response, status=PUBLISHED, version=2, slug=SLUG)
    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG, 2)}
    assert stored[NOTES_PATH] == nul_entry
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]


async def test_save_patch_leaves_an_unnamed_text_entry_with_a_nul_out_of_the_diff(
    role_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    await seed_published_version_holding_a_text_entry_with_a_nul(
        role_client, db_session, owner
    )
    response = await save(
        role_client, owner, SLUG, files=[manifest_file(SECOND_BODY)], base_version=1
    )
    assert_save_shape(response, status=PUBLISHED, version=2, slug=SLUG)

    diff = await role_client.get(
        f"{SKILLS_URL}/{SLUG}/diff",
        params={"from_version": 1, "to_version": 2},
        headers=owner.headers,
    )

    assert diff.status_code == 200, diff.text[:500]
    assert [entry["path"] for entry in diff.json()["files"]] == ["SKILL.md"]


async def test_save_patch_carries_an_unnamed_binary_without_reading_or_reinserting_its_blob(
    role_client: AsyncClient,
    db_session: AsyncSession,
    db_engine: AsyncEngine,
    owner: Credential,
):
    await create_skill(
        role_client,
        SLUG,
        [*font_bundle(), bytes_file(ARCHIVE_PATH, ARCHIVE_BYTES, executable=True)],
        headers=owner.headers,
    )
    await publish(role_client, SLUG, 1, headers=owner.headers)

    with blob_payload_reads(db_engine) as payload_reads:
        with blob_insert_digests(db_engine) as inserted:
            response = await save(
                role_client,
                owner,
                SLUG,
                files=[manifest_file(SECOND_BODY)],
                base_version=1,
            )

    assert_save_shape(response, status=PUBLISHED, version=2, slug=SLUG)
    assert payload_reads == []
    assert inserted == []
    stored = {entry["path"]: entry for entry in await stored_files(db_session, SLUG, 2)}
    assert stored[FONT_PATH] == stored_binary_entry(FONT_PATH, FONT_BYTES)
    assert stored[ARCHIVE_PATH] == stored_binary_entry(
        ARCHIVE_PATH, ARCHIVE_BYTES, executable=True
    )
