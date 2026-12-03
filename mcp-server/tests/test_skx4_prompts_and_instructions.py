# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: the two skill-authoring prompts, and the texts that described the old rule.

The old rule (authoring is human-only and UI-only, a human reviews every
change) is gone. The true one: a person or interactive agent with skill
rights publishes directly; a runner's save waits for approval by a workspace
member with skill rights.
"""
from __future__ import annotations

import re

import pytest

from valaris_mcp import prompts as _prompts  # noqa: F401  registers @mcp.prompt
from valaris_mcp.catalog import TOOL_META
from valaris_mcp.server import mcp
from valaris_mcp.toolsets import default_hand, tools_in_toolset

from .skx4_support import (
    EM_DASH,
    flat,
    registered_prompt,
    render_prompt,
    stale_skill_claims,
)

SKILL_PROMPTS = ("skill_from_thread", "improve_skill")
EXISTING_PROMPTS = tuple(sorted(set(mcp._prompt_manager._prompts) - set(SKILL_PROMPTS)))

_SECTION_HEADER = re.compile(r"^[A-Z][A-Z &'-]+:$", re.MULTILINE)


# save_skill rides in the default hand, so no text may send an agent through
# enable_toolsets(toolset_ids=["skills"]) to reach it. The rest of the skills
# category still needs that step wherever a text tells the agent to call it.
_SKILLS_TOOLSET_ID = re.compile(r"""["']skills["']""")
SKILL_TOOLS_IN_THE_DEFAULT_HAND = frozenset({"list_skills", "get_skill", "save_skill"})
PROMPTS_THAT_SAVE_A_SKILL = ("implement", "skill_from_thread", "improve_skill")


def _toolset_only_skill_tools() -> frozenset[str]:
    return tools_in_toolset("skills") - SKILL_TOOLS_IN_THE_DEFAULT_HAND


def _sentences(text: str) -> list[str]:
    return re.split(r"\.\s+", re.sub(r"\s+", " ", text))


def _skills_enable_steps(text: str) -> list[str]:
    return [
        sentence
        for sentence in _sentences(text)
        if "enable_toolsets" in sentence and _SKILLS_TOOLSET_ID.search(sentence)
    ]


def _names_a_toolset_only_skill_tool(sentence: str) -> bool:
    return any(re.search(rf"\b{name}\b", sentence) for name in _toolset_only_skill_tools())


def _renderings(name: str) -> list[str]:
    return render_prompt(
        name, workspace_slug="acme-ws", slug="pdf-tools", board_id="board-77"
    )


def _skills_section() -> str:
    instructions = mcp.instructions or ""
    start = instructions.index("SKILLS:")
    following = _SECTION_HEADER.search(instructions, start + len("SKILLS:"))
    return instructions[start : following.start() if following else len(instructions)]


# ---------- registration and arguments ----------


@pytest.mark.parametrize(
    ("name", "arguments"),
    [
        ("skill_from_thread", [("workspace_slug", True), ("board_id", False)]),
        ("improve_skill", [("workspace_slug", True), ("slug", True)]),
    ],
)
def test_skill_prompt_is_registered_with_its_arguments(name: str, arguments: list):
    prompt = registered_prompt(name)
    assert [(arg.name, arg.required) for arg in prompt.arguments] == arguments
    assert (prompt.description or "").strip(), "the prompt picker shows this line"


def test_skill_from_thread_embeds_the_workspace_and_the_board_when_given():
    without_board, with_board = _renderings("skill_from_thread")
    assert "acme-ws" in without_board
    assert "acme-ws" in with_board
    assert "board-77" in with_board
    assert "board-77" not in without_board
    assert "dummy" not in without_board


def test_improve_skill_embeds_the_workspace_and_the_skill():
    for text in _renderings("improve_skill"):
        assert "acme-ws" in text
        assert "pdf-tools" in text


# ---------- the guidance both prompts must carry ----------


@pytest.mark.parametrize("name", SKILL_PROMPTS)
def test_skill_prompt_checks_list_skills_before_anything_is_saved(name: str):
    for text in _renderings(name):
        assert "list_skills" in text
        assert "save_skill" in text
        assert text.index("list_skills") < text.index("save_skill")


def test_skill_tools_in_the_default_hand_are_exactly_the_pinned_three():
    assert default_hand() & tools_in_toolset("skills") == SKILL_TOOLS_IN_THE_DEFAULT_HAND
    assert {"propose_skill", "restore_skill", "import_skill"} <= _toolset_only_skill_tools()
    assert all(TOOL_META[name].category == "skills" for name in _toolset_only_skill_tools())


@pytest.mark.parametrize("name", PROMPTS_THAT_SAVE_A_SKILL)
def test_prompt_calls_save_skill_without_enabling_the_skills_toolset_for_it(name: str):
    for text in _renderings(name):
        assert "save_skill" in text
        needless = [
            step for step in _skills_enable_steps(text) if not _names_a_toolset_only_skill_tool(step)
        ]
        assert not needless, (
            "save_skill is in the default hand; these steps enable the skills "
            "toolset for no toolset-only tool:\n" + "\n".join(needless)
        )


@pytest.mark.parametrize("name", SKILL_PROMPTS)
def test_skill_prompt_prefers_improving_over_a_near_duplicate(name: str):
    for text in _renderings(name):
        prose = flat(text)
        assert "duplicate" in prose
        assert re.search(r"improv|existing", prose)


@pytest.mark.parametrize("name", SKILL_PROMPTS)
def test_skill_prompt_separates_the_procedure_from_this_tasks_facts(name: str):
    for text in _renderings(name):
        prose = flat(text)
        assert "procedure" in prose
        assert re.search(r"\bfacts?\b", prose)


@pytest.mark.parametrize("name", SKILL_PROMPTS)
def test_skill_prompt_asks_for_lessons_not_a_log(name: str):
    for text in _renderings(name):
        prose = flat(text)
        assert re.search(r"\blessons?\b", prose)
        assert re.search(r"\blogs?\b", prose)


@pytest.mark.parametrize("name", SKILL_PROMPTS)
def test_skill_prompt_says_to_state_what_good_output_looks_like(name: str):
    for text in _renderings(name):
        prose = flat(text)
        assert "good output" in prose
        assert "looks like" in prose


@pytest.mark.parametrize("name", SKILL_PROMPTS)
def test_skill_prompt_keeps_the_skill_md_name_and_description_specific_enough_to_trigger(
    name: str,
):
    for text in _renderings(name):
        prose = flat(text)
        assert "SKILL.md" in text
        assert "name" in prose
        assert "description" in prose
        assert "trigger" in prose
        assert "specific" in prose


@pytest.mark.parametrize("name", SKILL_PROMPTS)
def test_skill_prompt_saves_with_base_version_from_get_skill_when_improving(name: str):
    for text in _renderings(name):
        assert "save_skill" in text
        assert "base_version" in text
        assert "get_skill" in text


@pytest.mark.parametrize("name", SKILL_PROMPTS)
def test_skill_prompt_reports_the_returned_status_honestly(name: str):
    for text in _renderings(name):
        prose = flat(text)
        assert "report" in prose
        assert "status" in prose
        # The two outcomes an agent must not blur: live now, or waiting.
        assert "published" in prose
        assert "pending_review" in prose


@pytest.mark.parametrize("name", SKILL_PROMPTS)
def test_skill_prompt_has_no_em_dash(name: str):
    for text in _renderings(name):
        assert EM_DASH not in text
    assert EM_DASH not in (registered_prompt(name).description or "")


@pytest.mark.parametrize("name", SKILL_PROMPTS)
def test_skill_prompt_does_not_say_a_human_always_reviews(name: str):
    for text in _renderings(name):
        assert not stale_skill_claims(text)
        assert "human" not in flat(text)


def test_improve_skill_reads_the_current_version_before_changing_it():
    for text in _renderings("improve_skill"):
        assert text.index("get_skill") < text.index("save_skill")


# ---------- server instructions ----------


def test_server_instructions_no_longer_say_authoring_is_human_or_ui_only():
    claims = stale_skill_claims(_skills_section())
    assert not claims, "stale statements in the SKILLS section:\n" + "\n".join(claims)


def test_server_instructions_state_who_publishes_and_whose_save_waits():
    section = flat(_skills_section())
    assert "save_skill" in section
    assert "skill rights" in section
    assert re.search(r"publish\w* directly|directly publish", section), section
    assert re.search(r"runner[^.]{0,200}approv|approv[^.]{0,200}runner", section), section
    assert "workspace member" in section


def test_server_instructions_do_not_enable_the_skills_toolset_for_save_skill():
    section = _skills_section()
    assert "save_skill" in section
    assert not re.search(r"outside the default (hand|set)", flat(section)), (
        "save_skill is in the default hand; nothing in SKILLS sits outside it unnamed"
    )
    needless = [
        step for step in _skills_enable_steps(section) if not _names_a_toolset_only_skill_tool(step)
    ]
    assert not needless, (
        "enable steps that name no toolset-only skill tool:\n" + "\n".join(needless)
    )


def test_server_instructions_keep_the_enable_step_for_the_toolset_only_skill_tools():
    # restore_skill and the binding tools are still named in SKILLS and still
    # live behind the toolset, so the widening step has to name what it is for.
    section = _skills_section()
    assert "restore_skill" in section
    assert "restore_skill" in _toolset_only_skill_tools()
    assert any(
        _names_a_toolset_only_skill_tool(step) for step in _skills_enable_steps(section)
    ), 'no enable_toolsets(toolset_ids=["skills"]) step names the tool it unlocks'


def test_server_instructions_point_at_history_diff_and_restore():
    section = flat(_skills_section())
    assert "restore_skill" in section
    assert "history" in section
    assert "diff" in section


# ---------- every prompt that already existed ----------


@pytest.mark.parametrize("name", EXISTING_PROMPTS)
def test_existing_prompt_makes_no_stale_claim_about_skill_authoring(name: str):
    claims = [claim for text in _renderings(name) for claim in stale_skill_claims(text)]
    assert not claims, f"prompt {name}:\n" + "\n".join(dict.fromkeys(claims))


@pytest.mark.parametrize("name", ["implement", "ship"])
def test_prompt_that_distils_a_skill_points_at_save_skill(name: str):
    for text in _renderings(name):
        assert "save_skill" in text


def test_implement_prompt_states_who_publishes_and_whose_save_waits():
    for text in _renderings("implement"):
        prose = flat(text)
        assert "skill rights" in prose
        assert re.search(r"runner[^.]{0,200}approv|approv[^.]{0,200}runner", prose), prose


def test_the_server_registers_the_ten_existing_prompts_and_the_two_new_ones():
    assert set(mcp._prompt_manager._prompts) == {
        "init_project",
        "standup",
        "triage",
        "status",
        "plan_work",
        "decompose_card",
        "sprint",
        "pickup",
        "implement",
        "ship",
        "skill_from_thread",
        "improve_skill",
    }
