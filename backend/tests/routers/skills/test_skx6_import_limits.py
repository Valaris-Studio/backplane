# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 — limits, exclusions and the incomplete flag.

RED phase. A file over 512 KiB is left out without being asked, and the draft
says so: `provenance.source.incomplete` with every omitted file listed as an
icon or as content. More than 128 files, or more than 8 MiB, after that is a
413 that lists every file with its size and stores nothing; the caller retries
with `exclude` (exact bundle paths, or directory prefixes ending in `/`).
Paths in `exclude`, in `excluded` and in the 413 list are relative to the
skill directory, like the stored file paths.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    KIB,
    MAX_BUNDLE_BYTES,
    MAX_FILE_BYTES,
    MAX_FILES,
    STANDARD_PATH,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    Credential,
    FakeGitHub,
    FakeRepo,
    binary_filler,
    error_context,
    error_text,
    github,
    import_client,
    import_source,
    import_standard,
    manifest_bytes,
    owner,
    people,
    post_import,
    stored_file_bytes,
    text_filler,
    under,
    version_files,
    written_rows,
)

OVER_FILE_LIMIT = "over_file_limit"
EXCLUDED_BY_CALLER = "excluded_by_caller"

OPENAI_YAML = (
    b"interface:\n"
    b'  display_name: "PDF forms"\n'
    b'  icon_small: "./assets/icon-small.png"\n'
    b'  icon_large: "assets/icon-large.png"\n'
)


def _add_skill(github: FakeGitHub, extra: dict) -> FakeRepo:
    return github.add_repo(
        "Acme-Labs", "Skill-Kit", under(STANDARD_PATH, {"SKILL.md": manifest_bytes(), **extra})
    )


def _numbered_files(count: int, directory: str = "sdk") -> dict:
    return {
        f"{directory}/part-{index:03d}.md": f"# Part {index}\n".encode()
        for index in range(count)
    }


def _excluded_by_path(listing: list[dict]) -> dict[str, dict]:
    return {item["path"]: item for item in listing}


# --- a file over the per-file cap ---------------------------------------------


