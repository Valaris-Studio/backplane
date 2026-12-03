# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 — discovery: no `path` lists candidates and imports nothing.

RED phase. A skill is any directory holding a file named exactly `SKILL.md`,
at any depth, hidden directories included; `node_modules` never counts. A
skill's bundle is every blob under its directory, nested skills included, and
nested skills are also listed on their own. A repository-root skill is `"."`.
A `path` that is not a skill directory is a 404 that offers the nearest
candidates.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    STANDARD_SOURCE,
    Credential,
    FakeGitHub,
    FakeRepo,
    candidate_paths,
    error_code,
    error_context,
    github,
    import_client,
    import_skill,
    import_source,
    manifest_bytes,
    owner,
    people,
    post_import,
    stored_skill,
    under,
    version_files,
    written_rows,
)

GARDEN = "Acme-Labs/Skill-Garden"
DELTA = "plugins/zoom/skills/delta"
EPSILON = f"{DELTA}/sub/epsilon"

DELTA_MANIFEST = manifest_bytes("delta", "Runs the meeting kit.")
DELTA_NOTES = b"# Notes\n\nJoin before the host.\n"
EPSILON_MANIFEST = manifest_bytes("epsilon", "A skill nested inside delta.")
EPSILON_DATA = b"\x00\x01nested binary\xff"

EXPECTED_CANDIDATES = [
    "a/b/c/d/five",
    "alpha",
    DELTA,
    EPSILON,
    "skills/.curated/docs-helper",
    "skills/.curated/gamma",
    "skills/.system/docs-helper",
    "skills/beta",
]


def _one_file_skill(directory: str, name: str, description: str) -> dict:
    return {f"{directory}/SKILL.md": manifest_bytes(name, description)}


@pytest.fixture
def garden(github: FakeGitHub) -> FakeRepo:
    return github.add_repo(
        "Acme-Labs",
        "Skill-Garden",
        {
            "README.md": b"# Garden\n",
            **_one_file_skill("alpha", "alpha", "Depth one."),
            **_one_file_skill("skills/beta", "beta", "Depth two."),
            **_one_file_skill("skills/.curated/gamma", "gamma", "Depth three, hidden parent."),
            f"{DELTA}/SKILL.md": DELTA_MANIFEST,
            f"{DELTA}/references/notes.md": DELTA_NOTES,
            f"{EPSILON}/SKILL.md": EPSILON_MANIFEST,
            f"{EPSILON}/data.bin": EPSILON_DATA,
            **_one_file_skill("a/b/c/d/five", "five", "Depth five."),
            **_one_file_skill("skills/.curated/docs-helper", "docs-helper", "The curated one."),
            **_one_file_skill("skills/.system/docs-helper", "docs-helper", "The system one."),
            # None of these is a skill.
            **_one_file_skill("node_modules/some-package", "packaged", "Vendored."),
            **_one_file_skill("tools/node_modules/dep", "dep", "Vendored deeper."),
            "docs/skill.md": manifest_bytes("lowercase", "Wrong file name."),
            "docs/SKILL.md.bak": manifest_bytes("backup", "Wrong file name."),
            "notes/SKILL.mdx": manifest_bytes("mdx", "Wrong file name."),
        },
    )


async def _discover(client: AsyncClient, credential: Credential, **body) -> dict:
    response = await post_import(client, credential, **body)
    assert response.status_code == 200, response.text[:2000]
    listing = response.json()
    assert {"commit", "candidates"} <= set(listing), sorted(listing)
    return listing


async def test_discover_skills_lists_every_skill_directory_sorted_by_path(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo
):
    listing = await _discover(import_client, owner, source=GARDEN)

    assert listing["commit"] == garden.head
    assert [candidate["path"] for candidate in listing["candidates"]] == EXPECTED_CANDIDATES


async def test_discover_skills_reaches_depth_one_through_six(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo
):
    listing = await _discover(import_client, owner, source=GARDEN)

    depths = {candidate["path"].count("/") + 1 for candidate in listing["candidates"]}
    assert depths == {1, 2, 3, 4, 5, 6}


async def test_discover_skills_describes_each_candidate_from_its_own_manifest(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo
):
    listing = await _discover(import_client, owner, source=GARDEN)

    by_path = {candidate["path"]: candidate for candidate in listing["candidates"]}
    expected = {
        "path": "skills/.curated/gamma",
        "name": "gamma",
        "description": "Depth three, hidden parent.",
        "files": 1,
        "bytes": len(manifest_bytes("gamma", "Depth three, hidden parent.")),
    }
    gamma = by_path["skills/.curated/gamma"]
    assert {key: gamma.get(key) for key in expected} == expected


