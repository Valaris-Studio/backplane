# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKILL.md manifest: frontmatter parsing and the guidance-vs-hand lint.

The SKILL.md format is an open standard, so the frontmatter is read as real
YAML and judged leniently: `parse_manifest` is the ONE place that knows what
is rejected (no frontmatter, an oversized block, unreadable YAML, anchors and
aliases, a missing or non-string `name` or `description`, text in them the
database cannot carry, an overlong `name`). Everything else a skill from the
wider ecosystem may carry is accepted and reported as a warning.

Backplane defines exactly ONE key of its own, `toolsets`: an optional list of
MCP toolset ids naming the hand the playbook plays in. Toolsets ENFORCE (the
server lists and allows tools), skills GUIDE: a declaration never restricts
tools on any client; it lets the platform warn when the prose and the hand
disagree.

Pure functions only (no DB), so catalog entries can derive their toolsets
from their own frontmatter without importing the service layer.
"""

import re
from dataclasses import dataclass

import yaml

from app.exceptions import PayloadTooLargeError, ValidationError
from app.services.skills.file_entries import text_contents
from app.services.skills.toolsets import (
    ALL_TOOLS,
    TOOLSET_IDS,
    known_toolset_ids,
    tools_for_known,
)

TOOLSETS_KEY = "toolsets"

# Frontmatter is a few lines of metadata; the cap bounds what the YAML reader
# is ever asked to build.
MAX_FRONTMATTER_BYTES = 64 * 1024
# Database width of the mirrored `skills.name`: the only hard limit.
MAX_NAME_CHARS = 255
# Agent Skills specification limits. Real skills exceed them, so they warn.
SPEC_MAX_NAME_CHARS = 64
SPEC_MAX_DESCRIPTION_CHARS = 1024
SPEC_KEYS = frozenset(
    {"name", "description", "license", "compatibility", "metadata", "allowed-tools"}
)
MAX_UNKNOWN_KEYS_NAMED = 10
_MERGE_KEY_TAG = "tag:yaml.org,2002:merge"

# A BOM and leading blank lines are skipped for PARSING only: editors add
# them, YAML readers ignore them, and the stored file keeps every byte.
_FRONTMATTER_OPENING = re.compile(r"\A﻿?(?:[ \t]*\r?\n)*---[ \t]*\r?\n")
# Only a `---` alone on its line closes the block, never one inside a value.
_FRONTMATTER_CLOSING = re.compile(r"^---[ \t]*\r?$", re.MULTILINE)

# `mcp__valaris__get_card` or a bare whole-word `get_card`. The prefix rides
# inside the match so the name is not a "word" on its own (`__` is a word
# character); longest names first so the alternation never settles on a
# shorter tool that is a prefix of a longer one.
_TOOL_REFERENCE = re.compile(
    r"\b(?:mcp__valaris__)?("
    + "|".join(re.escape(name) for name in sorted(ALL_TOOLS, key=len, reverse=True))
    + r")\b"
)


@dataclass(frozen=True)
class SkillManifest:
    name: str
    description: str
    # As written (de-duplicated): the taxonomy changes with a deploy, so an id
    # is judged known when it is resolved, not when it is stored.
    declared_toolsets: list[str]
    warnings: list[str]
    # The `license` key as written; None when absent or not a string.
    license: str | None = None

    @property
    def toolsets(self) -> list[str]:
        return known_toolset_ids(self.declared_toolsets)


class _FrontmatterLoader(yaml.SafeLoader):
    """SafeLoader without anchors, aliases or merge keys.

    They let a few hundred bytes describe gigabytes (each level referring to
    the one before many times over). Refusing them as the events arrive means
    the loader never builds, let alone expands, such a document.
    """

    def compose_node(self, parent, index):
        event = self.peek_event()
        if isinstance(event, yaml.AliasEvent) or event.anchor is not None:
            raise _references_not_supported()
        return super().compose_node(parent, index)

    def flatten_mapping(self, node):
        # Flattening exists only for merge keys, so without one it is a no-op.
        if any(key.tag == _MERGE_KEY_TAG for key, _ in node.value):
            raise _references_not_supported()


def _references_not_supported() -> ValidationError:
    return ValidationError(
        "SKILL.md frontmatter uses a YAML anchor, alias or merge key (&name, "
        "*name, <<), which are not supported"
    )


def _load_frontmatter(content: str) -> dict:
    opening = _FRONTMATTER_OPENING.match(content)
    if opening is None:
        raise ValidationError("SKILL.md must open with YAML frontmatter")
    closing = _FRONTMATTER_CLOSING.search(content, opening.end())
    if closing is None:
        raise ValidationError("SKILL.md frontmatter is not closed with ---")
    block = content[opening.end() : closing.start()]
    if len(block.encode("utf-8", "surrogatepass")) > MAX_FRONTMATTER_BYTES:
        raise PayloadTooLargeError(
            f"SKILL.md frontmatter exceeds {MAX_FRONTMATTER_BYTES} bytes"
        )
    try:
        frontmatter = yaml.load(block, Loader=_FrontmatterLoader)  # noqa: S506
    # Beyond YAMLError: an impossible date (`2024-13-45`) raises ValueError
    # and runaway nesting raises RecursionError inside the loader.
    except (yaml.YAMLError, ValueError, RecursionError) as error:
        raise ValidationError(
            f"SKILL.md frontmatter is not valid YAML: {_yaml_problem(error)}"
        ) from error
    if not isinstance(frontmatter, dict):
        raise ValidationError(
            "SKILL.md frontmatter must be a YAML mapping of keys to values"
        )
    return frontmatter


def _yaml_problem(error: Exception) -> str:
    """One line: PyYAML's own message quotes the source over several."""
    problem = getattr(error, "problem", None) or " ".join(str(error).split())
    mark = getattr(error, "problem_mark", None)
    return f"{problem} (line {mark.line + 1})" if mark else problem


