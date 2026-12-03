# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 — how the source is read: forms, pinning, refusals from GitHub.

RED phase. The ref is resolved to a commit first and every later read names
that commit. Only api.github.com and raw.githubusercontent.com are ever
called, redirects are not followed, and what GitHub refuses or cannot give
whole (404, rate limit, truncated tree) becomes a named error with nothing
stored. Symlinks, submodules and Git LFS pointers under the skill directory
are refused by name.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    API_HOST,
    KIB,
    MAX_FILE_BYTES,
    RAW_HOST,
    STANDARD_GUIDE,
    STANDARD_PATH,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    Credential,
    FakeGitHub,
    FakeRepo,
    as_epoch,
    assert_refused_before_any_fetch,
    binary_filler,
    error_code,
    error_context,
    error_text,
    executable,
    github,
    import_client,
    import_skill,
    import_source,
    import_standard,
    lfs_pointer,
    manifest_bytes,
    owner,
    people,
    post_import,
    standard_repo,
    standard_repo_files,
    stored_file_bytes,
    submodule,
    symlink,
    under,
    version_files,
    written_rows,
)

REPO_URL = f"https://github.com/{STANDARD_SOURCE}"
OLD_GUIDE = b"# Guide\n\nThe first edition.\n"
RESET_EPOCH = 1_900_000_000


@pytest.fixture
def tagged_repo(github: FakeGitHub) -> FakeRepo:
    """Tag `v1` stays on the first commit; `main` has moved on since."""
    repo = github.add_repo("Acme-Labs", "Skill-Kit", standard_repo_files(guide=OLD_GUIDE))
    repo.tag("v1", repo.head)
    repo.commit(standard_repo_files())
    return repo


# --- accepted forms -----------------------------------------------------------


@pytest.mark.parametrize(
    "body",
    [
        {"source": STANDARD_SOURCE, "path": STANDARD_PATH},
        {"source": f"{STANDARD_SOURCE}@main", "path": STANDARD_PATH},
        {"source": STANDARD_SOURCE, "path": STANDARD_PATH, "ref": "main"},
        {"source": REPO_URL, "path": STANDARD_PATH},
        {"source": REPO_URL, "path": STANDARD_PATH, "ref": "main"},
        {"source": f"{REPO_URL}/tree/main/{STANDARD_PATH}"},
        {"source": f"{REPO_URL}/tree/main", "path": STANDARD_PATH},
        {"source": f"{REPO_URL}/blob/main/{STANDARD_PATH}/SKILL.md"},
        # Saying the same thing twice is not a conflict.
        {"source": f"{REPO_URL}/tree/main/{STANDARD_PATH}", "path": STANDARD_PATH, "ref": "main"},
    ],
    ids=[
        "owner-repo",
        "owner-repo-at-ref",
        "owner-repo-body-ref",
        "repo-url",
        "repo-url-body-ref",
        "tree-url",
        "tree-url-ref-only",
        "blob-url",
        "tree-url-same-ref-and-path-in-body",
    ],
)
async def test_import_skill_accepts_each_source_form(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    body: dict,
):
    receipt = await import_skill(import_client, owner, **body)

    assert receipt["status"] == "created"
    assert receipt["skill"]["slug"] == STANDARD_SLUG
    assert receipt["commit"] == standard_repo.head
    assert receipt["tree_sha"] == standard_repo.tree_sha(STANDARD_PATH)
    source = await import_source(db_session, STANDARD_SLUG)
    assert source["source"].lower() == STANDARD_SOURCE.lower()
    assert source["skill_path"] == f"{STANDARD_PATH}/SKILL.md"


# --- refused before anything is fetched ---------------------------------------


@pytest.mark.parametrize(
    "source",
    [
        "https://gitlab.com/acme-labs/skill-kit",
        "https://github.com.evil.example/acme-labs/skill-kit",
        "https://github.com@evil.example/acme-labs/skill-kit",
        "https://raw.githubusercontent.com/acme-labs/skill-kit/main/skills/pdf-forms/SKILL.md",
        "https://bitbucket.org/acme-labs/skill-kit/src/main/skills/pdf-forms",
    ],
)
async def test_import_skill_other_host_is_unsupported(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
    source: str,
):
    before = await written_rows(db_session)

    response = await post_import(import_client, owner, source=source, path=STANDARD_PATH)

    assert_refused_before_any_fetch(response, github, 422)
    assert error_code(response) == "unsupported_source_host"
    assert await written_rows(db_session) == before


