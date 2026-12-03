# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-9: `save_skill` and `propose_skill` carry binary file entries.

A file entry is text (`content`), bytes (`content_base64`) or a reference to
a blob the workspace already holds (`sha256` + `binary: true`). The tools
forward entries untouched; the backend alone validates them, so a malformed
entry comes back as its 422 and is never rewritten on the way out.
"""
from __future__ import annotations

import base64
import hashlib

import pytest

from .skx4_support import (
    API_ROOT,
    SAVE_PATH,
    SKILL,
    WORKSPACE,
    backend,  # noqa: F401  fixture
    call,
    error_body,
    schema_properties,
    skx_ctx,  # noqa: F401  fixture
)

pytestmark = pytest.mark.anyio

PROPOSALS_PATH = f"{API_ROOT}/skills/proposals"

FONT_BYTES = b"\x00\x01\xff\xfe" * 64
FONT_BASE64 = base64.b64encode(FONT_BYTES).decode("ascii")
FONT_SHA256 = hashlib.sha256(FONT_BYTES).hexdigest()

SKILL_MD = {"path": "SKILL.md", "content": "---\nname: pdf-tools\n---\n# PDF Tools"}
FONT_UPLOAD = {"path": "canvas-fonts/Inter-Regular.ttf", "content_base64": FONT_BASE64}
EXECUTABLE_UPLOAD = {"path": "bin/pdfcat", "content_base64": FONT_BASE64, "executable": True}
FONT_REFERENCE = {"path": "canvas-fonts/Inter-Bold.ttf", "sha256": FONT_SHA256, "binary": True}
# A reference as an agent would resend it straight from a get_skill listing.
LISTED_REFERENCE = {
    "path": "assets/logo.png",
    "sha256": "d" * 64,
    "binary": True,
    "size": 82_000,
    "executable": False,
}
BOTH_ENCODINGS = {"path": "notes.txt", "content": "hello", "content_base64": "aGVsbG8="}

SAVED = {
    "status": "published",
    "skill_slug": SKILL,
    "version": 4,
    "approval_id": None,
    "warnings": [],
}
PROPOSED = {
    "approval_id": "7d1c3c52-0a3e-4b7e-9a51-64a0f3c1d2aa",
    "skill_slug": SKILL,
    "version": 4,
    "status": "pending",
    "warnings": [],
}

WRITE_TOOLS = [("save_skill", SAVE_PATH, SAVED), ("propose_skill", PROPOSALS_PATH, PROPOSED)]
WRITE_TOOL_IDS = [name for name, _, _ in WRITE_TOOLS]


async def _write(tool: str, ctx, files: list[dict]) -> dict:
    return await call(tool, ctx, workspace_slug=WORKSPACE, slug=SKILL, files=files, base_version=3)


def _sent_files(backend, tool: str) -> list[dict]:  # noqa: F811
    # propose_skill may keep its own route or go through the save route.
    posts = [r for r in backend.requests if r.method == "POST"]
    assert len(posts) == 1, f"{tool} is one request, backend saw {[r.path for r in posts]}"
    return posts[0].body["files"]


def _route_both(backend, status: int, payload: object) -> None:  # noqa: F811
    backend.on("POST", SAVE_PATH, status, payload)
    backend.on("POST", PROPOSALS_PATH, status, payload)


# ---------- pass through (pins: the tools forward entries untouched) ----------


@pytest.mark.parametrize(("tool", "path", "answer"), WRITE_TOOLS, ids=WRITE_TOOL_IDS)
async def test_write_tool_passes_a_base64_entry_through_unchanged(
    backend, skx_ctx, tool, path, answer
):
    _route_both(backend, 201, answer)
    result = await _write(tool, skx_ctx, [SKILL_MD, FONT_UPLOAD])
    assert "error" not in result, result
    assert _sent_files(backend, tool) == [SKILL_MD, FONT_UPLOAD]


@pytest.mark.parametrize(("tool", "path", "answer"), WRITE_TOOLS, ids=WRITE_TOOL_IDS)
async def test_write_tool_keeps_the_executable_flag_on_a_base64_entry(
    backend, skx_ctx, tool, path, answer
):
    _route_both(backend, 201, answer)
    await _write(tool, skx_ctx, [SKILL_MD, EXECUTABLE_UPLOAD])
    sent = {file["path"]: file for file in _sent_files(backend, tool)}
    assert sent["bin/pdfcat"] == EXECUTABLE_UPLOAD
    assert "content" not in sent["bin/pdfcat"], "the tool must not add a text placeholder"


@pytest.mark.parametrize(("tool", "path", "answer"), WRITE_TOOLS, ids=WRITE_TOOL_IDS)
async def test_write_tool_passes_a_blob_reference_through_unchanged(
    backend, skx_ctx, tool, path, answer
):
    _route_both(backend, 201, answer)
    result = await _write(tool, skx_ctx, [SKILL_MD, FONT_REFERENCE])
    assert "error" not in result, result
    sent = {file["path"]: file for file in _sent_files(backend, tool)}
    assert sent[FONT_REFERENCE["path"]] == FONT_REFERENCE
    assert set(sent[FONT_REFERENCE["path"]]) == {"path", "sha256", "binary"}


@pytest.mark.parametrize(("tool", "path", "answer"), WRITE_TOOLS, ids=WRITE_TOOL_IDS)
async def test_write_tool_passes_a_reference_copied_from_a_listing_through_unchanged(
    backend, skx_ctx, tool, path, answer
):
    # The backend ignores read-only keys such as size; the tool does not strip them.
    _route_both(backend, 201, answer)
    await _write(tool, skx_ctx, [SKILL_MD, LISTED_REFERENCE])
    assert _sent_files(backend, tool) == [SKILL_MD, LISTED_REFERENCE]


@pytest.mark.parametrize(("tool", "path", "answer"), WRITE_TOOLS, ids=WRITE_TOOL_IDS)
async def test_write_tool_keeps_the_order_of_a_mixed_bundle(backend, skx_ctx, tool, path, answer):
    _route_both(backend, 201, answer)
    bundle = [FONT_REFERENCE, SKILL_MD, FONT_UPLOAD, EXECUTABLE_UPLOAD]
    await _write(tool, skx_ctx, bundle)
    assert _sent_files(backend, tool) == bundle


@pytest.mark.parametrize(("tool", "path", "answer"), WRITE_TOOLS, ids=WRITE_TOOL_IDS)
async def test_write_tool_sends_an_entry_with_both_encodings_for_the_backend_to_refuse(
    backend, skx_ctx, tool, path, answer
):
    # The tools validate no entry locally: the one rule lives in the backend.
    detail = "notes.txt: give exactly one of content, content_base64 or sha256"
    _route_both(backend, 422, error_body(detail, "unprocessable_entity"))
    result = await _write(tool, skx_ctx, [SKILL_MD, BOTH_ENCODINGS])
    assert _sent_files(backend, tool) == [SKILL_MD, BOTH_ENCODINGS]
    assert result["error"] is True
    assert result["status"] == 422
    assert result["message"] == detail


@pytest.mark.parametrize(("tool", "path", "answer"), WRITE_TOOLS, ids=WRITE_TOOL_IDS)
async def test_write_tool_surfaces_the_refusal_of_an_unknown_blob_reference(
    backend, skx_ctx, tool, path, answer
):
    detail = f"{FONT_REFERENCE['path']}: no stored file with this sha256 in the workspace"
    _route_both(backend, 422, error_body(detail, "unprocessable_entity"))
    result = await _write(tool, skx_ctx, [SKILL_MD, FONT_REFERENCE])
    assert result["error"] is True
    assert result["status"] == 422
    assert result["message"] == detail


@pytest.mark.parametrize(("tool", "path", "answer"), WRITE_TOOLS, ids=WRITE_TOOL_IDS)
async def test_write_tool_decodes_no_bytes_to_the_working_directory(
    backend, skx_ctx, tmp_path, monkeypatch, tool, path, answer
):
    monkeypatch.chdir(tmp_path)
    _route_both(backend, 201, answer)
    await _write(tool, skx_ctx, [SKILL_MD, FONT_UPLOAD, FONT_REFERENCE])
    assert list(tmp_path.iterdir()) == []


# ---------- what the wire tells an agent ----------


def test_save_skill_files_description_names_content_base64():
    description = schema_properties("save_skill")["files"].get("description", "")
    assert "content_base64" in description, description


def test_save_skill_files_description_still_names_the_text_fields():
    # Pin: the bytes form is added beside the text form, not instead of it.
    description = schema_properties("save_skill")["files"].get("description", "")
    for token in ('"path"', '"content"', "executable"):
        assert token in description, description
