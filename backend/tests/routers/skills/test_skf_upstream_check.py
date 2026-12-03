# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF R1: POST /skills/{skill_slug}/upstream-check, the update check a person
asks for.

RED phase unless a test says PIN.

The check compares the skill directory's tree id stored with the newest
imported version against the same directory at the tip of the same ref, and
answers `up_to_date`, `update_available` or `source_gone`. It reads GitHub as
an import does up to the tree (repository, commit, recursive tree) and fetches
no file. It writes no version, no audit event and no activity: the one thing
it writes is its own answer, on `skills.upstream_check`, which the skill
detail then returns to every reader.

Who may ask is who may import: members and above, by session or by their own
key, never an agent-linked key. A check spends one call of the import budget
and obeys the import off switch, the GitHub deadline and the rule that no
database connection is held while GitHub is read.
"""

import asyncio
import json
import time

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.main import create_app
from app.models.user import User
from app.services.skills import import_service

from tests.routers.skills.skf_support import (
    AGENT_KEY_REFUSAL,
    listed_skills,
    publish,
)
from tests.routers.skills.skf_upstream_support import (
    CHECK_KEYS,
    CHECK_SCHEMA_NAME,
    CHECKED_BY_KEYS,
    FIXED_COMMIT,
    GONE_NOT_FOUND_OR_PRIVATE,
    GONE_PATH_NOT_FOUND,
    GONE_REASONS,
    GONE_REF_NOT_FOUND,
    IMPORTED_KEYS,
    NEW_GUIDE,
    NEWER_GUIDE,
    NOT_IMPORTED,
    RESULTS,
    SKILL_ARCHIVED,
    SOURCE_GONE,
    UP_TO_DATE,
    UPDATE_AVAILABLE,
    UPSTREAM_KEYS,
    change_repository_outside_the_skill,
    change_skill_upstream,
    check_upstream,
    check_url,
    post_check,
    skill_tree_at,
    stored_check,
)
from tests.routers.skills.skx4_support import (
    FIRST_BODY,
    SECOND_BODY,
    SLUG,
    add_draft,
    manifest_file,
    skill_detail,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    COMMIT,
    DEADLINE_CONSTANT,
    OMITTED,
    REPOSITORY,
    TREE,
    SecurityFakeGitHub,
    connections_checked_out,
    fresh_import_budget,
    github,
    json_answer,
    kinds_of,
    pooled_client,
    pooled_engine,
    pooled_people,
    quiet_import_client,
    text_answer,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    AGENT_KEY,
    API_HOST,
    HUMAN_CREDENTIALS,
    PLAIN_KEY,
    POLICIES,
    SKILLS_URL,
    STANDARD_PATH,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    Credential,
    FakeRepo,
    as_epoch,
    candidate_paths,
    credential_for,
    error_code,
    error_context,
    import_client,
    import_standard,
    owner,
    people,
    post_import,
    session_of,
    set_setting,
    standard_repo,
    standard_repo_files,
    standard_skill_files,
    stored_skill,
    switch_policy,
    symlink,
    under,
    written_rows,
)

SHORT_DEADLINE_SECONDS = 0.3
STALL_SECONDS = 2.5
IMPORT_CALLS_PER_MINUTE = 10
CHECK_REQUEST_KINDS = sorted([REPOSITORY, COMMIT, TREE])
MOVED_PATH = "skills/pdf-form-filler"
TAG = "v1.2.0"


def assert_refused(response, refusal: tuple[int, str]) -> None:
    status_code, code = refusal
    assert response.status_code == status_code, response.text[:1000]
    assert error_code(response) == code


# --- the result: the same tree, another tree ----------------------------------


async def test_check_upstream_unchanged_source_is_up_to_date(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    imported_commit = standard_repo.head
    skill_tree = skill_tree_at(standard_repo, imported_commit)

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UP_TO_DATE
    assert answer["imported"] == {
        "commit": imported_commit,
        "tree_sha": skill_tree,
        "version": 1,
    }
    assert answer["upstream"] == {"commit": imported_commit, "tree_sha": skill_tree}
    assert answer["gone_reason"] is None
    assert answer["candidates"] == []


async def test_check_upstream_changed_skill_directory_is_update_available(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    imported_commit = standard_repo.head
    upstream_commit = change_skill_upstream(standard_repo)

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UPDATE_AVAILABLE
    assert answer["imported"] == {
        "commit": imported_commit,
        "tree_sha": skill_tree_at(standard_repo, imported_commit),
        "version": 1,
    }
    assert answer["upstream"] == {
        "commit": upstream_commit,
        "tree_sha": skill_tree_at(standard_repo, upstream_commit),
    }
    assert answer["upstream"]["tree_sha"] != answer["imported"]["tree_sha"]
    assert answer["gone_reason"] is None
    assert answer["candidates"] == []


async def test_check_upstream_new_commit_outside_the_skill_directory_is_up_to_date(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    """The commit moved and the skill's tree did not: what is compared is the
    tree, and `upstream` still names the commit that was read."""
    await import_standard(import_client, owner)
    imported_commit = standard_repo.head
    upstream_commit = change_repository_outside_the_skill(standard_repo)

    answer = await check_upstream(import_client, owner)

    assert upstream_commit != imported_commit
    assert answer["result"] == UP_TO_DATE
    assert answer["imported"]["commit"] == imported_commit
    assert answer["upstream"] == {
        "commit": upstream_commit,
        "tree_sha": answer["imported"]["tree_sha"],
    }


async def test_check_upstream_compares_with_the_newest_imported_version(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    second_commit = change_skill_upstream(standard_repo)
    second_import = await import_standard(import_client, owner)
    assert (second_import["status"], second_import["version"]) == ("new_version", 2)

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UP_TO_DATE
    assert answer["imported"] == {
        "commit": second_commit,
        "tree_sha": skill_tree_at(standard_repo, second_commit),
        "version": 2,
    }


async def test_check_upstream_skill_edited_by_hand_still_compares_with_its_import(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    """A hand-written version on top is not what upstream is compared with."""
    await import_standard(import_client, owner)
    await publish(import_client, owner, STANDARD_SLUG, 1)
    edited = await add_draft(
        import_client, owner, [manifest_file(SECOND_BODY, name=STANDARD_SLUG)], STANDARD_SLUG
    )
    await publish(import_client, owner, STANDARD_SLUG, edited)

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UP_TO_DATE
    assert answer["imported"]["version"] == 1
    assert answer["imported"]["commit"] == standard_repo.head


async def test_check_upstream_import_with_files_left_out_is_up_to_date_when_unchanged(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner, exclude=["references/"])

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UP_TO_DATE


@pytest.mark.parametrize(
    "upstream_change",
    ["a_symlink_was_added", "the_file_left_out_was_removed"],
)
async def test_check_upstream_change_an_import_would_refuse_is_still_update_available(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    upstream_change: str,
):
    """The check compares trees. Whether the new tree can be imported (bundle
    rules, an `exclude` that no longer matches) is the import's answer to
    give, not a refusal of the check."""
    await import_standard(import_client, owner, exclude=["references/guide.md"])
    skill_files = standard_skill_files()
    if upstream_change == "a_symlink_was_added":
        skill_files["latest.md"] = symlink("SKILL.md")
    else:
        del skill_files["references/guide.md"]
    upstream_commit = standard_repo.commit(
        {"README.md": b"# Skill kit\n", **under(STANDARD_PATH, skill_files)}
    )

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UPDATE_AVAILABLE
    assert answer["upstream"]["commit"] == upstream_commit


# --- the result: which ref is followed ----------------------------------------


async def test_check_upstream_named_ref_follows_that_ref_not_the_default_branch(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    tagged_commit = standard_repo.head
    standard_repo.tag(TAG, tagged_commit)
    await import_standard(import_client, owner, ref=TAG)
    change_skill_upstream(standard_repo)
    github.requests.clear()

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UP_TO_DATE
    assert answer["upstream"]["commit"] == tagged_commit
    commit_requests = [
        request
        for request in github.api_requests
        if "/commits/" in request.path
    ]
    assert [request.path.rpartition("/commits/")[2] for request in commit_requests] == [TAG]


async def test_check_upstream_named_ref_that_moved_is_update_available(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    standard_repo.tag(TAG, standard_repo.head)
    await import_standard(import_client, owner, ref=TAG)
    moved_to = change_skill_upstream(standard_repo)
    standard_repo.tag(TAG, moved_to)

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UPDATE_AVAILABLE
    assert answer["upstream"] == {
        "commit": moved_to,
        "tree_sha": skill_tree_at(standard_repo, moved_to),
    }


async def test_check_upstream_skill_imported_from_a_commit_id_is_422_fixed_commit(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    """A commit id never moves: there is nothing to check, and GitHub is not
    asked."""
    await import_standard(import_client, owner, ref=standard_repo.head)
    change_skill_upstream(standard_repo)
    github.requests.clear()

    response = await post_check(import_client, owner)

    assert_refused(response, FIXED_COMMIT)
    assert github.requests == [], kinds_of(github.requests)
    assert await stored_check(db_session) is None


# --- the result: the source is gone -------------------------------------------


async def test_check_upstream_deleted_repository_is_source_gone(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    await import_standard(import_client, owner)
    imported_commit = standard_repo.head
    del github.repos[standard_repo.key]

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == SOURCE_GONE
    assert answer["gone_reason"] == GONE_NOT_FOUND_OR_PRIVATE
    assert answer["upstream"] is None
    assert answer["candidates"] == []
    assert (answer["imported"]["commit"], answer["imported"]["version"]) == (
        imported_commit,
        1,
    )


@pytest.mark.parametrize("private", [True, OMITTED], ids=["private", "unsaid"])
async def test_check_upstream_repository_no_longer_public_is_source_gone(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    private,
):
    """The server's token may still read it: only a repository that says it
    is public is read any further."""
    await import_standard(import_client, owner)
    github.repository_patches[standard_repo.key] = {"private": private}
    github.requests.clear()

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == SOURCE_GONE
    assert answer["gone_reason"] == GONE_NOT_FOUND_OR_PRIVATE
    assert answer["upstream"] is None
    assert kinds_of(github.requests) == [REPOSITORY]


async def test_check_upstream_deleted_ref_is_source_gone(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    standard_repo.tag(TAG, standard_repo.head)
    await import_standard(import_client, owner, ref=TAG)
    del standard_repo.refs[TAG]

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == SOURCE_GONE
    assert answer["gone_reason"] == GONE_REF_NOT_FOUND
    assert answer["upstream"] is None
    assert answer["candidates"] == []


async def test_check_upstream_removed_skill_directory_is_source_gone_with_candidates(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    standard_repo.commit(
        {"README.md": b"# Skill kit\n", **under(MOVED_PATH, standard_skill_files())}
    )

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == SOURCE_GONE
    assert answer["gone_reason"] == GONE_PATH_NOT_FOUND
    assert answer["upstream"] is None
    assert candidate_paths(answer["candidates"]) == [MOVED_PATH]
    assert all(isinstance(candidate, str) for candidate in answer["candidates"])


async def test_check_upstream_removed_skill_directory_with_no_other_skill_has_no_candidates(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    standard_repo.commit({"README.md": b"# Skill kit, emptied\n"})

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == SOURCE_GONE
    assert answer["gone_reason"] == GONE_PATH_NOT_FOUND
    assert answer["candidates"] == []


# --- what is stored, and what is not written ----------------------------------


async def test_check_upstream_says_who_checked_and_when(
    import_client: AsyncClient,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    member = people["member"]

    answer = await check_upstream(import_client, session_of(member))

    assert set(answer["checked_by"]) == CHECKED_BY_KEYS
    assert answer["checked_by"] == {"user_id": str(member.id), "user_name": member.name}
    assert abs(as_epoch(answer["checked_at"]) - time.time()) < 300, answer["checked_at"]
    assert set(answer["imported"]) == IMPORTED_KEYS
    assert set(answer["upstream"]) == UPSTREAM_KEYS


async def test_check_upstream_stores_its_answer_on_the_skill(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    assert await stored_check(db_session) is None
    change_skill_upstream(standard_repo)

    answer = await check_upstream(import_client, owner)

    assert await stored_check(db_session) == answer


async def test_get_skill_returns_the_last_check_to_every_reader(
    import_client: AsyncClient,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    change_skill_upstream(standard_repo)
    answer = await check_upstream(import_client, session_of(people["member"]))

    for reader in ("owner", "viewer"):
        detail = await skill_detail(import_client, session_of(people[reader]), STANDARD_SLUG)
        assert detail["upstream_check"] == answer, reader


async def test_check_upstream_source_gone_is_stored_too(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    await import_standard(import_client, owner)
    del github.repos[standard_repo.key]

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == SOURCE_GONE
    assert await stored_check(db_session) == answer
    detail = await skill_detail(import_client, owner, STANDARD_SLUG)
    assert detail["upstream_check"] == answer


async def test_check_upstream_again_replaces_the_stored_answer(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    first = await check_upstream(import_client, owner)
    change_skill_upstream(standard_repo)

    second = await check_upstream(import_client, session_of(people["admin"]))

    assert (first["result"], second["result"]) == (UP_TO_DATE, UPDATE_AVAILABLE)
    assert await stored_check(db_session) == second
    assert second["checked_by"]["user_id"] == str(people["admin"].id)


async def test_check_upstream_writes_no_version_event_or_activity(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await publish(import_client, owner, STANDARD_SLUG, 1)
    change_skill_upstream(standard_repo)
    rows_before = await written_rows(db_session)
    detail_before = await skill_detail(import_client, owner, STANDARD_SLUG)

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UPDATE_AVAILABLE
    assert await written_rows(db_session) == rows_before
    detail_after = await skill_detail(import_client, owner, STANDARD_SLUG)
    for unchanged in ("versions", "latest_published_version", "source", "origin", "archived_at"):
        assert detail_after[unchanged] == detail_before[unchanged], unchanged


async def test_check_upstream_leaves_the_skill_listing_as_it_was(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    """The listing is ordered by slug and shows no check: nothing in it moves
    but the skill's `updated_at`, which storing the answer may touch."""
    created = await import_client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert created.status_code == 201, created.text[:1000]
    await import_standard(import_client, owner)
    change_skill_upstream(standard_repo)
    before = await listed_skills(import_client, owner)

    await check_upstream(import_client, owner)

    after = await listed_skills(import_client, owner)
    assert list(after) == list(before)
    for slug, item in before.items():
        assert {**after[slug], "updated_at": None} == {**item, "updated_at": None}, slug
    assert after[SLUG]["updated_at"] == before[SLUG]["updated_at"]