def _has_lone_surrogate(text: str) -> bool:
    """A YAML escape for half a surrogate pair yields text that neither the
    database driver nor a JSON response can encode."""
    return any("\ud800" <= char <= "\udfff" for char in text)


def _has_control_character(text: str) -> bool:
    return any(char < " " and char not in "\t\n\r" for char in text)


def _required_text(frontmatter: dict, key: str) -> str:
    value = frontmatter.get(key)
    if not isinstance(value, str) or not value.strip():
        raise ValidationError(
            f"SKILL.md frontmatter requires a non-empty string {key}"
        )
    if _has_control_character(value):
        raise ValidationError(
            f"SKILL.md frontmatter {key} contains a control character"
        )
    if _has_lone_surrogate(value):
        raise ValidationError(
            f"SKILL.md frontmatter {key} contains half of a surrogate pair"
        )
    return value.strip()


def _unknown_keys_warning(frontmatter: dict) -> str | None:
    unknown = [
        str(key)
        for key in frontmatter
        if key not in SPEC_KEYS and key != TOOLSETS_KEY
    ]
    if not unknown:
        return None
    # A warning is echoed in the response, so a key must be encodable too.
    if any(_has_lone_surrogate(key) for key in unknown):
        raise ValidationError(
            "A SKILL.md frontmatter key contains half of a surrogate pair"
        )
    named = ", ".join(unknown[:MAX_UNKNOWN_KEYS_NAMED])
    unnamed_count = len(unknown) - MAX_UNKNOWN_KEYS_NAMED
    and_more = f" and {unnamed_count} more" if unnamed_count > 0 else ""
    return (
        "Frontmatter has keys outside the Agent Skills specification: "
        f"{named}{and_more}."
    )


def _declared_toolsets(value: object) -> list[str]:
    """A YAML list, or the plain string `cards, notes`. Ids only: anything
    else in the value is not a toolset and declares nothing."""
    if isinstance(value, str):
        value = value.split(",")
    if not isinstance(value, list):
        return []
    return list(
        dict.fromkeys(
            item.strip() for item in value if isinstance(item, str) and item.strip()
        )
    )


def parse_manifest(content: str) -> SkillManifest:
    frontmatter = _load_frontmatter(content)
    name = _required_text(frontmatter, "name")
    description = _required_text(frontmatter, "description")
    if len(name) > MAX_NAME_CHARS:
        raise ValidationError(
            f"SKILL.md frontmatter name is limited to {MAX_NAME_CHARS} characters"
        )
    declared_toolsets = _declared_toolsets(frontmatter.get(TOOLSETS_KEY))
    declared_license = frontmatter.get("license")

    warnings = []
    if len(name) > SPEC_MAX_NAME_CHARS:
        warnings.append(
            f"The name is {len(name)} characters long; the Agent Skills "
            f"specification allows {SPEC_MAX_NAME_CHARS}."
        )
    if len(description) > SPEC_MAX_DESCRIPTION_CHARS:
        warnings.append(
            f"The description is {len(description)} characters long; the Agent "
            f"Skills specification allows {SPEC_MAX_DESCRIPTION_CHARS}."
        )
    if unknown_keys_warning := _unknown_keys_warning(frontmatter):
        warnings.append(unknown_keys_warning)
    known = known_toolset_ids(declared_toolsets)
    unknown = [toolset for toolset in declared_toolsets if toolset not in known]
    if unknown:
        warnings.append(
            f"Unknown toolset id(s) {', '.join(unknown)} are ignored; "
            f"valid ids: {', '.join(TOOLSET_IDS)}."
        )
    return SkillManifest(
        name=name,
        description=description,
        declared_toolsets=declared_toolsets,
        warnings=warnings,
        license=declared_license if isinstance(declared_license, str) else None,
    )


def lint_prose_against_toolsets(files: list[dict], toolsets: list[str]) -> list[str]:
    """Tool names the bundle's prose references outside the declared hand,
    sorted and de-duplicated. Nothing declared ⇒ nothing to check ⇒ []."""
    if not toolsets:
        return []
    allowed = tools_for_known(toolsets)
    referenced: set[str] = set()
    for prose in text_contents(files):
        referenced.update(_TOOL_REFERENCE.findall(prose))
    return sorted(referenced - allowed)
