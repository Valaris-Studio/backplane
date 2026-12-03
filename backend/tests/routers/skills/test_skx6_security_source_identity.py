# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 security rulings S4, S5 and S8: what is read, and from whom.

RED phase unless a test says PIN.

S4  The repository call comes first. A repository that does not say
    `private: false` is answered like a missing one and nothing else is
    fetched. A 40-hex ref is accepted only when GitHub's compare of the
    default branch against it says `identical` or `behind`: GitHub serves the
    commits of a fork through the parent repository's URLs.
S5  The bytes stored are the bytes the tree names: a raw body whose git blob
    id is not the tree entry's sha is refused. Raw requests ask for no
    content encoding.
S8  `.` and `..` ref segments, GitHub answers of an unexpected shape, the
    default HTTP client, file names a Windows runner cannot write, the slug
    validator's trailing newline, and the export filename.
"""

import io
import zipfile

import httpx
import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories.skills.skill import SkillRepository

from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    COMMIT,
    COMPARE,
    OMITTED,
    RAW,
    REPOSITORY,
    TREE,
    SecurityFakeGitHub,
    commit_off_the_default_branch,
    fresh_import_budget,
    github,
    json_answer,
    kinds_of,
    quiet_import_client,
    text_answer,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    SKILLS_URL,
    STANDARD_OWNER,
    STANDARD_PATH,
    STANDARD_REPO,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    Credential,
    FakeRepo,
    error_code,
    error_text,
    import_client,
    import_source,
    import_standard,
    manifest_bytes,
    owner,
    people,
    post_import,
    set_setting,
    standard_repo,
    standard_repo_files,
    stored_file_bytes,
    under,
    written_rows,
)

OLD_GUIDE = b"# Guide\n\nThe first edition.\n"
FORK_GUIDE = b"# Guide\n\nPushed to a fork, never merged here.\n"
NEW_GUIDE = b"# Guide\n\nMap each field by its label, then validate.\n"
SYNTHETIC_TOKEN = "synthetic-token-for-tests-0001"
DEFAULT_BRANCH = "trunk"
REPO_URL = f"https://github.com/{STANDARD_SOURCE}"
VALID_SHA = "a" * 40
GUIDE_IN_REPO = f"{STANDARD_PATH}/references/guide.md"
MANIFEST_IN_REPO = f"{STANDARD_PATH}/SKILL.md"


@pytest.fixture
def history_repo(github: SecurityFakeGitHub) -> FakeRepo:
    """Default branch `trunk`: tag `v1` on its first commit, one commit since."""
    repo = github.add_repo(
        STANDARD_OWNER,
        STANDARD_REPO,
        standard_repo_files(guide=OLD_GUIDE),
        default_branch=DEFAULT_BRANCH,
    )
    repo.tag("v1", repo.head)
    repo.commit(standard_repo_files())
    return repo


def _body_naming_commit(form: str, commit_sha: str) -> dict:
    return {
        "ref-field": {"source": STANDARD_SOURCE, "path": STANDARD_PATH, "ref": commit_sha},
        "owner-repo-at-sha": {"source": f"{STANDARD_SOURCE}@{commit_sha}", "path": STANDARD_PATH},
        "tree-url": {"source": f"{REPO_URL}/tree/{commit_sha}/{STANDARD_PATH}"},
    }[form]


COMMIT_FORMS = ["ref-field", "owner-repo-at-sha", "tree-url"]


# --- S4: the repository call, and private repositories ------------------------


async def test_import_skill_asks_for_the_repository_before_anything_else(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    await import_standard(import_client, owner)

    kinds = kinds_of(github.requests)
    assert kinds[0] == REPOSITORY, kinds


async def test_discover_skills_asks_for_the_repository_before_anything_else(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    listed = await post_import(import_client, owner, source=STANDARD_SOURCE)

    assert listed.status_code == 200, listed.text[:1000]
    kinds = kinds_of(github.requests)
    assert kinds[0] == REPOSITORY, kinds


@pytest.mark.parametrize(
    "repository_patch",
    [{"private": True}, {"private": OMITTED}, {"private": None}, {"private": "false"}],
    ids=["private-true", "private-missing", "private-null", "private-not-a-boolean"],
)
@pytest.mark.parametrize("with_path", [True, False], ids=["import", "discovery"])
async def test_import_skill_repository_not_stated_public_is_answered_as_missing(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: SecurityFakeGitHub,
    monkeypatch: pytest.MonkeyPatch,
    repository_patch: dict,
    with_path: bool,
):
    # The token is what makes a private repository readable at all.
    set_setting(monkeypatch, "SKILLS_IMPORT_GITHUB_TOKEN", SYNTHETIC_TOKEN)
    body = {"source": STANDARD_SOURCE}
    if with_path:
        body["path"] = STANDARD_PATH
    missing = await post_import(import_client, owner, **body)
    assert missing.status_code == 404, missing.text[:1000]
    repo = github.add_repo(STANDARD_OWNER, STANDARD_REPO, standard_repo_files())
    public = await post_import(import_client, owner, **body)
    assert public.status_code in (200, 201), public.text[:1000]
    before = await written_rows(db_session)
    github.requests.clear()
    github.repository_patches[repo.key] = repository_patch

    response = await post_import(import_client, owner, **body)

    assert response.status_code == 404, response.text[:1000]
    assert error_code(response) == "source_not_found_or_private"
    assert response.json() == missing.json()
    assert kinds_of(github.requests) == [REPOSITORY]
    assert await written_rows(db_session) == before


# --- S4: a commit id as the ref -----------------------------------------------


@pytest.mark.parametrize("form", COMMIT_FORMS)
async def test_import_skill_commit_behind_the_default_branch_is_accepted_after_a_compare(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    history_repo: FakeRepo,
    github: SecurityFakeGitHub,
    form: str,
):
    first_commit = history_repo.refs["v1"]

    receipt = await import_standard(import_client, owner, **_body_naming_commit(form, first_commit))

    assert receipt["commit"] == first_commit
    compared = [request.path.lower() for request in github.compare_requests]
    assert compared == [
        f"/repos/{STANDARD_SOURCE.lower()}/compare/{DEFAULT_BRANCH}...{first_commit}"
    ]
    assert (await import_source(db_session, STANDARD_SLUG))["ref_kind"] == "commit"
    assert (
        await stored_file_bytes(import_client, owner, STANDARD_SLUG, "references/guide.md")
        == OLD_GUIDE
    )


async def test_import_skill_commit_identical_to_the_default_branch_is_accepted_after_a_compare(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    history_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    receipt = await import_standard(import_client, owner, ref=history_repo.head)

    assert receipt["commit"] == history_repo.head
    assert len(github.compare_requests) == 1, kinds_of(github.requests)
    assert (await import_source(db_session, STANDARD_SLUG))["ref_kind"] == "commit"


@pytest.mark.parametrize(
    ("form", "compare_answer"),
    [
        ("ref-field", "ahead"),
        ("ref-field", "diverged"),
        ("ref-field", 404),
        ("owner-repo-at-sha", "diverged"),
        ("tree-url", "diverged"),
    ],
)
async def test_import_skill_commit_not_on_the_default_branch_is_refused(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    history_repo: FakeRepo,
    github: SecurityFakeGitHub,
    form: str,
    compare_answer: str | int,
):
    # The same request naming a commit of the branch is taken.
    on_the_branch = _body_naming_commit(form, history_repo.refs["v1"])
    await import_standard(import_client, owner, slug="forms-first-edition", **on_the_branch)
    fork_commit = commit_off_the_default_branch(
        history_repo, standard_repo_files(guide=FORK_GUIDE)
    )
    github.compare_answers[fork_commit] = compare_answer
    before = await written_rows(db_session)
    github.requests.clear()

    response = await post_import(
        import_client, owner, **_body_naming_commit(form, fork_commit)
    )

    assert response.status_code == 422, response.text[:1000]
    assert error_code(response) == "commit_not_on_default_branch"
    told = error_text(response).lower()
    assert "branch" in told and "tag" in told, told
    kinds = kinds_of(github.requests)
    assert COMPARE in kinds, kinds
    assert TREE not in kinds and RAW not in kinds, kinds
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("ref", [None, "v1", DEFAULT_BRANCH], ids=["default", "tag", "branch"])
async def test_import_skill_named_ref_makes_no_compare_call(
    import_client: AsyncClient,
    owner: Credential,
    history_repo: FakeRepo,
    github: SecurityFakeGitHub,
    ref: str | None,
):
    """PIN: only a commit id is checked against the default branch."""
    body = {"ref": ref} if ref else {}

    await import_standard(import_client, owner, **body)

    assert github.compare_requests == []


@pytest.mark.parametrize(
    ("ref", "ref_kind"),
    [(None, "default_branch"), ("v1", "named_ref"), (DEFAULT_BRANCH, "named_ref")],
    ids=["default", "tag", "the-default-branch-by-name"],
)
async def test_import_skill_records_how_the_ref_was_named(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    history_repo: FakeRepo,
    ref: str | None,
    ref_kind: str,
):
    body = {"ref": ref} if ref else {}

    await import_standard(import_client, owner, **body)

    assert (await import_source(db_session, STANDARD_SLUG)).get("ref_kind") == ref_kind


@pytest.mark.parametrize(
    ("ref", "kinds"),
    [
        (None, [REPOSITORY, COMMIT, TREE]),
        ("v1", [REPOSITORY, COMMIT, TREE]),
        ("a-commit", [COMMIT, COMPARE, REPOSITORY, TREE]),
    ],
    ids=["default", "tag", "commit"],
)
async def test_import_skill_reads_the_licence_from_the_one_repository_call(
    import_client: AsyncClient,
    owner: Credential,
    history_repo: FakeRepo,
    github: SecurityFakeGitHub,
    ref: str | None,
    kinds: list[str],
):
    """S6: repository, commit and tree, plus compare for a commit id. The
    licence costs no call of its own."""
    if ref == "a-commit":
        ref = history_repo.refs["v1"]
    body = {"ref": ref} if ref else {}

    receipt = await import_standard(import_client, owner, **body)

    made = kinds_of(github.api_requests)
    assert made[0] == REPOSITORY, made
    assert sorted(made) == sorted(kinds), made
    assert receipt["license"]["repo_spdx"] == "MIT"


# --- S5: the bytes are the ones the tree names --------------------------------


@pytest.mark.parametrize("tampered_path", [GUIDE_IN_REPO, MANIFEST_IN_REPO], ids=["guide", "manifest"])
async def test_import_skill_raw_body_that_is_not_the_tree_blob_is_refused(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    tampered_path: str,
):
    await import_standard(quiet_import_client, owner)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    committed = standard_repo.commits[standard_repo.head][tampered_path].data
    # Same length, other bytes: only the blob id tells them apart.
    github.raw_overrides[(standard_repo.key, tampered_path)] = committed[:-2] + b"!\n"
    assert len(github.raw_overrides[(standard_repo.key, tampered_path)]) == len(committed)
    before = await written_rows(db_session)

    response = await post_import(
        quiet_import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 502, response.text[:1000]
    assert error_code(response) == "source_unavailable"
    assert await written_rows(db_session) == before


async def test_import_skill_raw_requests_ask_for_no_content_encoding(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    listed = await post_import(import_client, owner, source=STANDARD_SOURCE)
    assert listed.status_code == 200, listed.text[:1000]
    await import_standard(import_client, owner)

    assert len(github.raw_requests) >= 5
    asked = {request.headers.get("accept-encoding") for request in github.raw_requests}
    assert asked == {"identity"}


# --- S8: ref segments ---------------------------------------------------------


@pytest.mark.parametrize(
    "body",
    [
        {"source": STANDARD_SOURCE, "path": STANDARD_PATH, "ref": "."},
        {"source": STANDARD_SOURCE, "path": STANDARD_PATH, "ref": "a/./b"},
        {"source": STANDARD_SOURCE, "path": STANDARD_PATH, "ref": "./main"},
        {"source": STANDARD_SOURCE, "path": STANDARD_PATH, "ref": "main/."},
        {"source": f"{STANDARD_SOURCE}@.", "path": STANDARD_PATH},
    ],
    ids=["dot", "dot-inside", "dot-first", "dot-last", "dot-after-at"],
)
async def test_import_skill_ref_with_a_dot_segment_is_refused_before_any_request(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    body: dict,
):
    await import_standard(import_client, owner, ref="main")
    before = await written_rows(db_session)
    github.requests.clear()

    response = await post_import(import_client, owner, **body)

    assert response.status_code == 422, response.text[:1000]
    assert github.requests == [], [request.url for request in github.requests]
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("ref", ["..", "a/../b", "../main"])
async def test_import_skill_ref_with_a_dot_dot_segment_is_refused_before_any_request(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    ref: str,
):
    """PIN: refused since the first version of the import."""
    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, ref=ref
    )

    assert response.status_code == 422, response.text[:1000]
    assert github.requests == []


# --- S8: GitHub answers of an unexpected shape --------------------------------

NOT_JSON = text_answer("<html><body>Bad gateway</body></html>")
FIRST_TREE_ENTRY_WITHOUT_MODE_OR_SHA = {
    "sha": VALID_SHA,
    "truncated": False,
    "tree": [{"path": MANIFEST_IN_REPO, "type": "blob"}],
}

MALFORMED_ANSWERS = [
    (COMMIT, json_answer([])),
    (COMMIT, json_answer("a string")),
    (COMMIT, json_answer({"sha": VALID_SHA})),
    (COMMIT, json_answer({"sha": VALID_SHA, "commit": "detached"})),
    (COMMIT, json_answer({"sha": VALID_SHA, "commit": {"tree": {}}})),
    (COMMIT, json_answer({"sha": VALID_SHA, "commit": {"tree": {"sha": 7}}})),
    (COMMIT, NOT_JSON),
    (TREE, json_answer([])),
    (TREE, json_answer({"sha": VALID_SHA})),
    (TREE, json_answer({"sha": VALID_SHA, "tree": "not a list"})),
    (TREE, json_answer({"sha": VALID_SHA, "tree": [7]})),
    (TREE, json_answer(FIRST_TREE_ENTRY_WITHOUT_MODE_OR_SHA)),
    (TREE, NOT_JSON),
    (REPOSITORY, json_answer([])),
    (REPOSITORY, json_answer("a string")),
    (REPOSITORY, NOT_JSON),
    (COMPARE, json_answer([])),
    (COMPARE, json_answer({"ahead_by": 0})),
    (COMPARE, NOT_JSON),
]
MALFORMED_IDS = [
    "commit-list",
    "commit-string",
    "commit-without-commit",
    "commit-commit-not-an-object",
    "commit-without-tree-sha",
    "commit-tree-sha-not-a-string",
    "commit-not-json",
    "tree-list",
    "tree-without-tree",
    "tree-tree-not-a-list",
    "tree-entry-not-an-object",
    "tree-entry-without-mode-or-sha",
    "tree-not-json",
    "repository-list",
    "repository-string",
    "repository-not-json",
    "compare-list",
    "compare-without-status",
    "compare-not-json",
]


@pytest.mark.parametrize(("kind", "answer"), MALFORMED_ANSWERS, ids=MALFORMED_IDS)
async def test_import_skill_github_answer_of_another_shape_is_502_never_500(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    history_repo: FakeRepo,
    github: SecurityFakeGitHub,
    kind: str,
    answer,
):
    first_commit = history_repo.refs["v1"]
    await import_standard(quiet_import_client, owner, slug="forms-first-edition", ref=first_commit)
    before = await written_rows(db_session)
    github.answers[kind] = answer
    # A commit id is the one ref that also draws a compare call.
    ref = first_commit if kind == COMPARE else None
    body = {"source": STANDARD_SOURCE, "path": STANDARD_PATH}
    if ref:
        body["ref"] = ref

    response = await post_import(quiet_import_client, owner, **body)

    assert response.status_code == 502, response.text[:1000]
    assert error_code(response) == "source_unavailable"
    assert await written_rows(db_session) == before


@pytest.mark.parametrize(
    ("kind", "answer"),
    [(COMMIT, json_answer([])), (TREE, json_answer({"sha": VALID_SHA})), (REPOSITORY, NOT_JSON)],
    ids=["commit-list", "tree-without-tree", "repository-not-json"],
)
async def test_discover_skills_github_answer_of_another_shape_is_502_never_500(
    quiet_import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    kind: str,
    answer,
):
    listed = await post_import(quiet_import_client, owner, source=STANDARD_SOURCE)
    assert listed.status_code == 200, listed.text[:1000]
    github.answers[kind] = answer

    response = await post_import(quiet_import_client, owner, source=STANDARD_SOURCE)

    assert response.status_code == 502, response.text[:1000]
    assert error_code(response) == "source_unavailable"


# --- S8: the default client ---------------------------------------------------


async def test_get_skill_import_http_client_ignores_the_environment_and_follows_no_redirect():
    from app.services.skills.import_service import get_skill_import_http_client

    dependency = get_skill_import_http_client()
    http_client = await dependency.__anext__()
    try:
        assert isinstance(http_client, httpx.AsyncClient)
        # Proxies and netrc credentials come in through the environment.
        assert http_client.trust_env is False
        assert http_client.follow_redirects is False
    finally:
        await dependency.aclose()


# --- S8: file names a Windows runner cannot write -----------------------------

UNWRITABLE_ON_WINDOWS = [
    "references/CON",
    "references/PRN",
    "references/aux.md",
    "references/nul.txt",
    "references/COM1",
    "references/com9.log",
    "references/LPT1.txt",
    "references/notes.",
    "references/notes ",
    "drafts /plan.md",
    "drafts./plan.md",
    "references/a:b.md",
    "aux/notes.md",
]


@pytest.mark.parametrize("unwritable", UNWRITABLE_ON_WINDOWS)
async def test_import_skill_file_name_windows_cannot_write_is_refused_naming_it(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: SecurityFakeGitHub,
    unwritable: str,
):
    github.add_repo(
        STANDARD_OWNER,
        STANDARD_REPO,
        under(
            STANDARD_PATH,
            {
                "SKILL.md": manifest_bytes(),
                "references/guide.md": b"# Guide\n",
                unwritable: b"synthetic\n",
            },
        ),
    )
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 422, response.text[:1000]
    assert error_code(response) == "unsupported_file_names"
    assert unwritable in error_text(response)
    assert "references/guide.md" not in error_text(response)
    assert await written_rows(db_session) == before

    receipt = await import_standard(import_client, owner, exclude=[unwritable])
    assert receipt["status"] == "created"
    assert receipt["files"] == 2
    assert [item["path"] for item in receipt["excluded"]] == [unwritable]


async def test_import_skill_names_that_only_resemble_device_names_are_stored(
    import_client: AsyncClient,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    """PIN: the refusal is for device names, not for every name near one."""
    lookalikes = {
        "references/CONSOLE.md": b"one\n",
        "references/icon.md": b"two\n",
        "references/com10.txt": b"three\n",
        "references/auxiliary.md": b"four\n",
        "references/null.txt": b"five\n",
        "references/.hidden": b"six\n",
        "references/a.b.md": b"seven\n",
        "console/notes.md": b"eight\n",
    }
    github.add_repo(
        STANDARD_OWNER,
        STANDARD_REPO,
        under(STANDARD_PATH, {"SKILL.md": manifest_bytes(), **lookalikes}),
    )

    receipt = await import_standard(import_client, owner)

    assert receipt["files"] == len(lookalikes) + 1
    assert receipt["incomplete"] is False


# --- S8: the slug validator and the export filename ---------------------------


def _hand_written(slug: str) -> dict:
    return {
        "slug": slug,
        "files": [
            {"path": "SKILL.md", "content": manifest_bytes("Release Notes", "Written here.").decode()}
        ],
    }


@pytest.mark.parametrize("slug", ["release-notes\n"], ids=["lf"])
async def test_create_skill_slug_with_a_trailing_newline_is_unprocessable(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    slug: str,
):
    refused = await import_client.post(
        SKILLS_URL, json=_hand_written(slug), headers=owner.headers
    )

    assert refused.status_code == 422, refused.text[:1000]
    assert (await written_rows(db_session)).skills == 0
    created = await import_client.post(
        SKILLS_URL, json=_hand_written("release-notes"), headers=owner.headers
    )
    assert created.status_code == 201, created.text[:1000]


async def test_export_skill_version_filename_comes_from_the_stored_slug(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    monkeypatch: pytest.MonkeyPatch,
):
    await import_standard(import_client, owner)
    as_asked = "PDF-Forms"
    assert as_asked.lower() == STANDARD_SLUG

    # A lookup that finds the skill for a slug written differently, as a
    # case-insensitive collation would: the one way the URL segment and the
    # stored slug can differ.
    for lookup_name in ("get_by_slug", "get_detail_by_slug"):
        real_lookup = getattr(SkillRepository, lookup_name)

        async def lookup(self, workspace_id, slug, _real=real_lookup):
            return await _real(self, workspace_id, slug.lower())

        monkeypatch.setattr(SkillRepository, lookup_name, lookup)

    exported = await import_client.get(
        f"{SKILLS_URL}/{as_asked}/versions/1/export", headers=owner.headers
    )

    assert exported.status_code == 200, exported.text[:1000]
    disposition = exported.headers["content-disposition"]
    assert f"{STANDARD_SLUG}-v1.zip" in disposition, disposition
    assert as_asked not in disposition, disposition
    roots = {name.split("/", 1)[0] for name in zipfile.ZipFile(io.BytesIO(exported.content)).namelist()}
    assert roots == {STANDARD_SLUG}
