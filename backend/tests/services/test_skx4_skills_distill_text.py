# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: the distill stratum tells a runner the truth about `save_skill`.

RED phase. The block used to say "a human reviews and decides" and named
`propose_skill`. Since SKX-2 and SKX-4 that is no longer the whole truth: a
person or an interactive agent with skill rights publishes directly, and only
a runner's save waits, for approval by a workspace member with skill rights.
The block is read by runners, so it states the runner's half and names the
tool they now call.

Naming a tool means granting it, and the board opt-out
(`skills_proposal_enabled: false`) has to take the new tool out of the served
allowlist exactly as it takes `propose_skill` out: the stored system prompt is
served verbatim, so its wording stays conditional on the tool being there.

Wording is compared with whitespace collapsed: the block is hard-wrapped and
a reflow must not fail a test.
"""

import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board
from app.models.workspace import Workspace
from app.services.kanban.board import BoardService
from app.services.loop_config_validation import OFF_SWITCH_TOOL, canonicalize_loop_config
from app.services.loop_templates import get_system_template
from app.services.loop_templates._types import SKILLS_DISTILL_SECTION

DISTILL_SLUGS = [
    "coding-loop",
    "coding-loop-easy",
    "coding-loop-standard",
    "revision-loop",
]
DISTILL_HEADING = "## Distill reusable methodology into skills"
SAVE_TOOL = "mcp__valaris__save_skill"
PROPOSE_TOOL = "mcp__valaris__propose_skill"
EM_DASH = "—"

# The versions each carrier had while the block still said a human reviews.
VERSIONS_BEFORE_THE_REWRITE = {
    "coding-loop": 8,
    "coding-loop-easy": 3,
    "coding-loop-standard": 4,
    "revision-loop": 4,
}


def _collapsed(text: str) -> str:
    return " ".join(text.split()).lower()


def _distill_block(slug: str) -> str:
    template = get_system_template(slug)
    assert template is not None, f"{slug} missing from the catalog"
    prompt = template.content.system_prompt
    rest = prompt[prompt.index(DISTILL_HEADING) :]
    next_heading = rest.find("\n## ", len(DISTILL_HEADING))
    return rest if next_heading == -1 else rest[:next_heading]


# --- the text -------------------------------------------------------------------------


def test_distill_section_names_save_skill_as_the_tool_to_call():
    assert "`save_skill`" in SKILLS_DISTILL_SECTION


def test_distill_section_says_a_runner_save_waits_for_a_member_with_skill_rights():
    text = _collapsed(SKILLS_DISTILL_SECTION)

    assert "workspace member with skill rights" in text
    assert "approv" in text


def test_distill_section_no_longer_says_a_human_reviews_or_authors():
    assert "human" not in SKILLS_DISTILL_SECTION.lower()


def test_distill_section_stays_conditional_on_save_skill_being_granted():
    text = _collapsed(SKILLS_DISTILL_SECTION)

    assert "`save_skill` is in your tool set" in text
    assert "opted out" in text


def test_distill_section_has_no_em_dash():
    assert EM_DASH not in SKILLS_DISTILL_SECTION


def test_distill_section_still_tells_the_agent_to_look_first_and_not_to_wait():
    """Pin, green before the rewrite: the parts of the method that stay true."""
    text = _collapsed(SKILLS_DISTILL_SECTION)

    assert "durable, reusable methodology" in text
    assert "skill.md" in text
    assert "`list_skills`" in text and "`get_skill`" in text
    assert "never wait" in text
    assert "never assume" in text


# --- the carriers ---------------------------------------------------------------------


@pytest.mark.parametrize("slug", DISTILL_SLUGS)
def test_system_prompt_carries_the_rewritten_distill_block(slug: str):
    block = _distill_block(slug)

    assert "`save_skill`" in block, f"{slug}: block does not name save_skill"
    assert "human" not in block.lower(), f"{slug}: block still speaks of a human"
    assert "workspace member with skill rights" in _collapsed(block)


@pytest.mark.parametrize("slug", DISTILL_SLUGS)
def test_templates_grant_save_skill_beside_the_tools_they_already_had(slug: str):
    tools = set(get_system_template(slug).content.tools)

    assert SAVE_TOOL in tools, f"{slug}: names save_skill without granting it"
    assert {
        "mcp__valaris__list_skills",
        "mcp__valaris__get_skill",
        PROPOSE_TOOL,
    } <= tools


@pytest.mark.parametrize("slug", DISTILL_SLUGS)
def test_distill_carriers_bump_their_version_for_the_rewrite(slug: str):
    assert get_system_template(slug).version > VERSIONS_BEFORE_THE_REWRITE[slug]


# --- the board opt-out reaches the new tool -------------------------------------------


def _stored_config(proposals_enabled: bool, tools: list[str]) -> dict:
    return canonicalize_loop_config(
        {
            "enabled": True,
            "loop_prompt": "work the board",
            "tools": list(tools),
            "skills_proposal_enabled": proposals_enabled,
        },
        stored=None,
    )


async def test_get_loop_config_with_proposals_disabled_strips_save_skill_too(
    db_session: AsyncSession, test_workspace: Workspace, test_board: Board
):
    test_board.loop_config = _stored_config(
        False, [OFF_SWITCH_TOOL, SAVE_TOOL, PROPOSE_TOOL, "mcp__valaris__get_skill"]
    )
    await db_session.flush()

    served = await BoardService(db_session).get_loop_config(
        test_board.id, test_workspace.id
    )

    assert served["tools"] == [OFF_SWITCH_TOOL, "mcp__valaris__get_skill"]
    # Only the served copy narrows: the stored grant is there for when the
    # switch flips back.
    assert SAVE_TOOL in test_board.loop_config["tools"]


async def test_get_loop_config_with_proposals_enabled_keeps_save_skill(
    db_session: AsyncSession, test_workspace: Workspace, test_board: Board
):
    """Pin, green before the change."""
    test_board.loop_config = _stored_config(True, [OFF_SWITCH_TOOL, SAVE_TOOL])
    await db_session.flush()

    served = await BoardService(db_session).get_loop_config(
        test_board.id, test_workspace.id
    )

    assert SAVE_TOOL in served["tools"]
