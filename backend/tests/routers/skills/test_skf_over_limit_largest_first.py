# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF frontend review H1, backend half: a `skill_bundle_over_limit` refusal
that names files names the LARGEST ones first (equal sizes in path order),
still at most 50, and says how big the planned skill is in `bytes_total`
beside `files_total`.

The leave-out panel in the import dialog cannot be exact from a partial list:
it needs the totals of the whole planned bundle (what the import would store
after the caller's `exclude` and the per-file cap), and the files worth
leaving out at the top. `bytes_total` and `files_total` count the same set of
files: the kept ones. The `max_directory_files` refusal, which names no file,
is unchanged.

RED phase unless a test says PIN.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    KIB,
    MAX_BUNDLE_BYTES,
    MAX_FILE_BYTES,
    MAX_FILES,
    STANDARD_PATH,
    STANDARD_SOURCE,
    Credential,
    FakeGitHub,
    FakeRepo,
    binary_filler,
    error_code,
    error_context,
    github,
    import_client,
    import_standard,
    manifest_bytes,
    owner,
    people,
    post_import,
    under,
    written_rows,
)

MAX_LISTED_IN_AN_ERROR = 50
MAX_DIRECTORY_FILES = 4 * MAX_FILES
OVER_LIMIT = "skill_bundle_over_limit"


def _add_skill(github: FakeGitHub, extra: dict) -> FakeRepo:
    return github.add_repo(
        "Acme-Labs", "Skill-Kit", under(STANDARD_PATH, {"SKILL.md": manifest_bytes(), **extra})
    )


def _same_size_notes(count: int, size: int = 64) -> dict:
    """`count` files of exactly `size` bytes, written in reverse path order so
    insertion order is no help."""
    return {
        f"notes/note-{index:03d}.md": binary_filler(size, seed=index)
        for index in reversed(range(count))
    }


def _growing_tables(count: int, smallest: int, step: int) -> dict:
    """Files that grow along the path order: the first ones in the tree are
    the smallest, so tree order and size order disagree."""
    return {
        f"data/table-{index:03d}.bin": binary_filler(smallest + index * step, seed=index)
        for index in range(count)
    }


def _sizes(bundle: dict) -> dict[str, int]:
    return {path: len(entry.data) for path, entry in bundle.items()}


def _largest_first(sizes: dict[str, int]) -> list[dict]:
    ranked = sorted(sizes.items(), key=lambda item: (-item[1], item[0]))
    return [{"path": path, "size": size} for path, size in ranked]


def _listable(sizes: dict[str, int]) -> dict[str, int]:
    """What a refusal may name: SKILL.md cannot be left out, so it is never
    listed, though it counts in both totals."""
    return {path: size for path, size in sizes.items() if path != "SKILL.md"}


# --- the file-count rule ------------------------------------------------------


