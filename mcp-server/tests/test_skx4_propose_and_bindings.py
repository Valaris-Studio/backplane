# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: `propose_skill` keeps its name and response; binding tools say who is refused.

Board loop configs and pipeline tool allowlists name `propose_skill`, so it
stays registered with the `approval_id` / `status` response. It gains the two
fields the backend reads (`reason`, `base_version`), loses the two it ignores
(`name`, `description`), and stops promising a human reviewer.
"""
from __future__ import annotations

import inspect
import re

import pytest

from valaris_mcp.catalog import TOOL_META, live_tool_names

from .skx4_support import (
    API_ROOT,
    SKILL,
    WORKSPACE,
    backend,  # noqa: F401  fixture
    call,
    flat,
    hint_of,
    schema_properties,
    schema_required,
    skill_tool,
    skx_ctx,  # noqa: F401  fixture
    wire_tool,
)

pytestmark = pytest.mark.anyio

PROPOSALS_PATH = f"{API_ROOT}/skills/proposals"
SAVE_PATH = f"{API_ROOT}/skills/{SKILL}/save"
SKILL_MD = {"path": "SKILL.md", "content": "# PDF Tools"}
PROPOSAL = {
    "approval_id": "7d1c3c52-0a3e-4b7e-9a51-64a0f3c1d2aa",
    "skill_slug": SKILL,
    "version": 4,
    "status": "pending",
    "warnings": [],
}


def _route_proposals(backend) -> None:
    # The tool may keep its own route or go through the save route; both answer.
    backend.on("POST", PROPOSALS_PATH, 201, PROPOSAL)
    backend.on("POST", SAVE_PATH, 201, PROPOSAL)


async def _propose(ctx, **kwargs) -> dict:
    return await call(
        "propose_skill", ctx, workspace_slug=WORKSPACE, slug=SKILL, files=[SKILL_MD], **kwargs
    )


def _posted_body(backend) -> dict:
    posts = [request for request in backend.requests if request.method == "POST"]
    assert len(posts) == 1, [(r.method, r.path) for r in backend.requests]
    return posts[0].body


# ---------- propose_skill ----------


async def test_propose_skill_stays_registered_as_a_live_skills_tool():
    assert "propose_skill" in live_tool_names()
    assert TOOL_META["propose_skill"].category == "skills"
    assert TOOL_META["propose_skill"].deprecated_for is None
    assert (await wire_tool("propose_skill")).name == "propose_skill"


async def test_propose_skill_response_keeps_approval_id_and_status(backend, skx_ctx):
    _route_proposals(backend)
    result = await _propose(skx_ctx)
    assert result["approval_id"] == PROPOSAL["approval_id"]
    assert result["status"] == "pending"
    assert "error" not in result


async def test_propose_skill_sends_reason_and_base_version(backend, skx_ctx):
    _route_proposals(backend)
    result = await _propose(skx_ctx, reason="Step 4 was missing", base_version=3, board_id="b1")
    assert "error" not in result, result
    body = _posted_body(backend)
    assert body["reason"] == "Step 4 was missing"
    assert body["base_version"] == 3
    assert body["board_id"] == "b1"
    assert body["files"] == [SKILL_MD]


async def test_propose_skill_omitted_reason_and_base_version_stay_out_of_the_body(backend, skx_ctx):
    _route_proposals(backend)
    await _propose(skx_ctx)
    body = _posted_body(backend)
    assert body.get("reason") is None
    assert body.get("base_version") is None
    assert "name" not in body
    assert "description" not in body


async def test_propose_skill_no_longer_accepts_the_two_ignored_parameters():
    parameters = set(inspect.signature(skill_tool("propose_skill")).parameters)
    assert "name" not in parameters
    assert "description" not in parameters
    assert set(schema_properties("propose_skill")) == {
        "workspace_slug",
        "slug",
        "files",
        "reason",
        "base_version",
        "board_id",
    }
    assert schema_required("propose_skill") == {"workspace_slug", "slug", "files"}


async def test_propose_skill_hint_names_a_workspace_member_not_a_human(backend, skx_ctx):
    _route_proposals(backend)
    hint = flat(hint_of(await _propose(skx_ctx)))
    assert "human" not in hint
    assert "workspace member" in hint
    assert "skill rights" in hint
    assert "approv" in hint
    # Unchanged contract: never tell a loop to wait or poll for the decision.
    assert "do not wait" in hint
    assert "get_approval_status" not in hint


async def test_propose_skill_wire_description_does_not_promise_a_human_reviewer():
    description = ((await wire_tool("propose_skill")).description or "").lower()
    assert "human" not in description
    assert "approv" in description


# ---------- binding tools ----------

_REFUSAL = re.compile(r"refus|reject|denied|403|not allowed|cannot")


@pytest.mark.parametrize("tool_name", ["set_skill_binding", "remove_skill_binding"])
async def test_binding_tool_description_says_agent_linked_keys_are_refused(tool_name: str):
    description = flat((await wire_tool(tool_name)).description or "")
    assert re.search(r"agent[- ]linked key", description), (
        f"{tool_name}: an agent reading tools/list cannot tell its key is refused:\n{description}"
    )
    assert _REFUSAL.search(description), description
