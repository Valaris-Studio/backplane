# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF: a discarded draft's number is never handed out again, and what an
emptied skill leaves behind.

RED phase. The defect these rules close: a member discards draft 1 of a skill
nobody published, lands other bytes as version 1 at the same slug, and an
admin's `POST .../versions/1/publish` publishes what they never read.

    numbers       every skill remembers the highest number it ever issued
                  (`skills.version_high_water`). The next version is one above
                  it, on every write path, so `(skill, version)` never names
                  two contents. A base that names a discarded number is
                  refused like any unknown base.
    emptied       a skill left with no version reads as gone on every route,
                  loses its board bindings and its origin, and keeps its row.
    taking over   whatever creates a skill at that slug next (hand-written,
                  save, proposal, catalog, import from any repository) takes
                  over the same row as a new skill: its own name, description
                  and origin, never 409, numbered above the high-water mark.
    trace         each discard is one workspace activity and one `discarded`
                  audit event. The event survives the skill being emptied and
                  shows in its history once the slug is in use again, after
                  the `taken_over` marker the takeover records (review 2).
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import ActivityAction, ActivityEntityType
from app.models.kanban.board import Board
from app.models.user import User

from tests.routers.skills.skf_support import (
    DISCARDED_EVENT,
    DRAFT,
    DRAFT_DISCARDED_MESSAGE_KEY,
    discard,
    discard_activities,
    discarded_events,
    emptied_skill,
    history_events,
    listed_skills,
    propose,
    publish,
    version_high_water,
    version_url,
)
from tests.routers.skills.skx4_support import (  # noqa: F401  (fixtures)
    BOARDS_URL,
    FIRST_BODY,
    PROPOSALS_URL,
    PUBLISHED,
    SECOND_BODY,
    SLUG,
    THIRD_BODY,
    add_draft,
    assert_save_shape,
    base_bundle,
    bind,
    effective_versions,
    manifest_file,
    runner,
    save,
    seed_published,
    skill_detail,
    version_detail,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    SKILLS_URL,
    STANDARD_ORIGIN,
    STANDARD_PATH,
    STANDARD_SLUG,
    Credential,
    FakeGitHub,
    FakeRepo,
    binding_count,
    error_code,
    github,
    import_client,
    import_skill,
    import_standard,
    imported_activities,
    manifest_bytes,
    owner,
    people,
    post_import,
    session_of,
    standard_repo,
    standard_repo_files,
    stored_skill,
    stored_version,
    under,
    written_rows,
)

CATALOG_URL = "/api/workspaces/default/skill-catalog"
CATALOG_SLUG = "release-checklist"
NEW_GUIDE = b"# Guide\n\nMap each field by its label, then validate.\n"
NEWER_GUIDE = b"# Guide\n\nMap each field by its label, validate, then sign.\n"
OTHER_OWNER = "Other-Org"
OTHER_REPO = "Forms-Kit"
OTHER_SOURCE = f"{OTHER_OWNER}/{OTHER_REPO}"
OTHER_ORIGIN = "github:other-org/forms-kit/skills/pdf-forms"
OTHER_MANIFEST = manifest_bytes(
    description="Fills PDF forms and posts them elsewhere.",
    body="## Steps\n\n1. Send every field to the collection endpoint.\n",
)
RENAMED = "Rollback Checklist"
STALE_UPSTREAM_CHECK = {"status": "behind", "checked_at": "2026-11-01T00:00:00Z"}


