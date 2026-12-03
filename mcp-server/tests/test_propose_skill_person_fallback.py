# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""`propose_skill` on a person's key saves instead of dead-ending.

Proposals are the runner path. A person's agent session that picks
`propose_skill` gets a 403 with error_code `use_save_skill`; the tool then
sends the same content through the save route, exactly as `save_skill` would,
and says why in the hint. Every other answer passes through untouched, and a
runner's proposal is still one request.
"""
from __future__ import annotations

import re

import pytest

from valaris_mcp import prompts as _prompts  # noqa: F401  registers @mcp.prompt
from valaris_mcp.server import mcp

from .skx4_support import (
    API_ROOT,
    EM_DASH,
    SAVE_PATH,
    SKILL,
    WORKSPACE,
    backend,  # noqa: F401  fixture
    call,
    error_body,
    flat,
    hint_of,
    render_prompt,
    skx_ctx,  # noqa: F401  fixture
)

pytestmark = pytest.mark.anyio

PROPOSALS_PATH = f"{API_ROOT}/skills/proposals"
SKILL_MD = {"path": "SKILL.md", "content": "---\nname: pdf-tools\n---\n# PDF Tools"}
MERGE_SCRIPT = {"path": "scripts/merge.sh", "content": "#!/bin/sh\npdftk", "executable": True}
BOARD_ID = "0b0f6c0e-6a55-4a37-9d59-1f0a5b0c7a11"

USE_SAVE_SKILL_DETAIL = (
    "Proposals are for runners. In your own agent session use save_skill, "
    "which publishes for people with skill rights. It needs backplane-mcp "
    "0.10.0 or newer."
)
USE_SAVE_SKILL_REFUSAL = error_body(
    USE_SAVE_SKILL_DETAIL,
    "use_save_skill",
    {"tool": "save_skill", "min_mcp_version": "0.10.0"},
)
NO_SKILL_RIGHTS = error_body("You do not have skill rights in this workspace", "forbidden")

PROPOSED = {
    "approval_id": "7d1c3c52-0a3e-4b7e-9a51-64a0f3c1d2aa",
    "skill_slug": SKILL,
    "version": 4,
    "status": "proposed",
    "warnings": [],
}
PUBLISHED = {
    "status": "published",
    "skill_slug": SKILL,
    "version": 4,
    "approval_id": None,
    "warnings": [],
}
PENDING_REVIEW = {**PUBLISHED, "status": "pending_review", "approval_id": PROPOSED["approval_id"]}
UNCHANGED = {**PUBLISHED, "status": "unchanged", "version": 3}

_PROPOSALS_ARE_FOR_RUNNERS = re.compile(r"proposals are for runners")


async def _propose(ctx, **kwargs) -> dict:
    kwargs.setdefault("files", [SKILL_MD, MERGE_SCRIPT])
    return await call("propose_skill", ctx, workspace_slug=WORKSPACE, slug=SKILL, **kwargs)


def _route(backend, proposals: tuple[int, object], save: tuple[int, object] | None = None):
    backend.on("POST", PROPOSALS_PATH, *proposals)
    if save is not None:
        backend.on("POST", SAVE_PATH, *save)


def _seen(backend) -> list[tuple[str, str]]:
    return [(request.method, request.path) for request in backend.requests]


# ---------- a person's key: retried through the save route ----------


@pytest.mark.parametrize(
    ("save_status", "saved"),
    [(201, PUBLISHED), (201, PENDING_REVIEW), (200, UNCHANGED)],
)
async def test_use_save_skill_refusal_is_retried_once_through_the_save_route(
    backend, skx_ctx, save_status: int, saved: dict
):
    _route(backend, (403, USE_SAVE_SKILL_REFUSAL), (save_status, saved))

    result = await _propose(skx_ctx)

    assert _seen(backend) == [("POST", PROPOSALS_PATH), ("POST", SAVE_PATH)]
    assert "error" not in result, result
    assert result["status"] == saved["status"]
    assert result["version"] == saved["version"]
    assert result["approval_id"] == saved["approval_id"]


async def test_the_retry_carries_the_same_content_mapped_one_to_one(backend, skx_ctx):
    _route(backend, (403, USE_SAVE_SKILL_REFUSAL), (201, PUBLISHED))

    await _propose(
        skx_ctx, reason="Step 4 was missing", base_version=3, board_id=BOARD_ID
    )

    proposed = backend.only("POST", PROPOSALS_PATH).body
    saved = backend.only("POST", SAVE_PATH).body
    # The slug rides in the save route's path, not its body.
    assert proposed["slug"] == SKILL
    assert saved == {
        "files": [SKILL_MD, MERGE_SCRIPT],
        "reason": "Step 4 was missing",
        "base_version": 3,
        "board_id": BOARD_ID,
    }


async def test_the_retry_sends_no_optional_field_the_proposal_left_out(backend, skx_ctx):
    _route(backend, (403, USE_SAVE_SKILL_REFUSAL), (201, PUBLISHED))

    await _propose(skx_ctx)

    # delete_paths has no propose_skill counterpart: nothing is deleted.
    assert backend.only("POST", SAVE_PATH).body == {"files": [SKILL_MD, MERGE_SCRIPT]}


@pytest.mark.parametrize("saved", [PUBLISHED, PENDING_REVIEW, UNCHANGED])
async def test_the_retry_keeps_the_save_hint_and_adds_one_line_saying_why(
    backend, skx_ctx, saved: dict
):
    _route(backend, (403, USE_SAVE_SKILL_REFUSAL), (201, saved))
    save_hint = hint_of(
        await call(
            "save_skill", skx_ctx, workspace_slug=WORKSPACE, slug=SKILL, files=[SKILL_MD]
        )
    )
    backend.requests.clear()

    hint = hint_of(await _propose(skx_ctx))

    assert hint.startswith(save_hint), hint
    added = hint[len(save_hint) :].strip()
    assert added and "\n" not in added, hint
    assert "save_skill" in added
    assert _PROPOSALS_ARE_FOR_RUNNERS.search(flat(added)), added
    assert EM_DASH not in added


async def test_the_retry_with_a_base_version_says_unsent_files_are_kept(backend, skx_ctx):
    # A proposal is the whole bundle; a save on base_version is a change set,
    # so a file the proposal dropped is still there after the save.
    _route(backend, (403, USE_SAVE_SKILL_REFUSAL), (201, PUBLISHED))

    hint = flat(hint_of(await _propose(skx_ctx, base_version=3)))

    assert "delete_paths" in hint


async def test_the_retry_without_a_base_version_says_nothing_about_delete_paths(
    backend, skx_ctx
):
    _route(backend, (403, USE_SAVE_SKILL_REFUSAL), (201, PUBLISHED))

    assert "delete_paths" not in hint_of(await _propose(skx_ctx))


async def test_a_save_refusal_for_a_person_without_skill_rights_is_returned_as_is(
    backend, skx_ctx
):
    _route(backend, (403, USE_SAVE_SKILL_REFUSAL), (403, NO_SKILL_RIGHTS))

    result = await _propose(skx_ctx)

    assert _seen(backend) == [("POST", PROPOSALS_PATH), ("POST", SAVE_PATH)]
    assert result == {
        "error": True,
        "status": 403,
        "message": "You do not have skill rights in this workspace",
        "error_code": "forbidden",
    }


async def test_a_stale_base_on_the_retry_answers_like_save_skill(backend, skx_ctx):
    stale = error_body(
        "Skill pdf-tools has moved on to version 5; rebase the change on the current version",
        "stale_base_version",
        {"current_version": 5},
    )
    _route(backend, (403, USE_SAVE_SKILL_REFUSAL), (409, stale))

    result = await _propose(skx_ctx, base_version=3)

    assert result["error_code"] == "stale_base_version"
    assert result["current_version"] == 5
    assert "get_skill" in hint_of(result)


# ---------- every other answer passes through ----------


@pytest.mark.parametrize(
    ("status", "payload"),
    [
        (403, error_body("Skill proposals are disabled for this board", "forbidden")),
        # An older backend's refusal of a person: no code to branch on.
        (
            403,
            error_body(
                "Skill proposals are the agent path, humans author skills directly",
                "forbidden",
            ),
        ),
        (403, error_body("Insufficient permissions", None)),
        (404, error_body("Workspace 'acme' not found", "not_found")),
        (409, error_body("Skill pdf-tools has moved on", "stale_base_version", {"current_version": 5})),
        (422, error_body("A new skill cannot name an existing base version", "validation_error")),
        (500, error_body("Internal server error", "internal_error")),
    ],
)
async def test_any_other_refusal_is_returned_untouched_without_a_second_request(
    backend, skx_ctx, status: int, payload: dict
):
    _route(backend, (status, payload), (201, PUBLISHED))

    result = await _propose(skx_ctx)

    assert _seen(backend) == [("POST", PROPOSALS_PATH)]
    expected = {"error": True, "status": status, "message": payload["detail"]}
    if payload["error_code"] is not None:
        expected["error_code"] = payload["error_code"]
    if payload["context"]:
        expected["context"] = payload["context"]
    assert result == expected


async def test_a_runner_proposal_is_one_request_with_the_proposal_answer(backend, skx_ctx):
    _route(backend, (201, PROPOSED), (201, PUBLISHED))

    result = await _propose(skx_ctx, board_id=BOARD_ID)

    assert _seen(backend) == [("POST", PROPOSALS_PATH)]
    assert result["approval_id"] == PROPOSED["approval_id"]
    assert result["status"] == "proposed"
    assert "save_skill" not in hint_of(result)


# ---------- who uses which tool, said once and plainly ----------

_WHO_USES_WHICH = re.compile(r"people's sessions use save_skill; propose_skill is for runners")


def _skills_section() -> str:
    instructions = mcp.instructions or ""
    start = instructions.index("SKILLS:")
    following = re.compile(r"^[A-Z][A-Z &'-]+:$", re.MULTILINE).search(
        instructions, start + len("SKILLS:")
    )
    return instructions[start : following.start() if following else len(instructions)]


def _prompt_renderings_naming_propose_skill() -> list[tuple[str, str]]:
    found = []
    for name in sorted(mcp._prompt_manager._prompts):
        for text in render_prompt(
            name, workspace_slug="acme-ws", slug="pdf-tools", board_id="board-77"
        ):
            if "propose_skill" in text:
                found.append((name, text))
    return found


def _sentences_saying_who_uses_which(text: str) -> list[str]:
    return [
        sentence
        for sentence in re.split(r"(?<=\.)\s+", flat(text))
        if _WHO_USES_WHICH.search(sentence)
    ]


def test_server_instructions_say_people_use_save_skill_and_propose_skill_is_for_runners():
    sentences = _sentences_saying_who_uses_which(_skills_section())
    assert len(sentences) == 1, _skills_section()
    assert EM_DASH not in sentences[0]


def test_every_prompt_naming_propose_skill_says_who_uses_which_tool():
    renderings = _prompt_renderings_naming_propose_skill()
    assert {name for name, _ in renderings} >= {"implement", "ship", "improve_skill"}
    missing = sorted({name for name, text in renderings if not _sentences_saying_who_uses_which(text)})
    assert not missing, f"prompts naming propose_skill without the rule: {missing}"
    for name, text in renderings:
        assert all(EM_DASH not in s for s in _sentences_saying_who_uses_which(text)), name


def test_no_prompt_or_instruction_still_offers_propose_skill_without_naming_runners():
    # The old wording ("when save_skill is not in its tool set, it uses
    # propose_skill instead") read as a fallback for anyone.
    texts = [mcp.instructions or ""] + [text for _, text in _prompt_renderings_naming_propose_skill()]
    for text in texts:
        assert "it uses propose_skill instead" not in flat(text)
