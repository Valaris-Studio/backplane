# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-5: lenient bundle validation.

A small reject set (422): no frontmatter, YAML that does not parse or is not a
mapping, `name` or `description` missing, not a string or empty, `name` over
255 characters. Everything else is accepted and reported in a returned
`warnings: list[str]` on the three routes that take a bundle (create skill,
add version, propose). Warnings are returned, never stored.

A `name` that differs from the slug is NOT a warning: the slug is the
directory name and `name` is a display name by convention (the catalog and
every existing skill do this). The mismatch is handled at export, in SKX-7.
"""

from pathlib import Path

import pytest
from httpx import AsyncClient

from app.models.workspace import Workspace
from app.services.skills.catalog import get_catalog_entry
from tests.routers.skills.skx5_support import (
    EM_DASH,
    PROPOSALS_URL,
    SKILLS_URL,
    assert_warning_names,
    create_skill,
    error_detail,
    fixture_bundle,
    get_version,
    list_item,
    manifest_bundle,
    post_skill,
    warnings_of,
)

BACKEND_ROOT = Path(__file__).resolve().parents[3]

CLEAN_FRONTMATTER = (
    "name: review-ritual\n"
    "description: Reviews pull requests.\n"
    "license: MIT\n"
    "compatibility: Needs git on the PATH.\n"
    "metadata:\n"
    "  author: valaris\n"
    "  version: '1.0.0'\n"
    "allowed-tools: Read Grep\n"
    "toolsets: [cards]\n"
)


# --- reject set ---------------------------------------------------------------


@pytest.mark.parametrize(
    "frontmatter",
    [
        pytest.param("name: review-ritual\ndescription: [unclosed, flow", id="unclosed_flow_sequence"),
        pytest.param('name: review-ritual\ndescription: "unterminated quote', id="unterminated_quote"),
        pytest.param("name: review-ritual\ndescription: one: two", id="mapping_value_in_plain_scalar"),
        pytest.param("name: review-ritual\n\tdescription: tab indented", id="tab_indentation"),
    ],
)
async def test_create_skill_rejects_unparseable_yaml(
    client: AsyncClient, test_workspace: Workspace, frontmatter: str
):
    response = await post_skill(client, "review-ritual", manifest_bundle(frontmatter))

    assert response.status_code == 422, response.text
    assert "yaml" in error_detail(response)
    assert (await client.get(f"{SKILLS_URL}/review-ritual")).status_code == 404


@pytest.mark.parametrize(
    "frontmatter",
    [
        pytest.param("- name\n- description", id="sequence"),
        pytest.param("just a sentence", id="scalar"),
    ],
)
async def test_create_skill_rejects_frontmatter_that_is_not_a_mapping(
    client: AsyncClient, test_workspace: Workspace, frontmatter: str
):
    response = await post_skill(client, "review-ritual", manifest_bundle(frontmatter))

    assert response.status_code == 422, response.text
    assert "mapping" in error_detail(response)


@pytest.mark.parametrize(
    ("frontmatter", "field"),
    [
        pytest.param("name: 123\ndescription: Reviews.", "name", id="name_integer"),
        pytest.param("name: true\ndescription: Reviews.", "name", id="name_boolean"),
        pytest.param("name: [review, ritual]\ndescription: Reviews.", "name", id="name_sequence"),
        pytest.param("name: {a: b}\ndescription: Reviews.", "name", id="name_mapping"),
        pytest.param("name: ~\ndescription: Reviews.", "name", id="name_null"),
        pytest.param("name: review-ritual\ndescription: 42", "description", id="description_integer"),
        pytest.param("name: review-ritual\ndescription: [a, b]", "description", id="description_sequence"),
        pytest.param("name: review-ritual\ndescription: {a: b}", "description", id="description_mapping"),
        pytest.param("name: review-ritual\ndescription: null", "description", id="description_null"),
    ],
)
async def test_create_skill_rejects_non_string_name_or_description(
    client: AsyncClient, test_workspace: Workspace, frontmatter: str, field: str
):
    response = await post_skill(client, "review-ritual", manifest_bundle(frontmatter))

    assert response.status_code == 422, response.text
    assert field in error_detail(response)


async def test_create_skill_rejects_name_over_255_characters(
    client: AsyncClient, test_workspace: Workspace
):
    response = await post_skill(
        client, "long-name", manifest_bundle(f"name: {'n' * 256}\ndescription: Reviews.")
    )

    assert response.status_code == 422, response.text
    detail = error_detail(response)
    assert "name" in detail
    assert "255" in detail


async def test_create_skill_accepts_name_of_exactly_255_characters(
    client: AsyncClient, test_workspace: Workspace
):
    name = "n" * 255

    data = await create_skill(
        client, "long-name", manifest_bundle(f"name: {name}\ndescription: Reviews.")
    )

    assert data["name"] == name
    assert_warning_names(warnings_of(data), "64")


async def test_create_skill_version_rejects_unparseable_yaml(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, "review-ritual", manifest_bundle(CLEAN_FRONTMATTER))

    response = await client.post(
        f"{SKILLS_URL}/review-ritual/versions",
        json={"files": manifest_bundle("name: review-ritual\ndescription: [unclosed, flow")},
    )

    assert response.status_code == 422, response.text
    assert "yaml" in error_detail(response)


async def test_propose_skill_rejects_unparseable_yaml(
    agent_client: AsyncClient, test_workspace: Workspace
):
    response = await agent_client.post(
        PROPOSALS_URL,
        json={
            "slug": "review-ritual",
            "files": manifest_bundle("name: review-ritual\ndescription: [unclosed, flow"),
        },
    )

    assert response.status_code == 422, response.text
    assert "yaml" in error_detail(response)


# Already 422 today; pinned so the YAML reader keeps rejecting them.
@pytest.mark.parametrize(
    ("content", "needle"),
    [
        pytest.param("# Just a heading\n", "frontmatter", id="no_frontmatter"),
        pytest.param("---\nname: x\ndescription: never closed\n", "frontmatter", id="unclosed_frontmatter"),
        pytest.param("---\ndescription: Reviews.\n---\n\nbody\n", "name", id="name_missing"),
        pytest.param('---\nname: ""\ndescription: Reviews.\n---\n\nbody\n', "name", id="name_empty"),
        pytest.param("---\nname: review-ritual\n---\n\nbody\n", "description", id="description_missing"),
        pytest.param('---\nname: review-ritual\ndescription: ""\n---\n\nbody\n', "description", id="description_empty"),
    ],
)
async def test_create_skill_still_rejects_missing_frontmatter_or_required_field(
    client: AsyncClient, test_workspace: Workspace, content: str, needle: str
):
    response = await post_skill(client, "review-ritual", [{"path": "SKILL.md", "content": content}])

    assert response.status_code == 422, response.text
    assert needle in error_detail(response)


# --- warnings: accepted, and the text names the problem -----------------------


async def test_create_skill_clean_bundle_returns_empty_warnings(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(client, "review-ritual", manifest_bundle(CLEAN_FRONTMATTER))

    assert warnings_of(data) == []


async def test_create_skill_display_name_differing_from_slug_is_not_a_warning(
    client: AsyncClient, test_workspace: Workspace, make_files
):
    data = await create_skill(client, "code-review-ritual", make_files())

    assert data["name"] == "Code Review Ritual"
    assert warnings_of(data) == []


@pytest.mark.parametrize(
    "catalog_id",
    [
        "commit-message-conventions",
        "pr-description-conventions",
        "board-hygiene-for-agents",
        "release-checklist",
    ],
)
async def test_create_skill_catalog_style_bundle_returns_empty_warnings(
    client: AsyncClient, test_workspace: Workspace, catalog_id: str
):
    entry = get_catalog_entry(catalog_id)
    files = [{"path": f.path, "content": f.content} for f in entry.files]

    data = await create_skill(client, catalog_id, files)

    assert data["name"] == entry.name
    assert data["name"] != catalog_id
    assert warnings_of(data) == []


async def test_create_skill_toolsets_as_plain_comma_string_still_resolve_to_both(
    client: AsyncClient, test_workspace: Workspace
):
    # Under YAML this value is one string, not a list; it must keep splitting.
    data = await create_skill(
        client,
        "review-ritual",
        manifest_bundle("name: review-ritual\ndescription: Reviews.\ntoolsets: cards, notes"),
    )

    assert data["toolsets"] == ["cards", "notes"]
    assert (await get_version(client, "review-ritual"))["toolsets"] == ["cards", "notes"]
    assert (await list_item(client, "review-ritual"))["toolsets"] == ["cards", "notes"]
    assert data.get("warnings", []) == []


async def test_create_skill_warns_on_name_over_64_characters(
    client: AsyncClient, test_workspace: Workspace
):
    name = "n" * 65

    data = await create_skill(client, name, manifest_bundle(f"name: {name}\ndescription: Reviews."))

    assert data["name"] == name
    assert_warning_names(warnings_of(data), "name", "64")


async def test_create_skill_name_of_exactly_64_characters_has_no_length_warning(
    client: AsyncClient, test_workspace: Workspace
):
    name = "n" * 64

    data = await create_skill(client, name, manifest_bundle(f"name: {name}\ndescription: Reviews."))

    assert warnings_of(data) == []


async def test_create_skill_warns_on_description_over_1024_characters(
    client: AsyncClient, test_workspace: Workspace
):
    description = "d" * 1025

    data = await create_skill(
        client, "review-ritual", manifest_bundle(f"name: review-ritual\ndescription: {description}")
    )

    assert data["description"] == description
    assert_warning_names(warnings_of(data), "description", "1024")


async def test_create_skill_description_of_exactly_1024_characters_has_no_warning(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(
        client, "review-ritual", manifest_bundle(f"name: review-ritual\ndescription: {'d' * 1024}")
    )

    assert warnings_of(data) == []


async def test_create_skill_warns_on_each_unknown_frontmatter_key(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(
        client,
        "review-ritual",
        manifest_bundle(
            "name: review-ritual\ndescription: Reviews.\n"
            "requires:\n  mcp: [rube]\n"
            "owner-team: platform\n"
        ),
    )

    warnings = warnings_of(data)
    assert_warning_names(warnings, "requires")
    assert_warning_names(warnings, "owner-team")


async def test_create_skill_warns_on_unknown_toolset_id_and_ignores_it(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(
        client,
        "review-ritual",
        manifest_bundle(
            "name: review-ritual\ndescription: Reviews.\ntoolsets: [cards, not-a-toolset]"
        ),
    )

    assert_warning_names(warnings_of(data), "not-a-toolset")
    assert data["toolsets"] == ["cards"]
    assert (await get_version(client, "review-ritual"))["toolsets"] == ["cards"]
    assert (await list_item(client, "review-ritual"))["toolsets"] == ["cards"]


async def test_create_skill_warnings_are_plain_sentences_without_em_dashes(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(
        client,
        "review-ritual",
        manifest_bundle(
            f"name: {'N' * 65}\ndescription: {'d' * 1025}\n"
            "requires:\n  mcp: [rube]\ntoolsets: [not-a-toolset]\n"
        ),
    )

    warnings = warnings_of(data)
    assert len(warnings) >= 4, warnings
    for warning in warnings:
        assert EM_DASH not in warning, warning
        assert "\n" not in warning, warning
        assert warning.strip() == warning and warning, warning
    assert len(set(warnings)) == len(warnings), warnings


async def test_create_skill_version_returns_warnings(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, "review-ritual", manifest_bundle(CLEAN_FRONTMATTER))

    response = await client.post(
        f"{SKILLS_URL}/review-ritual/versions",
        json={
            "files": manifest_bundle(
                "name: Renamed Ritual\ndescription: Reviews.\nrequires:\n  mcp: [rube]\n"
            )
        },
    )

    assert response.status_code == 201, response.text
    warnings = warnings_of(response.json())
    assert_warning_names(warnings, "requires")
    assert len(warnings) == 1, warnings


async def test_create_skill_version_clean_bundle_returns_empty_warnings(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, "review-ritual", manifest_bundle(CLEAN_FRONTMATTER))

    response = await client.post(
        f"{SKILLS_URL}/review-ritual/versions",
        json={"files": manifest_bundle(CLEAN_FRONTMATTER, body="## Steps\n\n1. Read it thrice.\n")},
    )

    assert response.status_code == 201, response.text
    assert warnings_of(response.json()) == []


async def test_propose_skill_returns_warnings(
    agent_client: AsyncClient, test_workspace: Workspace
):
    response = await agent_client.post(
        PROPOSALS_URL,
        json={
            "slug": "review-ritual",
            "files": manifest_bundle(
                "name: Review Ritual\ndescription: Reviews.\ntoolsets: [cards, not-a-toolset]"
            ),
        },
    )

    assert response.status_code == 201, response.text
    warnings = warnings_of(response.json())
    assert_warning_names(warnings, "not-a-toolset")
    assert len(warnings) == 1, warnings


async def test_get_skill_and_version_reads_do_not_carry_bundle_warnings(
    client: AsyncClient, test_workspace: Workspace, make_files
):
    created = await create_skill(
        client, "code-review-ritual", make_files(extra_frontmatter="requires:\n  mcp: [rube]")
    )
    assert warnings_of(created)

    # Warnings describe one write and are not stored, so a later read has
    # nothing to report.
    skill = (await client.get(f"{SKILLS_URL}/code-review-ritual")).json()
    assert not skill.get("warnings")
    assert not (await get_version(client, "code-review-ritual")).get("warnings")


# --- warnings on the fixture skills --------------------------------------------


async def test_create_skill_invalid_slug_name_fixture_warns_only_on_requires_key(
    client: AsyncClient, test_workspace: Workspace
):
    # The frontmatter name `-9lives-ledger` is not a valid Backplane slug, so
    # the skill is filed under a slug that is.
    data = await create_skill(
        client, "nine-lives-ledger", fixture_bundle("synthetic-invalid-slug-name", ["SKILL.md"])
    )

    assert data["name"] == "-9lives-ledger"
    warnings = warnings_of(data)
    assert_warning_names(warnings, "requires")
    assert len(warnings) == 1, warnings


@pytest.mark.parametrize(
    ("fixture_dir", "slug", "name"),
    [
        pytest.param("synthetic-next-line-description", "pruning", "orchard-pruning-calendar", id="next_line_description"),
        pytest.param("synthetic-display-name", "lanternfish", "Lanternfish", id="display_name_case_differs"),
        pytest.param("synthetic-many-files", "synthetic-many-files", "assemble-paper-kite-kit", id="many_files"),
    ],
)
async def test_create_skill_fixture_named_differently_from_slug_has_no_warnings(
    client: AsyncClient, test_workspace: Workspace, fixture_dir: str, slug: str, name: str
):
    data = await create_skill(client, slug, fixture_bundle(fixture_dir, ["SKILL.md"]))

    assert data["name"] == name
    assert warnings_of(data) == []


async def test_create_skill_claude_api_fixture_warns_on_long_description(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(client, "claude-api", fixture_bundle("claude-api", ["SKILL.md"]))

    warnings = warnings_of(data)
    assert_warning_names(warnings, "description", "1024")
    assert len(warnings) == 1, warnings


@pytest.mark.parametrize(
    ("fixture_dir", "paths"),
    [
        pytest.param("linear", ["SKILL.md", "LICENSE.txt", "agents/openai.yaml", "assets/linear-small.svg"], id="linear"),
        pytest.param("synthetic-executable-scripts", ["SKILL.md", "config/defaults.yaml", "scripts/collect_readings.sh", "scripts/summarise_readings.py"], id="executable_scripts"),
        pytest.param("web-artifacts-builder", ["SKILL.md", "LICENSE.txt", "scripts/bundle-artifact.sh", "scripts/init-artifact.sh"], id="web_artifacts_builder"),
        pytest.param("canvas-design", ["SKILL.md", "LICENSE.txt"], id="canvas_design"),
        pytest.param("synthetic-crlf", ["SKILL.md"], id="crlf"),
        pytest.param("synthetic-quoted-fields", ["SKILL.md"], id="quoted_fields"),
    ],
)
async def test_create_skill_spec_conformant_fixture_has_no_warnings(
    client: AsyncClient, test_workspace: Workspace, fixture_dir: str, paths: list[str]
):
    data = await create_skill(client, fixture_dir, fixture_bundle(fixture_dir, paths))

    assert warnings_of(data) == []


# --- the parser dependency ----------------------------------------------------


def test_backend_requirements_declare_pyyaml():
    declared = [
        line.strip().lower()
        for line in (BACKEND_ROOT / "requirements.txt").read_text().splitlines()
    ]
    assert any(line.startswith("pyyaml") for line in declared), (
        "PyYAML must be a declared backend dependency, not a transitive accident"
    )
