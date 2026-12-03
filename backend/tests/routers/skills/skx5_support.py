# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Shared helpers for the SKX-5 tests (ecosystem-shaped skill bundles)."""

import hashlib
import json
from pathlib import Path

from httpx import AsyncClient, Response

SKILLS_URL = "/api/workspaces/default/skills"
PROPOSALS_URL = f"{SKILLS_URL}/proposals"

ECOSYSTEM_FIXTURES = (
    Path(__file__).resolve().parents[2] / "fixtures" / "skills_ecosystem"
)

KIB = 1024
MAX_FILES = 128
MAX_FILE_BYTES = 512 * KIB
MAX_BUNDLE_BYTES = 8 * KIB * KIB

EM_DASH = "—"
BOM = "﻿"


def fixture_text(skill_dir: str, relative_path: str) -> str:
    # Decoded from bytes, never read in text mode: universal newlines would
    # turn the CRLF fixture into LF.
    return (ECOSYSTEM_FIXTURES / skill_dir / relative_path).read_bytes().decode("utf-8")


def fixture_bundle(skill_dir: str, relative_paths: list[str]) -> list[dict]:
    return [
        {"path": path, "content": fixture_text(skill_dir, path)}
        for path in relative_paths
    ]


def manifest(frontmatter: str, body: str = "## Steps\n\n1. Read the diff twice.\n") -> str:
    return f"---\n{frontmatter.rstrip(chr(10))}\n---\n\n{body}"


def manifest_bundle(frontmatter: str, **manifest_kwargs) -> list[dict]:
    return [{"path": "SKILL.md", "content": manifest(frontmatter, **manifest_kwargs)}]


def stored_entry(file: dict) -> dict:
    """A file as it is stored: `executable` is kept only when true."""
    entry = {"path": file["path"], "content": file["content"]}
    if file.get("executable") is True:
        entry["executable"] = True
    return entry


def canonical_hash(files: list[dict]) -> str:
    """The pinned content-hash algorithm, over the entries as stored."""
    canonical = json.dumps(
        sorted((stored_entry(f) for f in files), key=lambda f: f["path"]),
        sort_keys=True,
        separators=(",", ":"),
    )
    return hashlib.sha256(canonical.encode()).hexdigest()


def executable_bits(read_files: list[dict]) -> dict:
    return {f["path"]: f.get("executable") for f in read_files}


def utf8_sha256(content: str) -> str:
    return hashlib.sha256(content.encode("utf-8")).hexdigest()


def utf8_size(content: str) -> int:
    return len(content.encode("utf-8"))


async def post_skill(client: AsyncClient, slug: str, files: list[dict]) -> Response:
    return await client.post(SKILLS_URL, json={"slug": slug, "files": files})


async def create_skill(client: AsyncClient, slug: str, files: list[dict]) -> dict:
    response = await post_skill(client, slug, files)
    assert response.status_code == 201, response.text[:2000]
    return response.json()


async def get_version(client: AsyncClient, slug: str, version: int = 1) -> dict:
    response = await client.get(f"{SKILLS_URL}/{slug}/versions/{version}")
    assert response.status_code == 200, response.text[:2000]
    return response.json()


async def list_item(client: AsyncClient, slug: str) -> dict:
    response = await client.get(SKILLS_URL)
    assert response.status_code == 200, response.text[:2000]
    return next(item for item in response.json()["skills"] if item["slug"] == slug)


def error_detail(response: Response) -> str:
    return json.dumps(response.json()["detail"], ensure_ascii=False).lower()


def warnings_of(payload: dict) -> list[str]:
    assert "warnings" in payload, f"response carries no `warnings` list: {sorted(payload)}"
    warnings = payload["warnings"]
    assert isinstance(warnings, list), warnings
    assert all(isinstance(w, str) for w in warnings), warnings
    return warnings


def warnings_naming(warnings: list[str], *needles: str) -> list[str]:
    """Warnings whose text contains every needle (case-insensitive)."""
    return [
        w for w in warnings if all(needle.lower() in w.lower() for needle in needles)
    ]


def assert_warning_names(warnings: list[str], *needles: str) -> None:
    assert warnings_naming(warnings, *needles), (
        f"no warning names {needles}: {warnings}"
    )
