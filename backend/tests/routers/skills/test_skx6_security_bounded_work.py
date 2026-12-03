# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 security rulings S2, S3 and the S6 budget: bounded work.

RED phase unless a test says PIN.

S2  No database connection is held while GitHub is read; the whole GitHub
    phase has one deadline (504 `source_timeout`); raw files are fetched at
    most 6 at a time; at most 2 imports are in their GitHub phase at once.
S3  `exclude` is at most 256 entries of at most 1024 characters; a skill
    directory of more than 512 files is refused before any exclusion
    matching, with the count and no file list; nearest-candidate ranking runs
    only up to 200 skills; every list in an error is capped at 50 with a
    `*_total` beside it.
S6  Ten import calls a minute per user, discovery and import alike.
"""

import asyncio
import time

import pytest
from httpx import AsyncClient
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app import database
from app.services.skills import import_service

from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    COMMIT,
    DEADLINE_CONSTANT,
    RAW,
    REPOSITORY,
    TREE,
    SecurityFakeGitHub,
    connections_checked_out,
    fresh_import_budget,
    github,
    kinds_of,
    pooled_client,
    pooled_engine,
    pooled_people,
    quiet_import_client,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    SKILLS_URL,
    STANDARD_OWNER,
    STANDARD_PATH,
    STANDARD_REPO,
    STANDARD_SOURCE,
    Credential,
    FakeRepo,
    candidate_paths,
    error_code,
    error_context,
    import_client,
    import_standard,
    manifest_bytes,
    owner,
    people,
    post_import,
    session_of,
    standard_repo,
    standard_repo_files,
    symlink,
    under,
    written_rows,
)

NEW_GUIDE = b"# Guide\n\nMap each field by its label, then validate.\n"
SHORT_DEADLINE_SECONDS = 0.3
STALL_SECONDS = 2.5
MAX_EXCLUDE_ENTRIES = 256
MAX_EXCLUDE_ENTRY_CHARS = 1024
MAX_DIRECTORY_FILES = 512
MAX_LISTED_IN_AN_ERROR = 50
MAX_RANKED_SKILLS = 200
MAX_RAW_FETCHES_AT_ONCE = 6
MAX_IMPORTS_IN_GITHUB_PHASE = 2
IMPORT_CALLS_PER_MINUTE = 10


def _numbered_files(count: int, directory: str = "sdk") -> dict:
    return {
        f"{directory}/part-{index:03d}.md": f"# Part {index}\n".encode()
        for index in range(count)
    }


def _add_skill(github: SecurityFakeGitHub, extra: dict) -> FakeRepo:
    return github.add_repo(
        STANDARD_OWNER,
        STANDARD_REPO,
        under(STANDARD_PATH, {"SKILL.md": manifest_bytes(), **extra}),
    )


# --- S2: no connection held during the GitHub phase ---------------------------


async def test_import_skill_holds_no_database_connection_while_github_is_read(
    pooled_client: AsyncClient,
    pooled_engine,
    pooled_people: dict[str, Credential],
    github: SecurityFakeGitHub,
):
    # What the probe reads does see a session that holds a connection.
    async with database.async_session() as db:
        await db.execute(text("SELECT 1"))
        assert connections_checked_out(pooled_engine) == 1
    assert connections_checked_out(pooled_engine) == 0
    repo = github.add_repo(STANDARD_OWNER, STANDARD_REPO, standard_repo_files())
    checked_out_during: list[tuple[str, int]] = []
    github.probes.append(
        lambda kind: checked_out_during.append((kind, connections_checked_out(pooled_engine)))
    )

    created = await post_import(
        pooled_client, pooled_people["owner"], source=STANDARD_SOURCE, path=STANDARD_PATH
    )
    repo.commit(standard_repo_files(guide=NEW_GUIDE))
    # The second pass has a skill to look up before it fetches.
    updated = await post_import(
        pooled_client, pooled_people["member"], source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert created.status_code == 201, created.text[:1000]
    assert updated.status_code == 201, updated.text[:1000]
    assert updated.json()["status"] == "new_version"
    assert {kind for kind, _ in checked_out_during} >= {REPOSITORY, COMMIT, TREE, RAW}
    held = [(kind, count) for kind, count in checked_out_during if count]
    assert held == [], f"connections checked out while GitHub answered: {held}"


async def test_discover_skills_holds_no_database_connection_while_github_is_read(
    pooled_client: AsyncClient,
    pooled_engine,
    pooled_people: dict[str, Credential],
    github: SecurityFakeGitHub,
):
    github.add_repo(STANDARD_OWNER, STANDARD_REPO, standard_repo_files())
    checked_out_during: list[tuple[str, int]] = []
    github.probes.append(
        lambda kind: checked_out_during.append((kind, connections_checked_out(pooled_engine)))
    )

    listed = await post_import(pooled_client, pooled_people["owner"], source=STANDARD_SOURCE)

    assert listed.status_code == 200, listed.text[:1000]
    assert len(checked_out_during) >= 3
    held = [(kind, count) for kind, count in checked_out_during if count]
    assert held == [], f"connections checked out while GitHub answered: {held}"


# --- S2: one deadline for the whole GitHub phase ------------------------------


def test_github_phase_deadline_is_60_seconds():
    assert getattr(import_service, DEADLINE_CONSTANT, None) == 60


@pytest.mark.parametrize("stalled", [REPOSITORY, COMMIT, TREE, RAW])
async def test_import_skill_github_that_stalls_is_504_source_timeout(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    monkeypatch: pytest.MonkeyPatch,
    stalled: str,
):
    await import_standard(quiet_import_client, owner)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    before = await written_rows(db_session)
    monkeypatch.setattr(import_service, DEADLINE_CONSTANT, SHORT_DEADLINE_SECONDS, raising=False)
    github.stall_kinds = {stalled}
    github.stall_seconds = STALL_SECONDS

    started = time.monotonic()
    response = await post_import(
        quiet_import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )
    elapsed = time.monotonic() - started

    assert response.status_code == 504, response.text[:1000]
    assert error_code(response) == "source_timeout"
    assert elapsed < STALL_SECONDS, f"answered after {elapsed:.2f}s, the stall itself"
    assert await written_rows(db_session) == before


async def test_import_skill_many_slow_answers_together_run_into_the_one_deadline(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: SecurityFakeGitHub,
    monkeypatch: pytest.MonkeyPatch,
):
    """No single answer is slower than the deadline: their sum is."""
    _add_skill(github, _numbered_files(29))
    monkeypatch.setattr(import_service, DEADLINE_CONSTANT, SHORT_DEADLINE_SECONDS, raising=False)
    # 30 files, 6 at a time, 0.15 s each: 0.75 s in total.
    github.delays[RAW] = 0.15

    response = await post_import(
        quiet_import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 504, response.text[:1000]
    assert error_code(response) == "source_timeout"
    assert (await written_rows(db_session)).skills == 0


# --- S2: bounded concurrency --------------------------------------------------


async def test_import_skill_fetches_raw_files_concurrently_at_most_six_at_once(
    import_client: AsyncClient,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    _add_skill(github, _numbered_files(29))
    github.delays[RAW] = 0.02

    receipt = await import_standard(import_client, owner)

    assert receipt["files"] == 30
    assert len(github.raw_requests) == 30
    assert 1 < github.raw_in_flight_high_water <= MAX_RAW_FETCHES_AT_ONCE, (
        f"{github.raw_in_flight_high_water} raw fetches were in flight at once"
    )


async def test_discover_skills_fetches_manifests_at_most_six_at_once(
    import_client: AsyncClient,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    """PIN of the upper bound: discovery may stay sequential."""
    files = {}
    for index in range(20):
        files.update(
            under(f"catalog/entry-{index:02d}", {"SKILL.md": manifest_bytes(f"entry-{index:02d}")})
        )
    github.add_repo(STANDARD_OWNER, STANDARD_REPO, files)
    github.delays[RAW] = 0.01

    listed = await post_import(import_client, owner, source=STANDARD_SOURCE)

    assert listed.status_code == 200, listed.text[:1000]
    assert 1 <= github.raw_in_flight_high_water <= MAX_RAW_FETCHES_AT_ONCE


async def test_import_skill_at_most_two_imports_are_in_their_github_phase_at_once(
    pooled_client: AsyncClient,
    pooled_people: dict[str, Credential],
    github: SecurityFakeGitHub,
):
    skills = ["invoice-reader", "contract-notes", "meeting-minutes", "release-summary"]
    for name in skills:
        files = {
            "SKILL.md": manifest_bytes(name),
            "references/guide.md": f"# Guide to {name}\n".encode(),
            "references/terms.md": f"# Terms of {name}\n".encode(),
        }
        repo = github.add_repo(STANDARD_OWNER, f"{name}-kit", under(f"skills/{name}", files))
        github.expected_raw_files[repo.key] = len(files)
    for kind in (REPOSITORY, COMMIT, TREE, RAW):
        github.delays[kind] = 0.03

    responses = await asyncio.gather(
        *(
            post_import(
                pooled_client,
                pooled_people["owner"],
                source=f"{STANDARD_OWNER}/{name}-kit",
                path=f"skills/{name}",
            )
            for name in skills
        )
    )

    statuses = [response.status_code for response in responses]
    assert 1 <= github.imports_in_phase_high_water <= MAX_IMPORTS_IN_GITHUB_PHASE, (
        f"{github.imports_in_phase_high_water} imports were reading GitHub at once "
        f"(statuses {statuses})"
    )
    assert statuses == [201] * len(skills), [response.text[:300] for response in responses]
    assert sorted(response.json()["skill"]["slug"] for response in responses) == sorted(skills)


# --- S3: exclude --------------------------------------------------------------


async def test_import_skill_exclude_of_257_entries_is_unprocessable_before_any_request(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    at_the_limit = await import_standard(
        import_client, owner, exclude=["references/guide.md"] * MAX_EXCLUDE_ENTRIES
    )
    assert at_the_limit["status"] == "created"
    before = await written_rows(db_session)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    github.requests.clear()

    response = await post_import(
        import_client,
        owner,
        source=STANDARD_SOURCE,
        path=STANDARD_PATH,
        exclude=["references/guide.md"] * (MAX_EXCLUDE_ENTRIES + 1),
    )

    assert response.status_code == 422, response.text[:1000]
    assert github.requests == [], kinds_of(github.requests)
    assert await written_rows(db_session) == before


async def test_import_skill_exclude_entry_of_1025_characters_is_unprocessable_before_any_request(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    """PIN: the entry length was bounded from the start."""
    response = await post_import(
        import_client,
        owner,
        source=STANDARD_SOURCE,
        path=STANDARD_PATH,
        exclude=["d" * (MAX_EXCLUDE_ENTRY_CHARS + 1)],
    )

    assert response.status_code == 422, response.text[:1000]
    assert github.requests == []

    at_the_limit = await post_import(
        import_client,
        owner,
        source=STANDARD_SOURCE,
        path=STANDARD_PATH,
        exclude=["d" * MAX_EXCLUDE_ENTRY_CHARS],
    )
    assert error_code(at_the_limit) == "exclude_matches_no_file", at_the_limit.text[:1000]


# --- S3: a directory too large to consider ------------------------------------


@pytest.mark.parametrize(
    "exclude", [None, ["sdk/"]], ids=["as-it-is", "exclude-that-would-bring-it-under"]
)
async def test_import_skill_directory_of_513_files_is_413_with_the_count_and_no_file_list(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: SecurityFakeGitHub,
    exclude: list[str] | None,
):
    _add_skill(github, _numbered_files(MAX_DIRECTORY_FILES))
    body = {"exclude": exclude} if exclude else {}

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, **body
    )

    assert response.status_code == 413, response.text[:1000]
    assert error_code(response) == "skill_bundle_over_limit"
    context = error_context(response)
    assert context.get("files_total") == MAX_DIRECTORY_FILES + 1, context
    assert not context.get("files"), "the refusal lists files"
    assert "part-000.md" not in response.text
    assert github.raw_requests == []
    assert (await written_rows(db_session)).skills == 0


async def test_import_skill_directory_of_512_files_can_still_be_cut_down_with_exclude(
    import_client: AsyncClient,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    """PIN: the directory limit is above 512, not at it."""
    _add_skill(github, _numbered_files(MAX_DIRECTORY_FILES - 1))

    receipt = await import_standard(import_client, owner, exclude=["sdk/"])

    assert receipt["files"] == 1
    assert len(receipt["excluded"]) == MAX_DIRECTORY_FILES - 1


# --- S3: candidates of a large repository -------------------------------------


def _catalog(entries: int) -> dict:
    """`entries` skills that sort before `skills/pdf-forms`, and that one."""
    files = {}
    for index in range(entries):
        files.update(
            under(f"catalog/entry-{index:03d}", {"SKILL.md": manifest_bytes(f"entry-{index:03d}")})
        )
    files.update(under("skills/pdf-forms", {"SKILL.md": manifest_bytes()}))
    return files


async def test_import_skill_wrong_path_among_201_skills_offers_the_first_20_in_path_order(
    import_client: AsyncClient,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    github.add_repo(STANDARD_OWNER, "Big-Catalog", _catalog(MAX_RANKED_SKILLS))

    response = await post_import(
        import_client, owner, source=f"{STANDARD_OWNER}/Big-Catalog", path="skills/pdf-form"
    )

    assert response.status_code == 404, response.text[:1000]
    assert error_code(response) == "skill_not_found_at_path"
    context = error_context(response)
    # The nearest one sorts last: only ranking would have offered it.
    assert candidate_paths(context["candidates"]) == [
        f"catalog/entry-{index:03d}" for index in range(20)
    ]
    assert context.get("candidates_total") == MAX_RANKED_SKILLS + 1


async def test_import_skill_wrong_path_among_200_skills_offers_the_nearest(
    import_client: AsyncClient,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    """PIN: up to 200 skills the candidates are still ranked."""
    github.add_repo(STANDARD_OWNER, "Big-Catalog", _catalog(MAX_RANKED_SKILLS - 1))

    response = await post_import(
        import_client, owner, source=f"{STANDARD_OWNER}/Big-Catalog", path="skills/pdf-form"
    )

    assert response.status_code == 404, response.text[:1000]
    offered = candidate_paths(error_context(response)["candidates"])
    assert offered[0] == "skills/pdf-forms"
    assert len(offered) == 20


async def test_import_skill_wrong_path_reports_how_many_skills_there_are(
    import_client: AsyncClient,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    github.add_repo(STANDARD_OWNER, "Big-Catalog", _catalog(29))

    response = await post_import(
        import_client, owner, source=f"{STANDARD_OWNER}/Big-Catalog", path="skills/pdf-form"
    )

    assert response.status_code == 404, response.text[:1000]
    context = error_context(response)
    assert len(context["candidates"]) == 20
    assert context.get("candidates_total") == 30


# --- S3: lists in errors are capped at 50 -------------------------------------


async def test_import_skill_157_files_is_413_listing_50_files_and_the_total(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    repo = _add_skill(github, _numbered_files(156))
    bundle = repo.bundle(STANDARD_PATH)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 413, response.text[:1000]
    assert error_code(response) == "skill_bundle_over_limit"
    context = error_context(response)
    listed = {item["path"]: item["size"] for item in context["files"]}
    assert len(context["files"]) == len(listed) == MAX_LISTED_IN_AN_ERROR
    assert listed.items() <= {path: len(entry.data) for path, entry in bundle.items()}.items()
    assert context.get("files_total") == 157
    assert (await written_rows(db_session)).skills == 0


async def test_import_skill_60_symlinks_are_refused_naming_50_and_the_total(
    import_client: AsyncClient,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    links = {f"links/link-{index:02d}": symlink("../SKILL.md") for index in range(60)}
    _add_skill(github, links)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 422, response.text[:1000]
    assert error_code(response) == "unsupported_tree_entries"
    context = error_context(response)
    assert len(context["paths"]) == MAX_LISTED_IN_AN_ERROR
    assert set(context["paths"]) <= set(links)
    assert context.get("paths_total") == 60
    named_in_detail = [path for path in links if path in response.json()["detail"]]
    assert len(named_in_detail) <= MAX_LISTED_IN_AN_ERROR


async def test_import_skill_60_unmatched_excludes_are_refused_naming_50_and_the_total(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
):
    unmatched = [f"missing/file-{index:02d}.md" for index in range(60)]

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, exclude=unmatched
    )

    assert response.status_code == 422, response.text[:1000]
    assert error_code(response) == "exclude_matches_no_file"
    context = error_context(response)
    assert len(context["unmatched"]) == MAX_LISTED_IN_AN_ERROR
    assert set(context["unmatched"]) <= set(unmatched)
    assert context.get("unmatched_total") == 60
    named_in_detail = [entry for entry in unmatched if entry in response.json()["detail"]]
    assert len(named_in_detail) <= MAX_LISTED_IN_AN_ERROR


# --- S6: the per-caller budget ------------------------------------------------


async def test_import_skill_eleventh_call_in_a_minute_is_429_for_that_user_only(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    people,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    member = session_of(people["member"])
    imported = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )
    assert imported.status_code == 201, imported.text[:1000]
    # Discovery and import spend the same budget.
    for call in range(2, IMPORT_CALLS_PER_MINUTE + 1):
        body = {"source": STANDARD_SOURCE}
        if call % 2:
            body["path"] = STANDARD_PATH
        within_budget = await post_import(import_client, owner, **body)
        assert within_budget.status_code == 200, f"call {call}: {within_budget.text[:500]}"
    before = await written_rows(db_session)
    github.requests.clear()

    response = await post_import(import_client, owner, source=STANDARD_SOURCE)

    assert response.status_code == 429, response.text[:1000]
    assert error_code(response) == "import_rate_limited"
    retry_after = error_context(response)["retry_after_seconds"]
    assert isinstance(retry_after, int) and 1 <= retry_after <= 60, retry_after
    assert github.requests == [], kinds_of(github.requests)
    assert await written_rows(db_session) == before

    another_user = await post_import(import_client, member, source=STANDARD_SOURCE)
    assert another_user.status_code == 200, another_user.text[:1000]
    # Only the import route is budgeted this tightly.
    listing = await import_client.get(SKILLS_URL, headers=owner.headers)
    assert listing.status_code == 200, listing.text[:1000]


async def test_import_skill_ten_calls_in_a_minute_are_all_answered(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
):
    """PIN: the budget is ten, not fewer."""
    for call in range(1, IMPORT_CALLS_PER_MINUTE + 1):
        listed = await post_import(import_client, owner, source=STANDARD_SOURCE)
        assert listed.status_code == 200, f"call {call}: {listed.text[:500]}"
