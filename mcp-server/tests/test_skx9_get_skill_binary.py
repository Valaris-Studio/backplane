# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-9: `get_skill` reads skill versions that carry binary files.

The backend refuses a version read without a `binary` query once the version
holds a binary file (409 `binary_files_need_newer_client`), so every version
fetch names a mode. A listing asks for the manifest (digest and size, no
bytes); `file_path` on a binary file asks for base64 and returns it whole.
"""
from __future__ import annotations

import base64
import hashlib
import json
from dataclasses import dataclass, field

import httpx
import pytest

from .skx4_support import (
    SKILL,
    SKILL_ROOT,
    WORKSPACE,
    FakeBackend,
    Recorded,
    call,
    error_body,
    hint_of,
    skill_tool,
    skx_ctx,  # noqa: F401  fixture
)

pytestmark = pytest.mark.anyio

VERSIONS_PATH = f"{SKILL_ROOT}/versions"
DIFF_PATH = f"{SKILL_ROOT}/diff"
MAX_SKILL_FILE_CHARS = 6000
BINARY_MODES = {"manifest", "base64"}
NEEDS_NEWER_CLIENT = "binary_files_need_newer_client"
NEEDS_NEWER_CLIENT_DETAIL = (
    "This skill version has binary files. Update backplane-mcp to 0.10.0 or newer."
)

# NUL plus bytes that are not UTF-8: what the backend classifies as binary.
# Long enough that its base64 is far past the 6000-char text cut.
FONT_BYTES = b"\x00\x01\xff\xfe" * 2400
FONT_BASE64 = base64.b64encode(FONT_BYTES).decode("ascii")
FONT_SHA256 = hashlib.sha256(FONT_BYTES).hexdigest()
FONT_PATH = "canvas-fonts/Inter-Regular.ttf"

SHORT_TEXT = "---\nname: pdf-tools\n---\n# PDF Tools"
LONG_TEXT = "x" * (MAX_SKILL_FILE_CHARS + 1000)


def _text_file(path: str, content: str, executable: bool = False) -> dict:
    return {
        "path": path,
        "content": content,
        "sha256": hashlib.sha256(content.encode()).hexdigest(),
        "size": len(content.encode()),
        "executable": executable,
        "binary": False,
        "content_base64": None,
    }


FONT_FILE = {
    "path": FONT_PATH,
    "content": None,
    "sha256": FONT_SHA256,
    "size": len(FONT_BYTES),
    "executable": False,
    "binary": True,
    "content_base64": FONT_BASE64,
}
SKILL_MD = _text_file("SKILL.md", SHORT_TEXT)
LONG_REFERENCE = _text_file("references/long.md", LONG_TEXT)
MERGE_SCRIPT = _text_file("scripts/merge.sh", "#!/bin/sh\npdftk", executable=True)

SKILL_DETAIL = {
    "id": "sk-1",
    "slug": SKILL,
    "name": "PDF Tools",
    "description": "Extract and merge PDFs",
    "latest_published_version": 3,
    "origin": None,
    "versions": [],
    "toolsets": [],
    "lint_warnings": [],
}


@dataclass
class BinaryAwareBackend(FakeBackend):
    """Answers version detail the way the SKX-9 backend does: the `binary`
    query picks the view, and a binary-bearing version read without it is 409.
    Canned routes from `on` win, so a test can still force any answer."""

    stored_versions: dict[int, list[dict]] = field(default_factory=dict)

    def store(self, version: int, files: list[dict]) -> "BinaryAwareBackend":
        self.stored_versions[version] = files
        return self

    def handle(self, request: httpx.Request) -> httpx.Response:
        version = self._stored_version_of(request)
        if version is None or (request.method, request.url.path) in self.routes:
            return super().handle(request)
        self.requests.append(
            Recorded(request.method, request.url.path, dict(request.url.params), None)
        )
        files = self.stored_versions[version]
        mode = request.url.params.get("binary")
        if mode is None and any(file["binary"] for file in files):
            return httpx.Response(
                409, json=error_body(NEEDS_NEWER_CLIENT_DETAIL, NEEDS_NEWER_CLIENT)
            )
        if mode not in (None, *BINARY_MODES):
            return httpx.Response(422, json=error_body(f"unknown binary mode {mode!r}"))
        if mode != "base64":
            files = [{**file, "content_base64": None} for file in files]
        return httpx.Response(
            200,
            json={
                "skill_slug": SKILL,
                "version": version,
                "status": "published",
                "content_hash": "abc",
                "files": files,
                "toolsets": ["cards"],
            },
        )

    def _stored_version_of(self, request: httpx.Request) -> int | None:
        prefix = f"{VERSIONS_PATH}/"
        tail = request.url.path.removeprefix(prefix)
        if request.method != "GET" or tail == request.url.path or not tail.isdigit():
            return None
        return int(tail) if int(tail) in self.stored_versions else None

    def version_reads(self) -> list[Recorded]:
        return [
            r
            for r in self.requests
            if r.method == "GET" and r.path.startswith(f"{VERSIONS_PATH}/")
        ]


@pytest.fixture
def backend() -> BinaryAwareBackend:
    stored = BinaryAwareBackend()
    stored.on("GET", SKILL_ROOT, 200, SKILL_DETAIL)
    stored.store(3, [SKILL_MD, MERGE_SCRIPT, FONT_FILE])
    stored.store(4, [SKILL_MD, LONG_REFERENCE, FONT_FILE])
    stored.store(5, [SKILL_MD, LONG_REFERENCE, MERGE_SCRIPT])
    return stored


async def _get(ctx, **kwargs) -> dict:
    return await call("get_skill", ctx, workspace_slug=WORKSPACE, slug=SKILL, **kwargs)


async def _get_raw(ctx, **kwargs) -> str:
    return await skill_tool("get_skill")(ctx=ctx, workspace_slug=WORKSPACE, slug=SKILL, **kwargs)


def _by_path(result: dict) -> dict[str, dict]:
    assert "files" in result, f"no files in the result: {result}"
    return {file["path"]: file for file in result["files"]}


# ---------- every version fetch names a binary mode ----------


async def test_get_skill_listing_of_an_explicit_version_requests_the_manifest(backend, skx_ctx):
    await _get(skx_ctx, version=3)
    reads = backend.version_reads()
    assert len(reads) == 1
    assert reads[0].query.get("binary") == "manifest", reads[0].query


async def test_get_skill_listing_of_the_latest_published_version_requests_the_manifest(
    backend, skx_ctx
):
    await _get(skx_ctx)
    reads = backend.version_reads()
    assert [read.path for read in reads] == [f"{VERSIONS_PATH}/3"]
    assert reads[0].query.get("binary") == "manifest", reads[0].query


async def test_get_skill_listing_of_a_text_only_version_still_requests_the_manifest(
    backend, skx_ctx
):
    # The tool cannot know a version is text only before reading it.
    await _get(skx_ctx, version=5)
    reads = backend.version_reads()
    assert len(reads) == 1
    assert reads[0].query.get("binary") == "manifest", reads[0].query


@pytest.mark.parametrize(
    "arguments",
    [
        {"version": 3},
        {},
        {"version": 5},
        {"version": 3, "file_path": "SKILL.md"},
        {"file_path": "SKILL.md"},
        {"version": 3, "file_path": FONT_PATH},
        {"file_path": FONT_PATH},
        {"version": 3, "file_path": "no/such/file.md"},
        {"version": 5, "file_path": "references/long.md"},
    ],
    ids=[
        "explicit_version",
        "latest_published",
        "text_only_version",
        "text_file_path",
        "text_file_path_latest",
        "binary_file_path",
        "binary_file_path_latest",
        "unknown_file_path",
        "text_file_path_text_only_version",
    ],
)
async def test_get_skill_never_reads_a_version_without_a_binary_mode(
    backend, skx_ctx, arguments
):
    result = await _get(skx_ctx, **arguments)
    reads = backend.version_reads()
    assert reads, "get_skill did not read the version at all"
    for read in reads:
        assert read.query.get("binary") in BINARY_MODES, (read.path, read.query)
    assert result.get("error_code") != NEEDS_NEWER_CLIENT, result
    assert "error" not in result, result


async def test_get_skill_history_and_diff_modes_read_no_version_detail(backend, skx_ctx):
    # Pin: these two modes use routes that never answer the binary 409.
    backend.on("GET", VERSIONS_PATH, 200, {"items": [], "next_before_version": None})
    backend.on("GET", DIFF_PATH, 200, {"from_version": 2, "to_version": 3, "files": []})
    await _get(skx_ctx, history=True)
    await _get(skx_ctx, diff_from=2, version=3)
    assert backend.version_reads() == []


# ---------- listing: a binary file is a manifest row ----------


async def test_get_skill_listing_shows_a_binary_file_as_digest_and_size(backend, skx_ctx):
    font = _by_path(await _get(skx_ctx, version=3))[FONT_PATH]
    assert font["sha256"] == FONT_SHA256
    assert font["size"] == len(FONT_BYTES)
    assert font["binary"] is True
    assert font["executable"] is False


async def test_get_skill_listing_carries_no_content_for_a_binary_file(backend, skx_ctx):
    raw = await _get_raw(skx_ctx, version=3)
    font = _by_path(json.loads(raw))[FONT_PATH]
    assert not font.get("content"), "a binary row must not carry a text placeholder"
    assert not font.get("content_base64")
    assert FONT_BASE64[:64] not in raw


async def test_get_skill_listing_never_marks_a_binary_file_truncated(backend, skx_ctx):
    result = await _get(skx_ctx, version=3)
    font = _by_path(result)[FONT_PATH]
    assert not font.get("truncated")
    assert "truncated" not in json.dumps(font)
    assert "_files_truncated" not in result


async def test_get_skill_listing_counts_only_text_files_as_truncated(backend, skx_ctx):
    result = await _get(skx_ctx, version=4)
    files = _by_path(result)
    assert result["_files_truncated"] == 1
    assert files["references/long.md"].get("truncated") is True
    assert not files[FONT_PATH].get("truncated")
    assert "file_path" in hint_of(result)


async def test_get_skill_listing_keeps_text_files_verbatim_beside_a_binary_file(backend, skx_ctx):
    files = _by_path(await _get(skx_ctx, version=3))
    assert files["SKILL.md"]["content"] == SHORT_TEXT
    assert files["scripts/merge.sh"]["content"] == "#!/bin/sh\npdftk"
    assert files["scripts/merge.sh"]["executable"] is True
    assert files["SKILL.md"]["sha256"] == SKILL_MD["sha256"]
    assert not files["SKILL.md"].get("binary")


async def test_get_skill_listing_still_cuts_long_text_at_the_same_length(backend, skx_ctx):
    long_file = _by_path(await _get(skx_ctx, version=4))["references/long.md"]
    assert long_file["content"].startswith("x" * MAX_SKILL_FILE_CHARS)
    assert long_file["content"].endswith("[truncated]")
    assert len(long_file["content"]) < len(LONG_TEXT)
    assert long_file["size"] == len(LONG_TEXT)


async def test_get_skill_listing_keeps_the_file_order_of_the_version(backend, skx_ctx):
    result = await _get(skx_ctx, version=3)
    assert [file["path"] for file in result.get("files", [])] == [
        "SKILL.md",
        "scripts/merge.sh",
        FONT_PATH,
    ]


# ---------- file_path on a binary file ----------


async def test_get_skill_file_path_on_a_binary_file_requests_base64(backend, skx_ctx):
    await _get(skx_ctx, version=3, file_path=FONT_PATH)
    modes = [read.query.get("binary") for read in backend.version_reads()]
    assert "base64" in modes, modes


async def test_get_skill_file_path_returns_the_binary_file_whole(backend, skx_ctx):
    result = await _get(skx_ctx, version=3, file_path=FONT_PATH)
    assert [file["path"] for file in result.get("files", [])] == [FONT_PATH]
    font = result["files"][0]
    assert len(FONT_BASE64) > 2 * MAX_SKILL_FILE_CHARS
    assert font["content_base64"] == FONT_BASE64
    assert base64.b64decode(font["content_base64"], validate=True) == FONT_BYTES
    assert not font.get("truncated")
    assert "_files_truncated" not in result


async def test_get_skill_file_path_returns_the_binary_file_digest_and_size(backend, skx_ctx):
    result = await _get(skx_ctx, version=3, file_path=FONT_PATH)
    font = _by_path(result)[FONT_PATH]
    assert font["sha256"] == FONT_SHA256
    assert font["size"] == len(FONT_BYTES)
    assert font["binary"] is True


async def test_get_skill_file_path_on_a_binary_file_says_to_decode_it_to_disk(backend, skx_ctx):
    result = await _get(skx_ctx, version=3, file_path=FONT_PATH)
    assert "files" in result, result
    hint = hint_of(result).lower()
    assert "base64" in hint, hint
    assert "decod" in hint or "base64 -d" in hint, hint
    assert len(hint) < 300, "one line of guidance, the rest belongs to the docs"


async def test_get_skill_file_path_on_the_latest_version_returns_the_binary_file(
    backend, skx_ctx
):
    result = await _get(skx_ctx, file_path=FONT_PATH)
    assert _by_path(result)[FONT_PATH].get("content_base64") == FONT_BASE64


# ---------- file_path on a text file is unchanged ----------


async def test_get_skill_file_path_on_a_text_file_beside_a_binary_returns_it_whole(
    backend, skx_ctx
):
    raw = await _get_raw(skx_ctx, version=4, file_path="references/long.md")
    result = json.loads(raw)
    assert [file["path"] for file in result.get("files", [])] == ["references/long.md"]
    whole = result["files"][0]
    assert whole["content"] == LONG_TEXT
    assert not whole.get("truncated")
    assert not whole.get("content_base64")
    assert FONT_BASE64[:64] not in raw, "another file's bytes leaked into a one-file read"


async def test_get_skill_file_path_on_a_text_file_keeps_the_verbatim_hint(backend, skx_ctx):
    result = await _get(skx_ctx, version=3, file_path="SKILL.md")
    assert "files" in result, result
    hint = hint_of(result).lower()
    assert "verbatim" in hint
    assert "base64" not in hint


async def test_get_skill_unknown_file_path_lists_the_binary_file_among_the_available(
    backend, skx_ctx
):
    result = await _get(skx_ctx, version=3, file_path="no/such/file.md")
    assert result.get("files") == [], result
    hint = hint_of(result)
    assert FONT_PATH in hint
    assert "SKILL.md" in hint


# ---------- the backend's refusal ----------


@pytest.mark.parametrize("arguments", [{}, {"file_path": FONT_PATH}], ids=["listing", "one_file"])
async def test_get_skill_surfaces_the_newer_client_refusal(backend, skx_ctx, arguments):
    # Pin: a backend that still refuses is reported with the existing error shape.
    backend.on(
        "GET",
        f"{VERSIONS_PATH}/3",
        409,
        error_body(NEEDS_NEWER_CLIENT_DETAIL, NEEDS_NEWER_CLIENT),
    )
    result = await _get(skx_ctx, version=3, **arguments)
    assert result["error"] is True
    assert result["status"] == 409
    assert result["error_code"] == NEEDS_NEWER_CLIENT
    assert result["message"] == NEEDS_NEWER_CLIENT_DETAIL
    assert "files" not in result


# ---------- diff ----------

BINARY_DIFF = {
    "from_version": 2,
    "to_version": 3,
    "files": [
        {
            "path": FONT_PATH,
            "change": "changed",
            "binary": True,
            "before": None,
            "after": None,
            "before_sha256": "c" * 64,
            "after_sha256": FONT_SHA256,
            "before_size": 187_000,
            "after_size": len(FONT_BYTES),
            "before_executable": False,
            "after_executable": False,
        },
        {
            "path": "assets/logo.png",
            "change": "added",
            "binary": True,
            "before": None,
            "after": None,
            "before_sha256": None,
            "after_sha256": "d" * 64,
            "before_size": None,
            "after_size": 82_000,
            "before_executable": None,
            "after_executable": False,
        },
        {
            "path": "SKILL.md",
            "change": "changed",
            "binary": False,
            "before": "# PDF Tools\nUse pdftk.",
            "after": "# PDF Tools\nUse qpdf.",
            "before_executable": False,
            "after_executable": False,
        },
    ],
}


async def test_get_skill_diff_passes_a_binary_change_through(backend, skx_ctx):
    # Pin: the diff mode forwards whatever entries the backend sends.
    backend.on("GET", DIFF_PATH, 200, BINARY_DIFF)
    result = await _get(skx_ctx, diff_from=2, version=3)
    assert "error" not in result, result
    assert result["files"] == BINARY_DIFF["files"]


async def test_get_skill_diff_adds_no_truncation_markers_to_a_binary_change(backend, skx_ctx):
    # Pin.
    backend.on("GET", DIFF_PATH, 200, BINARY_DIFF)
    raw = await _get_raw(skx_ctx, diff_from=2, version=3)
    assert "truncated" not in raw
    assert "_files_truncated" not in json.loads(raw)
