# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4 review fix: the distill stratum covers all three tool situations.

RED phase. The block said "if `save_skill` is not in your tool set, this
board has opted out". That is false for a runner pinned to an MCP release
without `save_skill`: its board still grants `propose_skill`, and the method
would be dropped into a log note for nothing. The three situations:

    `save_skill` granted                          use it
    no `save_skill`, `propose_skill` granted      propose the whole bundle
    neither granted                               the board opted out: log note

Assertions are on tool names and short phrases, with whitespace collapsed,
so a reworded or reflowed block does not fail them.
"""

import re

import pytest

from app.services.loop_templates import get_system_template
from app.services.loop_templates._types import SKILLS_DISTILL_SECTION

DISTILL_SLUGS = [
    "coding-loop",
    "coding-loop-easy",
    "coding-loop-standard",
    "revision-loop",
]
DISTILL_HEADING = "## Distill reusable methodology into skills"

_CLAUSE_END = re.compile(r"[.;]\s")
# A clause that speaks for both tools says so with one of these.
_BOTH_TOOLS_ABSENT = re.compile(r"neither|either|both|`propose_skill`")
_WHOLE_BUNDLE = re.compile(r"(whole|entire|complete|full) bundle")


def _collapsed(text: str) -> str:
    return " ".join(text.split()).lower()


def _clauses_saying_opted_out(text: str) -> list[str]:
    return [
        clause
        for clause in _CLAUSE_END.split(_collapsed(text))
        if "opted out" in clause
    ]


def _distill_block(slug: str) -> str:
    template = get_system_template(slug)
    assert template is not None, f"{slug} missing from the catalog"
    prompt = template.content.system_prompt
    rest = prompt[prompt.index(DISTILL_HEADING) :]
    next_heading = rest.find("\n## ", len(DISTILL_HEADING))
    return rest if next_heading == -1 else rest[:next_heading]


def test_distill_section_with_save_skill_granted_says_to_use_it():
    """Pin, green before the fix."""
    text = _collapsed(SKILLS_DISTILL_SECTION)

    assert "`save_skill` is in your tool set" in text
    assert "`board_id`" in text


def test_distill_section_without_save_skill_names_propose_skill_as_the_fallback():
    assert "`propose_skill`" in SKILLS_DISTILL_SECTION


def test_distill_section_says_propose_skill_takes_the_whole_bundle():
    """`save_skill` takes only the changed files; a runner falling back must
    not carry that habit over to the tool that has no base to merge onto."""
    text = _collapsed(SKILLS_DISTILL_SECTION)

    assert "`propose_skill`" in text
    assert _WHOLE_BUNDLE.search(text), text


def test_distill_section_with_neither_tool_says_opted_out_and_log_note():
    opted_out = _clauses_saying_opted_out(SKILLS_DISTILL_SECTION)

    assert opted_out, "the block no longer says what an opted-out board means"
    assert any("log note" in clause for clause in opted_out), opted_out
    assert all(_BOTH_TOOLS_ABSENT.search(clause) for clause in opted_out), opted_out


def test_distill_section_does_not_read_a_missing_save_skill_alone_as_opted_out():
    for clause in _clauses_saying_opted_out(SKILLS_DISTILL_SECTION):
        assert not clause.startswith("if it is not"), clause
        assert not re.search(r"`save_skill` is (not|absent)[^`]*opted out", clause), clause
        assert _BOTH_TOOLS_ABSENT.search(clause), clause


def test_distill_section_orders_save_then_propose_then_opted_out():
    text = _collapsed(SKILLS_DISTILL_SECTION)

    assert "`propose_skill`" in text
    assert (
        text.index("`save_skill`")
        < text.index("`propose_skill`")
        < text.index("opted out")
    )


def test_distill_section_fallback_keeps_the_wording_free_of_a_human():
    """Pin, green before the fix."""
    assert "human" not in SKILLS_DISTILL_SECTION.lower()
    assert "—" not in SKILLS_DISTILL_SECTION


@pytest.mark.parametrize("slug", DISTILL_SLUGS)
def test_system_prompt_distill_block_carries_the_propose_skill_fallback(slug: str):
    block = _collapsed(_distill_block(slug))

    assert "`propose_skill`" in block, f"{slug}: block does not name the fallback"
    assert _WHOLE_BUNDLE.search(block), f"{slug}: fallback does not ask for the whole bundle"