@pytest.mark.parametrize(
    "source",
    [
        "",
        "acme-labs",
        "-acme/skill-kit",
        "acme labs/skill-kit",
        "acme-labs/skill kit",
        "acme-labs/..",
        "acme-labs/skill-kit?recursive=1",
        "acme-labs/skill-kit#main",
        "acme-labs/skill-kit/../../orgs/octocat",
        "git@github.com:acme-labs/skill-kit.git",
        "https://github.com/acme-labs",
        "https://github.com/acme-labs/skill-kit/pull/7",
    ],
)
async def test_import_skill_malformed_source_is_unprocessable(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
    source: str,
):
    response = await post_import(import_client, owner, source=source, path=STANDARD_PATH)

    assert_refused_before_any_fetch(response, github, 422)


@pytest.mark.parametrize(
    "body",
    [
        {"source": f"{STANDARD_SOURCE}@v1", "ref": "main"},
        {"source": f"{REPO_URL}/tree/v1/{STANDARD_PATH}", "ref": "main"},
        {"source": f"{REPO_URL}/tree/main/{STANDARD_PATH}", "path": "skills/other"},
        {"source": f"{REPO_URL}/blob/main/{STANDARD_PATH}/SKILL.md", "path": "skills/other"},
    ],
    ids=["at-ref-vs-body-ref", "tree-ref-vs-body-ref", "tree-path-vs-body-path", "blob-path-vs-body-path"],
)
async def test_import_skill_conflicting_ref_or_path_is_unprocessable(
    import_client: AsyncClient,
    owner: Credential,
    tagged_repo: FakeRepo,
    github: FakeGitHub,
    body: dict,
):
    body.setdefault("path", STANDARD_PATH)

    response = await post_import(import_client, owner, **body)

    assert_refused_before_any_fetch(response, github, 422)


@pytest.mark.parametrize(
    "path",
    ["../skill-kit", "skills/../../etc", "skills/pdf-forms/..", "/skills/pdf-forms", "skills/pdf\x00forms"],
)
async def test_import_skill_path_traversal_is_unprocessable(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
    path: str,
):
    response = await post_import(import_client, owner, source=STANDARD_SOURCE, path=path)

    assert_refused_before_any_fetch(response, github, 422)


@pytest.mark.parametrize("ref", ["../../../orgs/octocat", "main?recursive=1", "ma in"])
async def test_import_skill_ref_that_would_reshape_the_url_is_unprocessable(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
    ref: str,
):
    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, ref=ref
    )

    assert_refused_before_any_fetch(response, github, 422)


# --- pinned to one commit -----------------------------------------------------


async def test_import_skill_reads_everything_at_the_commit_the_ref_resolved_to(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    tagged_repo: FakeRepo,
    github: FakeGitHub,
):
    tagged_commit = tagged_repo.refs["v1"]
    assert tagged_commit != tagged_repo.head

    receipt = await import_standard(import_client, owner, ref="v1")

    assert receipt["commit"] == tagged_commit
    assert receipt["tree_sha"] == tagged_repo.tree_sha(STANDARD_PATH, tagged_commit)
    stored = await stored_file_bytes(import_client, owner, STANDARD_SLUG, "references/guide.md")
    assert stored == OLD_GUIDE
    source = await import_source(db_session, STANDARD_SLUG)
    assert source["ref"] == "v1"
    assert source["commit"] == tagged_commit

    assert github.unpinned_raw_requests == []
    raw_prefix = f"/acme-labs/skill-kit/{tagged_commit}/"
    assert github.raw_requests
    for request in github.raw_requests:
        assert request.path.lower().startswith(raw_prefix), request.path
    tree_requests = [r for r in github.api_requests if "/git/trees/" in r.path]
    assert [r.path.rsplit("/", 1)[1] for r in tree_requests] == [tagged_commit]
    assert "recursive=1" in tree_requests[0].query