async def test_import_skill_leaves_out_a_file_over_the_cap_and_marks_the_draft_incomplete(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    at_the_cap = binary_filler(MAX_FILE_BYTES, seed=1)
    over_the_cap = binary_filler(MAX_FILE_BYTES + 1, seed=2)
    _add_skill(
        github,
        {"fonts/Display-Regular.ttf": at_the_cap, "fonts/Display-Black.ttf": over_the_cap},
    )

    receipt = await import_standard(import_client, owner)

    left_out = [
        {
            "path": "fonts/Display-Black.ttf",
            "size": MAX_FILE_BYTES + 1,
            "reason": OVER_FILE_LIMIT,
            "role": "content",
        }
    ]
    assert receipt["status"] == "created"
    assert receipt["incomplete"] is True
    assert receipt["excluded"] == left_out
    assert receipt["files"] == 2
    assert receipt["bytes"] == len(manifest_bytes()) + MAX_FILE_BYTES
    source = await import_source(db_session, STANDARD_SLUG)
    assert source["incomplete"] is True
    assert source["excluded"] == left_out
    files = await version_files(import_client, owner, STANDARD_SLUG)
    assert set(files) == {"SKILL.md", "fonts/Display-Regular.ttf"}
    kept = await stored_file_bytes(
        import_client, owner, STANDARD_SLUG, "fonts/Display-Regular.ttf"
    )
    assert kept == at_the_cap


async def test_import_skill_leaves_out_an_oversized_text_file_too(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    _add_skill(github, {"references/schema.md": text_filler(600 * KIB)})

    receipt = await import_standard(import_client, owner)

    assert receipt["incomplete"] is True
    assert receipt["excluded"] == [
        {
            "path": "references/schema.md",
            "size": 600 * KIB,
            "reason": OVER_FILE_LIMIT,
            "role": "content",
        }
    ]


async def test_import_skill_complete_import_is_not_marked_incomplete(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    _add_skill(github, {"fonts/Display-Regular.ttf": binary_filler(4 * KIB)})

    receipt = await import_standard(import_client, owner)

    assert receipt["incomplete"] is False
    assert receipt["excluded"] == []
    source = await import_source(db_session, STANDARD_SLUG)
    assert source["incomplete"] is False
    assert source["excluded"] == []


async def test_import_skill_marks_left_out_files_as_icon_only_when_openai_yaml_names_them(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    _add_skill(
        github,
        {
            "agents/openai.yaml": OPENAI_YAML,
            "assets/icon-small.png": binary_filler(3 * KIB, seed=1),
            "assets/icon-large.png": binary_filler(MAX_FILE_BYTES + 10, seed=2),
            # A picture, but not one the sidecar names as an icon.
            "assets/reference-photo.png": binary_filler(MAX_FILE_BYTES + 20, seed=3),
            "assets/readme-banner.png": binary_filler(2 * KIB, seed=4),
        },
    )

    receipt = await import_standard(
        import_client, owner, exclude=["assets/icon-small.png", "assets/readme-banner.png"]
    )

    excluded = _excluded_by_path(receipt["excluded"])
    assert {path: (item["reason"], item["role"]) for path, item in excluded.items()} == {
        "assets/icon-small.png": (EXCLUDED_BY_CALLER, "icon"),
        "assets/icon-large.png": (OVER_FILE_LIMIT, "icon"),
        "assets/reference-photo.png": (OVER_FILE_LIMIT, "content"),
        "assets/readme-banner.png": (EXCLUDED_BY_CALLER, "content"),
    }
    assert excluded["assets/icon-small.png"]["size"] == 3 * KIB
    assert receipt["incomplete"] is True
    source = await import_source(db_session, STANDARD_SLUG)
    assert _excluded_by_path(source["excluded"]) == excluded
    files = await version_files(import_client, owner, STANDARD_SLUG)
    assert set(files) == {"SKILL.md", "agents/openai.yaml"}


async def test_import_skill_without_openai_yaml_every_left_out_picture_is_content(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    _add_skill(github, {"assets/icon-small.png": binary_filler(2 * KIB)})

    receipt = await import_standard(import_client, owner, exclude=["assets/icon-small.png"])

    assert [(item["path"], item["role"]) for item in receipt["excluded"]] == [
        ("assets/icon-small.png", "content")
    ]


# --- too many files -----------------------------------------------------------


async def test_import_skill_157_files_is_413_listing_50_files_with_the_total_and_storing_nothing(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    repo = _add_skill(github, _numbered_files(156))
    bundle = repo.bundle(STANDARD_PATH)
    assert len(bundle) == 157
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 413, response.text[:1000]
    assert str(MAX_FILES) in error_text(response)
    context = error_context(response)
    listed = {item["path"]: item["size"] for item in context["files"]}
    assert len(context["files"]) == len(listed) == 50
    assert listed.items() <= {path: len(entry.data) for path, entry in bundle.items()}.items()
    assert context["files_total"] == 157
    assert await written_rows(db_session) == before


async def test_import_skill_one_file_over_the_count_is_413_and_exactly_at_it_is_stored(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    repo = _add_skill(github, _numbered_files(MAX_FILES))

    over = await post_import(import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH)
    assert over.status_code == 413, over.text[:1000]
    assert len(error_context(over)["files"]) == 50
    assert error_context(over)["files_total"] == MAX_FILES + 1
    assert (await written_rows(db_session)).versions == 0

    repo.commit(under(STANDARD_PATH, {"SKILL.md": manifest_bytes(), **_numbered_files(MAX_FILES - 1)}))
    receipt = await import_standard(import_client, owner)
    assert receipt["files"] == MAX_FILES
    assert receipt["incomplete"] is False


async def test_import_skill_counts_files_after_leaving_out_the_oversized_ones(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    _add_skill(
        github,
        {
            **_numbered_files(MAX_FILES - 1),
            "assets/huge.bin": binary_filler(MAX_FILE_BYTES + 1),
        },
    )

    receipt = await import_standard(import_client, owner)

    assert receipt["files"] == MAX_FILES
    assert receipt["incomplete"] is True
    assert [item["path"] for item in receipt["excluded"]] == ["assets/huge.bin"]


async def test_import_skill_over_the_count_can_be_retried_with_a_directory_exclude(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    _add_skill(
        github,
        {**_numbered_files(100, "sdk"), **_numbered_files(56, "examples")},
    )
    refused = await post_import(import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH)
    assert refused.status_code == 413, refused.text[:1000]

    receipt = await import_standard(import_client, owner, exclude=["examples/"])

    assert receipt["status"] == "created"
    assert receipt["files"] == 101
    assert receipt["incomplete"] is True
    excluded = _excluded_by_path(receipt["excluded"])
    assert set(excluded) == set(_numbered_files(56, "examples"))
    assert {item["reason"] for item in excluded.values()} == {EXCLUDED_BY_CALLER}
    assert {item["role"] for item in excluded.values()} == {"content"}
    source = await import_source(db_session, STANDARD_SLUG)
    assert len(source["excluded"]) == 56
    files = await version_files(import_client, owner, STANDARD_SLUG)
    assert not [path for path in files if path.startswith("examples/")]


# --- too many bytes -----------------------------------------------------------


async def test_import_skill_bundle_over_8_mib_is_413_listing_every_file_but_skill_md(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    # 17 files of 500 KiB: each one is under the per-file cap, together 8.3 MiB.
    datasets = {
        f"data/table-{index:02d}.bin": binary_filler(500 * KIB, seed=index) for index in range(17)
    }
    repo = _add_skill(github, datasets)
    bundle = repo.bundle(STANDARD_PATH)
    assert sum(len(entry.data) for entry in bundle.values()) > MAX_BUNDLE_BYTES
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 413, response.text[:1000]
    assert str(MAX_BUNDLE_BYTES) in error_text(response)
    listed = {item["path"]: item["size"] for item in error_context(response)["files"]}
    assert listed == {path: len(entry.data) for path, entry in bundle.items() if path != "SKILL.md"}
    assert await written_rows(db_session) == before

    receipt = await import_standard(import_client, owner, exclude=["data/table-16.bin"])
    assert receipt["files"] == 17
    assert receipt["bytes"] == len(manifest_bytes()) + 16 * 500 * KIB
    assert receipt["binary_files"] == 16


# --- exclude ------------------------------------------------------------------


async def test_import_skill_exclude_takes_exact_paths_and_directory_prefixes(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    _add_skill(
        github,
        {
            "references/guide.md": b"# Guide\n",
            "references/guide.md.orig": b"# Old guide\n",
            "evals/cases/one.json": b"{}\n",
            "evals/cases/two.json": b"{}\n",
            "evals-notes.md": b"# Not under evals/\n",
            "assets/logo": b"plain file named logo\n",
            "assets/logo.png": binary_filler(KIB),
        },
    )

    receipt = await import_standard(
        import_client, owner, exclude=["references/guide.md", "evals/", "assets/logo"]
    )

    assert sorted(item["path"] for item in receipt["excluded"]) == [
        "assets/logo",
        "evals/cases/one.json",
        "evals/cases/two.json",
        "references/guide.md",
    ]
    files = await version_files(import_client, owner, STANDARD_SLUG)
    assert set(files) == {
        "SKILL.md",
        "references/guide.md.orig",
        "evals-notes.md",
        "assets/logo.png",
    }


async def test_import_skill_excluding_the_manifest_is_unprocessable(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    _add_skill(github, {"references/guide.md": b"# Guide\n"})
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, exclude=["SKILL.md"]
    )

    assert response.status_code == 422, response.text[:1000]
    assert "SKILL.md" in error_text(response)
    assert await written_rows(db_session) == before



@pytest.mark.parametrize(
    ("exclude", "typo"),
    [
        (["references/giude.md"], "references/giude.md"),
        (["evals/"], "evals/"),
        (["references/guide.md", "assets/missing.png"], "assets/missing.png"),
        # A directory needs its trailing slash; as an exact path it is no file.
        (["references"], "references"),
    ],
    ids=["exact-path", "directory-prefix", "one-of-two", "directory-without-slash"],
)
async def test_import_skill_exclude_entry_matching_no_file_is_unprocessable(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
    exclude: list[str],
    typo: str,
):
    _add_skill(github, {"references/guide.md": b"# Guide\n"})
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, exclude=exclude
    )

    assert response.status_code == 422, response.text[:1000]
    assert typo in error_text(response)
    assert github.raw_requests == []
    assert await written_rows(db_session) == before
