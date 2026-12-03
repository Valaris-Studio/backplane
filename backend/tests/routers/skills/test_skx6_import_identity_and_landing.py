# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 — what an import is called and what it leaves behind.

RED phase. The slug comes from the body, else a valid frontmatter `name`,
else a valid directory name, else the slugified name; SKILL.md is stored as
it came. `Skill.origin` is `github:{owner}/{repo}/{skill dir}` with owner and
repo lower-cased. A slug held by another origin is a 409 with a suggestion.
Every import lands as an unpublished, unbound draft at both policy levels,
with `provenance.source` beside the actor snapshot and one activity entry.
"""

from datetime import datetime

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board
from app.models.user import User

from tests.routers.skills.skx4_support import effective_versions
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    HUMAN_CREDENTIALS,
    POLICIES,
    SKILLS_URL,
    SOURCE_KEYS,
    STANDARD_DECLARED_LICENSE,
    STANDARD_ORIGIN,
    STANDARD_PATH,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    STANDARD_SPDX,
    Credential,
    FakeGitHub,
    FakeRepo,
    binding_count,
    credential_for,
    error_code,
    error_context,
    github,
    import_client,
    import_skill,
    import_source,
    import_standard,
    imported_activities,
    manifest_bytes,
    owner,
    people,
    post_import,
    standard_repo,
    stored_file_bytes,
    stored_skill,
    stored_version,
    switch_policy,
    under,
    version_files,
    written_rows,
)

KIT = STANDARD_SOURCE


def _kit_with(github: FakeGitHub, directory: str, files: dict) -> FakeRepo:
    return github.add_repo("Acme-Labs", "Skill-Kit", under(directory, files))


# --- slug ---------------------------------------------------------------------


async def test_import_skill_slug_is_the_frontmatter_name_when_it_is_a_valid_slug(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    _kit_with(
        github,
        "skills/composition-patterns",
        {"SKILL.md": manifest_bytes("vercel-composition-patterns", "Composes components.")},
    )

    receipt = await import_skill(
        import_client, owner, source=KIT, path="skills/composition-patterns"
    )

    assert receipt["skill"] == {
        "slug": "vercel-composition-patterns",
        "name": "vercel-composition-patterns",
    }
    skill = await stored_skill(db_session, "vercel-composition-patterns")
    assert skill.origin == "github:acme-labs/skill-kit/skills/composition-patterns"


async def test_import_skill_slug_falls_back_to_a_valid_directory_name(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    manifest = manifest_bytes("Zotero Helper", "Keeps the reference library tidy.")
    _kit_with(github, "plugins/zotero/skills/zotero", {"SKILL.md": manifest})

    receipt = await import_skill(
        import_client, owner, source=KIT, path="plugins/zotero/skills/zotero"
    )

    assert receipt["skill"] == {"slug": "zotero", "name": "Zotero Helper"}
    source = await import_source(db_session, "zotero")
    assert source["skill_name"] == "Zotero Helper"
    assert await stored_file_bytes(import_client, owner, "zotero", "SKILL.md") == manifest


@pytest.mark.parametrize(
    ("directory", "name", "expected_slug"),
    [
        ("composio-skills/-21risk-automation", "-21risk-automation", "21risk-automation"),
        ("Skills/Risk_Tools", "Risk Tools!", "risk-tools"),
    ],
)
async def test_import_skill_slug_is_the_slugified_name_when_name_and_directory_are_invalid(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
    directory: str,
    name: str,
    expected_slug: str,
):
    manifest = manifest_bytes(name, "Automates risk reviews.")
    _kit_with(github, directory, {"SKILL.md": manifest})

    receipt = await import_skill(import_client, owner, source=KIT, path=directory)

    assert receipt["skill"] == {"slug": expected_slug, "name": name}
    # The slug is Backplane's; the file keeps the name its author gave it.
    assert await stored_file_bytes(import_client, owner, expected_slug, "SKILL.md") == manifest
    skill = await stored_skill(db_session, expected_slug)
    assert skill.name == name
    assert skill.origin == f"github:acme-labs/skill-kit/{directory}"


async def test_import_skill_body_slug_wins_over_a_valid_name(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    receipt = await import_standard(import_client, owner, slug="forms-from-acme")

    assert receipt["skill"] == {"slug": "forms-from-acme", "name": STANDARD_SLUG}
    skill = await stored_skill(db_session, "forms-from-acme")
    assert skill.origin == STANDARD_ORIGIN
    assert (await written_rows(db_session)).skills == 1


@pytest.mark.parametrize("slug", ["Forms From Acme", "forms/acme", "-forms", "forms_acme"])
async def test_import_skill_invalid_body_slug_is_unprocessable(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    slug: str,
):
    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, slug=slug
    )

    assert response.status_code == 422, response.text[:1000]
    assert (await written_rows(db_session)).skills == 0


# --- origin -------------------------------------------------------------------


async def test_import_skill_origin_lower_cases_owner_and_repo_and_keeps_the_path(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    _kit_with(github, "Plugins/Zotero", {"SKILL.md": manifest_bytes("zotero-helper", "Tidy.")})

    await import_skill(import_client, owner, source="ACME-LABS/SKILL-KIT", path="Plugins/Zotero")

    skill = await stored_skill(db_session, "zotero-helper")
    assert skill.origin == "github:acme-labs/skill-kit/Plugins/Zotero"


async def test_import_skill_origin_longer_than_255_characters_is_unprocessable(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    directory = "/".join(f"{letter * 44}" for letter in "abcdef")
    assert len(f"github:acme-labs/skill-kit/{directory}") > 255
    _kit_with(github, directory, {"SKILL.md": manifest_bytes("deep-skill", "Far down.")})
    before = await written_rows(db_session)

    response = await post_import(import_client, owner, source=KIT, path=directory)

    assert response.status_code == 422, response.text[:1000]
    assert await written_rows(db_session) == before


# --- slug collision -----------------------------------------------------------


async def _create_local_skill(client: AsyncClient, credential: Credential, slug: str) -> None:
    created = await client.post(
        SKILLS_URL,
        json={
            "slug": slug,
            "files": [
                {
                    "path": "SKILL.md",
                    "content": manifest_bytes("Local Forms", "Written here.").decode(),
                }
            ],
        },
        headers=credential.headers,
    )
    assert created.status_code == 201, created.text[:1000]


async def test_import_skill_slug_held_by_a_local_skill_is_409_with_suggestion(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await _create_local_skill(import_client, owner, STANDARD_SLUG)
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == "slug_taken"
    assert error_context(response)["suggested_slug"] == "pdf-forms-acme-labs"
    assert await written_rows(db_session) == before
    local = await stored_skill(db_session, STANDARD_SLUG)
    assert local.origin is None
    assert local.name == "Local Forms"

    receipt = await import_standard(import_client, owner, slug="pdf-forms-acme-labs")
    assert receipt["status"] == "created"
    assert receipt["skill"]["slug"] == "pdf-forms-acme-labs"
    assert (await stored_skill(db_session, STANDARD_SLUG)).name == "Local Forms"


async def test_import_skill_slug_held_by_another_repository_is_409_with_suggestion(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
):
    github.add_repo(
        "Other-Org",
        "Forms",
        under(STANDARD_PATH, {"SKILL.md": manifest_bytes(description="Another take.")}),
    )
    await import_standard(import_client, owner)
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source="Other-Org/Forms", path=STANDARD_PATH
    )

    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == "slug_taken"
    assert error_context(response)["suggested_slug"] == "pdf-forms-other-org"
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session, STANDARD_SLUG)).origin == STANDARD_ORIGIN


async def test_import_skill_same_name_at_a_second_path_of_one_repository_is_409(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        {
            "skills/.curated/docs-helper/SKILL.md": manifest_bytes("docs-helper", "Curated."),
            "skills/.system/docs-helper/SKILL.md": manifest_bytes("docs-helper", "System."),
        },
    )
    await import_skill(import_client, owner, source=KIT, path="skills/.curated/docs-helper")

    response = await post_import(
        import_client, owner, source=KIT, path="skills/.system/docs-helper"
    )

    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == "slug_taken"
    assert error_context(response)["suggested_slug"] == "docs-helper-acme-labs"
    skill = await stored_skill(db_session, "docs-helper")
    assert skill.origin == "github:acme-labs/skill-kit/skills/.curated/docs-helper"
    assert skill.description == "Curated."

    receipt = await import_skill(
        import_client,
        owner,
        source=KIT,
        path="skills/.system/docs-helper",
        slug="docs-helper-system",
    )
    assert receipt["status"] == "created"


# --- what lands ---------------------------------------------------------------


@pytest.mark.parametrize("policy", POLICIES)
@pytest.mark.parametrize("role", ["owner", "member"])
async def test_import_skill_lands_as_unpublished_unbound_draft(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
    test_board: Board,
    policy: str,
    role: str,
):
    await switch_policy(import_client, people["owner"], policy)
    credential = await credential_for(db_session, people[role], HUMAN_CREDENTIALS[0])

    response = await post_import(
        import_client, credential, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 201, response.text[:2000]
    receipt = response.json()
    assert receipt["status"] == "created"
    assert receipt["version"] == 1
    assert receipt["diff_from_version"] is None
    version = await stored_version(db_session, 1, STANDARD_SLUG)
    assert version.status == "draft"
    assert version.base_version is None
    assert version.approval_id is None
    skill = await stored_skill(db_session, STANDARD_SLUG)
    assert skill.latest_published_version is None
    assert skill.origin == STANDARD_ORIGIN
    assert skill.archived_at is None
    assert await binding_count(db_session) == 0
    assert STANDARD_SLUG not in await effective_versions(import_client, owner, test_board)
    rows = await written_rows(db_session)
    assert (rows.skills, rows.versions, rows.approvals) == (1, 1, 0)


async def test_import_skill_records_source_provenance_beside_the_actor_snapshot(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
):
    receipt = await import_standard(import_client, owner, ref="main")

    version = await stored_version(db_session, 1, STANDARD_SLUG)
    assert version.provenance["user_id"] == str(people["owner"].id)
    source = version.provenance["source"]
    assert SOURCE_KEYS <= set(source), sorted(SOURCE_KEYS - set(source))
    assert source["source_type"] == "github"
    assert source["source"].lower() == "acme-labs/skill-kit"
    assert source["source_url"].lower().startswith("https://github.com/acme-labs/skill-kit")
    assert source["ref"] == "main"
    assert source["commit"] == standard_repo.head == receipt["commit"]
    assert source["skill_path"] == f"{STANDARD_PATH}/SKILL.md"
    assert source["skill_name"] == STANDARD_SLUG
    assert source["tree_sha"] == standard_repo.tree_sha(STANDARD_PATH) == receipt["tree_sha"]
    assert source["license"] == {
        "declared": STANDARD_DECLARED_LICENSE,
        "files": ["LICENSE.txt"],
        "repo_spdx": STANDARD_SPDX,
    }
    assert receipt["license"] == source["license"]
    assert source["incomplete"] is False
    assert source["excluded"] == []
    imported_at = datetime.fromisoformat(source["imported_at"].replace("Z", "+00:00"))
    assert imported_at.year == version.created_at.year
    assert "computed_hash" not in source
    assert "plugin_name" not in source


async def test_import_skill_without_any_licence_records_nulls_and_an_empty_list(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        under(STANDARD_PATH, {"SKILL.md": manifest_bytes()}),
        spdx_id=None,
    )

    receipt = await import_standard(import_client, owner)

    unlicensed = {"declared": None, "files": [], "repo_spdx": None}
    assert receipt["license"] == unlicensed
    assert (await import_source(db_session, STANDARD_SLUG))["license"] == unlicensed
    files = await version_files(import_client, owner, STANDARD_SLUG)
    assert set(files) == {"SKILL.md"}


@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
async def test_import_skill_records_one_imported_activity(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
    kind: str,
):
    credential = await credential_for(db_session, people["member"], kind)

    await import_standard(import_client, credential)

    activities = await imported_activities(db_session)
    assert len(activities) == 1
    activity = activities[0]
    skill = await stored_skill(db_session, STANDARD_SLUG)
    assert activity.entity_id == skill.id
    assert activity.actor_id == people["member"].id
    assert activity.summary
    params = activity.message_params
    assert params["skill_slug"] == STANDARD_SLUG
    assert params["skill_name"] == STANDARD_SLUG
    assert params["skill_version"] == 1
    assert params["credential_kind"] == ("session" if kind == "session" else "api_key")


async def test_import_skill_stores_bytes_exactly(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    originals = {
        "SKILL.md": manifest_bytes(body="## Steps\r\n\r\n1. Keep the line endings.\r\n"),
        "references/windows.md": b"line one  \r\nline two\t\r\nno newline at the end",
        "references/bom.md": b"\xef\xbb\xbf# Starts with a byte order mark\n",
        "references/accents.md": "Señal y cañón, ça va: 日本語\n".encode("utf-8"),
        "references/latin1.txt": b"caf\xe9 is not UTF-8 here\n",
        "assets/font.ttf": b"\x00\x01\x00\x00\x00\x0c\x80\x00\xffsynthetic font table\xfe",
        "assets/nul-in-text.dat": b"valid utf-8 around a NUL\x00 byte\n",
        "assets/empty.keep": b"",
    }
    repo = _kit_with(github, STANDARD_PATH, originals)

    receipt = await import_standard(import_client, owner)

    assert receipt["files"] == len(originals)
    assert receipt["bytes"] == sum(len(data) for data in originals.values())
    assert receipt["binary_files"] == 3
    assert receipt["tree_sha"] == repo.tree_sha(STANDARD_PATH)
    files = await version_files(import_client, owner, STANDARD_SLUG)
    assert set(files) == set(originals)
    for path, data in originals.items():
        stored = await stored_file_bytes(import_client, owner, STANDARD_SLUG, path)
        assert stored == data, path
    assert {path for path, entry in files.items() if entry["binary"]} == {
        "references/latin1.txt",
        "assets/font.ttf",
        "assets/nul-in-text.dat",
    }


async def test_import_skill_unknown_toolset_ids_are_warnings_not_a_refusal(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    _kit_with(
        github,
        STANDARD_PATH,
        {
            "SKILL.md": manifest_bytes(
                extra_frontmatter="toolsets: [cards, not-a-toolset]\nrequires:\n  mcp: [rube]"
            )
        },
    )

    receipt = await import_standard(import_client, owner)

    assert receipt["status"] == "created"
    warnings = receipt["warnings"]
    assert all(isinstance(warning, str) for warning in warnings)
    assert [w for w in warnings if "not-a-toolset" in w], warnings
    assert [w for w in warnings if "requires" in w], warnings


@pytest.mark.parametrize(
    "manifest",
    [
        b"# No frontmatter at all\n",
        b"---\nname: [unclosed\ndescription: broken yaml\n---\n\nBody.\n",
        b"---\nname: only-a-name\n---\n\nBody.\n",
    ],
    ids=["no-frontmatter", "yaml-error", "no-description"],
)
async def test_import_skill_manifest_the_lenient_rules_still_reject_is_unprocessable(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
    manifest: bytes,
):
    _kit_with(github, STANDARD_PATH, {"SKILL.md": manifest, "references/guide.md": b"ok\n"})
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 422, response.text[:1000]
    assert await written_rows(db_session) == before


# --- empty strings are "not given" --------------------------------------------


async def test_import_skill_empty_slug_and_ref_behave_as_not_given(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    receipt = await import_standard(import_client, owner, slug="", ref="")

    assert receipt["status"] == "created"
    assert receipt["skill"]["slug"] == STANDARD_SLUG
    assert receipt["commit"] == standard_repo.head
    source = await import_source(db_session, STANDARD_SLUG)
    assert source["ref"] is None


async def test_import_skill_empty_body_ref_does_not_conflict_with_the_ref_in_the_source(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    receipt = await import_skill(
        import_client,
        owner,
        source=f"https://github.com/{STANDARD_SOURCE}/tree/main/{STANDARD_PATH}",
        path="",
        ref="",
    )

    assert receipt["skill"]["slug"] == STANDARD_SLUG
    assert (await import_source(db_session, STANDARD_SLUG))["ref"] == "main"