async def test_discover_skills_counts_nested_skill_files_in_the_parent_and_lists_the_nested_one(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo
):
    listing = await _discover(import_client, owner, source=GARDEN)

    by_path = {candidate["path"]: candidate for candidate in listing["candidates"]}
    nested_bytes = len(EPSILON_MANIFEST) + len(EPSILON_DATA)
    assert by_path[EPSILON]["name"] == "epsilon"
    assert by_path[EPSILON]["files"] == 2
    assert by_path[EPSILON]["bytes"] == nested_bytes
    assert by_path[DELTA]["name"] == "delta"
    assert by_path[DELTA]["files"] == 4
    assert by_path[DELTA]["bytes"] == len(DELTA_MANIFEST) + len(DELTA_NOTES) + nested_bytes


async def test_discover_skills_lists_the_same_name_twice_under_its_two_paths(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo
):
    listing = await _discover(import_client, owner, source=GARDEN)

    same_name = [c for c in listing["candidates"] if c["name"] == "docs-helper"]
    assert [(c["path"], c["description"]) for c in same_name] == [
        ("skills/.curated/docs-helper", "The curated one."),
        ("skills/.system/docs-helper", "The system one."),
    ]


async def test_discover_skills_imports_nothing(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    garden: FakeRepo,
):
    before = await written_rows(db_session)

    await _discover(import_client, owner, source=GARDEN)

    assert await written_rows(db_session) == before