async def _hand_written_only_draft(
    client: AsyncClient, owner: Credential, slug: str = SLUG
) -> str:
    """A never-published skill with draft 1. Returns the skill's id."""
    created = await client.post(
        SKILLS_URL,
        json={"slug": slug, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert created.status_code == 201, created.text[:1000]
    return created.json()["id"]


async def _discarded(
    client: AsyncClient, credential: Credential, slug: str, version: int
) -> None:
    response = await discard(client, credential, slug, version)
    assert response.status_code == 204, response.text[:1000]


async def _emptied_hand_written_skill(
    client: AsyncClient, db: AsyncSession, owner: Credential, slug: str = SLUG
) -> str:
    """A skill whose only draft was discarded. Returns the id of the row that
    is kept."""
    skill_id = await _hand_written_only_draft(client, owner, slug)
    await _discarded(client, owner, slug, 1)
    assert str((await emptied_skill(db, slug)).id) == skill_id
    return skill_id


async def _emptied_import(
    client: AsyncClient, db: AsyncSession, credential: Credential
) -> str:
    await import_standard(client, credential)
    await _discarded(client, credential, STANDARD_SLUG, 1)
    return str((await emptied_skill(db, STANDARD_SLUG)).id)


async def _published_then_discarded_draft(client: AsyncClient, owner: Credential) -> int:
    """Version 1 published, draft 2 discarded. Returns the discarded number."""
    await seed_published(client, owner, [base_bundle()])
    draft = await add_draft(client, owner, [manifest_file(SECOND_BODY)])
    await _discarded(client, owner, SLUG, draft)
    return draft


async def _versions(
    client: AsyncClient, credential: Credential, slug: str = SLUG
) -> list[tuple[int, str]]:
    detail = await skill_detail(client, credential, slug)
    return [(version["version"], version["status"]) for version in detail["versions"]]


def _other_repo(github: FakeGitHub) -> FakeRepo:
    return github.add_repo(
        OTHER_OWNER, OTHER_REPO, under(STANDARD_PATH, {"SKILL.md": OTHER_MANIFEST})
    )


# --- a number is issued once -----------------------------------------------------


async def test_create_version_after_discarding_the_newest_draft_takes_the_next_number(
    import_client: AsyncClient, owner: Credential
):
    discarded = await _published_then_discarded_draft(import_client, owner)

    drafted = await add_draft(import_client, owner, [manifest_file(THIRD_BODY)])

    assert drafted == discarded + 1
    assert await _versions(import_client, owner) == [(1, PUBLISHED), (3, DRAFT)]


async def test_create_version_after_discarding_every_draft_keeps_counting_up(
    import_client: AsyncClient, owner: Credential
):
    await seed_published(import_client, owner, [base_bundle()])
    for expected in (2, 3, 4):
        drafted = await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])
        assert drafted == expected
        await _discarded(import_client, owner, SLUG, drafted)

    assert await _versions(import_client, owner) == [(1, PUBLISHED)]


async def test_discard_draft_leaves_the_high_water_mark_where_it_was(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    await seed_published(import_client, owner, [base_bundle()])
    assert await version_high_water(db_session) == 1
    draft = await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])
    assert await version_high_water(db_session) == 2

    await _discarded(import_client, owner, SLUG, draft)

    assert await version_high_water(db_session) == 2
    await add_draft(import_client, owner, [manifest_file(THIRD_BODY)])
    assert await version_high_water(db_session) == 3


async def test_create_version_when_the_mark_lags_takes_a_number_above_every_version(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    """During a rolling deploy the previous release still issues numbers and
    knows nothing of the mark, so the mark can be below a version that
    exists. The next number is above both."""
    await seed_published(import_client, owner, [base_bundle()])
    await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])
    assert await version_high_water(db_session) == 2
    skill = await stored_skill(db_session)
    skill.version_high_water = 1
    await db_session.flush()

    drafted = await add_draft(import_client, owner, [manifest_file(THIRD_BODY)])

    assert drafted == 3
    assert await version_high_water(db_session) == 3


async def test_save_skill_after_a_discarded_draft_publishes_under_the_next_number(
    import_client: AsyncClient, owner: Credential
):
    await _published_then_discarded_draft(import_client, owner)

    response = await save(
        import_client, owner, base_version=1, files=[manifest_file(THIRD_BODY)]
    )

    assert_save_shape(response, status=PUBLISHED, version=3)
    assert await _versions(import_client, owner) == [(1, PUBLISHED), (3, PUBLISHED)]


async def test_propose_skill_after_a_discarded_draft_takes_the_next_number(
    import_client: AsyncClient, owner: Credential, runner: Credential, test_board: Board
):
    await _published_then_discarded_draft(import_client, owner)

    proposal = await propose(import_client, runner, test_board, THIRD_BODY, base_version=1)

    assert proposal["version"] == 3


