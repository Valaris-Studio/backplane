# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4 review fixes on the MCP side: what a runner is told about `save_skill`.

The backend takes `board_id` as a UUID and refuses a runner's save without
it, so the schema and every prompt that shows a `save_skill` call to a coding
agent have to say so. A runner pinned to a tool set without `save_skill`
still has `propose_skill`: the prompts name it as the fallback.

Assertions are on short phrases only; the wire budgets (test_wire_budget.py,
test_skx4_surface_and_release.py) leave no room for long prose.
"""
from __future__ import annotations

import re

import pytest

from valaris_mcp import prompts as _prompts  # noqa: F401  registers @mcp.prompt

from .skx4_support import flat, render_prompt, schema_properties

SAVE_SKILL_PROMPTS_FOR_CODING_AGENTS = ("implement", "ship", "improve_skill")

_PARAGRAPH_BREAK = re.compile(r"\n\s*\n")
_RUNNER_PASSES_BOARD_ID = re.compile(
    r"runner[^.]{0,200}board_id|board_id[^.]{0,200}runner"
)


def _board_id_description() -> str:
    description = schema_properties("save_skill")["board_id"].get("description", "")
    assert description.strip(), "save_skill's board_id has no description on the wire"
    return flat(description)


def _renderings(name: str) -> list[str]:
    return render_prompt(
        name, workspace_slug="acme-ws", slug="pdf-tools", board_id="board-77"
    )


def _save_skill_guidance(text: str) -> str:
    """The paragraphs that talk about `save_skill`, flattened. The card
    prompts pass board_id to a dozen other calls, so the whole text would
    prove nothing about the save."""
    paragraphs = [p for p in _PARAGRAPH_BREAK.split(text) if "save_skill" in p]
    assert paragraphs, "the prompt no longer mentions save_skill"
    return flat("\n".join(paragraphs))


# ---------- the board_id parameter ----------


def test_save_skill_board_id_is_described_as_a_uuid():
    assert "uuid" in _board_id_description()


def test_save_skill_board_id_does_not_offer_a_slug():
    """The save route parses board_id as a UUID: a slug is a 422."""
    assert "slug" not in _board_id_description()


def test_save_skill_board_id_still_says_a_runner_must_pass_it():
    """Pin, green before the fix."""
    description = _board_id_description()

    assert "runner" in description
    assert "must" in description


# ---------- the prompts that show a save_skill call to a coding agent ----------


@pytest.mark.parametrize("name", SAVE_SKILL_PROMPTS_FOR_CODING_AGENTS)
def test_prompt_showing_save_skill_tells_a_runner_to_pass_board_id(name: str):
    for text in _renderings(name):
        guidance = _save_skill_guidance(text)
        assert _RUNNER_PASSES_BOARD_ID.search(guidance), guidance


@pytest.mark.parametrize("name", SAVE_SKILL_PROMPTS_FOR_CODING_AGENTS)
def test_prompt_showing_save_skill_names_propose_skill_as_the_fallback(name: str):
    for text in _renderings(name):
        guidance = _save_skill_guidance(text)
        assert "propose_skill" in guidance, guidance
        assert guidance.index("save_skill") < guidance.index("propose_skill")


@pytest.mark.parametrize("name", SAVE_SKILL_PROMPTS_FOR_CODING_AGENTS)
def test_prompt_showing_save_skill_still_points_at_save_skill_first(name: str):
    """Pin, green before the fix: the fallback does not replace the tool."""
    for text in _renderings(name):
        assert "save_skill" in _save_skill_guidance(text)
