# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6: `import_skill` brings a skill in from a public GitHub repository.

One backend route does all of it: without `path` it lists the skills found in
the source and imports nothing; with `path` it lands that skill as an
unpublished draft and answers with a receipt. The tool maps the request,
passes the answer through and writes nothing itself.

The full listing had about 800 B of headroom under its 100,000 B ceiling when
this was written, so the description is asserted on short tokens only.
"""
from __future__ import annotations

import pytest

from valaris_mcp.catalog import TOOL_META, live_tool_names, tool_annotations
from valaris_mcp.server import mcp
from valaris_mcp.toolsets import (
    DEFAULT,
    DEFAULT_INCLUSIONS,
    default_hand,
    resolve_hand,
    tools_in_toolset,
)

from .skx4_support import (
    API_ROOT,
    HINT_KEY,
    WORKSPACE,
    backend,  # noqa: F401  fixture
    call,
    error_body,
    flat,
    registered_tool,
    schema_properties,
    schema_required,
    skx_ctx,  # noqa: F401  fixture
    wire_tool,
)
from .test_wire_budget import (
    DEFAULT_HAND_BYTE_CEILING,
    DESCRIPTION_CHAR_CAP,
    FULL_LISTING_BYTE_CEILING,
)

pytestmark = pytest.mark.anyio

TOOL = "import_skill"
IMPORT_PATH = f"{API_ROOT}/skills/import"
SOURCE = "acme/agent-skills"
SKILL_DIR = "skills/pdf-tools"
COMMIT = "4f2a9c1e7b3d5a6f8091a2b3c4d5e6f708192a3b"

CANDIDATES = {
    "commit": COMMIT,
    "candidates": [
        {
            "path": SKILL_DIR,
            "name": "pdf-tools",
            "description": "Merge and split PDF files.",
            "files": 4,
            "bytes": 9120,
            "warning": None,
        },
        {
            "path": "skills/release-notes",
            "name": None,
            "description": None,
            "files": 2,
            "bytes": 1800,
            "warning": None,
        },
    ],
    "candidates_total": 2,
}

RECEIPT = {
    "status": "created",
    "skill": {"slug": "pdf-tools", "name": "pdf-tools"},
    "version": 1,
    "commit": COMMIT,
    "tree_sha": "9d0c1b2a3f4e5d6c7b8a9f0e1d2c3b4a5f6e7d8c",
    "files": 3,
    "bytes": 7020,
    "binary_files": 1,
    "incomplete": True,
    "excluded": [
        {
            "path": "assets/demo.mp4",
            "size": 2_400_000,
            "reason": "over_file_limit",
            "role": "content",
        }
    ],
    "license": {"declared": "MIT", "files": ["LICENSE"], "repo_spdx": "MIT"},
    "warnings": ["allowed-tools is not in the spec"],
    "outbound_urls": ["https://example.com/docs"],
    "outbound_urls_total": 1,
    "shell_commands": ["pdftk a.pdf b.pdf cat output merged.pdf"],
    "shell_commands_total": 1,
    "diff_from_version": None,
}
NEW_VERSION = {**RECEIPT, "status": "new_version", "version": 3, "diff_from_version": 2}
UNCHANGED = {**RECEIPT, "status": "unchanged", "version": 2}


async def _import(ctx, **kwargs) -> dict:
    kwargs.setdefault("source", SOURCE)
    return await call(TOOL, ctx, workspace_slug=WORKSPACE, **kwargs)


def _backend_fields(result: dict) -> dict:
    """The result without the guidance line this server may add to any answer."""
    return {key: value for key, value in result.items() if key != HINT_KEY}


def _compact_bytes(tool) -> int:
    return len(tool.model_dump_json(exclude_none=True, by_alias=True))


# ---------- registration, catalog, toolsets ----------


def test_import_skill_is_a_live_write_in_the_skills_category():
    registered_tool(TOOL)
    meta = TOOL_META[TOOL]
    assert meta.category == "skills"
    assert meta.kind == "write"
    assert meta.deprecated_for is None
    assert TOOL in live_tool_names()


def test_import_skill_is_defined_in_the_skills_module():
    # test_skx4_surface_and_release scans that module for filesystem access.
    assert registered_tool(TOOL).fn.__module__ == "valaris_mcp.tools.skills"


def test_import_skill_is_annotated_as_a_non_destructive_write_like_save_skill():
    # An import only ever adds a draft version: nothing published is replaced.
    registered_tool(TOOL)
    annotations = tool_annotations(TOOL, TOOL_META[TOOL])
    save_annotations = tool_annotations("save_skill", TOOL_META["save_skill"])
    assert annotations.readOnlyHint is False
    assert annotations.destructiveHint is False
    assert annotations.readOnlyHint == save_annotations.readOnlyHint
    assert annotations.destructiveHint == save_annotations.destructiveHint


def test_import_skill_stays_behind_the_skills_toolset():
    registered_tool(TOOL)
    assert TOOL in tools_in_toolset("skills")
    assert TOOL not in DEFAULT_INCLUSIONS
    assert TOOL not in default_hand()
    assert TOOL not in resolve_hand([DEFAULT])
    assert TOOL in resolve_hand([DEFAULT, "skills"])


def test_import_skill_wire_schema_matches_the_spec_signature():
    assert set(schema_properties(TOOL)) == {
        "workspace_slug",
        "source",
        "path",
        "ref",
        "slug",
        "exclude",
    }
    assert schema_required(TOOL) == {"workspace_slug", "source"}


async def test_import_skill_every_parameter_is_described_on_the_wire():
    properties = (await wire_tool(TOOL)).inputSchema["properties"]
    undescribed = [
        name
        for name in ("source", "path", "ref", "slug", "exclude")
        if not (properties[name].get("description") or "").strip()
    ]
    assert not undescribed, undescribed


# ---------- description ----------


async def test_import_skill_description_says_no_path_only_lists_candidates():
    description = flat((await wire_tool(TOOL)).description or "")
    assert "candidates" in description
    assert "path" in description


async def test_import_skill_description_says_an_import_lands_as_a_draft():
    description = flat((await wire_tool(TOOL)).description or "")
    assert "draft" in description


async def test_import_skill_description_fits_the_char_cap_without_parameter_prose():
    description = (await wire_tool(TOOL)).description or ""
    assert description.strip()
    assert len(description) <= DESCRIPTION_CHAR_CAP, f"{len(description)} chars"
    assert "Args:" not in description, "parameter prose belongs in the schema, not the summary"
    assert "—" not in description


# ---------- request mapping ----------


async def test_import_skill_source_only_posts_just_the_source_to_the_import_route(
    backend, skx_ctx
):
    backend.on("POST", IMPORT_PATH, 200, CANDIDATES)
    await _import(skx_ctx)
    request = backend.only("POST", IMPORT_PATH)
    # An absent field is not a null one: the backend refuses a ref or path
    # that disagrees with the URL form of `source`.
    assert request.body == {"source": SOURCE}
    assert request.query == {}
    assert len(backend.requests) == 1, "import_skill is one request; the backend owns the rest"


async def test_import_skill_passes_every_given_field_through(backend, skx_ctx):
    backend.on("POST", IMPORT_PATH, 201, RECEIPT)
    await _import(
        skx_ctx,
        path=SKILL_DIR,
        ref="v2.1.0",
        slug="pdf-tools-acme",
        exclude=["assets/demo.mp4", "examples/"],
    )
    assert backend.only("POST", IMPORT_PATH).body == {
        "source": SOURCE,
        "path": SKILL_DIR,
        "ref": "v2.1.0",
        "slug": "pdf-tools-acme",
        "exclude": ["assets/demo.mp4", "examples/"],
    }
    assert len(backend.requests) == 1


async def test_import_skill_sends_the_source_text_as_given(backend, skx_ctx):
    # Parsing the URL forms is the backend's job; the tool must not rewrite them.
    source = "https://github.com/acme/agent-skills/tree/main/skills/pdf-tools"
    backend.on("POST", IMPORT_PATH, 200, CANDIDATES)
    await _import(skx_ctx, source=source)
    assert backend.only("POST", IMPORT_PATH).body == {"source": source}


async def test_import_skill_root_skill_path_is_sent_as_a_dot(backend, skx_ctx):
    backend.on("POST", IMPORT_PATH, 201, RECEIPT)
    await _import(skx_ctx, path=".")
    assert backend.only("POST", IMPORT_PATH).body == {"source": SOURCE, "path": "."}


# ---------- response passthrough ----------


async def test_import_skill_without_path_returns_the_candidates_and_no_receipt(
    backend, skx_ctx
):
    backend.on("POST", IMPORT_PATH, 200, CANDIDATES)
    result = await _import(skx_ctx)
    assert _backend_fields(result) == CANDIDATES
    assert "error" not in result


@pytest.mark.parametrize(
    ("http_status", "receipt"),
    [(201, RECEIPT), (201, NEW_VERSION), (200, UNCHANGED)],
    ids=["created", "new_version", "unchanged"],
)
async def test_import_skill_with_path_returns_the_receipt_unchanged(
    backend, skx_ctx, http_status, receipt
):
    backend.on("POST", IMPORT_PATH, http_status, receipt)
    result = await _import(skx_ctx, path=SKILL_DIR)
    assert _backend_fields(result) == receipt
    assert "error" not in result


async def test_import_skill_result_is_indented_json_like_its_siblings(backend, skx_ctx):
    from .skx4_support import skill_tool

    backend.on("POST", IMPORT_PATH, 201, RECEIPT)
    raw = await skill_tool(TOOL)(
        ctx=skx_ctx, workspace_slug=WORKSPACE, source=SOURCE, path=SKILL_DIR
    )
    assert isinstance(raw, str)
    assert raw.startswith('{\n  "'), raw[:40]


# ---------- errors are surfaced, never swallowed ----------

IMPORT_DISABLED = "Skill import is disabled on this server"
SOURCE_NOT_FOUND = "acme/agent-skills was not found, or it is private"
SLUG_TAKEN = "Skill pdf-tools already exists and was not imported from this source"
TOO_MANY_FILES = "The skill has 157 files; at most 128 are imported"
BOTH_REFS = "ref is given both in the source URL and in the body"
RATE_LIMITED = "GitHub rate limit reached; retry after the reset time"

TOO_MANY_FILES_CONTEXT = {
    "rule": "max_files",
    "files": [{"path": f"references/page-{n}.md", "size": 1200 + n} for n in range(157)],
}

REFUSALS = {
    "import_disabled": (403, IMPORT_DISABLED, "skills_import_disabled", None),
    "source_not_found": (404, SOURCE_NOT_FOUND, "source_not_found_or_private", None),
    "slug_taken": (409, SLUG_TAKEN, "slug_taken", {"suggested_slug": "pdf-tools-acme"}),
    "too_large": (413, TOO_MANY_FILES, "skill_bundle_over_limit", TOO_MANY_FILES_CONTEXT),
    "invalid": (422, BOTH_REFS, "invalid_import_source", None),
    "rate_limited": (
        429,
        RATE_LIMITED,
        "source_rate_limited",
        {"reset_at": "2026-11-29T11:00:00Z"},
    ),
}


@pytest.mark.parametrize("refusal", list(REFUSALS))
async def test_import_skill_backend_refusal_is_surfaced_with_status_code_and_message(
    backend, skx_ctx, refusal
):
    http_status, detail, error_code, context = REFUSALS[refusal]
    backend.on("POST", IMPORT_PATH, http_status, error_body(detail, error_code, context))
    result = await _import(skx_ctx, path=SKILL_DIR)
    assert result["error"] is True
    assert result["status"] == http_status
    assert result["error_code"] == error_code
    assert result["message"] == detail
    assert len(backend.sent("POST", IMPORT_PATH)) == 1, "a refusal is not retried"


@pytest.mark.parametrize(
    "refusal", [name for name, (_, _, _, context) in REFUSALS.items() if context]
)
async def test_import_skill_backend_refusal_keeps_its_context(backend, skx_ctx, refusal):
    http_status, detail, error_code, context = REFUSALS[refusal]
    backend.on("POST", IMPORT_PATH, http_status, error_body(detail, error_code, context))
    result = await _import(skx_ctx, path=SKILL_DIR)
    assert result.get("error") is True, result
    assert result.get("context") == context


async def test_import_skill_slug_taken_carries_the_suggested_slug(backend, skx_ctx):
    backend.on(
        "POST",
        IMPORT_PATH,
        409,
        error_body(SLUG_TAKEN, "slug_taken", {"suggested_slug": "pdf-tools-acme"}),
    )
    result = await _import(skx_ctx, path=SKILL_DIR)
    assert result.get("error_code") == "slug_taken"
    assert result["context"]["suggested_slug"] == "pdf-tools-acme"


async def test_import_skill_too_large_lists_every_file_so_the_caller_can_exclude(
    backend, skx_ctx
):
    backend.on(
        "POST",
        IMPORT_PATH,
        413,
        error_body(TOO_MANY_FILES, "skill_bundle_over_limit", TOO_MANY_FILES_CONTEXT),
    )
    result = await _import(skx_ctx, path=SKILL_DIR)
    assert result.get("status") == 413
    assert result["context"]["files"] == TOO_MANY_FILES_CONTEXT["files"]


async def test_import_skill_refusal_without_context_invents_none(backend, skx_ctx):
    backend.on(
        "POST", IMPORT_PATH, 403, error_body(IMPORT_DISABLED, "skills_import_disabled")
    )
    result = await _import(skx_ctx)
    assert result.get("error_code") == "skills_import_disabled"
    assert not result.get("context")
    assert "candidates" not in result


# ---------- nothing is written to disk ----------


@pytest.mark.parametrize(
    ("http_status", "payload", "path"),
    [(200, CANDIDATES, None), (201, RECEIPT, SKILL_DIR)],
    ids=["candidates", "imported"],
)
async def test_import_skill_writes_nothing_to_the_working_directory(
    backend, skx_ctx, tmp_path, monkeypatch, http_status, payload, path
):
    monkeypatch.chdir(tmp_path)
    backend.on("POST", IMPORT_PATH, http_status, payload)
    result = await _import(skx_ctx, **({"path": path} if path else {}))
    assert "error" not in result
    assert list(tmp_path.iterdir()) == []


# ---------- wire budget, with import_skill on the wire ----------


async def test_full_listing_fits_its_ceiling_with_import_skill_registered():
    registered_tool(TOOL)
    assert FULL_LISTING_BYTE_CEILING == 100_000, "the ceiling is not raised for SKX-6"
    live = set(live_tool_names())
    assert TOOL in live
    listed = [tool for tool in await mcp.list_tools() if tool.name in live]
    total = sum(_compact_bytes(tool) for tool in listed)
    own = next(_compact_bytes(tool) for tool in listed if tool.name == TOOL)
    assert total <= FULL_LISTING_BYTE_CEILING, (
        f"tools/list is {total} B with import_skill ({own} B) registered: keep its "
        "description to the contract and move guidance to the docs reference"
    )


async def test_default_hand_is_not_charged_for_import_skill():
    registered_tool(TOOL)
    assert DEFAULT_HAND_BYTE_CEILING == 46_000, "the ceiling is not raised for SKX-6"
    hand = default_hand()
    assert TOOL not in hand
    total = sum(_compact_bytes(tool) for tool in await mcp.list_tools() if tool.name in hand)
    assert total <= DEFAULT_HAND_BYTE_CEILING, f"default hand tools/list is {total} B"