async def test_import_skill_without_ref_uses_default_branch_and_records_null_ref(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    tagged_repo: FakeRepo,
    github: FakeGitHub,
):
    receipt = await import_standard(import_client, owner)

    assert receipt["commit"] == tagged_repo.head
    stored = await stored_file_bytes(import_client, owner, STANDARD_SLUG, "references/guide.md")
    assert stored == STANDARD_GUIDE
    source = await import_source(db_session, STANDARD_SLUG)
    assert source["ref"] is None
    assert source["commit"] == tagged_repo.head
    assert github.unpinned_raw_requests == []


async def test_import_skill_accepts_a_full_commit_id_as_ref(
    import_client: AsyncClient,
    owner: Credential,
    tagged_repo: FakeRepo,
):
    first_commit = tagged_repo.refs["v1"]

    receipt = await import_standard(import_client, owner, ref=first_commit)

    assert receipt["commit"] == first_commit


async def test_import_skill_unknown_ref_stores_nothing(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
):
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, ref="no-such-tag"
    )

    assert response.status_code in (404, 422), response.text[:1000]
    assert github.raw_requests == []
    assert await written_rows(db_session) == before


async def test_import_skill_makes_at_most_three_metadata_calls_and_fetches_only_the_bundle(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
):
    # The anonymous quota is 60 metadata calls an hour for the whole install.
    await import_standard(import_client, owner)

    assert len(github.api_requests) <= 3, [r.path for r in github.api_requests]
    fetched = {r.path.split("/", 4)[4] for r in github.raw_requests}
    assert fetched == {
        f"{STANDARD_PATH}/{path}" for path in standard_repo.bundle(STANDARD_PATH)
    }


async def test_import_skill_fetches_a_file_whose_name_needs_url_quoting(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    notes = b"Release notes with a space in the file name.\n"
    github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        under(STANDARD_PATH, {"SKILL.md": manifest_bytes(), "references/release notes.md": notes}),
    )

    await import_standard(import_client, owner)

    stored = await stored_file_bytes(
        import_client, owner, STANDARD_SLUG, "references/release notes.md"
    )
    assert stored == notes


# --- redirects ----------------------------------------------------------------


@pytest.mark.parametrize(
    ("host", "prefix", "location"),
    [
        (API_HOST, "/repos/acme-labs/skill-kit", f"https://{API_HOST}/repositories/4242"),
        (API_HOST, "/repos/acme-labs/skill-kit", "https://mirror.example/repos/acme-labs/skill-kit"),
        (RAW_HOST, "/acme-labs/skill-kit", "https://mirror.example/acme-labs/skill-kit"),
    ],
    ids=["renamed-repository", "api-to-another-host", "raw-to-another-host"],
)
async def test_import_skill_does_not_follow_redirects(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
    host: str,
    prefix: str,
    location: str,
):
    # The injected client would follow: the service has to say no on each call.
    github.client_follows_redirects = True
    github.redirect_prefixes[(host, prefix)] = location
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code >= 400 and response.status_code != 500, response.text[:1000]
    assert not [r for r in github.requests if r.path.startswith("/repositories/")]
    assert github.forbidden_requests == []
    assert await written_rows(db_session) == before


# --- what GitHub refuses or cannot give whole ---------------------------------


async def test_import_skill_unknown_repository_is_not_found_or_private(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source="Acme-Labs/Private-Kit", path=STANDARD_PATH
    )

    assert response.status_code == 404, response.text[:1000]
    assert error_code(response) == "source_not_found_or_private"
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("body", [{"path": STANDARD_PATH}, {}], ids=["import", "discovery"])
async def test_import_skill_truncated_tree_is_repository_too_large(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    body: dict,
):
    standard_repo.truncated = True
    before = await written_rows(db_session)

    response = await post_import(import_client, owner, source=STANDARD_SOURCE, **body)

    assert response.status_code == 422, response.text[:1000]
    assert error_code(response) == "repository_too_large"
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("github_status", [403, 429])
async def test_import_skill_github_rate_limit_is_429_with_reset_time(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
    github_status: int,
):
    github.rate_limit = (github_status, RESET_EPOCH)
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 429, response.text[:1000]
    assert error_code(response) == "source_rate_limited"
    assert as_epoch(error_context(response)["reset_at"]) == RESET_EPOCH
    assert await written_rows(db_session) == before