async def test_import_skill_that_lands_the_update_clears_the_stored_check(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    """Once the update is a draft here, "update available" is no longer true:
    the stored answer goes back to null until someone checks again."""
    await import_standard(import_client, owner)
    change_skill_upstream(standard_repo)
    stale = await check_upstream(import_client, owner)
    assert stale["result"] == UPDATE_AVAILABLE

    landed = await import_standard(import_client, owner)

    assert (landed["status"], landed["version"]) == ("new_version", 2)
    assert await stored_check(db_session) is None
    detail = await skill_detail(import_client, owner, STANDARD_SLUG)
    assert detail["upstream_check"] is None


async def test_import_skill_that_finds_nothing_new_clears_the_stored_check(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    """Every import that lands clears the answer, the one that writes no
    version too: what it read is newer than the stored check."""
    await import_standard(import_client, owner)
    earlier = await check_upstream(import_client, owner)
    assert earlier["result"] == UP_TO_DATE

    landed = await import_standard(import_client, owner)

    assert landed["status"] == "unchanged"
    assert await stored_check(db_session) is None
    detail = await skill_detail(import_client, owner, STANDARD_SLUG)
    assert detail["upstream_check"] is None


async def test_check_upstream_after_the_update_was_imported_is_up_to_date(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    change_skill_upstream(standard_repo)
    await check_upstream(import_client, owner)
    await import_standard(import_client, owner)

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UP_TO_DATE
    assert answer["imported"]["version"] == 2
    change_skill_upstream(standard_repo, guide=NEWER_GUIDE)
    assert (await check_upstream(import_client, owner))["result"] == UPDATE_AVAILABLE


# --- who may ask --------------------------------------------------------------


@pytest.mark.parametrize("policy", POLICIES)
@pytest.mark.parametrize("role", ["owner", "admin", "member"])
@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
async def test_check_upstream_allowed_for_importing_roles_by_session_and_plain_key(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
    policy: str,
    role: str,
    kind: str,
):
    await switch_policy(import_client, people["owner"], policy)
    await import_standard(import_client, owner)
    credential = await credential_for(db_session, people[role], kind)

    answer = await check_upstream(import_client, credential)

    assert answer["result"] == UP_TO_DATE
    assert answer["checked_by"]["user_id"] == str(people[role].id)


@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
async def test_check_upstream_viewer_is_forbidden(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    kind: str,
):
    await import_standard(import_client, owner)
    credential = await credential_for(db_session, people["viewer"], kind)
    github.requests.clear()

    response = await post_check(import_client, credential)

    # The route exists and refuses: a 403 of the path alone would not say so.
    assert check_url() in _served_paths()
    assert response.status_code == 403, response.text[:1000]
    assert github.requests == [], kinds_of(github.requests)
    assert await stored_check(db_session) is None


async def test_check_upstream_non_member_is_forbidden(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    await import_standard(import_client, owner)
    outsider = User(email="outsider-skf-check@valaris.dev", name="outsider")
    db_session.add(outsider)
    await db_session.flush()
    github.requests.clear()

    response = await post_check(import_client, session_of(outsider))

    assert check_url() in _served_paths()
    assert response.status_code == 403, response.text[:1000]
    assert github.requests == [], kinds_of(github.requests)
    assert await stored_check(db_session) is None


@pytest.mark.parametrize("policy", POLICIES)
async def test_check_upstream_agent_linked_key_is_refused(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    policy: str,
):
    # The key belongs to the workspace OWNER: only the agent link can refuse it.
    await switch_policy(import_client, people["owner"], policy)
    await import_standard(import_client, owner)
    runner_key = await credential_for(db_session, people["owner"], AGENT_KEY)
    github.requests.clear()

    response = await post_check(import_client, runner_key)

    assert response.status_code == 403, response.text[:1000]
    assert response.json()["detail"] == AGENT_KEY_REFUSAL
    assert github.requests == [], kinds_of(github.requests)
    assert await stored_check(db_session) is None


def _served_paths() -> set[str]:
    """The upstream-check paths the app serves, with the test's workspace and
    skill filled in."""
    return {
        route.path.replace("{slug}", "default").replace("{skill_slug}", STANDARD_SLUG)
        for route in create_app().routes
        if "POST" in getattr(route, "methods", set())
    }


# --- refused before GitHub is asked -------------------------------------------


async def test_check_upstream_skill_never_imported_is_422_not_imported(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: SecurityFakeGitHub,
):
    created = await import_client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert created.status_code == 201, created.text[:1000]

    response = await post_check(import_client, owner, SLUG)

    assert_refused(response, NOT_IMPORTED)
    assert github.requests == [], kinds_of(github.requests)
    assert await stored_check(db_session, SLUG) is None


async def test_check_upstream_unknown_skill_is_404(
    import_client: AsyncClient, owner: Credential, github: SecurityFakeGitHub
):
    response = await post_check(import_client, owner, "no-such-skill")

    assert check_url() in _served_paths()
    assert response.status_code == 404, response.text[:1000]
    assert github.requests == [], kinds_of(github.requests)


async def test_check_upstream_archived_skill_is_422_skill_archived(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    await import_standard(import_client, owner)
    archived = await import_client.post(
        f"{SKILLS_URL}/{STANDARD_SLUG}/archive", headers=owner.headers
    )
    assert archived.status_code == 200, archived.text[:1000]
    change_skill_upstream(standard_repo)
    github.requests.clear()

    response = await post_check(import_client, owner)

    assert_refused(response, SKILL_ARCHIVED)
    assert github.requests == [], kinds_of(github.requests)
    assert await stored_check(db_session) is None


async def test_check_upstream_unarchived_skill_can_be_checked_again(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    for action in ("archive", "unarchive"):
        changed = await import_client.post(
            f"{SKILLS_URL}/{STANDARD_SLUG}/{action}", headers=owner.headers
        )
        assert changed.status_code == 200, changed.text[:1000]

    answer = await check_upstream(import_client, owner)

    assert answer["result"] == UP_TO_DATE


async def test_check_upstream_disabled_by_config_is_forbidden_with_the_import_code(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    monkeypatch,
):
    await import_standard(import_client, owner)
    set_setting(monkeypatch, "SKILLS_IMPORT_ENABLED", False)
    github.requests.clear()

    response = await post_check(import_client, owner)

    assert_refused(response, (403, "skills_import_disabled"))
    assert github.requests == [], kinds_of(github.requests)
    assert await stored_check(db_session) is None


# --- what is asked of GitHub --------------------------------------------------


@pytest.mark.parametrize("upstream", ["unchanged", "changed"])
async def test_check_upstream_reads_repository_commit_and_tree_and_no_file(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    upstream: str,
):
    await import_standard(import_client, owner)
    if upstream == "changed":
        change_skill_upstream(standard_repo)
    github.requests.clear()
    github.raw_bytes_pulled.clear()

    await check_upstream(import_client, owner)

    assert sorted(kinds_of(github.requests)) == CHECK_REQUEST_KINDS
    assert {request.host for request in github.requests} == {API_HOST}
    assert github.raw_requests == []
    assert github.raw_bytes_pulled == {}
    assert github.compare_requests == []
    repository_path = f"/repos/{STANDARD_SOURCE}"
    for request in github.requests:
        assert (request.method, request.scheme) == ("GET", "https")
        assert request.path.startswith(repository_path), request.path


async def test_check_upstream_never_forwards_the_callers_own_credential(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    await import_standard(import_client, owner)
    credential = await credential_for(db_session, people["member"], PLAIN_KEY)
    caller_key = credential.headers["Authorization"].removeprefix("Bearer ")
    github.requests.clear()

    await check_upstream(import_client, credential)

    assert github.requests
    for request in github.requests:
        assert caller_key not in str(request.headers), request.url
        assert "cookie" not in request.headers, request.url
        assert "x-user-email" not in request.headers, request.url


async def test_check_upstream_holds_no_database_connection_while_github_is_read(
    pooled_client: AsyncClient,
    pooled_engine,
    pooled_people: dict[str, Credential],
    github: SecurityFakeGitHub,
):
    repo = github.add_repo(*STANDARD_SOURCE.split("/"), standard_repo_files())
    imported = await post_import(
        pooled_client, pooled_people["owner"], source=STANDARD_SOURCE, path=STANDARD_PATH
    )
    assert imported.status_code == 201, imported.text[:1000]
    change_skill_upstream(repo)
    checked_out_during: list[tuple[str, int]] = []
    github.probes.append(
        lambda kind: checked_out_during.append((kind, connections_checked_out(pooled_engine)))
    )

    response = await post_check(pooled_client, pooled_people["member"])

    assert response.status_code == 200, response.text[:1000]
    assert response.json()["result"] == UPDATE_AVAILABLE
    assert sorted(kind for kind, _ in checked_out_during) == CHECK_REQUEST_KINDS
    held = [(kind, count) for kind, count in checked_out_during if count]
    assert held == [], f"connections checked out while GitHub answered: {held}"
    assert connections_checked_out(pooled_engine) == 0
    # The answer was committed by the request, not left in its session.
    detail = await pooled_client.get(
        f"{SKILLS_URL}/{STANDARD_SLUG}", headers=pooled_people["owner"].headers
    )
    assert detail.json()["upstream_check"] == response.json()


# --- GitHub that fails: the import's codes, and nothing stored ------------------


@pytest.mark.parametrize("stalled", [REPOSITORY, COMMIT, TREE])
async def test_check_upstream_github_that_stalls_is_504_source_timeout(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    monkeypatch: pytest.MonkeyPatch,
    stalled: str,
):
    await import_standard(quiet_import_client, owner)
    earlier = await check_upstream(quiet_import_client, owner)
    change_skill_upstream(standard_repo)
    rows_before = await written_rows(db_session)
    monkeypatch.setattr(import_service, DEADLINE_CONSTANT, SHORT_DEADLINE_SECONDS, raising=False)
    github.stall_kinds = {stalled}
    github.stall_seconds = STALL_SECONDS

    started = time.monotonic()
    response = await post_check(quiet_import_client, owner)
    elapsed = time.monotonic() - started

    assert_refused(response, (504, "source_timeout"))
    assert elapsed < STALL_SECONDS, f"answered after {elapsed:.2f}s, the stall itself"
    assert await written_rows(db_session) == rows_before
    assert await stored_check(db_session) == earlier


@pytest.mark.parametrize("status_code", [403, 429])
async def test_check_upstream_github_rate_limit_is_429_source_rate_limited(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    status_code: int,
):
    await import_standard(quiet_import_client, owner)
    earlier = await check_upstream(quiet_import_client, owner)
    reset_epoch = int(time.time()) + 1800
    github.rate_limit = (status_code, reset_epoch)

    response = await post_check(quiet_import_client, owner)

    assert_refused(response, (429, "source_rate_limited"))
    assert as_epoch(error_context(response)["reset_at"]) == reset_epoch
    assert await stored_check(db_session) == earlier


@pytest.mark.parametrize(
    "kind,answer",
    [
        (REPOSITORY, json_answer({"message": "Server Error"}, 500)),
        (COMMIT, json_answer({"message": "Bad Gateway"}, 502)),
        (TREE, json_answer({"message": "Service Unavailable"}, 503)),
        (COMMIT, text_answer("<html>maintenance</html>")),
        (TREE, json_answer({"sha": "not-a-tree"})),
    ],
    ids=["repository-500", "commit-502", "tree-503", "commit-html", "tree-misshapen"],
)
async def test_check_upstream_github_failure_is_502_source_unavailable(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    kind: str,
    answer,
):
    """GitHub failing is not the source being gone: nothing is concluded and
    the earlier answer stays."""
    await import_standard(quiet_import_client, owner)
    earlier = await check_upstream(quiet_import_client, owner)
    change_skill_upstream(standard_repo)
    github.answers[kind] = answer

    response = await post_check(quiet_import_client, owner)

    assert_refused(response, (502, "source_unavailable"))
    assert await stored_check(db_session) == earlier


async def test_check_upstream_repository_too_large_to_list_is_422_as_for_import(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(quiet_import_client, owner)
    change_skill_upstream(standard_repo)
    standard_repo.truncated = True

    response = await post_check(quiet_import_client, owner)

    assert_refused(response, (422, "repository_too_large"))
    assert await stored_check(db_session) is None


# --- the import budget --------------------------------------------------------


async def test_check_upstream_eleventh_call_in_a_minute_is_429_for_that_user_only(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    # The import is the first call: checks and imports spend the same budget.
    await import_standard(import_client, owner)
    for call in range(2, IMPORT_CALLS_PER_MINUTE + 1):
        within_budget = await post_check(import_client, owner)
        assert within_budget.status_code == 200, f"call {call}: {within_budget.text[:500]}"
    last_answer = await stored_check(db_session)
    change_skill_upstream(standard_repo)
    github.requests.clear()

    response = await post_check(import_client, owner)

    assert_refused(response, (429, "import_rate_limited"))
    retry_after = error_context(response)["retry_after_seconds"]
    assert isinstance(retry_after, int) and 1 <= retry_after <= 60, retry_after
    assert github.requests == [], kinds_of(github.requests)
    assert await stored_check(db_session) == last_answer

    another_user = await post_check(import_client, session_of(people["member"]))
    assert another_user.status_code == 200, another_user.text[:1000]


async def test_import_skill_after_ten_checks_in_a_minute_is_429(
    import_client: AsyncClient,
    owner: Credential,
    people: dict[str, User],
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    """The other direction: a check takes a call away from importing."""
    await import_standard(import_client, session_of(people["admin"]))
    for call in range(1, IMPORT_CALLS_PER_MINUTE + 1):
        within_budget = await post_check(import_client, owner)
        assert within_budget.status_code == 200, f"call {call}: {within_budget.text[:500]}"
    github.requests.clear()

    response = await post_import(import_client, owner, source=STANDARD_SOURCE)

    assert_refused(response, (429, "import_rate_limited"))
    assert github.requests == [], kinds_of(github.requests)


@pytest.mark.parametrize(
    "refusal", ["not_imported", "fixed_commit", "skill_archived", "unknown_skill"]
)
async def test_check_upstream_refused_before_github_spends_no_budget_call(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    refusal: str,
):
    """A refusal decided without GitHub costs nothing: after ten of them the
    caller's next import call is still within the budget."""
    slug, expected_status = STANDARD_SLUG, 422
    if refusal == "not_imported":
        slug = SLUG
        created = await import_client.post(
            SKILLS_URL,
            json={"slug": SLUG, "files": [manifest_file(FIRST_BODY)]},
            headers=owner.headers,
        )
        assert created.status_code == 201, created.text[:1000]
    elif refusal == "fixed_commit":
        await import_standard(import_client, owner, ref=standard_repo.head)
    elif refusal == "skill_archived":
        await import_standard(import_client, owner)
        archived = await import_client.post(
            f"{SKILLS_URL}/{STANDARD_SLUG}/archive", headers=owner.headers
        )
        assert archived.status_code == 200, archived.text[:1000]
    else:
        slug, expected_status = "no-such-skill", 404

    for call in range(1, IMPORT_CALLS_PER_MINUTE + 1):
        refused = await post_check(import_client, owner, slug)
        assert refused.status_code == expected_status, f"call {call}: {refused.text[:500]}"
        if expected_status == 422:
            assert error_code(refused) == refusal

    listing = await post_import(import_client, owner, source=STANDARD_SOURCE)
    assert listing.status_code == 200, listing.text[:1000]


# --- two checks at once -------------------------------------------------------


async def test_check_upstream_two_at_once_both_answer_and_the_last_one_is_stored(
    pooled_client: AsyncClient,
    pooled_people: dict[str, Credential],
    github: SecurityFakeGitHub,
):
    repo = github.add_repo(*STANDARD_SOURCE.split("/"), standard_repo_files())
    imported = await post_import(
        pooled_client, pooled_people["owner"], source=STANDARD_SOURCE, path=STANDARD_PATH
    )
    assert imported.status_code == 201, imported.text[:1000]
    change_skill_upstream(repo)
    for kind in (REPOSITORY, COMMIT, TREE):
        github.delays[kind] = 0.03

    responses = await asyncio.gather(
        post_check(pooled_client, pooled_people["owner"]),
        post_check(pooled_client, pooled_people["member"]),
    )

    assert [response.status_code for response in responses] == [200, 200], [
        response.text[:300] for response in responses
    ]
    answers = [response.json() for response in responses]
    assert [answer["result"] for answer in answers] == [UPDATE_AVAILABLE] * 2
    assert {answer["checked_by"]["user_id"] for answer in answers} == {
        str(pooled_people["owner"].user.id),
        str(pooled_people["member"].user.id),
    }
    detail = await pooled_client.get(
        f"{SKILLS_URL}/{STANDARD_SLUG}", headers=pooled_people["owner"].headers
    )
    assert detail.status_code == 200, detail.text[:1000]
    # Whole answers only: never one caller's result under the other's name.
    assert detail.json()["upstream_check"] in answers
    assert len(detail.json()["versions"]) == 1


# --- the contract -------------------------------------------------------------


def _schema_text(schema: dict) -> str:
    return json.dumps(schema, sort_keys=True)


def test_openapi_describes_the_upstream_check_answer_as_a_typed_schema():
    openapi = create_app().openapi()
    components = openapi["components"]["schemas"]

    assert CHECK_SCHEMA_NAME in components, sorted(
        name for name in components if "Upstream" in name
    )
    check_schema = components[CHECK_SCHEMA_NAME]
    assert set(check_schema["properties"]) == CHECK_KEYS
    assert set(check_schema.get("required", [])) == CHECK_KEYS
    result_schema = _schema_text(check_schema["properties"]["result"])
    for result in RESULTS:
        assert f'"{result}"' in result_schema, result
    gone_reason_schema = _schema_text(check_schema["properties"]["gone_reason"])
    for reason in GONE_REASONS:
        assert f'"{reason}"' in gone_reason_schema, reason


def test_openapi_upstream_check_route_and_skill_detail_share_that_schema():
    openapi = create_app().openapi()
    reference = f'"#/components/schemas/{CHECK_SCHEMA_NAME}"'

    route = openapi["paths"]["/api/workspaces/{slug}/skills/{skill_slug}/upstream-check"]
    assert set(route) == {"post"}
    assert "requestBody" not in route["post"]
    assert reference in _schema_text(route["post"]["responses"]["200"])
    skill_read = openapi["components"]["schemas"]["SkillRead"]
    assert reference in _schema_text(skill_read["properties"]["upstream_check"])
