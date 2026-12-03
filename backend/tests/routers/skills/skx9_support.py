# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Shared helpers for the SKX-9 tests (binary files in skill bundles).

Every binary fixture is synthetic and built here: a few bytes with a NUL and
invalid UTF-8, and deterministic filler for the size probes.
"""

import base64
import hashlib
import json
import re
from contextlib import contextmanager

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import event, select, text
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.skills.skill import Skill, SkillVersion

from tests.routers.skills.conftest import skill_md

SKILLS_URL = "/api/workspaces/default/skills"
PROPOSALS_URL = f"{SKILLS_URL}/proposals"
APPROVALS_URL = "/api/workspaces/default/approvals"
CONFIG_URL = "/api/workspaces/default/config"

KIB = 1024
MAX_FILES = 128
MAX_FILE_BYTES = 512 * KIB
MAX_BUNDLE_BYTES = 8 * KIB * KIB
BUNDLE_CAP_BEFORE_SKX9 = 4 * KIB * KIB

BINARY_NEEDS_NEWER_CLIENT = "binary_files_need_newer_client"

SKILL_NAME = "Poster Kit"
MANIFEST = skill_md(name=SKILL_NAME, description="Lays out posters with bundled fonts.")

INVALID_UTF8 = b"\xff\xfeglyf\x80\x81 not utf-8"
NUL_BEARING = b"valid utf-8 around a NUL\x00 byte\n"
FONT_BYTES = b"\x00\x01\x00\x00\x00\x0c\x80\x00\xffsynthetic font table\xfe"
OTHER_FONT_BYTES = b"\x00\x01\x00\x00\x00\x0c\x80\x00\xffsynthetic font tablE\xfe"
ARCHIVE_BYTES = b"\x1f\x8b\x08\x00\x00\x00\x00\x00\x02\xffsynthetic archive\x00"

FONT_PATH = "canvas-fonts/Display-Regular.ttf"
ARCHIVE_PATH = "assets/components.tar.gz"

SHA256_HEX = re.compile(r"[0-9a-f]{64}")


def sha256_hex(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def b64(data: bytes) -> str:
    return base64.b64encode(data).decode("ascii")


def manifest_file(body: str | None = None) -> dict:
    if body is None:
        return {"path": "SKILL.md", "content": MANIFEST}
    return {"path": "SKILL.md", "content": skill_md(name=SKILL_NAME, body=body)}


def bytes_file(path: str, data: bytes, **extra) -> dict:
    return {"path": path, "content_base64": b64(data), **extra}


def blob_reference(path: str, data: bytes, **extra) -> dict:
    """What a client resends for a binary it did not touch."""
    return {"path": path, "sha256": sha256_hex(data), "binary": True, **extra}


def font_bundle(font: bytes = FONT_BYTES, body: str | None = None) -> list[dict]:
    return [manifest_file(body), bytes_file(FONT_PATH, font)]


def binary_filler(size: int, seed: int = 0) -> bytes:
    """`size` bytes that are never text: they open with a NUL and an invalid
    UTF-8 byte, and `seed` makes two fillers of one size differ."""
    head = b"\x00\xff" + seed.to_bytes(4, "big")
    pattern = bytes(range(256))
    body = pattern * (size // len(pattern) + 1)
    return (head + body)[:size]


def stored_text_entry(path: str, content: str, executable: bool = False) -> dict:
    entry = {"path": path, "content": content}
    if executable:
        entry["executable"] = True
    return entry


def stored_binary_entry(path: str, data: bytes, executable: bool = False) -> dict:
    entry = {
        "path": path,
        "sha256": sha256_hex(data),
        "size": len(data),
        "binary": True,
    }
    if executable:
        entry["executable"] = True
    return entry


def canonical_hash(stored_entries: list[dict]) -> str:
    """The content-hash algorithm as it stood before SKX-9, over stored entries."""
    canonical = json.dumps(
        sorted(stored_entries, key=lambda entry: entry["path"]),
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode()).hexdigest()


def error_detail(response: Response) -> str:
    return json.dumps(response.json()["detail"], ensure_ascii=False).lower()


def without_digests(detail: str) -> str:
    return SHA256_HEX.sub("<digest>", detail)


async def post_skill(
    client: AsyncClient, slug: str, files: list[dict], **request
) -> Response:
    return await client.post(
        SKILLS_URL, json={"slug": slug, "files": files}, **request
    )


async def create_skill(
    client: AsyncClient, slug: str, files: list[dict], **request
) -> dict:
    response = await post_skill(client, slug, files, **request)
    assert response.status_code == 201, response.text[:2000]
    return response.json()


async def post_version(
    client: AsyncClient, slug: str, files: list[dict], **request
) -> Response:
    return await client.post(
        f"{SKILLS_URL}/{slug}/versions", json={"files": files}, **request
    )


async def add_version(
    client: AsyncClient, slug: str, files: list[dict], **request
) -> dict:
    response = await post_version(client, slug, files, **request)
    assert response.status_code == 201, response.text[:2000]
    return response.json()


async def publish(client: AsyncClient, slug: str, version: int, **request) -> dict:
    response = await client.post(
        f"{SKILLS_URL}/{slug}/versions/{version}/publish", **request
    )
    assert response.status_code == 200, response.text[:2000]
    return response.json()


def version_url(slug: str, version: int = 1) -> str:
    return f"{SKILLS_URL}/{slug}/versions/{version}"


def raw_file_url(slug: str, path: str, version: int = 1) -> str:
    return f"{version_url(slug, version)}/files/{path}"


async def get_version(
    client: AsyncClient,
    slug: str,
    version: int = 1,
    binary: str | None = None,
    **request,
) -> dict:
    params = {"binary": binary} if binary is not None else None
    response = await client.get(version_url(slug, version), params=params, **request)
    assert response.status_code == 200, response.text[:2000]
    return response.json()


def files_by_path(version_detail: dict) -> dict[str, dict]:
    return {entry["path"]: entry for entry in version_detail["files"]}


async def require_binary_uploads(client: AsyncClient, **request) -> None:
    """Refusal tests call this first.

    Before SKX-9 any entry without `content` is already a 422, whatever else
    it carries. Accepting one binary upload proves the refusal that follows is
    about the rule under test and not about the field being unknown.
    """
    response = await post_skill(
        client,
        "binary-upload-control",
        [manifest_file(), bytes_file("assets/control.bin", b"\x00control\xff")],
        **request,
    )
    assert response.status_code == 201, (
        f"binary upload is not accepted yet: {response.status_code} "
        f"{response.text[:500]}"
    )


async def stored_files(db: AsyncSession, slug: str, version: int = 1) -> list[dict]:
    files = await db.scalar(
        select(SkillVersion.files)
        .join(Skill, Skill.id == SkillVersion.skill_id)
        .where(Skill.slug == slug, SkillVersion.version == version)
    )
    assert files is not None, f"no stored version {version} of {slug}"
    return files


async def blob_digests(db: AsyncSession) -> list[str]:
    """One digest per `skill_blobs` row, across every workspace. Read as raw
    SQL so a missing table is a test failure, not an import error."""
    try:
        rows = await db.execute(text("SELECT sha256 FROM skill_blobs ORDER BY sha256"))
    except OperationalError as missing_table:
        pytest.fail(f"table skill_blobs cannot be read: {missing_table.orig}")
    return [row[0] for row in rows]


async def blob_payload(db: AsyncSession, data: bytes) -> bytes | None:
    row = (
        await db.execute(
            text("SELECT payload, size FROM skill_blobs WHERE sha256 = :digest"),
            {"digest": sha256_hex(data)},
        )
    ).first()
    if row is None:
        return None
    assert row[1] == len(data)
    return bytes(row[0])


@contextmanager
def blob_payload_reads(engine: AsyncEngine):
    """Every SELECT that fetches `skill_blobs.payload` while the block runs.
    A query that only checks a digest exists does not count."""
    reads: list[str] = []

    def record(_conn, _cursor, statement, _parameters, _context, _executemany):
        normalized = statement.lower()
        if (
            normalized.lstrip().startswith("select")
            and "skill_blobs" in normalized
            and "payload" in normalized
        ):
            reads.append(statement)

    event.listen(engine.sync_engine, "before_cursor_execute", record)
    try:
        yield reads
    finally:
        event.remove(engine.sync_engine, "before_cursor_execute", record)


def assert_carries_no_bytes(response: Response, *payloads: bytes) -> None:
    assert "content_base64" not in response.text
    for payload in payloads:
        assert b64(payload) not in response.text
