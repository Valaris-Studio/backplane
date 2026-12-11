# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: where the new tools sit, what they cost on the wire, and the release.

Measured before SKX-4 (2026-11-29, backplane-mcp 0.9.5, same method as
test_wire_budget.py): 143 live tools, 97,015 B full listing against the
100,000 B ceiling; default hand 58 tools, 45,478 B against 46,000 B. Neither
ceiling moves and no unrelated description is shortened to make room, so
`save_skill` does not fit in the default hand (522 B of headroom): it sits
behind the `skills` toolset with `restore_skill`, and the instructions and
prompts tell the agent to enable that toolset first. The `get_skill`
additions stay in the default hand and must fit the existing headroom.
"""
from __future__ import annotations

import ast
import inspect
import re
import tomllib
from pathlib import Path

import pytest

from valaris_mcp.catalog import (
    DEPRECATION_REMOVAL_VERSION,
    TOOL_META,
    deprecated_aliases,
    live_tool_names,
    tool_annotations,
)
from valaris_mcp.server import mcp, server_version
from valaris_mcp.toolsets import (
    DEFAULT,
    DEFAULT_INCLUSIONS,
    default_hand,
    resolve_hand,
    tools_in_toolset,
)

from .skx4_support import registered_tool, wire_tool
from .test_wire_budget import (
    DEFAULT_HAND_BYTE_CEILING,
    DESCRIPTION_CHAR_CAP,
    FULL_LISTING_BYTE_CEILING,
)

pytestmark = pytest.mark.anyio

MCP_SERVER_DIR = Path(__file__).resolve().parents[1]
REPO_ROOT = MCP_SERVER_DIR.parent
# The release that introduced save_skill, and the one now being shipped.
SKX4_RELEASE = "0.10.0"
CURRENT_RELEASE = "0.10.4"
RUNNER_QUALIFIED_RELEASE = "0.10.3"
NEW_TOOLS = ("save_skill", "restore_skill")
CHANGED_TOOLS = ("get_skill", "propose_skill", "set_skill_binding", "remove_skill_binding")


def _skills_category_tools() -> list[str]:
    return sorted(name for name, meta in TOOL_META.items() if meta.category == "skills")


def _compact_bytes(tool) -> int:
    return len(tool.model_dump_json(exclude_none=True, by_alias=True))


def _require_new_tools() -> None:
    for name in NEW_TOOLS:
        registered_tool(name)


# ---------- catalog and toolsets ----------


@pytest.mark.parametrize("name", NEW_TOOLS)
def test_new_skill_tool_is_a_live_write_in_the_skills_category(name: str):
    registered_tool(name)
    meta = TOOL_META[name]
    assert meta.category == "skills"
    assert meta.kind == "write"
    assert meta.deprecated_for is None
    assert name in live_tool_names()
    assert name in tools_in_toolset("skills")
    assert name in tools_in_toolset("autonomous-operations")


def test_save_skill_is_in_the_default_hand_and_its_toolsets():
    registered_tool("save_skill")
    assert "save_skill" in DEFAULT_INCLUSIONS
    assert "save_skill" in default_hand()
    assert "save_skill" in tools_in_toolset("skills")
    assert "save_skill" in tools_in_toolset("autonomous-operations")


def test_enabling_the_skills_toolset_brings_both_authoring_tools_into_the_hand():
    _require_new_tools()
    widened = resolve_hand([DEFAULT, "skills"])
    assert set(NEW_TOOLS) <= widened
    assert set(NEW_TOOLS) & resolve_hand([DEFAULT]) == {"save_skill"}


def test_save_skill_is_not_annotated_destructive():
    # A save always adds a version: the previous one stays restorable.
    registered_tool("save_skill")
    annotations = tool_annotations("save_skill", TOOL_META["save_skill"])
    assert annotations.readOnlyHint is False
    assert annotations.destructiveHint is False


def test_restore_skill_stays_behind_the_skills_toolset():
    registered_tool("restore_skill")
    assert "restore_skill" not in DEFAULT_INCLUSIONS
    assert "restore_skill" not in default_hand()
    assert "restore_skill" in tools_in_toolset("skills")


def test_the_default_hand_gains_only_save_skill_from_skill_authoring():
    _require_new_tools()
    assert default_hand() & set(_skills_category_tools()) == {
        "list_skills",
        "get_skill",
        "save_skill",
    }


def test_no_install_skill_tool_exists():
    # Pin: agents write the files get_skill returns; the server never does.
    assert "install_skill" not in mcp._tool_manager._tools
    assert "install_skill" not in TOOL_META


# ---------- no skills tool touches the filesystem ----------

_FILESYSTEM_MODULES = {"os", "pathlib", "shutil", "tempfile", "io", "subprocess", "glob"}
_FILESYSTEM_CALLS = {"open"}
_FILESYSTEM_ATTRIBUTES = {
    "write_text",
    "write_bytes",
    "read_text",
    "read_bytes",
    "mkdir",
    "makedirs",
    "unlink",
    "rmtree",
    "rename",
    "replace",
    "touch",
}


def test_every_skills_tool_is_defined_in_the_skills_module():
    # The source scan below is only complete if no skills tool lives elsewhere.
    _require_new_tools()
    elsewhere = {
        name: mcp._tool_manager._tools[name].fn.__module__
        for name in _skills_category_tools()
        if mcp._tool_manager._tools[name].fn.__module__ != "valaris_mcp.tools.skills"
    }
    assert not elsewhere, elsewhere


def test_the_skills_module_has_no_filesystem_access():
    _require_new_tools()
    import valaris_mcp.tools.skills as skills_module

    tree = ast.parse(inspect.getsource(skills_module))
    offences: list[str] = []
    for node in ast.walk(tree):
        if isinstance(node, ast.Import):
            offences += [a.name for a in node.names if a.name.split(".")[0] in _FILESYSTEM_MODULES]
        elif isinstance(node, ast.ImportFrom):
            if (node.module or "").split(".")[0] in _FILESYSTEM_MODULES:
                offences.append(node.module)
        elif isinstance(node, ast.Call):
            callee = node.func
            if isinstance(callee, ast.Name) and callee.id in _FILESYSTEM_CALLS:
                offences.append(f"{callee.id}() line {node.lineno}")
            if isinstance(callee, ast.Attribute) and callee.attr in _FILESYSTEM_ATTRIBUTES:
                offences.append(f".{callee.attr}() line {node.lineno}")
    assert not offences, f"tools/skills.py reaches the filesystem: {offences}"


# ---------- wire budget, with the new tools on the wire ----------


@pytest.mark.parametrize("name", NEW_TOOLS + CHANGED_TOOLS)
async def test_new_or_changed_skill_tool_description_fits_the_char_cap(name: str):
    description = (await wire_tool(name)).description or ""
    assert description.strip()
    assert len(description) <= DESCRIPTION_CHAR_CAP, f"{name}: {len(description)} chars"
    assert "Args:" not in description, "parameter prose belongs in the schema, not the summary"


async def test_full_listing_still_fits_its_ceiling_with_the_new_skill_tools():
    _require_new_tools()
    assert FULL_LISTING_BYTE_CEILING == 100_000, "the ceiling is not raised for SKX-4"
    live = set(live_tool_names())
    total = sum(_compact_bytes(tool) for tool in await mcp.list_tools() if tool.name in live)
    assert total <= FULL_LISTING_BYTE_CEILING, f"tools/list is {total} B"


async def test_default_hand_still_fits_its_ceiling_with_the_get_skill_additions():
    assert {"history", "before_version", "diff_from"} <= set(
        registered_tool("get_skill").parameters.get("properties", {})
    ), "get_skill has not gained history and diff yet"
    assert DEFAULT_HAND_BYTE_CEILING == 46_000, "the ceiling is not raised for SKX-4"
    hand = default_hand()
    assert "get_skill" in hand
    total = sum(_compact_bytes(tool) for tool in await mcp.list_tools() if tool.name in hand)
    assert total <= DEFAULT_HAND_BYTE_CEILING, f"default hand tools/list is {total} B"


# ---------- the current release, and the 0.10.0 notes ----------


def _version_tuple(version: str) -> tuple[int, ...]:
    return tuple(int(part) for part in version.split("."))


def test_package_version_is_the_current_release():
    project = tomllib.loads((MCP_SERVER_DIR / "pyproject.toml").read_text())["project"]
    assert project["version"] == CURRENT_RELEASE


def test_server_reports_the_current_release():
    # get_server_info reads the INSTALLED distribution: after bumping
    # pyproject.toml, refresh the lock and the editable install
    # (`uv lock && uv sync --frozen --extra dev`, or run through `uv run`).
    assert server_version() == CURRENT_RELEASE


def test_lockfile_records_the_current_release_for_the_package_itself():
    lock = tomllib.loads((MCP_SERVER_DIR / "uv.lock").read_text())
    own = [package for package in lock["package"] if package["name"] == "backplane-mcp"]
    assert [package["version"] for package in own] == [CURRENT_RELEASE]


def _changelog_section(text: str, heading: re.Match) -> str:
    following = re.search(r"^## \[?\d+\.\d+\.\d+", text[heading.end() :], re.MULTILINE)
    return text[heading.end() : heading.end() + following.start() if following else len(text)]


def test_changelog_leads_with_the_current_release():
    text = (MCP_SERVER_DIR / "CHANGELOG.md").read_text()
    newest = re.search(r"^## \[?(\d+\.\d+\.\d+)\]?", text, re.MULTILINE)
    assert newest and newest.group(1) == CURRENT_RELEASE, newest and newest.group(0)


def test_skx4_release_notes_name_the_new_tools():
    text = (MCP_SERVER_DIR / "CHANGELOG.md").read_text()
    heading = re.search(rf"^## \[?{re.escape(SKX4_RELEASE)}\]?", text, re.MULTILINE)
    assert heading, f"CHANGELOG.md has no {SKX4_RELEASE} entry"
    section = _changelog_section(text, heading)
    for name in ("save_skill", "restore_skill", "get_skill", "propose_skill"):
        assert name in section, f"{SKX4_RELEASE} notes do not mention {name}"
    assert "skill_from_thread" in section
    assert "improve_skill" in section


def test_retained_deprecated_aliases_are_removed_or_postponed_past_the_current_release():
    # catalog.py: the release that reaches DEPRECATION_REMOVAL_VERSION either
    # deletes the aliases or postpones the removal one minor.
    if deprecated_aliases():
        assert _version_tuple(DEPRECATION_REMOVAL_VERSION) > _version_tuple(CURRENT_RELEASE)


def test_runner_pins_the_qualified_pypi_release():
    assert _version_tuple(RUNNER_QUALIFIED_RELEASE) <= _version_tuple(CURRENT_RELEASE)
    changelog = (MCP_SERVER_DIR / "CHANGELOG.md").read_text()
    version = re.escape(RUNNER_QUALIFIED_RELEASE)
    assert re.search(rf"^## \[{version}\] - \d{{4}}-\d{{2}}-\d{{2}}$", changelog, re.MULTILINE)
    launch_config = (REPO_ROOT / "runner" / "internal" / "tui" / "mcpconfig.go").read_text()
    pins = re.findall(r'"backplane-mcp==([^"]+)"', launch_config)
    assert pins and set(pins) == {RUNNER_QUALIFIED_RELEASE}, pins