async def test_import_skill_over_the_file_count_lists_the_50_largest_first_with_both_totals(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    # 1 + 30 + 220 = 251 files; the 30 tables are the largest and sort after
    # every note in the tree, the 220 notes tie on size.
    repo = _add_skill(
        github, {**_growing_tables(30, smallest=KIB, step=KIB), **_same_size_notes(220)}
    )
    sizes = _sizes(repo.bundle(STANDARD_PATH))
    assert len(sizes) == 251
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 413, response.text[:1000]
    assert error_code(response) == OVER_LIMIT
    context = error_context(response)
    assert context["rule"] == "max_files"
    assert context["limit"] == MAX_FILES
    assert context["files"] == _largest_first(_listable(sizes))[:MAX_LISTED_IN_AN_ERROR]
    assert context["files_total"] == 251
    assert context.get("bytes_total") == sum(sizes.values()), context.get("bytes_total")
    assert await written_rows(db_session) == before


async def test_import_skill_over_the_file_count_lists_equal_sizes_in_path_order(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    # The appendix sorts after every note in the tree but outweighs them all.
    repo = _add_skill(
        github,
        {
            **_same_size_notes(MAX_FILES + 20),
            "references/zz-appendix.md": binary_filler(4 * KIB, seed=500),
        },
    )
    sizes = _sizes(repo.bundle(STANDARD_PATH))

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 413, response.text[:1000]
    listed = error_context(response)["files"]
    assert listed == _largest_first(_listable(sizes))[:MAX_LISTED_IN_AN_ERROR]
    assert [item["path"] for item in listed[:1]] == ["references/zz-appendix.md"]
    note_paths = [item["path"] for item in listed[1:]]
    assert note_paths == sorted(note_paths)
    assert note_paths[0] == "notes/note-000.md"


@pytest.mark.parametrize(
    ("extra", "rule"),
    [
        (_same_size_notes(MAX_FILES + 5), "max_files"),
        (_growing_tables(17, smallest=480 * KIB, step=KIB), "max_bundle_bytes"),
    ],
    ids=["file-count", "size"],
)
async def test_import_skill_over_limit_says_how_big_the_planned_skill_is(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
    extra: dict,
    rule: str,
):
    repo = _add_skill(github, extra)
    sizes = _sizes(repo.bundle(STANDARD_PATH))

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 413, response.text[:1000]
    context = error_context(response)
    assert context["rule"] == rule
    assert context["files_total"] == len(sizes)
    assert context.get("bytes_total") == sum(sizes.values()), sorted(context)


async def test_import_skill_over_the_file_count_retried_without_the_listed_files_lists_the_next_largest(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    """The browser leaves out what it was shown and sends again: the next
    refusal carries the next 50 largest of what is still kept, and totals that
    no longer count the files already left out."""
    repo = _add_skill(
        github, {**_growing_tables(120, smallest=KIB, step=64), **_same_size_notes(129)}
    )
    sizes = _sizes(repo.bundle(STANDARD_PATH))
    assert len(sizes) == 250
    first = await post_import(import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH)
    assert first.status_code == 413, first.text[:1000]
    first_listed = [item["path"] for item in error_context(first)["files"]]
    left_out = [path for path in first_listed if path != "SKILL.md"]

    second = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, exclude=left_out
    )

    assert second.status_code == 413, second.text[:1000]
    context = error_context(second)
    still_kept = {path: size for path, size in sizes.items() if path not in left_out}
    assert context["files"] == _largest_first(still_kept)[:MAX_LISTED_IN_AN_ERROR]
    assert context["files_total"] == len(still_kept)
    assert context.get("bytes_total") == sum(still_kept.values())
    assert not set(left_out) & {item["path"] for item in context["files"]}


# --- the size rule ------------------------------------------------------------


async def test_import_skill_over_the_size_limit_lists_the_50_largest_first_with_bytes_total(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    # 60 tables of 100 KiB to 277 KiB: about 11 MiB, under the file count and
    # each under the per-file cap. The ten largest sort last in the tree.
    repo = _add_skill(github, _growing_tables(60, smallest=100 * KIB, step=3 * KIB))
    sizes = _sizes(repo.bundle(STANDARD_PATH))
    assert len(sizes) <= MAX_FILES
    assert max(sizes.values()) <= MAX_FILE_BYTES
    assert sum(sizes.values()) > MAX_BUNDLE_BYTES
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 413, response.text[:1000]
    assert error_code(response) == OVER_LIMIT
    context = error_context(response)
    assert context["rule"] == "max_bundle_bytes"
    assert context["limit"] == MAX_BUNDLE_BYTES
    assert context["files"] == _largest_first(sizes)[:MAX_LISTED_IN_AN_ERROR]
    assert context["files"][0]["path"] == "data/table-059.bin"
    assert context["files_total"] == 61
    assert context.get("bytes_total") == sum(sizes.values()), context.get("bytes_total")
    assert await written_rows(db_session) == before


async def test_import_skill_over_the_size_limit_totals_count_only_the_planned_files(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    """A file the caller left out and a file over the per-file cap are not
    part of the planned skill: neither is listed or counted in the totals."""
    tables = _growing_tables(40, smallest=200 * KIB, step=4 * KIB)
    repo = _add_skill(
        github,
        {
            **tables,
            "assets/walkthrough.mp4": binary_filler(MAX_FILE_BYTES + 1, seed=900),
            "assets/sample.zip": binary_filler(300 * KIB, seed=901),
        },
    )
    sizes = _sizes(repo.bundle(STANDARD_PATH))
    planned = {
        path: size
        for path, size in sizes.items()
        if path not in ("assets/walkthrough.mp4", "assets/sample.zip")
    }
    assert sum(planned.values()) > MAX_BUNDLE_BYTES

    response = await post_import(
        import_client,
        owner,
        source=STANDARD_SOURCE,
        path=STANDARD_PATH,
        exclude=["assets/sample.zip"],
    )

    assert response.status_code == 413, response.text[:1000]
    context = error_context(response)
    assert context["rule"] == "max_bundle_bytes"
    assert context["files"] == _largest_first(_listable(planned))[:MAX_LISTED_IN_AN_ERROR]
    assert context["files_total"] == len(planned)
    assert context.get("bytes_total") == sum(planned.values())


async def test_import_skill_over_the_size_limit_with_few_files_lists_every_file_largest_first(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    repo = _add_skill(github, _growing_tables(17, smallest=480 * KIB, step=KIB))
    sizes = _sizes(repo.bundle(STANDARD_PATH))

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 413, response.text[:1000]
    context = error_context(response)
    assert context["files"] == _largest_first(_listable(sizes))
    assert context["files_total"] == len(sizes) == 18
    assert context.get("bytes_total") == sum(sizes.values())


async def test_import_skill_over_the_size_limit_cut_down_to_the_limit_lands(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    """PIN: the panel's arithmetic, bytes_total minus what is left out, is
    the server's own test of the limit."""
    repo = _add_skill(github, _growing_tables(17, smallest=480 * KIB, step=KIB))
    sizes = _sizes(repo.bundle(STANDARD_PATH))
    refused = await post_import(import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH)
    assert refused.status_code == 413, refused.text[:1000]
    bytes_total = sum(sizes.values())
    largest = max(
        (path for path in sizes if path != "SKILL.md"), key=lambda path: sizes[path]
    )
    assert bytes_total - sizes[largest] <= MAX_BUNDLE_BYTES

    receipt = await import_standard(import_client, owner, exclude=[largest])

    assert receipt["bytes"] == bytes_total - sizes[largest]


# --- SKILL.md is never listed ---------------------------------------------------


@pytest.mark.parametrize(
    ("extra", "rule"),
    [
        (_same_size_notes(MAX_FILES + 5), "max_files"),
        (_growing_tables(60, smallest=100 * KIB, step=3 * KIB), "max_bundle_bytes"),
    ],
    ids=["file-count", "size"],
)
async def test_import_skill_over_limit_never_lists_skill_md_but_counts_it(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
    extra: dict,
    rule: str,
):
    """Coordinator ruling: SKILL.md cannot be left out, so it never takes
    one of the listed places, even as the largest file of the skill; the
    totals still count it, as part of what the import would keep."""
    # About 500 KiB, under the per-file cap: larger than every other file.
    manifest = manifest_bytes(body="## Steps\n\n" + "Read the form fields.\n" * 23_000)
    repo = github.add_repo(
        "Acme-Labs", "Skill-Kit", under(STANDARD_PATH, {"SKILL.md": manifest, **extra})
    )
    sizes = _sizes(repo.bundle(STANDARD_PATH))
    assert max(sizes, key=sizes.__getitem__) == "SKILL.md"
    assert sizes["SKILL.md"] <= MAX_FILE_BYTES

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 413, response.text[:1000]
    context = error_context(response)
    assert context["rule"] == rule
    assert "SKILL.md" not in {item["path"] for item in context["files"]}
    assert context["files"] == _largest_first(_listable(sizes))[:MAX_LISTED_IN_AN_ERROR]
    assert context["files_total"] == len(sizes)
    assert context.get("bytes_total") == sum(sizes.values())


# --- the directory rule names no file -------------------------------------------


async def test_import_skill_directory_of_513_files_context_is_unchanged(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    """PIN: no file list, so no bytes_total either."""
    _add_skill(github, _same_size_notes(MAX_DIRECTORY_FILES))

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 413, response.text[:1000]
    assert error_code(response) == OVER_LIMIT
    assert error_context(response) == {
        "rule": "max_directory_files",
        "limit": MAX_DIRECTORY_FILES,
        "files_total": MAX_DIRECTORY_FILES + 1,
    }
