# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF: the coordinator's rulings on the discard route and the read model
that the first test files left open.

    listing    a rejected proposal on top reads `rejected`.
    discard    the only version of a never-published skill leaves the skill
               reading as gone and takes its board bindings with it. The last
               version of an archived skill is not discarded at all: 409
               `archived_skill_draft_kept`, so an archived skill is never
               left with nothing in it.
    discard    a member without skill rights gets 403 for a draft that is not
               theirs and, having no draft there, 404 for a version that does
               not exist, as for a slug never used (review 2).
    detail     `source` names no importer.
"""

from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board
from app.models.skills.skill import BoardSkill
from app.models.user import User

from tests.routers.skills.skf_support import (
    ARCHIVED_DRAFT_KEPT_ERROR_CODE,
    DISCARDED_EVENT,
    DRAFT,
    REJECTED,
    discard,
    emptied_skill,
    history_events,
    listed_skills,
    propose,
)
from tests.routers.skills.skx4_support import (  # noqa: F401  (fixtures)
    FIRST_BODY,
    SECOND_BODY,
    SKILLS_URL,
    SLUG,
    add_draft,
    base_bundle,
    bind,
    decide,
    manifest_file,
    runner,
    seed_published,
    skill_detail,
    stored_version,
    written_rows,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    STANDARD_SLUG,
    Credential,
    FakeRepo,
    github,
    import_client,
    import_standard,
    owner,
    people,
    error_code,
    session_of,
    standard_repo,
)

ACTOR_KEYS = {
    "user_id",
    "user_name",
    "agent_id",
    "agent_name",
    "credential_id",
    "authentication_method",
}


async def _never_published_skill(client: AsyncClient, owner: Credential) -> None:
    created = await client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert created.status_code == 201, created.text[:1000]


async def _bindings(db: AsyncSession) -> int:
    return await db.scalar(select(func.count()).select_from(BoardSkill))


async def test_list_skills_rejected_proposal_on_top_says_rejected(
    import_client: AsyncClient, owner: Credential, runner: Credential, test_board: Board
):
    await seed_published(import_client, owner, [base_bundle()])
    proposal = await propose(import_client, runner, test_board, SECOND_BODY, base_version=1)
    rejected = await decide(import_client, owner, proposal["approval_id"], "rejected")
    assert rejected.status_code == 200, rejected.text[:1000]

    item = (await listed_skills(import_client, owner))[SLUG]

    assert item["latest_version_status"] == REJECTED
    assert item["has_pending_proposal"] is False
    assert item["latest_published_version"] == 1


async def _archive(client: AsyncClient, owner: Credential) -> None:
    archived = await client.post(f"{SKILLS_URL}/{SLUG}/archive", headers=owner.headers)
    assert archived.status_code == 200, archived.text[:1000]


async def test_discard_draft_only_version_of_a_bound_skill_hides_the_skill_and_unbinds_it(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_board: Board,
):
    await _never_published_skill(import_client, owner)
    await bind(import_client, owner, test_board)
    assert await _bindings(db_session) == 1

    response = await discard(import_client, owner, SLUG, 1)

    assert response.status_code == 204, response.text[:1000]
    gone = await import_client.get(f"{SKILLS_URL}/{SLUG}", headers=owner.headers)
    assert gone.status_code == 404, gone.text[:1000]
    assert await _bindings(db_session) == 0
    await emptied_skill(db_session)


async def test_discard_draft_only_version_of_an_archived_skill_is_409_and_stays(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    await _never_published_skill(import_client, owner)
    await _archive(import_client, owner)
    before = await written_rows(db_session)

    response = await discard(import_client, owner, SLUG, 1)

    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == ARCHIVED_DRAFT_KEPT_ERROR_CODE
    assert (await stored_version(db_session, 1)).status == DRAFT
    assert await written_rows(db_session) == before
    detail = await skill_detail(import_client, owner)
    assert [version["version"] for version in detail["versions"]] == [1]
    assert detail["archived_at"] is not None


async def test_discard_draft_last_remaining_version_of_an_archived_skill_is_409(
    import_client: AsyncClient, owner: Credential
):
    await _never_published_skill(import_client, owner)
    second = await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])
    await _archive(import_client, owner)
    earlier = await discard(import_client, owner, SLUG, 1)
    assert earlier.status_code == 204, earlier.text[:1000]

    response = await discard(import_client, owner, SLUG, second)

    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == ARCHIVED_DRAFT_KEPT_ERROR_CODE
    detail = await skill_detail(import_client, owner)
    assert [version["version"] for version in detail["versions"]] == [second]


async def test_discard_draft_on_an_archived_skill_that_keeps_another_version_is_204(
    import_client: AsyncClient, owner: Credential
):
    await seed_published(import_client, owner, [base_bundle()])
    draft = await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])
    await _archive(import_client, owner)

    response = await discard(import_client, owner, SLUG, draft)

    assert response.status_code == 204, response.text[:1000]
    detail = await skill_detail(import_client, owner)
    assert [version["version"] for version in detail["versions"]] == [1]
    assert (DISCARDED_EVENT, draft) in await history_events(import_client, owner, SLUG)


async def test_discard_draft_only_version_after_unarchiving_hides_the_skill(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    await _never_published_skill(import_client, owner)
    await _archive(import_client, owner)
    refused = await discard(import_client, owner, SLUG, 1)
    assert refused.status_code == 409, refused.text[:1000]
    unarchived = await import_client.post(
        f"{SKILLS_URL}/{SLUG}/unarchive", headers=owner.headers
    )
    assert unarchived.status_code == 200, unarchived.text[:1000]

    response = await discard(import_client, owner, SLUG, 1)

    assert response.status_code == 204, response.text[:1000]
    assert SLUG not in await listed_skills(import_client, owner, include_archived=True)
    assert (await emptied_skill(db_session)).archived_at is None


async def test_discard_draft_member_without_rights_is_403_on_anothers_and_404_on_none(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
):
    await seed_published(import_client, owner, [base_bundle()])
    draft = await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])
    member = session_of(people["member"])
    before = await written_rows(db_session)

    not_theirs = await discard(import_client, member, SLUG, draft)
    not_there = await discard(import_client, member, SLUG, draft + 5)

    assert not_theirs.status_code == 403, not_theirs.text[:1000]
    assert not_there.status_code == 404, not_there.text[:1000]
    assert await written_rows(db_session) == before


async def test_get_skill_source_names_no_importer(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)

    source = (await skill_detail(import_client, owner, STANDARD_SLUG))["source"]

    assert not ACTOR_KEYS & set(source), sorted(ACTOR_KEYS & set(source))
    assert owner.user.name not in str(source)
