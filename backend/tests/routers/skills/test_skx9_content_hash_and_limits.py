# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-9: the content hash with binary entries, and the bundle caps.

RED phase. The hash algorithm does not change: sha256 of the canonical JSON of
the entries as stored. A text-only bundle therefore keeps the hash it had (the
literals below were computed on the code as it stood before SKX-9), and a
binary entry contributes its path, digest, size and flags.

Caps: 128 files, 512 KiB per file, 8 MiB per bundle (up from 4 MiB), one cap
over text and binary together, all measured on the real bytes and never on the
length of the base64 that carried them.
"""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.models.workspace import Workspace
from tests.routers.skills.conftest import mint_agent_key
from tests.routers.skills.skx9_support import (
    BUNDLE_CAP_BEFORE_SKX9,
    FONT_BYTES,
    FONT_PATH,
    KIB,
    MANIFEST,
    MAX_BUNDLE_BYTES,
    MAX_FILE_BYTES,
    MAX_FILES,
    OTHER_FONT_BYTES,
    PROPOSALS_URL,
    SKILLS_URL,
    add_version,
    b64,
    binary_filler,
    blob_digests,
    blob_reference,
    bytes_file,
    canonical_hash,
    create_skill,
    error_detail,
    files_by_path,
    font_bundle,
    get_version,
    manifest_file,
    post_skill,
    post_version,
    publish,
    require_binary_uploads,
    sha256_hex,
    stored_binary_entry,
    stored_text_entry,
    version_url,
)

SLUG = "poster-kit"

# Spelled out instead of built from helpers: the pinned hashes must not move
# when a test helper does.
PINNED_MANIFEST = (
    "---\nname: Poster Kit\ndescription: Lays out posters with bundled fonts.\n"
    "---\n\n## Steps\n\n1. Read the diff twice.\n"
)
TEXT_ONLY_BUNDLE = [
    {"path": "SKILL.md", "content": PINNED_MANIFEST},
    {"path": "references/palette.md", "content": "Ink: #111111\r\nPaper: #fafafa\r\n"},
]
TEXT_ONLY_CONTENT_HASH = (
    "d3a22ca21776fe2225eefb65f2ddeacf57346cfa8c28663467733d142a21ee12"
)
TEXT_WITH_SCRIPT_BUNDLE = [
    *TEXT_ONLY_BUNDLE,
    {"path": "scripts/render.sh", "content": "#!/bin/sh\necho render\n", "executable": True},
]
TEXT_WITH_SCRIPT_CONTENT_HASH = (
    "46633697e9dbb19b58ccea1fd495200e3dd6f796d20a4f323ad75597f70ba071"
)


def mixed_bundle_totalling(total_bytes: int) -> list[dict]:
    """SKILL.md, 4 MiB of full-size text files, then full-size binaries, the
    last one sized to land on the total exactly."""
    files = [manifest_file()]
    text_files = [
        {"path": f"references/part-{index}.md", "content": "x" * MAX_FILE_BYTES}
        for index in range(8)
    ]
    files.extend(text_files)
    remaining = total_bytes - len(MANIFEST.encode("utf-8")) - 8 * MAX_FILE_BYTES
    index = 0
    while remaining > 0:
        size = min(MAX_FILE_BYTES, remaining)
        files.append(
            bytes_file(f"assets/part-{index}.bin", binary_filler(size, seed=index))
        )
        remaining -= size
        index += 1
    return files


def text_bundle_totalling(total_bytes: int) -> list[dict]:
    files = [manifest_file()]
    remaining = total_bytes - len(MANIFEST.encode("utf-8"))
    index = 0
    while remaining > 0:
        size = min(MAX_FILE_BYTES, remaining)
        files.append({"path": f"references/part-{index}.md", "content": "x" * size})
        remaining -= size
        index += 1
    return files


# --- content hash ---------------------------------------------------------------


async def test_create_skill_text_only_bundle_keeps_its_content_hash(
    client: AsyncClient, test_workspace: Workspace
):
    assert PINNED_MANIFEST == MANIFEST

    data = await create_skill(client, SLUG, TEXT_ONLY_BUNDLE)

    assert data["versions"][0]["content_hash"] == TEXT_ONLY_CONTENT_HASH


async def test_create_skill_text_bundle_with_executable_keeps_its_content_hash(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(client, SLUG, TEXT_WITH_SCRIPT_BUNDLE)

    assert data["versions"][0]["content_hash"] == TEXT_WITH_SCRIPT_CONTENT_HASH


async def test_create_skill_text_only_bundle_sent_as_base64_keeps_its_content_hash(
    client: AsyncClient, test_workspace: Workspace
):
    as_bytes = [
        {
            "path": entry["path"],
            "content_base64": b64(entry["content"].encode("utf-8")),
            **({"executable": True} if entry.get("executable") else {}),
        }
        for entry in TEXT_WITH_SCRIPT_BUNDLE
    ]

    data = await create_skill(client, SLUG, as_bytes)

    assert data["versions"][0]["content_hash"] == TEXT_WITH_SCRIPT_CONTENT_HASH


async def test_create_skill_binary_entry_is_hashed_as_path_digest_size_and_flags(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(
        client,
        SLUG,
        [
            *TEXT_ONLY_BUNDLE,
            bytes_file(FONT_PATH, FONT_BYTES),
            bytes_file("bin/render", OTHER_FONT_BYTES, executable=True),
        ],
    )

    expected = canonical_hash(
        [
            stored_text_entry(entry["path"], entry["content"])
            for entry in TEXT_ONLY_BUNDLE
        ]
        + [
            stored_binary_entry(FONT_PATH, FONT_BYTES),
            stored_binary_entry("bin/render", OTHER_FONT_BYTES, executable=True),
        ]
    )
    assert data["versions"][0]["content_hash"] == expected
    assert data["versions"][0]["content_hash"] != TEXT_ONLY_CONTENT_HASH


async def test_create_skill_version_one_changed_byte_in_a_binary_changes_the_content_hash(
    client: AsyncClient, test_workspace: Workspace
):
    assert len(FONT_BYTES) == len(OTHER_FONT_BYTES)
    assert sum(a != b for a, b in zip(FONT_BYTES, OTHER_FONT_BYTES)) == 1

    first = await create_skill(client, SLUG, font_bundle(FONT_BYTES))
    second = await add_version(client, SLUG, font_bundle(OTHER_FONT_BYTES))

    assert first["versions"][0]["content_hash"] != second["content_hash"]


async def test_create_skill_version_executable_bit_on_a_binary_changes_the_content_hash(
    client: AsyncClient, test_workspace: Workspace
):
    first = await create_skill(client, SLUG, font_bundle())
    second = await add_version(
        client,
        SLUG,
        [manifest_file(), blob_reference(FONT_PATH, FONT_BYTES, executable=True)],
    )

    assert first["versions"][0]["content_hash"] != second["content_hash"]


async def test_create_skill_version_upload_and_reference_of_same_bytes_share_a_content_hash(
    client: AsyncClient, test_workspace: Workspace
):
    uploaded = await create_skill(client, SLUG, font_bundle())
    referenced = await add_version(
        client, SLUG, [manifest_file(), blob_reference(FONT_PATH, FONT_BYTES)]
    )

    assert uploaded["versions"][0]["content_hash"] == referenced["content_hash"]


async def test_create_skill_binary_bundle_hash_ignores_upload_order(
    client: AsyncClient, test_workspace: Workspace
):
    forward = await create_skill(client, SLUG, font_bundle())
    reverse = await create_skill(client, "poster-kit-reversed", font_bundle()[::-1])

    assert (
        forward["versions"][0]["content_hash"] == reverse["versions"][0]["content_hash"]
    )


async def test_propose_skill_same_binary_bundle_while_pending_is_idempotent(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    agent_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }
    first = await role_client.post(
        PROPOSALS_URL, json={"slug": SLUG, "files": font_bundle()}, headers=agent_headers
    )
    assert first.status_code == 201, first.text

    # The retry resends the font as a reference: same stored entries, same hash.
    retry = await role_client.post(
        PROPOSALS_URL,
        json={
            "slug": SLUG,
            "files": [manifest_file(), blob_reference(FONT_PATH, FONT_BYTES)],
        },
        headers=agent_headers,
    )

    assert retry.status_code == 200, retry.text
    assert retry.json()["approval_id"] == first.json()["approval_id"]
    assert retry.json()["version"] == 1
    assert await blob_digests(db_session) == [sha256_hex(FONT_BYTES)]


async def test_propose_skill_changed_binary_while_pending_is_a_new_proposal(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    agent_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }
    first = await role_client.post(
        PROPOSALS_URL, json={"slug": SLUG, "files": font_bundle()}, headers=agent_headers
    )
    assert first.status_code == 201, first.text

    changed = await role_client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": font_bundle(OTHER_FONT_BYTES)},
        headers=agent_headers,
    )

    assert changed.status_code == 201, changed.text
    assert changed.json()["version"] == 2
    assert changed.json()["approval_id"] != first.json()["approval_id"]


async def test_restore_version_with_the_binary_bytes_already_published_writes_nothing(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await create_skill(client, SLUG, font_bundle())
    await publish(client, SLUG, 1)

    response = await client.post(f"{version_url(SLUG, 1)}/restore")

    assert response.status_code == 200, response.text
    assert response.json()["version"] == 1
    detail = await client.get(f"{SKILLS_URL}/{SLUG}")
    assert [v["version"] for v in detail.json()["versions"]] == [1]


# --- per-file cap ---------------------------------------------------------------


async def test_create_skill_accepts_binary_of_exactly_512_kib(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    payload = binary_filler(MAX_FILE_BYTES)
    # Its base64 is a third longer than the cap: only the decoded size counts.
    assert len(b64(payload)) > MAX_FILE_BYTES

    await create_skill(client, SLUG, [manifest_file(), bytes_file("assets/big.bin", payload)])

    served = files_by_path(await get_version(client, SLUG, binary="manifest"))
    assert served["assets/big.bin"]["size"] == MAX_FILE_BYTES
    assert served["assets/big.bin"]["sha256"] == sha256_hex(payload)
    assert await blob_digests(db_session) == [sha256_hex(payload)]


async def test_create_skill_rejects_binary_one_byte_over_512_kib_naming_file_and_limit(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    payload = binary_filler(MAX_FILE_BYTES + 1)

    response = await post_skill(
        client, SLUG, [manifest_file(), bytes_file("assets/big.bin", payload)]
    )

    assert response.status_code == 413, response.text
    detail = error_detail(response)
    assert "assets/big.bin" in detail
    assert str(MAX_FILE_BYTES) in detail
    assert (await client.get(f"{SKILLS_URL}/{SLUG}")).status_code == 404
    assert await blob_digests(db_session) == []


async def test_create_skill_accepts_text_sent_as_base64_longer_than_the_cap_when_its_bytes_fit(
    client: AsyncClient, test_workspace: Workspace
):
    text = "x" * (400 * KIB)
    encoded = b64(text.encode("utf-8"))
    assert len(text) < MAX_FILE_BYTES < len(encoded)

    await create_skill(
        client,
        SLUG,
        [manifest_file(), {"path": "references/long.md", "content_base64": encoded}],
    )

    served = files_by_path(await get_version(client, SLUG))
    assert served["references/long.md"]["size"] == 400 * KIB


async def test_create_skill_version_rejects_binary_one_byte_over_512_kib(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, SLUG, [manifest_file()])

    response = await post_version(
        client,
        SLUG,
        [manifest_file(), bytes_file("assets/big.bin", binary_filler(MAX_FILE_BYTES + 1))],
    )

    assert response.status_code == 413, response.text
    assert "assets/big.bin" in error_detail(response)


# --- bundle cap -----------------------------------------------------------------


async def test_create_skill_accepts_text_bundle_of_5_mib(
    client: AsyncClient, test_workspace: Workspace
):
    total = 5 * KIB * KIB
    assert BUNDLE_CAP_BEFORE_SKX9 < total < MAX_BUNDLE_BYTES

    await create_skill(client, SLUG, text_bundle_totalling(total))

    served = (await get_version(client, SLUG))["files"]
    assert sum(entry["size"] for entry in served) == total


async def test_create_skill_accepts_text_and_binary_bundle_of_exactly_8_mib(
    client: AsyncClient, test_workspace: Workspace
):
    files = mixed_bundle_totalling(MAX_BUNDLE_BYTES)
    wire_length = sum(
        len(entry.get("content_base64") or entry["content"]) for entry in files
    )
    assert wire_length > MAX_BUNDLE_BYTES

    await create_skill(client, SLUG, files)

    served = (await get_version(client, SLUG, binary="manifest"))["files"]
    assert sum(entry["size"] for entry in served) == MAX_BUNDLE_BYTES
    assert sum(entry["binary"] for entry in served) == 8


async def test_create_skill_rejects_text_and_binary_bundle_one_byte_over_8_mib(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    files = mixed_bundle_totalling(MAX_BUNDLE_BYTES + 1)

    response = await post_skill(client, SLUG, files)

    assert response.status_code == 413, response.text
    assert str(MAX_BUNDLE_BYTES) in error_detail(response)
    assert (await client.get(f"{SKILLS_URL}/{SLUG}")).status_code == 404
    assert await blob_digests(db_session) == []


async def test_create_skill_version_by_reference_counts_blob_bytes_toward_the_bundle_cap(
    client: AsyncClient, test_workspace: Workspace
):
    held = [binary_filler(MAX_FILE_BYTES, seed=index) for index in range(16)]
    for half in range(2):
        await create_skill(
            client,
            f"holder-{half}",
            [
                manifest_file(),
                *(
                    bytes_file(f"assets/part-{index}.bin", held[index])
                    for index in range(half * 8, half * 8 + 8)
                ),
            ],
        )

    # 16 references of 512 KiB are 8 MiB before SKILL.md is counted, and the
    # request itself is a few kilobytes.
    response = await post_skill(
        client,
        SLUG,
        [
            manifest_file(),
            *(
                blob_reference(f"assets/part-{index}.bin", payload)
                for index, payload in enumerate(held)
            ),
        ],
    )

    assert response.status_code == 413, response.text
    assert str(MAX_BUNDLE_BYTES) in error_detail(response)


# --- file count -----------------------------------------------------------------


async def test_create_skill_file_count_cap_stays_128_with_binaries(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    def bundle_of(file_count: int) -> list[dict]:
        return [
            manifest_file(),
            *(
                bytes_file(f"assets/glyph-{index:03d}.bin", binary_filler(16, seed=index))
                for index in range(file_count - 1)
            ),
        ]

    await create_skill(client, SLUG, bundle_of(MAX_FILES))
    assert len(await blob_digests(db_session)) == MAX_FILES - 1

    response = await post_skill(client, "poster-kit-over", bundle_of(MAX_FILES + 1))

    assert response.status_code == 422, response.text
    assert isinstance(response.json()["detail"], str), response.text
    assert str(MAX_FILES) in error_detail(response)
    assert len(await blob_digests(db_session)) == MAX_FILES - 1


async def test_create_skill_rejects_duplicate_path_between_text_and_binary_entries(
    client: AsyncClient, test_workspace: Workspace
):
    await require_binary_uploads(client)

    response = await post_skill(
        client,
        SLUG,
        [
            manifest_file(),
            {"path": "assets/logo", "content": "text twin\n"},
            bytes_file("assets/logo", FONT_BYTES),
        ],
    )

    assert response.status_code == 422, response.text
    assert "assets/logo" in error_detail(response)
