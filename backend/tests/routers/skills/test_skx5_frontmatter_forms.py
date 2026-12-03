# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-5: SKILL.md frontmatter is read as real YAML (PyYAML safe_load).

The mirrored `name` and `description` must be what a YAML reader yields for
every scalar style found in the ecosystem; the stored file stays byte for
byte what was sent. Expected values are written out by hand (they are the
reference parse of each fixture), never produced by a parser at test time.

Fixtures: five real skills that ship their own licence file, and synthetic
skills written for these tests (see the README in the fixtures folder).
"""

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.skills.skill import Skill
from app.models.workspace import Workspace
from tests.routers.skills.skx5_support import (
    BOM,
    PROPOSALS_URL,
    SKILLS_URL,
    create_skill,
    fixture_bundle,
    fixture_text,
    get_version,
    list_item,
    manifest,
    manifest_bundle,
)

TWO_LINE_TEXT = "Reviews pull requests the way this team does.\nUse when a diff is ready."
FOLDED_TEXT = TWO_LINE_TEXT.replace("\n", " ")

# (case id, the `description` frontmatter lines, expected mirrored description)
DESCRIPTION_FORMS = [
    (
        "folded_block",
        "description: >\n  Reviews pull requests the way this team does.\n  Use when a diff is ready.",
        FOLDED_TEXT,
    ),
    (
        "folded_block_strip",
        "description: >-\n  Reviews pull requests the way this team does.\n  Use when a diff is ready.",
        FOLDED_TEXT,
    ),
    (
        "literal_block",
        "description: |\n  Reviews pull requests the way this team does.\n  Use when a diff is ready.",
        TWO_LINE_TEXT,
    ),
    (
        "literal_block_strip",
        "description: |-\n  Reviews pull requests the way this team does.\n  Use when a diff is ready.",
        TWO_LINE_TEXT,
    ),
    (
        "plain_on_next_lines",
        "description:\n  Reviews pull requests the way this team does.\n  Use when a diff is ready.",
        FOLDED_TEXT,
    ),
    (
        "single_quoted_with_doubled_quote",
        "description: 'It''s the team''s review ritual: read twice.'",
        "It's the team's review ritual: read twice.",
    ),
    (
        "double_quoted_with_escapes",
        'description: "Say \\"ship it\\" only after: tests, lint.\\tThen merge."',
        'Say "ship it" only after: tests, lint.\tThen merge.',
    ),
    (
        "double_quoted_across_lines",
        'description: "Reviews pull requests\n  the way this team does."',
        "Reviews pull requests the way this team does.",
    ),
    (
        "plain_with_trailing_comment",
        "description: Reviews pull requests. # internal note",
        "Reviews pull requests.",
    ),
]


@pytest.mark.parametrize(
    ("description_lines", "expected"),
    [pytest.param(lines, expected, id=case) for case, lines, expected in DESCRIPTION_FORMS],
)
async def test_create_skill_mirrors_description_form(
    client: AsyncClient, test_workspace: Workspace, description_lines: str, expected: str
):
    files = manifest_bundle(f"name: review-ritual\n{description_lines}")

    data = await create_skill(client, "review-ritual", files)

    # A clipped block scalar ends in one newline under YAML; whether the mirror
    # keeps it is not part of the contract, the text is.
    assert data["description"].rstrip("\n") == expected
    assert (await list_item(client, "review-ritual"))["description"].rstrip("\n") == expected
    assert (await get_version(client, "review-ritual"))["files"][0]["content"] == files[0]["content"]


@pytest.mark.parametrize(
    ("name_line", "expected"),
    [
        pytest.param('name: "Review Ritual"', "Review Ritual", id="double_quoted"),
        pytest.param("name: 'Team''s Ritual'", "Team's Ritual", id="single_quoted_doubled_quote"),
        pytest.param("name:\n  Review Ritual", "Review Ritual", id="plain_on_next_line"),
        pytest.param("name: >-\n  Review\n  Ritual", "Review Ritual", id="folded_block"),
    ],
)
async def test_create_skill_mirrors_name_form(
    client: AsyncClient, test_workspace: Workspace, name_line: str, expected: str
):
    files = manifest_bundle(f"{name_line}\ndescription: Reviews pull requests.")

    data = await create_skill(client, "review-ritual", files)

    assert data["name"] == expected


async def test_publish_skill_version_remirrors_block_scalar_description(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(
        client, "review-ritual", manifest_bundle("name: review-ritual\ndescription: First wording.")
    )

    response = await client.post(
        f"{SKILLS_URL}/review-ritual/versions",
        json={"files": manifest_bundle(f"name: review-ritual\n{DESCRIPTION_FORMS[0][1]}")},
    )
    assert response.status_code == 201, response.text
    published = await client.post(
        f"{SKILLS_URL}/review-ritual/versions/{response.json()['version']}/publish"
    )
    assert published.status_code == 200, published.text

    detail = await client.get(f"{SKILLS_URL}/review-ritual")
    assert detail.json()["description"].rstrip("\n") == FOLDED_TEXT


async def test_propose_skill_mirrors_block_scalar_description(
    agent_client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    response = await agent_client.post(
        PROPOSALS_URL,
        json={
            "slug": "review-ritual",
            "files": manifest_bundle(f"name: review-ritual\n{DESCRIPTION_FORMS[2][1]}"),
        },
    )
    assert response.status_code == 201, response.text

    skill = (
        await db_session.execute(select(Skill).where(Skill.slug == "review-ritual"))
    ).scalar_one()
    assert skill.description.rstrip("\n") == TWO_LINE_TEXT


# --- parse-only tolerance: BOM, leading blank lines, `---` inside a value -----


@pytest.mark.parametrize(
    "prefix",
    [
        pytest.param(BOM, id="bom"),
        pytest.param("\n\n", id="leading_blank_lines"),
        pytest.param(BOM + "\r\n\n", id="bom_then_blank_lines"),
    ],
)
async def test_create_skill_parses_past_prefix_and_stores_it_verbatim(
    client: AsyncClient, test_workspace: Workspace, prefix: str
):
    content = prefix + manifest("name: review-ritual\ndescription: Reviews pull requests.")

    data = await create_skill(client, "review-ritual", [{"path": "SKILL.md", "content": content}])

    assert data["name"] == "review-ritual"
    assert data["description"] == "Reviews pull requests."
    assert (await get_version(client, "review-ritual"))["files"][0]["content"] == content


async def test_create_skill_linear_fixture_with_bom_prefix(
    client: AsyncClient, test_workspace: Workspace
):
    content = BOM + fixture_text("linear", "SKILL.md")

    data = await create_skill(client, "linear", [{"path": "SKILL.md", "content": content}])

    assert data["name"] == "linear"
    assert data["description"] == (
        "Manage issues, projects & team workflows in Linear. Use when the user "
        "wants to read, create or updates tickets in Linear."
    )
    assert (await get_version(client, "linear"))["files"][0]["content"] == content


@pytest.mark.parametrize(
    ("description_line", "expected"),
    [
        pytest.param(
            'description: "Split sections with --- and keep going."',
            "Split sections with --- and keep going.",
            id="inside_double_quotes",
        ),
        pytest.param(
            "description: Use ---dashes--- freely",
            "Use ---dashes--- freely",
            id="inside_plain_scalar",
        ),
    ],
)
async def test_create_skill_triple_dash_inside_value_does_not_end_frontmatter(
    client: AsyncClient, test_workspace: Workspace, description_line: str, expected: str
):
    files = manifest_bundle(f"name: review-ritual\n{description_line}\nlicence-note: kept")

    data = await create_skill(client, "review-ritual", files)

    assert data["description"] == expected


async def test_create_skill_linear_fixture_with_triple_dash_in_quoted_description(
    client: AsyncClient, test_workspace: Workspace
):
    original = fixture_text("linear", "SKILL.md")
    upstream_line = (
        "description: Manage issues, projects & team workflows in Linear. Use when "
        "the user wants to read, create or updates tickets in Linear."
    )
    assert upstream_line in original
    content = original.replace(
        upstream_line, 'description: "Manage issues --- projects & workflows in Linear."'
    )

    data = await create_skill(client, "linear", [{"path": "SKILL.md", "content": content}])

    assert data["description"] == "Manage issues --- projects & workflows in Linear."


async def test_create_skill_crlf_frontmatter_values_carry_no_carriage_return(
    client: AsyncClient, test_workspace: Workspace
):
    content = manifest("name: review-ritual\ndescription: Reviews pull requests.").replace(
        "\n", "\r\n"
    )

    data = await create_skill(client, "review-ritual", [{"path": "SKILL.md", "content": content}])

    assert data["name"] == "review-ritual"
    assert data["description"] == "Reviews pull requests."
    assert (await get_version(client, "review-ritual"))["files"][0]["content"] == content


async def test_create_skill_duplicate_frontmatter_key_last_value_wins(
    client: AsyncClient, test_workspace: Workspace
):
    files = manifest_bundle(
        "name: review-ritual\ndescription: First wording.\ndescription: Second wording."
    )

    data = await create_skill(client, "review-ritual", files)

    assert data["description"] == "Second wording."


# --- fixture skills: five real (licensed) ones, the rest synthetic --------------

NEXT_LINE_DESCRIPTION = (
    "Plans the pruning year for a small orchard. Use when deciding which trees "
    "to cut in which month, when a tree was skipped last winter, or when stone "
    "fruit and pome fruit are mixed in one plot. Covers apples, pears, plums "
    "and cherries, and says when to leave a tree alone."
)


async def test_create_skill_next_line_description_fixture(
    client: AsyncClient, test_workspace: Workspace
):
    files = fixture_bundle(
        "synthetic-next-line-description", ["SKILL.md", "NOTES.md", "meta.json", "rules/_index.md"]
    )

    data = await create_skill(client, "synthetic-next-line-description", files)

    assert data["name"] == "orchard-pruning-calendar"
    assert data["description"] == NEXT_LINE_DESCRIPTION


async def test_create_skill_quoted_fields_fixture_unescapes_inner_quotes(
    client: AsyncClient, test_workspace: Workspace
):
    files = fixture_bundle("synthetic-quoted-fields", ["SKILL.md"])
    assert '\\"when is slack water\\"' in files[0]["content"]

    data = await create_skill(client, "synthetic-quoted-fields", files)

    assert data["name"] == "tide-table-reader"
    assert data["description"] == (
        "Turns a printed harbour tide table into a plain list of high and low water "
        "times. Reach for it when someone asks whether a slipway is usable, or types "
        '"when is slack water" without naming a port.'
    )


async def test_create_skill_claude_api_fixture_literal_block_description(
    client: AsyncClient, test_workspace: Workspace
):
    files = fixture_bundle("claude-api", ["SKILL.md", "LICENSE.txt"])

    data = await create_skill(client, "claude-api", files)

    description = data["description"]
    assert data["name"] == "claude-api"
    assert len(description) == 1068
    assert description.startswith(
        "Reference for the Claude API / Anthropic SDK — model ids, pricing, params"
    )
    assert "\nTRIGGER — read BEFORE opening the target file" in description
    assert description.endswith("named — don't Read the file).")


# (fixture folder, slug to post under, expected name, description length, prefix, suffix)
FIXTURE_SKILL_MIRRORS = [
    ("canvas-design", "canvas-design", "canvas-design", 289,
     "Create beautiful visual art in .png and .pdf documents", "to avoid copyright violations."),
    ("docx", "docx", "docx", 835,
     "Use this skill whenever the user wants to create, read, edit, or manipulate Word "
     "documents (.docx files) or Word templates (.dotx files). Triggers include: any "
     "mention of 'Word doc', 'word document', '.docx', '.dotx',",
     "related to document generation."),
    ("web-artifacts-builder", "web-artifacts-builder", "web-artifacts-builder", 288,
     "Suite of tools for creating elaborate, multi-component claude.ai HTML artifacts",
     "single-file HTML/JSX artifacts."),
    ("linear", "linear", "linear", 121,
     "Manage issues, projects & team workflows in Linear.", "tickets in Linear."),
    ("synthetic-quoted-fields", "synthetic-quoted-fields", "tide-table-reader", 195,
     "Turns a printed harbour tide table into a plain list",
     '"when is slack water" without naming a port.'),
    ("synthetic-same-name-first", "kettle-descaler", "kettle-descaler", 156,
     "Walks through removing limescale from an electric kettle",
     "how long to wait before rinsing."),
    ("synthetic-same-name-second", "kettle-descaler", "kettle-descaler", 156,
     "Walks through removing limescale from an electric kettle",
     "how long to wait before rinsing."),
    ("synthetic-many-files", "synthetic-many-files", "assemble-paper-kite-kit", 43,
     "Use when putting together a paper kite kit.", "Use when putting together a paper kite kit."),
    ("synthetic-executable-scripts", "synthetic-executable-scripts", "synthetic-executable-scripts", 166,
     "Records greenhouse vent positions through the day", "follow the temperature."),
    ("synthetic-invalid-slug-name", "synthetic-invalid-slug-name", "-9lives-ledger", 123,
     "Tracks vaccination and check-up dates", "by its tag number first."),
    ("synthetic-crlf", "synthetic-crlf", "synthetic-crlf", 137,
     "Checks a weekly bakery order sheet", "before it is sent to the supplier."),
    ("synthetic-display-name", "synthetic-display-name", "Lanternfish", 159,
     "Keeps a reading list for a book club", "goes out a week before."),
]


@pytest.mark.parametrize(
    ("fixture_dir", "slug", "name", "description_length", "prefix", "suffix"),
    [pytest.param(*row, id=row[0]) for row in FIXTURE_SKILL_MIRRORS],
)
async def test_create_skill_fixture_mirrors_name_and_description(
    client: AsyncClient,
    test_workspace: Workspace,
    fixture_dir: str,
    slug: str,
    name: str,
    description_length: int,
    prefix: str,
    suffix: str,
):
    files = fixture_bundle(fixture_dir, ["SKILL.md"])

    data = await create_skill(client, slug, files)

    assert data["name"] == name
    assert data["description"].startswith(prefix)
    assert data["description"].endswith(suffix)
    assert len(data["description"]) == description_length
    assert (await get_version(client, slug))["files"][0]["content"] == files[0]["content"]


async def test_fixture_synthetic_crlf_is_still_crlf_on_disk():
    # Guards the fixture itself: a checkout that normalised line endings would
    # quietly turn every CRLF assertion into an LF one.
    content = fixture_text("synthetic-crlf", "SKILL.md")
    assert content.count("\r\n") == content.count("\n") == 52