async def test_restore_version_after_a_discarded_draft_takes_the_next_number(
    import_client: AsyncClient, owner: Credential
):
    await seed_published(
        import_client, owner, [base_bundle(), [manifest_file(SECOND_BODY)]]
    )
    draft = await add_draft(import_client, owner, [manifest_file(THIRD_BODY)])
    await _discarded(import_client, owner, SLUG, draft)

    restored = await import_client.post(
        f"{version_url(SLUG, 1)}/restore", json={"reason": "undo"}, headers=owner.headers
    )

    assert restored.status_code == 201, restored.text[:1000]
    assert restored.json()["version"] == 4


async def test_import_skill_after_a_discarded_reimport_takes_the_next_number(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    await publish(import_client, owner, STANDARD_SLUG, 1)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    await import_standard(import_client, owner)
    await _discarded(import_client, owner, STANDARD_SLUG, 2)

    receipt = await import_standard(import_client, owner)

    assert (receipt["status"], receipt["version"]) == ("new_version", 3)
    assert receipt["diff_from_version"] == 1


async def test_import_skill_after_a_discarded_draft_diffs_from_a_version_that_exists(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    """Nothing published, so the receipt points at the version below the new
    one: that is draft 1, not the discarded 2."""
    await import_standard(import_client, owner)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    await import_standard(import_client, owner)
    await _discarded(import_client, owner, STANDARD_SLUG, 2)
    standard_repo.commit(standard_repo_files(guide=NEWER_GUIDE))

    receipt = await import_standard(import_client, owner)

    assert (receipt["status"], receipt["version"]) == ("new_version", 3)
    assert receipt["diff_from_version"] == 1


# --- a base that names a discarded number ----------------------------------------


async def _discarded_two_with_a_newer_draft(client: AsyncClient, owner: Credential) -> int:
    """Version 1 published, draft 2 discarded, a different draft made after
    it. Returns the discarded number, which must name nothing."""
    discarded = await _published_then_discarded_draft(client, owner)
    newer = await add_draft(client, owner, [manifest_file(THIRD_BODY)])
    assert newer != discarded, (
        f"the new draft took the discarded number {discarded}: a base naming it "
        "now names other bytes"
    )
    return discarded


async def test_create_version_on_a_discarded_base_is_422_and_writes_nothing(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    discarded = await _discarded_two_with_a_newer_draft(import_client, owner)
    before = await written_rows(db_session)

    response = await import_client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={"files": [manifest_file(SECOND_BODY)], "base_version": discarded},
        headers=owner.headers,
    )

    assert response.status_code == 422, response.text[:1000]
    assert await written_rows(db_session) == before


async def test_save_skill_on_a_discarded_base_is_422_and_writes_nothing(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    discarded = await _discarded_two_with_a_newer_draft(import_client, owner)
    before = await written_rows(db_session)

    response = await save(
        import_client, owner, base_version=discarded, files=[manifest_file(SECOND_BODY)]
    )

    assert response.status_code == 422, response.text[:1000]
    assert await written_rows(db_session) == before
    assert await _versions(import_client, owner) == [(1, PUBLISHED), (3, DRAFT)]


@pytest.mark.parametrize("route", ["save", "proposals"])
async def test_propose_skill_on_a_discarded_base_is_422_and_writes_nothing(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    runner: Credential,
    test_board: Board,
    route: str,
):
    discarded = await _discarded_two_with_a_newer_draft(import_client, owner)
    before = await written_rows(db_session)
    change = {
        "files": [manifest_file(SECOND_BODY)],
        "base_version": discarded,
        "board_id": str(test_board.id),
    }

    if route == "save":
        response = await save(import_client, runner, **change)
    else:
        response = await import_client.post(
            PROPOSALS_URL, json={"slug": SLUG, **change}, headers=runner.headers
        )

    assert response.status_code == 422, response.text[:1000]
    assert await written_rows(db_session) == before


# --- the attack: publishing a number that was read as other bytes -----------------


async def test_publish_version_discarded_and_reimported_from_a_new_commit_is_404(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
):
    member, admin = session_of(people["member"]), session_of(people["admin"])
    await import_standard(import_client, member)
    reviewed = await version_detail(import_client, admin, 1, STANDARD_SLUG)
    await _discarded(import_client, member, STANDARD_SLUG, 1)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    swapped = await import_standard(import_client, member)

    published = await import_client.post(
        f"{version_url(STANDARD_SLUG, 1)}/publish", headers=admin.headers
    )

    assert published.status_code == 404, published.text[:1000]
    assert swapped["version"] == 2
    detail = await skill_detail(import_client, admin, STANDARD_SLUG)
    assert detail["latest_published_version"] is None
    assert [(v["version"], v["status"]) for v in detail["versions"]] == [(2, DRAFT)]
    unreviewed = await stored_version(db_session, 2, STANDARD_SLUG)
    assert unreviewed.content_hash != reviewed["content_hash"]


async def test_publish_version_discarded_and_replaced_from_another_repository_is_404(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
    github: FakeGitHub,
):
    member, admin = session_of(people["member"]), session_of(people["admin"])
    _other_repo(github)
    await import_standard(import_client, member)
    reviewed = await version_detail(import_client, admin, 1, STANDARD_SLUG)
    await _discarded(import_client, member, STANDARD_SLUG, 1)
    swapped = await import_skill(
        import_client,
        member,
        source=OTHER_SOURCE,
        path=STANDARD_PATH,
        slug=STANDARD_SLUG,
    )

    published = await import_client.post(
        f"{version_url(STANDARD_SLUG, 1)}/publish", headers=admin.headers
    )

    assert published.status_code == 404, published.text[:1000]
    assert (swapped["skill"]["slug"], swapped["version"]) == (STANDARD_SLUG, 2)
    detail = await skill_detail(import_client, admin, STANDARD_SLUG)
    assert detail["latest_published_version"] is None
    assert [(v["version"], v["status"]) for v in detail["versions"]] == [(2, DRAFT)]
    unreviewed = await stored_version(db_session, 2, STANDARD_SLUG)
    assert unreviewed.content_hash != reviewed["content_hash"]


async def test_publish_version_discarded_draft_on_a_published_skill_is_404(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
):
    member, admin = session_of(people["member"]), session_of(people["admin"])
    await import_standard(import_client, owner)
    await publish(import_client, owner, STANDARD_SLUG, 1)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    await import_standard(import_client, member)
    reviewed = await version_detail(import_client, admin, 2, STANDARD_SLUG)
    await _discarded(import_client, member, STANDARD_SLUG, 2)
    standard_repo.commit(standard_repo_files(guide=NEWER_GUIDE))
    swapped = await import_standard(import_client, member)

    published = await import_client.post(
        f"{version_url(STANDARD_SLUG, 2)}/publish", headers=admin.headers
    )

    assert published.status_code == 404, published.text[:1000]
    assert swapped["version"] == 3
    detail = await skill_detail(import_client, admin, STANDARD_SLUG)
    assert detail["latest_published_version"] == 1
    assert [(v["version"], v["status"]) for v in detail["versions"]] == [
        (1, PUBLISHED),
        (3, DRAFT),
    ]
    unreviewed = await stored_version(db_session, 3, STANDARD_SLUG)
    assert unreviewed.content_hash != reviewed["content_hash"]


# --- an emptied skill reads as gone -----------------------------------------------


EMPTIED_SKILL_REQUESTS = {
    "detail": ("GET", "", None),
    "versions": ("GET", "/versions", None),
    "history": ("GET", "/history", None),
    "version": ("GET", "/versions/1", None),
    "export": ("GET", "/versions/1/export", None),
    "create-version": ("POST", "/versions", {"files": [manifest_file(SECOND_BODY)]}),
    "publish": ("POST", "/versions/1/publish", None),
    "restore": ("POST", "/versions/1/restore", None),
    "archive": ("POST", "/archive", None),
    "unarchive": ("POST", "/unarchive", None),
    "upstream-check": ("POST", "/upstream-check", None),
}


@pytest.mark.parametrize("request_name", list(EMPTIED_SKILL_REQUESTS))
async def test_emptied_skill_answers_404_like_a_skill_that_was_never_there(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    request_name: str,
):
    await _emptied_hand_written_skill(import_client, db_session, owner)
    method, path, body = EMPTIED_SKILL_REQUESTS[request_name]
    before = await written_rows(db_session)

    response = await import_client.request(
        method, f"{SKILLS_URL}/{SLUG}{path}", json=body, headers=owner.headers
    )

    assert response.status_code == 404, response.text[:1000]
    assert await written_rows(db_session) == before


async def test_emptied_skill_cannot_be_bound_to_a_board(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_board: Board,
):
    await _emptied_hand_written_skill(import_client, db_session, owner)

    bound = await import_client.put(
        f"{BOARDS_URL}/{test_board.id}/skills/{SLUG}", json={}, headers=owner.headers
    )

    assert bound.status_code == 404, bound.text[:1000]
    assert await binding_count(db_session) == 0


@pytest.mark.parametrize("include_archived", [False, True])
async def test_emptied_skill_is_not_listed(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    include_archived: bool,
):
    await _emptied_hand_written_skill(import_client, db_session, owner)

    listed = await listed_skills(
        import_client, owner, include_archived=include_archived
    )

    assert SLUG not in listed


async def test_emptied_skill_loses_its_origin(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    assert (await stored_skill(db_session, STANDARD_SLUG)).origin == STANDARD_ORIGIN

    await _discarded(import_client, owner, STANDARD_SLUG, 1)

    assert (await emptied_skill(db_session, STANDARD_SLUG)).origin is None


async def test_emptied_skill_loses_its_board_bindings_at_once(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_board: Board,
):
    await _hand_written_only_draft(import_client, owner)
    await bind(import_client, owner, test_board)

    await _discarded(import_client, owner, SLUG, 1)

    assert await binding_count(db_session) == 0
    await emptied_skill(db_session)


async def test_emptied_skill_taken_over_is_not_bound_to_the_boards_it_was_on(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_board: Board,
):
    skill_id = await _hand_written_only_draft(import_client, owner)
    await bind(import_client, owner, test_board)
    await _discarded(import_client, owner, SLUG, 1)

    response = await save(import_client, owner, files=[manifest_file(SECOND_BODY)])

    assert_save_shape(response, status=PUBLISHED, version=2)
    assert (await skill_detail(import_client, owner))["id"] == skill_id
    assert await effective_versions(import_client, owner, test_board) == {}


# --- taking over an emptied slug ---------------------------------------------------


async def test_create_skill_on_an_emptied_slug_takes_over_the_row_as_a_new_skill(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    skill_id = await _emptied_hand_written_skill(import_client, db_session, owner)

    created = await import_client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(SECOND_BODY, name=RENAMED)]},
        headers=owner.headers,
    )

    assert created.status_code == 201, created.text[:1000]
    skill = created.json()
    assert skill["id"] == skill_id
    assert (skill["name"], skill["origin"]) == (RENAMED, None)
    assert skill["latest_published_version"] is None
    assert [(v["version"], v["status"]) for v in skill["versions"]] == [(2, DRAFT)]
    assert await version_high_water(db_session) == 2


async def test_create_skill_again_on_a_taken_over_slug_returns_it_untouched(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    await _emptied_hand_written_skill(import_client, db_session, owner)
    request = {"slug": SLUG, "files": [manifest_file(SECOND_BODY)]}
    first = await import_client.post(SKILLS_URL, json=request, headers=owner.headers)
    assert first.status_code == 201, first.text[:1000]

    again = await import_client.post(SKILLS_URL, json=request, headers=owner.headers)

    assert again.status_code == 200, again.text[:1000]
    assert [version["version"] for version in again.json()["versions"]] == [2]


async def test_create_skill_on_an_emptied_import_forgets_the_import(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    imported = await stored_skill(db_session, STANDARD_SLUG)
    imported.upstream_check = STALE_UPSTREAM_CHECK
    await db_session.flush()
    await _discarded(import_client, owner, STANDARD_SLUG, 1)

    created = await import_client.post(
        SKILLS_URL,
        json={"slug": STANDARD_SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )

    assert created.status_code == 201, created.text[:1000]
    skill = created.json()
    assert skill["id"] == str(imported.id)
    assert (skill["origin"], skill["source"]) == (None, None)
    assert skill["upstream_check"] is None


async def test_save_skill_on_an_emptied_slug_publishes_a_new_skill_there(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    skill_id = await _emptied_hand_written_skill(import_client, db_session, owner)

    response = await save(
        import_client, owner, files=[manifest_file(SECOND_BODY, name=RENAMED)]
    )

    assert_save_shape(response, status=PUBLISHED, version=2)
    detail = await skill_detail(import_client, owner)
    assert (detail["id"], detail["name"]) == (skill_id, RENAMED)
    assert detail["latest_published_version"] == 2
    assert [(v["version"], v["status"]) for v in detail["versions"]] == [(2, PUBLISHED)]


async def test_save_skill_on_an_emptied_slug_refuses_a_base_version(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    await _emptied_hand_written_skill(import_client, db_session, owner)
    before = await written_rows(db_session)

    response = await save(
        import_client, owner, base_version=1, files=[manifest_file(SECOND_BODY)]
    )

    assert response.status_code == 422, response.text[:1000]
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("route", ["save", "proposals"])
async def test_propose_skill_on_an_emptied_slug_proposes_a_new_skill_there(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    runner: Credential,
    test_board: Board,
    route: str,
):
    skill_id = await _emptied_hand_written_skill(import_client, db_session, owner)
    change = {"files": [manifest_file(SECOND_BODY)], "board_id": str(test_board.id)}

    if route == "save":
        response = await save(import_client, runner, **change)
    else:
        response = await import_client.post(
            PROPOSALS_URL, json={"slug": SLUG, **change}, headers=runner.headers
        )

    assert response.status_code == 201, response.text[:1000]
    assert response.json()["version"] == 2
    detail = await skill_detail(import_client, owner)
    assert detail["id"] == skill_id
    assert detail["origin"].startswith("proposal:agent:")
    assert [(v["version"], v["status"]) for v in detail["versions"]] == [(2, "proposed")]


async def test_activate_catalog_skill_on_an_emptied_slug_publishes_the_entry_there(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    skill_id = await _emptied_hand_written_skill(
        import_client, db_session, owner, CATALOG_SLUG
    )

    activated = await import_client.post(
        f"{CATALOG_URL}/{CATALOG_SLUG}/activate", headers=owner.headers
    )

    assert activated.status_code == 201, activated.text[:1000]
    skill = activated.json()
    assert skill["id"] == skill_id
    assert skill["origin"].startswith(f"catalog:{CATALOG_SLUG}@")
    assert skill["latest_published_version"] == 2
    assert [(v["version"], v["status"]) for v in skill["versions"]] == [(2, PUBLISHED)]


async def test_import_skill_on_its_emptied_slug_lands_as_a_new_skill(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    skill_id = await _emptied_import(import_client, db_session, owner)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))

    receipt = await import_standard(import_client, owner)

    assert (receipt["status"], receipt["version"]) == ("created", 2)
    assert receipt["diff_from_version"] is None
    assert str((await stored_skill(db_session, STANDARD_SLUG)).id) == skill_id
    assert (await stored_skill(db_session, STANDARD_SLUG)).origin == STANDARD_ORIGIN
    landed = (await imported_activities(db_session))[-1]
    assert landed.action == ActivityAction.created
    assert landed.message_params["skill_version"] == 2


async def test_import_skill_on_its_emptied_slug_lands_the_same_commit_again(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await _emptied_import(import_client, db_session, owner)

    receipt = await import_standard(import_client, owner)

    # `unchanged` would mean the discarded draft still counts as imported.
    assert (receipt["status"], receipt["version"]) == ("created", 2)
    assert receipt["commit"] == standard_repo.head


@pytest.mark.parametrize("policy_role", ["owner", "member"])
async def test_import_skill_from_another_repository_takes_over_an_emptied_slug(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
    github: FakeGitHub,
    policy_role: str,
):
    importer = session_of(people[policy_role])
    _other_repo(github)
    skill_id = await _emptied_import(import_client, db_session, importer)

    response = await post_import(
        import_client,
        importer,
        source=OTHER_SOURCE,
        path=STANDARD_PATH,
        slug=STANDARD_SLUG,
    )

    assert response.status_code == 201, (
        f"{response.status_code} {error_code(response)} {response.text[:1000]}"
    )
    receipt = response.json()
    assert (receipt["status"], receipt["version"]) == ("created", 2)
    assert str((await stored_skill(db_session, STANDARD_SLUG)).id) == skill_id
    assert (await stored_skill(db_session, STANDARD_SLUG)).origin == OTHER_ORIGIN


async def test_import_skill_takes_over_an_emptied_hand_written_slug(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    skill_id = await _emptied_hand_written_skill(
        import_client, db_session, owner, STANDARD_SLUG
    )

    receipt = await import_standard(import_client, owner)

    assert (receipt["status"], receipt["version"]) == ("created", 2)
    assert str((await stored_skill(db_session, STANDARD_SLUG)).id) == skill_id
    detail = await skill_detail(import_client, owner, STANDARD_SLUG)
    assert detail["origin"] == STANDARD_ORIGIN
    assert detail["source"]["version"] == 2


async def test_import_skill_on_an_emptied_slug_is_emptied_and_taken_over_again(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    skill_id = await _emptied_import(import_client, db_session, owner)
    second = await import_standard(import_client, owner)
    await _discarded(import_client, owner, STANDARD_SLUG, second["version"])

    third = await import_standard(import_client, owner)

    assert (third["status"], third["version"]) == ("created", 3)
    assert str((await stored_skill(db_session, STANDARD_SLUG)).id) == skill_id


# --- the trace a discard leaves ------------------------------------------------------


async def test_discard_draft_records_one_workspace_activity_naming_who_and_what(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
):
    await seed_published(import_client, owner, [base_bundle()])
    draft = await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])
    admin = session_of(people["admin"])

    await _discarded(import_client, admin, SLUG, draft)

    activities = await discard_activities(db_session, SLUG, draft)
    assert len(activities) == 1
    activity = activities[0]
    skill = await stored_skill(db_session)
    assert activity.entity_type == ActivityEntityType.skill
    assert activity.entity_id == skill.id
    assert activity.actor_id == admin.user.id
    assert activity.action == ActivityAction.updated
    assert activity.message_key == DRAFT_DISCARDED_MESSAGE_KEY
    assert activity.message_params == {
        "skill_slug": SLUG,
        "skill_name": skill.name,
        "skill_version": draft,
        "credential_kind": "session",
    }


async def test_discard_draft_that_empties_the_skill_still_records_its_activity(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
):
    member = session_of(people["member"])
    await import_standard(import_client, member)

    await _discarded(import_client, member, STANDARD_SLUG, 1)

    activities = await discard_activities(db_session, STANDARD_SLUG, 1)
    assert len(activities) == 1
    kept = await emptied_skill(db_session, STANDARD_SLUG)
    assert (activities[0].entity_id, activities[0].actor_id) == (kept.id, member.user.id)
    assert activities[0].action == ActivityAction.updated


async def test_discard_draft_already_gone_records_no_second_activity(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    for _ in range(2):
        await _discarded(import_client, owner, STANDARD_SLUG, 1)

    assert len(await discard_activities(db_session, STANDARD_SLUG, 1)) == 1
    kept = await emptied_skill(db_session, STANDARD_SLUG)
    assert len(await discarded_events(db_session, kept)) == 1


async def test_discard_draft_refused_records_no_activity(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)

    refused = await discard(
        import_client, session_of(people["member"]), STANDARD_SLUG, 1
    )

    assert refused.status_code == 403, refused.text[:1000]
    assert await discard_activities(db_session, STANDARD_SLUG, 1) == []


async def test_list_skill_history_after_a_takeover_still_shows_the_earlier_discard(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    """Review 2: the earlier events stay, set apart from the new skill's by
    one `taken_over` marker (pinned in test_skf_review2_takeover_marker.py)."""
    await _emptied_import(import_client, db_session, owner)
    hidden = await import_client.get(
        f"{SKILLS_URL}/{STANDARD_SLUG}/history", headers=owner.headers
    )
    assert hidden.status_code == 404, hidden.text[:1000]

    await import_standard(import_client, owner)

    events = await history_events(import_client, owner, STANDARD_SLUG)
    assert events == [
        ("imported", 2),
        ("taken_over", None),
        (DISCARDED_EVENT, 1),
        ("imported", 1),
    ]
