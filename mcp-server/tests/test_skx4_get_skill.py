# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: `get_skill` gains version history and a per-file diff.

History and diff are modes of the one read tool (no new tools on the wire).
File listings keep the manifest the backend sends (`sha256`, `size`,
`executable`) and keep truncating long content unless `file_path` is given,
now marking each truncated file.
"""
from __future__ import annotations

import pytest

from .skx4_support import (
    SKILL,
    SKILL_ROOT,
    WORKSPACE,
    backend,  # noqa: F401  fixture
    call,
    error_body,
    hint_of,
    schema_properties,
    schema_required,
    skx_ctx,  # noqa: F401  fixture
    wire_tool,
)

pytestmark = pytest.mark.anyio

VERSIONS_PATH = f"{SKILL_ROOT}/versions"
DIFF_PATH = f"{SKILL_ROOT}/diff"
MAX_SKILL_FILE_CHARS = 6000
HISTORY_PAGE_SIZE = 20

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

LONG_CONTENT = "x" * (MAX_SKILL_FILE_CHARS + 1000)

MANIFEST_FILES = [
    {
        "path": "SKILL.md",
        "content": LONG_CONTENT,
        "sha256": "a" * 64,
        "size": len(LONG_CONTENT),
        "executable": False,
    },
    {
        "path": "scripts/merge.sh",
        "content": "#!/bin/sh\npdftk",
        "sha256": "b" * 64,
        "size": 15,
        "executable": True,
    },
]

VERSION_DETAIL = {
    "skill_slug": SKILL,
    "version": 3,
    "status": "published",
    "content_hash": "abc",
    "files": MANIFEST_FILES,
    "toolsets": ["cards"],
}


async def _get(ctx, **kwargs) -> dict:
    return await call("get_skill", ctx, workspace_slug=WORKSPACE, slug=SKILL, **kwargs)


def _by_path(result: dict) -> dict[str, dict]:
    return {file["path"]: file for file in result["files"]}


# ---------- file listings: manifest and truncation ----------


async def test_get_skill_listing_keeps_the_manifest_fields_on_every_file(backend, skx_ctx):
    # Pin: the backend already sends the manifest (SKX-5); the tool must not drop it.
    backend.on("GET", f"{VERSIONS_PATH}/3", 200, VERSION_DETAIL)
    files = _by_path(await _get(skx_ctx, version=3))
    for source in MANIFEST_FILES:
        listed = files[source["path"]]
        assert listed["sha256"] == source["sha256"]
        assert listed["size"] == source["size"]
        assert listed["executable"] is source["executable"]


async def test_get_skill_truncated_file_keeps_its_real_size_and_digest(backend, skx_ctx):
    # Pin: the manifest describes the stored file, not the shortened excerpt.
    backend.on("GET", f"{VERSIONS_PATH}/3", 200, VERSION_DETAIL)
    listed = _by_path(await _get(skx_ctx, version=3))["SKILL.md"]
    assert len(listed["content"]) < len(LONG_CONTENT)
    assert listed["size"] == len(LONG_CONTENT)
    assert listed["sha256"] == "a" * 64


async def test_get_skill_marks_each_truncated_file(backend, skx_ctx):
    backend.on("GET", f"{VERSIONS_PATH}/3", 200, VERSION_DETAIL)
    result = await _get(skx_ctx, version=3)
    files = _by_path(result)
    assert files["SKILL.md"].get("truncated") is True, files["SKILL.md"].keys()
    assert not files["scripts/merge.sh"].get("truncated")
    # Existing behaviour stays: the cut, its marker, the count and the way out.
    assert files["SKILL.md"]["content"].startswith("x" * MAX_SKILL_FILE_CHARS)
    assert files["SKILL.md"]["content"].endswith("[truncated]")
    assert result["_files_truncated"] == 1
    assert "file_path" in hint_of(result)


async def test_get_skill_file_path_returns_the_whole_file_with_its_manifest(backend, skx_ctx):
    backend.on("GET", f"{VERSIONS_PATH}/3", 200, VERSION_DETAIL)
    result = await _get(skx_ctx, version=3, file_path="SKILL.md")
    assert [file["path"] for file in result["files"]] == ["SKILL.md"]
    whole = result["files"][0]
    assert whole["content"] == LONG_CONTENT
    assert whole["sha256"] == "a" * 64
    assert whole["size"] == len(LONG_CONTENT)
    assert whole["executable"] is False
    assert not whole.get("truncated")
    assert "_files_truncated" not in result


async def test_get_skill_plain_read_still_resolves_the_latest_published_version(backend, skx_ctx):
    # Pin: the default call is untouched by the new modes.
    backend.on("GET", SKILL_ROOT, 200, SKILL_DETAIL)
    backend.on("GET", f"{VERSIONS_PATH}/3", 200, VERSION_DETAIL)
    result = await _get(skx_ctx)
    assert [(r.method, r.path) for r in backend.requests] == [
        ("GET", SKILL_ROOT),
        ("GET", f"{VERSIONS_PATH}/3"),
    ]
    assert result["version"] == 3
    assert result["toolsets"] == ["cards"]
    assert len(result["files"]) == 2
    assert "versions" not in result


# ---------- history ----------


def _version_row(version: int, **overrides) -> dict:
    row = {
        "id": f"00000000-0000-0000-0000-{version:012d}",
        "version": version,
        "status": "published",
        "content_hash": f"hash-{version}",
        "created_at": f"2026-11-{version:02d}T10:00:00Z",
        "base_version": version - 1 or None,
        "reason": f"Change {version}",
        "provenance": {
            "user_id": "u-1",
            "user_name": "Ana Soto",
            "agent_id": None,
            "agent_name": None,
            "credential_id": "c-1",
            "authentication_method": "session",
            "restored_from_version": None,
        },
        "lint_warnings": None,
    }
    row.update(overrides)
    return row


RUNNER_PROVENANCE = {
    "user_id": None,
    "user_name": None,
    "agent_id": "a-1",
    "agent_name": "loop-runner-1",
    "credential_id": "c-2",
    "authentication_method": "api_key",
    "restored_from_version": None,
}
RESTORE_PROVENANCE = {
    "user_id": "u-1",
    "user_name": "Ana Soto",
    "agent_id": None,
    "agent_name": None,
    "credential_id": "c-3",
    "authentication_method": "api_key",
    "restored_from_version": 2,
}

HISTORY_PAGE = {
    "items": [
        _version_row(6, provenance=RESTORE_PROVENANCE, reason="Version 5 broke the merge step"),
        _version_row(5, status="proposed", provenance=RUNNER_PROVENANCE),
        _version_row(4),
        _version_row(3, provenance=None, reason=None),
    ],
    "next_before_version": 3,
}

HISTORY_ENTRY_FIELDS = {
    "version",
    "status",
    "author",
    "credential_kind",
    "reason",
    "created_at",
    "restored_from_version",
}


async def test_get_skill_history_reads_the_twenty_most_recent_versions(backend, skx_ctx):
    backend.on("GET", VERSIONS_PATH, 200, HISTORY_PAGE)
    await _get(skx_ctx, history=True)
    request = backend.only("GET", VERSIONS_PATH)
    assert request.query.get("limit") == str(HISTORY_PAGE_SIZE)
    assert "before_version" not in request.query


async def test_get_skill_history_pages_backwards_with_before_version(backend, skx_ctx):
    backend.on("GET", VERSIONS_PATH, 200, {"items": [_version_row(2)], "next_before_version": None})
    result = await _get(skx_ctx, history=True, before_version=3)
    request = backend.only("GET", VERSIONS_PATH)
    assert request.query.get("before_version") == "3"
    assert request.query.get("limit") == str(HISTORY_PAGE_SIZE)
    assert result["next_before_version"] is None
    assert [entry["version"] for entry in result["versions"]] == [2]


async def test_get_skill_history_entries_carry_exactly_the_documented_fields(backend, skx_ctx):
    backend.on("GET", VERSIONS_PATH, 200, HISTORY_PAGE)
    result = await _get(skx_ctx, history=True)
    assert [entry["version"] for entry in result["versions"]] == [6, 5, 4, 3]
    for entry in result["versions"]:
        assert set(entry) == HISTORY_ENTRY_FIELDS, sorted(entry)
    assert result["next_before_version"] == 3


async def test_get_skill_history_flattens_provenance_into_author_and_credential_kind(
    backend, skx_ctx
):
    backend.on("GET", VERSIONS_PATH, 200, HISTORY_PAGE)
    entries = {entry["version"]: entry for entry in (await _get(skx_ctx, history=True))["versions"]}

    restored = entries[6]
    assert restored["author"] == "Ana Soto"
    assert restored["credential_kind"] == "api_key"
    assert restored["restored_from_version"] == 2
    assert restored["reason"] == "Version 5 broke the merge step"
    assert restored["status"] == "published"
    assert restored["created_at"].startswith("2026-11-06")

    by_runner = entries[5]
    assert by_runner["author"] == "loop-runner-1"
    assert by_runner["credential_kind"] == "api_key"
    assert by_runner["status"] == "proposed"
    assert by_runner["restored_from_version"] is None

    assert entries[4]["credential_kind"] == "session"


async def test_get_skill_history_tolerates_a_version_with_no_recorded_provenance(backend, skx_ctx):
    backend.on("GET", VERSIONS_PATH, 200, HISTORY_PAGE)
    result = await _get(skx_ctx, history=True)
    assert "error" not in result, result
    oldest = result["versions"][-1]
    assert oldest["version"] == 3
    assert oldest["author"] is None
    assert oldest["credential_kind"] is None
    assert oldest["restored_from_version"] is None
    assert oldest["reason"] is None


async def test_get_skill_history_fetches_no_file_bodies(backend, skx_ctx):
    backend.on("GET", SKILL_ROOT, 200, SKILL_DETAIL)
    backend.on("GET", VERSIONS_PATH, 200, HISTORY_PAGE)
    backend.on("GET", f"{VERSIONS_PATH}/3", 200, VERSION_DETAIL)
    result = await _get(skx_ctx, history=True)
    assert "versions" in result
    assert "files" not in result
    assert not backend.sent("GET", f"{VERSIONS_PATH}/3")


async def test_get_skill_history_error_is_surfaced(backend, skx_ctx):
    backend.on("GET", VERSIONS_PATH, 404, error_body("Skill not found", "not_found"))
    result = await _get(skx_ctx, history=True)
    assert result["error"] is True
    assert result["status"] == 404
    assert result["message"] == "Skill not found"


# ---------- diff ----------

DIFF_2_TO_5 = {
    "from_version": 2,
    "to_version": 5,
    "files": [
        {
            "path": "SKILL.md",
            "change": "modified",
            "before": "# PDF Tools\nUse pdftk.",
            "after": "# PDF Tools\nUse qpdf.",
            "before_executable": False,
            "after_executable": False,
        },
        {
            "path": "scripts/merge.sh",
            "change": "added",
            "before": None,
            "after": "#!/bin/sh\nqpdf",
            "before_executable": None,
            "after_executable": True,
        },
        {
            "path": "notes/old.md",
            "change": "deleted",
            "before": "old",
            "after": None,
            "before_executable": False,
            "after_executable": None,
        },
    ],
}


async def test_get_skill_diff_from_compares_against_the_given_version(backend, skx_ctx):
    backend.on("GET", DIFF_PATH, 200, DIFF_2_TO_5)
    result = await _get(skx_ctx, diff_from=2, version=5)
    request = backend.only("GET", DIFF_PATH)
    assert request.query == {"from_version": "2", "to_version": "5"}
    assert result["from_version"] == 2
    assert result["to_version"] == 5
    assert result["files"] == DIFF_2_TO_5["files"]
    assert "error" not in result


async def test_get_skill_diff_from_defaults_to_the_latest_published_version(backend, skx_ctx):
    backend.on("GET", SKILL_ROOT, 200, SKILL_DETAIL)
    backend.on("GET", DIFF_PATH, 200, {**DIFF_2_TO_5, "from_version": 1, "to_version": 3})
    result = await _get(skx_ctx, diff_from=1)
    assert backend.only("GET", DIFF_PATH).query == {"from_version": "1", "to_version": "3"}
    assert result["to_version"] == 3


async def test_get_skill_diff_from_with_nothing_published_asks_for_an_explicit_version(
    backend, skx_ctx
):
    backend.on("GET", SKILL_ROOT, 200, {**SKILL_DETAIL, "latest_published_version": None})
    backend.on("GET", DIFF_PATH, 200, DIFF_2_TO_5)
    result = await _get(skx_ctx, diff_from=1)
    assert not backend.sent("GET", DIFF_PATH)
    assert "no published version" in hint_of(result)


async def test_get_skill_diff_error_is_surfaced(backend, skx_ctx):
    backend.on("GET", DIFF_PATH, 404, error_body("Skill version not found", "not_found"))
    result = await _get(skx_ctx, diff_from=2, version=99)
    assert result["error"] is True
    assert result["status"] == 404
    assert result["message"] == "Skill version not found"


# ---------- wire schema ----------


async def test_get_skill_wire_schema_gains_history_and_diff_parameters():
    properties = schema_properties("get_skill")
    assert set(properties) == {
        "workspace_slug",
        "slug",
        "version",
        "file_path",
        "history",
        "before_version",
        "diff_from",
    }
    assert properties["history"]["type"] == "boolean"
    assert properties["history"].get("default") is False
    assert schema_required("get_skill") == {"workspace_slug", "slug"}


async def test_get_skill_wire_description_tells_the_model_about_history_and_diff():
    description = ((await wire_tool("get_skill")).description or "").lower()
    assert "history" in description
    assert "diff" in description
    # test_skill_tool_docstrings.py already requires this clause; it must survive the rewrite.
    assert "toolsets" in description