# --- entries that are not plain files -----------------------------------------


def _skill_with(extra: dict) -> dict:
    return under(STANDARD_PATH, {"SKILL.md": manifest_bytes(), **extra})


@pytest.mark.parametrize(
    "extra",
    [
        {"assets/shared": symlink("../../shared"), "references/latest.md": symlink("guide.md")},
        {"vendor/toolkit": submodule("2" * 40), "vendor/schemas": submodule("3" * 40)},
        {"assets/model.bin": lfs_pointer(), "assets/voices/en.onnx": lfs_pointer(9_000_000)},
    ],
    ids=["symlinks", "submodules", "lfs-pointers"],
)
async def test_import_skill_refuses_and_names_each_entry_that_is_not_a_plain_file(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
    extra: dict,
):
    github.add_repo("Acme-Labs", "Skill-Kit", _skill_with({"references/guide.md": b"ok\n", **extra}))
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 422, response.text[:1000]
    named = error_text(response)
    for path in extra:
        assert path in named, f"{path} is not named: {named}"
    assert "references/guide.md" not in named
    assert await written_rows(db_session) == before


async def test_import_skill_ignores_symlinks_and_submodules_outside_the_skill_directory(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        {
            "current": symlink("skills/pdf-forms"),
            "third_party/dep": submodule("4" * 40),
            "models/weights.bin": lfs_pointer(),
            **_skill_with({}),
        },
    )

    receipt = await import_standard(import_client, owner)

    assert receipt["status"] == "created"
    assert receipt["files"] == 1


async def test_import_skill_keeps_a_text_file_that_only_mentions_the_lfs_spec(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    mention = b"Large models use Git LFS (version https://git-lfs.github.com/spec/v1).\n"
    github.add_repo("Acme-Labs", "Skill-Kit", _skill_with({"references/lfs.md": mention}))

    await import_standard(import_client, owner)

    stored = await stored_file_bytes(import_client, owner, STANDARD_SLUG, "references/lfs.md")
    assert stored == mention


# --- exec bit and the streaming cap -------------------------------------------


async def test_import_skill_takes_the_exec_bit_from_the_git_mode(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    script = b"#!/bin/sh\necho run\n"
    github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        _skill_with(
            {
                "scripts/run.sh": executable(script),
                "scripts/looks-like-a-script.sh": script,
                "bin/tool": executable(binary_filler(2 * KIB)),
            }
        ),
    )

    await import_standard(import_client, owner)

    files = await version_files(import_client, owner, STANDARD_SLUG)
    assert {path: entry["executable"] for path, entry in files.items()} == {
        "SKILL.md": False,
        "scripts/run.sh": True,
        "scripts/looks-like-a-script.sh": False,
        "bin/tool": True,
    }


async def test_import_skill_stops_reading_a_file_just_past_the_per_file_cap(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    # The tree announces 12 bytes; the raw host then serves 6 MiB.
    path = "assets/grows.bin"
    repo = github.add_repo("Acme-Labs", "Skill-Kit", _skill_with({path: b"tiny payload"}))
    github.raw_overrides[(repo.key, f"{STANDARD_PATH}/{path}")] = binary_filler(6 * KIB * KIB)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    pulled = github.raw_bytes_pulled[f"{STANDARD_PATH}/{path}"]
    # One transport chunk of slack past "the cap plus one byte".
    assert pulled <= MAX_FILE_BYTES + 1 + 16 * KIB, pulled
    assert response.status_code != 500, response.text[:1000]
    if response.status_code == 201:
        receipt = response.json()
        assert receipt["incomplete"] is True
        assert [item["path"] for item in receipt["excluded"]] == [path]
        files = await version_files(import_client, owner, STANDARD_SLUG)
        assert path not in files
    else:
        assert response.status_code >= 400
        assert (await written_rows(db_session)).versions == 0
