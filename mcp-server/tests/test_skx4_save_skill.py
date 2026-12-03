# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: `save_skill` creates or versions a skill through one backend route.

The backend decides the outcome from who is calling (a person or personal key
with skill rights publishes; a runner's save becomes a proposal), so the tool
only maps the request, passes the body through and adds one line of guidance.
"""
from __future__ import annotations

import re

import pytest

from .skx4_support import (
    SAVE_PATH,
    SKILL,
    WORKSPACE,
    backend,  # noqa: F401  fixture
    call,
    error_body,
    flat,
    hint_of,
    schema_properties,
    schema_required,
    skx_ctx,  # noqa: F401  fixture
)

pytestmark = pytest.mark.anyio

SKILL_MD = {"path": "SKILL.md", "content": "---\nname: pdf-tools\n---\n# PDF Tools"}
MERGE_SCRIPT = {"path": "scripts/merge.sh", "content": "#!/bin/sh\npdftk", "executable": True}
BOARD_ID = "0b0f6c0e-6a55-4a37-9d59-1f0a5b0c7a11"

PUBLISHED_V1 = {
    "status": "published",
    "skill_slug": SKILL,
    "version": 1,
    "approval_id": None,
    "warnings": [],
}
PUBLISHED_V4 = {**PUBLISHED_V1, "version": 4, "warnings": ["allowed-tools is not in the spec"]}
PENDING = {
    "status": "pending_review",
    "skill_slug": SKILL,
    "version": 4,
    "approval_id": "7d1c3c52-0a3e-4b7e-9a51-64a0f3c1d2aa",
    "warnings": [],
}
UNCHANGED = {**PUBLISHED_V1, "status": "unchanged", "version": 3}


async def _save(ctx, **kwargs) -> dict:
    kwargs.setdefault("files", [SKILL_MD])
    return await call("save_skill", ctx, workspace_slug=WORKSPACE, slug=SKILL, **kwargs)


# ---------- request mapping ----------


async def test_save_skill_new_skill_posts_the_whole_bundle_to_the_save_route(backend, skx_ctx):
    backend.on("POST", SAVE_PATH, 201, PUBLISHED_V1)
    await _save(skx_ctx, files=[SKILL_MD, MERGE_SCRIPT])
    request = backend.only("POST", SAVE_PATH)
    assert request.body["files"] == [SKILL_MD, MERGE_SCRIPT]
    assert len(backend.requests) == 1, "save_skill is one request; the backend owns the rest"


async def test_save_skill_keeps_the_per_file_executable_flag(backend, skx_ctx):
    backend.on("POST", SAVE_PATH, 201, PUBLISHED_V1)
    await _save(skx_ctx, files=[SKILL_MD, MERGE_SCRIPT])
    sent = {file["path"]: file for file in backend.only("POST", SAVE_PATH).body["files"]}
    assert sent["scripts/merge.sh"]["executable"] is True
    assert "executable" not in sent["SKILL.md"], "the tool must not invent a flag the caller omitted"


async def test_save_skill_omitted_optional_fields_stay_out_of_the_body(backend, skx_ctx):
    # A new skill must not carry base_version or delete_paths at all: the
    # backend refuses both, and an empty list is not the same as absent.
    backend.on("POST", SAVE_PATH, 201, PUBLISHED_V1)
    await _save(skx_ctx)
    body = backend.only("POST", SAVE_PATH).body
    for optional in ("reason", "base_version", "delete_paths", "board_id"):
        assert body.get(optional) is None, f"{optional} sent as {body.get(optional)!r}"


async def test_save_skill_passes_every_optional_field_through(backend, skx_ctx):
    backend.on("POST", SAVE_PATH, 201, PUBLISHED_V4)
    await _save(
        skx_ctx,
        files=[MERGE_SCRIPT],
        reason="Merge step failed on encrypted files",
        base_version=3,
        delete_paths=["notes/old.md"],
        board_id=BOARD_ID,
    )
    body = backend.only("POST", SAVE_PATH).body
    assert body["files"] == [MERGE_SCRIPT]
    assert body["reason"] == "Merge step failed on encrypted files"
    assert body["base_version"] == 3
    assert body["delete_paths"] == ["notes/old.md"]
    assert body["board_id"] == BOARD_ID


async def test_save_skill_delete_only_change_sends_an_empty_files_list(backend, skx_ctx):
    backend.on("POST", SAVE_PATH, 201, PUBLISHED_V4)
    result = await _save(skx_ctx, files=[], base_version=3, delete_paths=["notes/old.md"])
    body = backend.only("POST", SAVE_PATH).body
    assert body["files"] == []
    assert body["delete_paths"] == ["notes/old.md"]
    assert result["status"] == "published"


async def test_save_skill_large_file_content_reaches_the_backend_untruncated(backend, skx_ctx):
    backend.on("POST", SAVE_PATH, 201, PUBLISHED_V1)
    large = {"path": "SKILL.md", "content": "# PDF Tools\n" + "x" * 20_000}
    await _save(skx_ctx, files=[large])
    assert backend.only("POST", SAVE_PATH).body["files"] == [large]


async def test_save_skill_wire_schema_matches_the_card_signature():
    assert set(schema_properties("save_skill")) == {
        "workspace_slug",
        "slug",
        "files",
        "reason",
        "base_version",
        "delete_paths",
        "board_id",
    }
    assert schema_required("save_skill") == {"workspace_slug", "slug", "files"}


# ---------- response passthrough and the per-status hint ----------


@pytest.mark.parametrize(
    ("http_status", "payload"),
    [(201, PUBLISHED_V4), (201, PENDING), (200, UNCHANGED)],
    ids=["published", "pending_review", "unchanged"],
)
async def test_save_skill_returns_the_backend_body_unchanged(backend, skx_ctx, http_status, payload):
    backend.on("POST", SAVE_PATH, http_status, payload)
    result = await _save(skx_ctx, base_version=3)
    for key in ("status", "skill_slug", "version", "approval_id", "warnings"):
        assert key in result, f"{key} dropped from the result"
        assert result[key] == payload[key]
    assert "error" not in result


async def test_save_skill_published_over_a_previous_version_says_how_to_undo(backend, skx_ctx):
    backend.on("POST", SAVE_PATH, 201, PUBLISHED_V4)
    hint = hint_of(await _save(skx_ctx, base_version=3))
    assert "restore_skill" in hint
    assert re.search(r"\b3\b", hint), f"hint does not name the version to restore: {hint!r}"
    assert "\n" not in hint.strip(), "the hint is one line"


async def test_save_skill_published_first_version_names_no_version_to_restore(backend, skx_ctx):
    backend.on("POST", SAVE_PATH, 201, PUBLISHED_V1)
    hint = hint_of(await _save(skx_ctx))
    assert "publish" in hint.lower()
    assert not re.search(r"\b0\b", hint), f"version 0 does not exist: {hint!r}"
    assert "None" not in hint, f"an absent base_version leaked into the hint: {hint!r}"
    assert "\n" not in hint.strip(), "the hint is one line"


async def test_save_skill_pending_review_says_a_member_approves_and_to_carry_on(backend, skx_ctx):
    backend.on("POST", SAVE_PATH, 201, PENDING)
    hint = flat(hint_of(await _save(skx_ctx, base_version=3, board_id=BOARD_ID)))
    assert "human" not in hint
    assert "workspace member" in hint
    assert "skill rights" in hint
    assert "approv" in hint
    assert re.search(r"carry on|continue|move on|keep working|do not wait|don't wait", hint), hint
    # Loop prompts forbid blocking on a decision, and the tool that would
    # poll for it is not in the hands that carry save_skill.
    assert "get_approval_status" not in hint
    assert "restore_skill" not in hint, "nothing was published, so there is nothing to undo"


async def test_save_skill_unchanged_says_nothing_changed(backend, skx_ctx):
    backend.on("POST", SAVE_PATH, 200, UNCHANGED)
    hint = flat(hint_of(await _save(skx_ctx, base_version=3)))
    assert re.search(r"nothing (was |has )?(changed|written|saved)|no change|unchanged", hint), hint
    assert "restore_skill" not in hint
    assert "approv" not in hint


async def test_save_skill_idempotent_retry_of_a_runner_save_returns_the_same_proposal(
    backend, skx_ctx
):
    backend.on("POST", SAVE_PATH, 200, PENDING)
    result = await _save(skx_ctx, base_version=3, board_id=BOARD_ID)
    assert result["status"] == "pending_review"
    assert result["approval_id"] == PENDING["approval_id"]
    assert "error" not in result


# ---------- errors are surfaced, never swallowed ----------

STALE_DETAIL = (
    f"Skill {SKILL} has moved on to version 5; rebase the change on the current version"
)


async def test_save_skill_stale_base_reports_the_current_version_and_says_read_again(
    backend, skx_ctx
):
    backend.on(
        "POST",
        SAVE_PATH,
        409,
        error_body(STALE_DETAIL, "stale_base_version", {"current_version": 5}),
    )
    result = await _save(skx_ctx, base_version=3)
    assert result["error"] is True
    assert result["status"] == 409
    assert result["error_code"] == "stale_base_version"
    assert result["message"] == STALE_DETAIL
    current = result.get("current_version", (result.get("context") or {}).get("current_version"))
    assert current == 5, f"current version not in the result: {result}"
    hint = hint_of(result)
    assert "get_skill" in hint
    assert re.search(r"reappl|re-appl|apply .*again|redo", flat(hint)), hint


async def test_save_skill_other_conflict_is_not_dressed_up_as_a_stale_base(backend, skx_ctx):
    backend.on(
        "POST",
        SAVE_PATH,
        409,
        error_body("Version number already taken; retry", "skill_version_number_taken"),
    )
    result = await _save(skx_ctx, base_version=3)
    assert result["error"] is True
    assert result["status"] == 409
    assert result["error_code"] == "skill_version_number_taken"
    assert result["message"] == "Version number already taken; retry"
    assert "current_version" not in result


async def test_save_skill_forbidden_carries_the_backend_reason(backend, skx_ctx):
    detail = "Skills in this workspace are managed by admins and owners"
    backend.on("POST", SAVE_PATH, 403, error_body(detail, "forbidden"))
    result = await _save(skx_ctx)
    assert result["error"] is True
    assert result["status"] == 403
    assert result["message"] == detail


async def test_save_skill_unprocessable_carries_the_backend_reason(backend, skx_ctx):
    detail = (
        f"Skill {SKILL} exists: pass base_version (latest published is 5) "
        "after reading it with get_skill"
    )
    backend.on("POST", SAVE_PATH, 422, error_body(detail, "unprocessable_entity"))
    result = await _save(skx_ctx)
    assert result["error"] is True
    assert result["status"] == 422
    assert result["message"] == detail
    assert result.get("status") != "published"


async def test_save_skill_runner_without_board_is_refused_by_the_backend_not_the_tool(
    backend, skx_ctx
):
    # The tool cannot know which credential it runs on, so it never demands
    # board_id itself: it sends the save and reports the backend's 422.
    detail = "board_id is required when a runner saves a skill"
    backend.on("POST", SAVE_PATH, 422, error_body(detail, "unprocessable_entity"))
    result = await _save(skx_ctx, base_version=3)
    assert len(backend.sent("POST", SAVE_PATH)) == 1
    assert result["status"] == 422
    assert result["message"] == detail


# ---------- nothing is written to disk ----------


async def test_save_skill_writes_nothing_to_the_working_directory(
    backend, skx_ctx, tmp_path, monkeypatch
):
    monkeypatch.chdir(tmp_path)
    backend.on("POST", SAVE_PATH, 201, PUBLISHED_V1)
    result = await _save(skx_ctx, files=[SKILL_MD, MERGE_SCRIPT])
    assert result["status"] == "published"
    assert list(tmp_path.iterdir()) == []