async def test_discover_skills_with_a_single_candidate_still_imports_nothing(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    github.add_repo("Acme-Labs", "Solo", _one_file_skill("skills/only", "only", "The only one."))
    before = await written_rows(db_session)

    listing = await _discover(import_client, owner, source="Acme-Labs/Solo")

    assert [candidate["path"] for candidate in listing["candidates"]] == ["skills/only"]
    assert await written_rows(db_session) == before


async def test_discover_skills_in_a_repository_without_skills_returns_an_empty_list(
    import_client: AsyncClient, owner: Credential, github: FakeGitHub
):
    github.add_repo("Acme-Labs", "No-Skills", {"README.md": b"# Nothing here\n"})

    listing = await _discover(import_client, owner, source="Acme-Labs/No-Skills")

    assert listing["candidates"] == []


async def test_discover_skills_honours_the_ref(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo
):
    first_commit = garden.head
    garden.tag("v1", first_commit)
    garden.commit({**garden.bundle(), **_one_file_skill("zeta", "zeta", "Added later.")})

    at_tag = await _discover(import_client, owner, source=f"{GARDEN}@v1")
    at_head = await _discover(import_client, owner, source=GARDEN)

    assert at_tag["commit"] == first_commit
    assert "zeta" not in candidate_paths(at_tag["candidates"])
    assert "zeta" in candidate_paths(at_head["candidates"])


async def test_discover_skills_fetches_only_manifests(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo, github: FakeGitHub
):
    await _discover(import_client, owner, source=GARDEN)

    assert len(github.api_requests) <= 3, [r.path for r in github.api_requests]
    fetched = {r.path.split("/", 4)[4] for r in github.raw_requests}
    assert fetched <= {f"{path}/SKILL.md" for path in EXPECTED_CANDIDATES}, fetched
    assert github.unpinned_raw_requests == []


# --- a skill at the repository root -------------------------------------------


@pytest.fixture
def root_skill_repo(github: FakeGitHub) -> FakeRepo:
    return github.add_repo(
        "Acme-Labs",
        "Root-Skill",
        {
            "SKILL.md": manifest_bytes("root-skill", "The repository is the skill."),
            "references/guide.md": b"# Root guide\n",
            **_one_file_skill("extras/inner", "inner", "Nested under the root skill."),
        },
    )


async def test_discover_skills_lists_a_root_skill_as_dot(
    import_client: AsyncClient, owner: Credential, root_skill_repo: FakeRepo
):
    listing = await _discover(import_client, owner, source="Acme-Labs/Root-Skill")

    assert [candidate["path"] for candidate in listing["candidates"]] == [".", "extras/inner"]
    root = listing["candidates"][0]
    assert root["name"] == "root-skill"
    assert root["files"] == 3


async def test_import_skill_root_skill_is_imported_with_path_dot(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    root_skill_repo: FakeRepo,
):
    receipt = await import_skill(import_client, owner, source="Acme-Labs/Root-Skill", path=".")

    assert receipt["skill"]["slug"] == "root-skill"
    assert receipt["tree_sha"] == root_skill_repo.tree_sha(".")
    assert receipt["files"] == 3
    skill = await stored_skill(db_session, "root-skill")
    assert skill.origin == "github:acme-labs/root-skill/."
    source = await import_source(db_session, "root-skill")
    assert source["skill_path"] == "SKILL.md"
    files = await version_files(import_client, owner, "root-skill")
    assert set(files) == {"SKILL.md", "references/guide.md", "extras/inner/SKILL.md"}


async def test_import_skill_nested_skill_can_be_imported_on_its_own(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo
):
    receipt = await import_skill(import_client, owner, source=GARDEN, path=EPSILON)

    assert receipt["skill"]["slug"] == "epsilon"
    assert receipt["tree_sha"] == garden.tree_sha(EPSILON)
    files = await version_files(import_client, owner, "epsilon")
    assert set(files) == {"SKILL.md", "data.bin"}


async def test_import_skill_parent_bundle_carries_its_nested_skill(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo
):
    receipt = await import_skill(import_client, owner, source=GARDEN, path=DELTA)

    assert receipt["tree_sha"] == garden.tree_sha(DELTA)
    files = await version_files(import_client, owner, "delta")
    assert set(files) == {
        "SKILL.md",
        "references/notes.md",
        "sub/epsilon/SKILL.md",
        "sub/epsilon/data.bin",
    }


# --- a path that is not a skill directory -------------------------------------


@pytest.mark.parametrize(
    "path",
    ["skills/betta", "skills", "plugins/zoom/skills/delta/references", "docs"],
    ids=["typo", "parent-directory", "subdirectory-of-a-skill", "lowercase-manifest"],
)
async def test_import_skill_wrong_path_is_404_offering_candidates(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    garden: FakeRepo,
    path: str,
):
    before = await written_rows(db_session)

    response = await post_import(import_client, owner, source=GARDEN, path=path)

    assert response.status_code == 404, response.text[:1000]
    assert error_code(response) == "skill_not_found_at_path"
    offered = candidate_paths(error_context(response)["candidates"])
    assert sorted(offered) == EXPECTED_CANDIDATES
    assert await written_rows(db_session) == before


async def test_import_skill_wrong_path_offers_at_most_twenty_candidates_nearest_included(
    import_client: AsyncClient, owner: Credential, github: FakeGitHub
):
    files = {}
    for index in range(30):
        files.update(_one_file_skill(f"catalog/entry-{index:02d}", f"entry-{index:02d}", "One of many."))
    files.update(_one_file_skill("skills/pdf-forms", "pdf-forms", "The one meant."))
    github.add_repo("Acme-Labs", "Big-Catalog", files)

    response = await post_import(
        import_client, owner, source="Acme-Labs/Big-Catalog", path="skills/pdf-form"
    )

    assert response.status_code == 404, response.text[:1000]
    assert error_code(response) == "skill_not_found_at_path"
    offered = candidate_paths(error_context(response)["candidates"])
    assert 1 <= len(offered) <= 20
    assert "skills/pdf-forms" in offered
    assert len(set(offered)) == len(offered)


async def test_import_skill_wrong_path_in_unknown_repository_is_not_found_or_private(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo
):
    response = await post_import(
        import_client, owner, source=f"{STANDARD_SOURCE}-Gone", path="skills/beta"
    )

    assert response.status_code == 404, response.text[:1000]
    assert error_code(response) == "source_not_found_or_private"


# --- what discovery costs, and what it survives -------------------------------

DESCRIBED_CANDIDATES = 30
LISTED_CANDIDATES = 500


def _catalog(count: int) -> dict:
    files = {}
    for index in range(count):
        files.update(
            _one_file_skill(f"catalog/entry-{index:03d}", f"entry-{index:03d}", f"Entry {index}.")
        )
    return files


async def test_discover_skills_describes_only_the_first_30_candidates_in_path_order(
    import_client: AsyncClient, owner: Credential, github: FakeGitHub
):
    github.add_repo("Acme-Labs", "Big-Catalog", _catalog(35))

    listing = await _discover(import_client, owner, source="Acme-Labs/Big-Catalog")

    candidates = listing["candidates"]
    assert [c["path"] for c in candidates] == [f"catalog/entry-{i:03d}" for i in range(35)]
    assert listing["candidates_total"] == 35
    for index, candidate in enumerate(candidates):
        if index < DESCRIBED_CANDIDATES:
            assert candidate["name"] == f"entry-{index:03d}", candidate
            assert candidate["description"] == f"Entry {index}.", candidate
        else:
            assert candidate["name"] is None, candidate
            assert candidate["description"] is None, candidate
        # Counted from the tree, so present for every candidate.
        assert candidate["files"] == 1
        assert candidate["bytes"] == len(
            manifest_bytes(f"entry-{index:03d}", f"Entry {index}.")
        )


async def test_discover_skills_makes_at_most_30_raw_fetches(
    import_client: AsyncClient, owner: Credential, github: FakeGitHub
):
    github.add_repo("Acme-Labs", "Big-Catalog", _catalog(35))

    await _discover(import_client, owner, source="Acme-Labs/Big-Catalog")

    assert len(github.raw_requests) <= DESCRIBED_CANDIDATES, len(github.raw_requests)
    fetched = {r.path.split("/", 4)[4] for r in github.raw_requests}
    assert fetched <= {
        f"catalog/entry-{i:03d}/SKILL.md" for i in range(DESCRIBED_CANDIDATES)
    }, fetched
    assert len(github.api_requests) <= 3


async def test_discover_skills_lists_at_most_500_candidates_and_reports_the_total(
    import_client: AsyncClient, owner: Credential, github: FakeGitHub
):
    github.add_repo("Acme-Labs", "Huge-Catalog", _catalog(520))

    listing = await _discover(import_client, owner, source="Acme-Labs/Huge-Catalog")

    assert listing["candidates_total"] == 520
    assert [c["path"] for c in listing["candidates"]] == [
        f"catalog/entry-{i:03d}" for i in range(LISTED_CANDIDATES)
    ]
    assert len(github.raw_requests) <= DESCRIBED_CANDIDATES


async def test_discover_skills_total_equals_the_list_length_for_a_small_repository(
    import_client: AsyncClient, owner: Credential, garden: FakeRepo
):
    listing = await _discover(import_client, owner, source=GARDEN)

    assert listing["candidates_total"] == len(EXPECTED_CANDIDATES)
    assert all(c["name"] is not None for c in listing["candidates"])


@pytest.mark.parametrize(
    "broken_manifest",
    [
        b"# No frontmatter at all\n",
        b"---\nname: [unclosed\ndescription: broken yaml\n---\n\nBody.\n",
        b"\x00\xff not even text",
    ],
    ids=["no-frontmatter", "yaml-error", "binary"],
)
async def test_discover_skills_lists_a_malformed_candidate_with_a_warning(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
    broken_manifest: bytes,
):
    github.add_repo(
        "Acme-Labs",
        "Mixed",
        {
            **_one_file_skill("skills/alright", "alright", "Parses fine."),
            "skills/broken/SKILL.md": broken_manifest,
            "skills/broken/notes.md": b"still counted\n",
            **_one_file_skill("skills/zeta", "zeta", "Also fine."),
        },
    )

    listing = await _discover(import_client, owner, source="Acme-Labs/Mixed")

    by_path = {c["path"]: c for c in listing["candidates"]}
    assert list(by_path) == ["skills/alright", "skills/broken", "skills/zeta"]
    broken = by_path["skills/broken"]
    assert broken["name"] is None
    assert broken["description"] is None
    assert isinstance(broken["warning"], str) and broken["warning"].strip()
    assert broken["files"] == 2
    assert by_path["skills/alright"]["name"] == "alright"
    assert by_path["skills/zeta"]["description"] == "Also fine."
    assert not by_path["skills/alright"].get("warning")


# --- empty strings are "not given" --------------------------------------------


async def test_discover_skills_empty_path_and_ref_behave_as_not_given(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    garden: FakeRepo,
):
    before = await written_rows(db_session)

    listing = await _discover(import_client, owner, source=GARDEN, path="", ref="", slug="")

    assert listing["commit"] == garden.head
    assert [c["path"] for c in listing["candidates"]] == EXPECTED_CANDIDATES
    assert await written_rows(db_session) == before
