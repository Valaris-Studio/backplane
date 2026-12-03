# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF R3: DELETE /skills/{skill_slug}/versions/{version} discards a draft.

RED phase. The rules every test below is derived from:

    what                 only a `draft`. `published`, `proposed` (waiting for a
                         decision) and `rejected` are 409
                         `skill_version_not_draft`, and stay as they are.
    who                  whoever may write skills under the workspace policy,
                         and the person who imported or authored that draft: a
                         member may import under either policy, so a member
                         must be able to throw their own import away.
                         Agent-linked keys are refused, as on every other
                         skill write route.
    the skill row        is never removed. A skill left with no version reads
                         as gone (404, not listed) and its slug is free again:
                         whatever is created there next takes over the same
                         row, numbered above every number it ever issued.
                         The numbering, the takeover and the trace are pinned
                         in test_skf_discard_version_numbers.py.
    retries              a draft that is already gone is 204 for whoever may
                         write skills, also once the skill reads as gone; a
                         skill that never existed is 404. Someone without
                         that right and with no draft of their own there gets
                         404 for a missing version (review 2), the same answer
                         as for a slug never used.
    history              the discard is an audit event of the skill, like the
                         other writes, and it is always kept.

Blobs are shared by digest across versions and are left alone: nothing here
asserts on `skill_blobs`.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.approvals.approval import ApprovalStatus
from app.models.kanban.board import Board
from app.models.skills.skill import SkillAuditEvent
from app.models.user import User

from tests.routers.skills.skf_support import (
    AGENT_KEY_REFUSAL,
    DISCARDED_EVENT,
    DRAFT,
    NOT_A_DRAFT_ERROR_CODE,
    PROPOSED,
    REJECTED,
    discard,
    discarded_events,
    emptied_skill,
    listed_skills,
    propose,
    publish,
    set_policy,
    version_url,
)
from tests.routers.skills.skx4_support import (  # noqa: F401  (fixtures)
    FIRST_BODY,
    SECOND_BODY,
    SLUG,
    THIRD_BODY,
    add_draft,
    base_bundle,
    decide,
    manifest_file,
    may_write,
    runner,
    seed_published,
    skill_detail,
    stored_approval,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    AGENT_KEY,
    PLAIN_KEY,
    POLICIES,
    REVIEWED,
    SKILLS_URL,
    STANDARD_SLUG,
    TRUSTED_TEAM,
    Credential,
    FakeRepo,
    credential_for,
    error_code,
    github,
    import_client,
    import_standard,
    owner,
    people,
    session_of,
    standard_repo,
    standard_repo_files,
    stored_skill,
    stored_version,
    switch_policy,
    written_rows,
)

NEW_GUIDE = b"# Guide\n\nMap each field by its label, then validate.\n"
ROLES = ["owner", "admin", "member", "viewer"]


async def _hand_written_draft(client: AsyncClient, owner: Credential) -> int:
    """A skill of the owner's with version 1 published and a draft on top.
    Returns the draft's number."""
    await seed_published(client, owner, [base_bundle()])
    return await add_draft(client, owner, [manifest_file(SECOND_BODY)])


async def _never_published_skill(client: AsyncClient, owner: Credential) -> None:
    created = await client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert created.status_code == 201, created.text[:1000]


async def _version_numbers(client: AsyncClient, credential: Credential, slug: str) -> list[int]:
    detail = await skill_detail(client, credential, slug)
    return [version["version"] for version in detail["versions"]]


async def _skill_status(client: AsyncClient, credential: Credential, slug: str) -> int:
    response = await client.get(f"{SKILLS_URL}/{slug}", headers=credential.headers)
    return response.status_code


# --- the draft goes ------------------------------------------------------------


async def test_discard_draft_on_a_published_skill_removes_only_that_version(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    draft = await _hand_written_draft(import_client, owner)

    response = await discard(import_client, owner, SLUG, draft)

    assert response.status_code == 204, response.text[:1000]
    assert response.content == b""
    detail = await skill_detail(import_client, owner)
    assert [version["version"] for version in detail["versions"]] == [1]
    assert detail["latest_published_version"] == 1
    gone = await import_client.get(version_url(SLUG, draft), headers=owner.headers)
    assert gone.status_code == 404, gone.text[:1000]


async def test_discard_draft_leaves_the_published_bytes_as_they_were(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    draft = await _hand_written_draft(import_client, owner)
    published_before = (await stored_version(db_session, 1)).content_hash

    response = await discard(import_client, owner, SLUG, draft)

    assert response.status_code == 204, response.text[:1000]
    published = await stored_version(db_session, 1)
    assert published.content_hash == published_before
    assert published.status == "published"


async def test_discard_draft_of_a_first_import_hides_the_skill_and_keeps_its_row(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    before = await written_rows(db_session)
    await import_standard(import_client, owner)

    response = await discard(import_client, owner, STANDARD_SLUG, 1)

    assert response.status_code == 204, response.text[:1000]
    assert await _skill_status(import_client, owner, STANDARD_SLUG) == 404
    assert STANDARD_SLUG not in await listed_skills(import_client, owner)
    assert STANDARD_SLUG not in await listed_skills(
        import_client, owner, include_archived=True
    )
    after = await written_rows(db_session)
    assert (after.skills, after.versions) == (before.skills + 1, before.versions)


async def test_discard_draft_of_a_first_import_is_kept_in_the_skill_audit_trail(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
):
    member = session_of(people["member"])
    await import_standard(import_client, member)

    response = await discard(import_client, member, STANDARD_SLUG, 1)

    assert response.status_code == 204, response.text[:1000]
    discards = await discarded_events(
        db_session, await emptied_skill(db_session, STANDARD_SLUG)
    )
    assert [event.version for event in discards] == [1]
    assert discards[0].actor["user_id"] == str(member.user.id)


async def test_discard_draft_of_a_first_import_frees_the_slug_for_the_next_import(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    discarded = await discard(import_client, owner, STANDARD_SLUG, 1)
    assert discarded.status_code == 204, discarded.text[:1000]

    receipt = await import_standard(import_client, owner)

    # A new skill to its reader, numbered above the draft that was discarded.
    assert (receipt["status"], receipt["version"]) == ("created", 2)
    assert receipt["skill"]["slug"] == STANDARD_SLUG
    assert await _version_numbers(import_client, owner, STANDARD_SLUG) == [2]


async def test_discard_draft_of_a_first_import_frees_the_slug_for_a_hand_written_skill(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    discarded = await discard(import_client, owner, STANDARD_SLUG, 1)
    assert discarded.status_code == 204, discarded.text[:1000]

    created = await import_client.post(
        SKILLS_URL,
        json={"slug": STANDARD_SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )

    assert created.status_code == 201, created.text[:1000]
    assert created.json()["origin"] is None
    assert [version["version"] for version in created.json()["versions"]] == [2]


async def test_discard_draft_of_a_reimport_keeps_the_published_import(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    await publish(import_client, owner, STANDARD_SLUG, 1)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    reimported = await import_standard(import_client, owner)
    assert (reimported["status"], reimported["version"]) == ("new_version", 2)

    response = await discard(import_client, owner, STANDARD_SLUG, 2)

    assert response.status_code == 204, response.text[:1000]
    assert await _version_numbers(import_client, owner, STANDARD_SLUG) == [1]


async def test_discard_draft_of_a_reimport_lets_the_same_upstream_land_again(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    await publish(import_client, owner, STANDARD_SLUG, 1)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    await import_standard(import_client, owner)
    discarded = await discard(import_client, owner, STANDARD_SLUG, 2)
    assert discarded.status_code == 204, discarded.text[:1000]

    receipt = await import_standard(import_client, owner)

    # `unchanged` would mean the discarded draft still counts as imported.
    assert receipt["status"] == "new_version"
    assert receipt["commit"] == standard_repo.head


async def test_discard_draft_keeps_a_never_published_skill_that_has_another_version(
    import_client: AsyncClient, owner: Credential
):
    await _never_published_skill(import_client, owner)
    second = await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])

    response = await discard(import_client, owner, SLUG, second)

    assert response.status_code == 204, response.text[:1000]
    assert await _version_numbers(import_client, owner, SLUG) == [1]


async def test_discard_draft_last_version_of_a_never_published_skill_hides_the_skill(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    await _never_published_skill(import_client, owner)
    second = await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])
    for version in (second, 1):
        discarded = await discard(import_client, owner, SLUG, version)
        assert discarded.status_code == 204, discarded.text[:1000]

    assert await _skill_status(import_client, owner, SLUG) == 404
    assert SLUG not in await listed_skills(import_client, owner, include_archived=True)
    discards = await discarded_events(db_session, await emptied_skill(db_session))
    assert sorted(event.version for event in discards) == [1, second]


async def test_discard_draft_keeps_a_skill_whose_other_version_was_rejected(
    import_client: AsyncClient, owner: Credential, runner: Credential, test_board: Board
):
    proposal = await propose(import_client, runner, test_board, FIRST_BODY)
    rejected = await decide(import_client, owner, proposal["approval_id"], "rejected")
    assert rejected.status_code == 200, rejected.text[:1000]
    draft = await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])

    response = await discard(import_client, owner, SLUG, draft)

    assert response.status_code == 204, response.text[:1000]
    assert await _version_numbers(import_client, owner, SLUG) == [proposal["version"]]


# --- only a draft --------------------------------------------------------------


async def test_discard_draft_published_version_is_409_and_stays(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    await seed_published(import_client, owner, [base_bundle()])
    before = await written_rows(db_session)

    response = await discard(import_client, owner, SLUG, 1)

    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == NOT_A_DRAFT_ERROR_CODE
    assert (await stored_version(db_session, 1)).status == "published"
    assert await written_rows(db_session) == before


async def test_discard_draft_earlier_published_version_is_409_and_stays(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    await seed_published(
        import_client, owner, [base_bundle(), [manifest_file(SECOND_BODY)]]
    )

    response = await discard(import_client, owner, SLUG, 1)

    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == NOT_A_DRAFT_ERROR_CODE
    assert await _version_numbers(import_client, owner, SLUG) == [1, 2]


async def test_discard_draft_version_pending_review_is_409_and_stays_pending(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    runner: Credential,
    test_board: Board,
):
    await seed_published(import_client, owner, [base_bundle()])
    proposal = await propose(import_client, runner, test_board, SECOND_BODY, base_version=1)
    before = await written_rows(db_session)

    response = await discard(import_client, owner, SLUG, proposal["version"])

    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == NOT_A_DRAFT_ERROR_CODE
    assert (await stored_version(db_session, proposal["version"])).status == PROPOSED
    approval = await stored_approval(db_session, proposal["approval_id"])
    assert approval.status == ApprovalStatus.pending
    assert await written_rows(db_session) == before


async def test_discard_draft_rejected_version_is_409_and_stays(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    runner: Credential,
    test_board: Board,
):
    await seed_published(import_client, owner, [base_bundle()])
    proposal = await propose(import_client, runner, test_board, SECOND_BODY, base_version=1)
    rejected = await decide(import_client, owner, proposal["approval_id"], "rejected")
    assert rejected.status_code == 200, rejected.text[:1000]

    response = await discard(import_client, owner, SLUG, proposal["version"])

    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == NOT_A_DRAFT_ERROR_CODE
    assert (await stored_version(db_session, proposal["version"])).status == REJECTED


# --- retries and what is not there ---------------------------------------------


async def test_discard_draft_twice_is_204_both_times(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    draft = await _hand_written_draft(import_client, owner)
    first = await discard(import_client, owner, SLUG, draft)
    assert first.status_code == 204, first.text[:1000]
    after_first = await written_rows(db_session)

    again = await discard(import_client, owner, SLUG, draft)

    assert again.status_code == 204, again.text[:1000]
    assert await written_rows(db_session) == after_first


async def test_discard_draft_version_number_never_used_is_204_and_writes_nothing(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    await seed_published(import_client, owner, [base_bundle()])
    before = await written_rows(db_session)

    response = await discard(import_client, owner, SLUG, 7)

    assert response.status_code == 204, response.text[:1000]
    assert await written_rows(db_session) == before


async def test_discard_draft_of_an_unknown_skill_is_404(
    import_client: AsyncClient, owner: Credential
):
    response = await discard(import_client, owner, "no-such-skill", 1)

    assert response.status_code == 404, response.text[:1000]


async def test_discard_draft_again_once_the_skill_reads_as_gone_is_204(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    first = await discard(import_client, owner, STANDARD_SLUG, 1)
    assert first.status_code == 204, first.text[:1000]
    after_first = await written_rows(db_session)

    again = await discard(import_client, owner, STANDARD_SLUG, 1)

    assert again.status_code == 204, again.text[:1000]
    assert await written_rows(db_session) == after_first


async def test_discard_draft_again_by_a_member_once_their_import_reads_as_gone_is_404(
    import_client: AsyncClient, people: dict[str, User], standard_repo: FakeRepo
):
    """Review 2: without skill rights and with no draft left there, the
    member is answered as for a slug never used (test_skf_review2_discard_rights.py)."""
    member = session_of(people["member"])
    await import_standard(import_client, member)
    first = await discard(import_client, member, STANDARD_SLUG, 1)
    assert first.status_code == 204, first.text[:1000]

    again = await discard(import_client, member, STANDARD_SLUG, 1)

    assert again.status_code == 404, again.text[:1000]


@pytest.mark.parametrize("version", [0, 2**31])
async def test_discard_draft_version_number_out_of_range_is_422(
    import_client: AsyncClient, owner: Credential, version: int
):
    await seed_published(import_client, owner, [base_bundle()])

    response = await discard(import_client, owner, SLUG, version)

    assert response.status_code == 422, response.text[:1000]


# --- who may discard -----------------------------------------------------------


@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize("policy", POLICIES)
async def test_discard_draft_of_someone_else_follows_the_skills_policy(
    import_client: AsyncClient,
    owner: Credential,
    people: dict[str, User],
    policy: str,
    role: str,
):
    await switch_policy(import_client, people["owner"], policy)
    await seed_published(import_client, owner, [base_bundle()])
    # The admin authors the draft, so no caller below but the admin owns it.
    author = session_of(people["admin"])
    draft = await add_draft(import_client, author, [manifest_file(SECOND_BODY)])
    caller = session_of(people[role])

    response = await discard(import_client, caller, SLUG, draft)

    if may_write(policy, role):
        assert response.status_code == 204, response.text[:1000]
        assert await _version_numbers(import_client, owner, SLUG) == [1]
    else:
        assert response.status_code == 403, response.text[:1000]
        assert await _version_numbers(import_client, owner, SLUG) == [1, draft]


@pytest.mark.parametrize("policy", POLICIES)
async def test_discard_draft_by_the_member_who_imported_it_is_allowed(
    import_client: AsyncClient,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
    policy: str,
):
    await switch_policy(import_client, people["owner"], policy)
    member = session_of(people["member"])
    await import_standard(import_client, member)

    response = await discard(import_client, member, STANDARD_SLUG, 1)

    assert response.status_code == 204, response.text[:1000]
    assert await _skill_status(import_client, owner, STANDARD_SLUG) == 404


async def test_discard_draft_by_the_member_who_reimported_it_is_allowed_under_reviewed(
    import_client: AsyncClient,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await publish(import_client, owner, STANDARD_SLUG, 1)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    member = session_of(people["member"])
    await import_standard(import_client, member)

    response = await discard(import_client, member, STANDARD_SLUG, 2)

    assert response.status_code == 204, response.text[:1000]
    assert await _version_numbers(import_client, owner, STANDARD_SLUG) == [1]


async def test_discard_draft_imported_by_someone_else_is_refused_for_a_member_under_reviewed(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    before = await written_rows(db_session)

    response = await discard(
        import_client, session_of(people["member"]), STANDARD_SLUG, 1
    )

    assert response.status_code == 403, response.text[:1000]
    assert (await stored_version(db_session, 1, STANDARD_SLUG)).status == DRAFT
    assert await written_rows(db_session) == before


async def test_discard_draft_by_its_member_author_is_allowed_once_policy_returns_to_reviewed(
    import_client: AsyncClient, people: dict[str, User], owner: Credential
):
    await set_policy(import_client, owner, TRUSTED_TEAM)
    await seed_published(import_client, owner, [base_bundle()])
    member = session_of(people["member"])
    draft = await add_draft(import_client, member, [manifest_file(SECOND_BODY)])
    await set_policy(import_client, owner, REVIEWED)

    response = await discard(import_client, member, SLUG, draft)

    assert response.status_code == 204, response.text[:1000]
    assert await _version_numbers(import_client, owner, SLUG) == [1]


async def test_discard_draft_with_the_authors_own_api_key_is_allowed(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
):
    draft = await _hand_written_draft(import_client, owner)
    own_key = await credential_for(db_session, people["owner"], PLAIN_KEY)

    response = await discard(import_client, own_key, SLUG, draft)

    assert response.status_code == 204, response.text[:1000]


@pytest.mark.parametrize("policy", POLICIES)
async def test_discard_draft_with_an_agent_key_is_refused_even_for_the_authors_key(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    policy: str,
):
    await switch_policy(import_client, people["owner"], policy)
    draft = await _hand_written_draft(import_client, owner)
    agent_key = await credential_for(db_session, people["owner"], AGENT_KEY)
    before = await written_rows(db_session)

    response = await discard(import_client, agent_key, SLUG, draft)

    assert response.status_code == 403, response.text[:1000]
    assert response.json()["detail"] == AGENT_KEY_REFUSAL
    assert (await stored_version(db_session, draft)).status == DRAFT
    assert await written_rows(db_session) == before


async def test_discard_draft_by_a_non_member_of_the_workspace_is_refused(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    draft = await _hand_written_draft(import_client, owner)
    stranger = User(email="stranger-skf@valaris.dev", name="stranger")
    db_session.add(stranger)
    await db_session.flush()

    response = await discard(import_client, session_of(stranger), SLUG, draft)

    assert response.status_code == 403, response.text[:1000]
    assert (await stored_version(db_session, draft)).status == DRAFT


# --- history -------------------------------------------------------------------


async def test_discard_draft_is_recorded_in_the_skill_history(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
):
    draft = await _hand_written_draft(import_client, owner)
    admin = session_of(people["admin"])

    response = await discard(import_client, admin, SLUG, draft)

    assert response.status_code == 204, response.text[:1000]
    skill = await stored_skill(db_session)
    discards = list(
        (
            await db_session.scalars(
                select(SkillAuditEvent).where(
                    SkillAuditEvent.skill_id == skill.id,
                    SkillAuditEvent.event_type == DISCARDED_EVENT,
                )
            )
        ).all()
    )
    assert [event.version for event in discards] == [draft]
    assert discards[0].actor["user_id"] == str(admin.user.id)


async def test_discard_draft_shows_in_the_history_route_after_the_version_is_gone(
    import_client: AsyncClient, owner: Credential
):
    draft = await _hand_written_draft(import_client, owner)
    discarded = await discard(import_client, owner, SLUG, draft)
    assert discarded.status_code == 204, discarded.text[:1000]

    history = await import_client.get(
        f"{SKILLS_URL}/{SLUG}/history", headers=owner.headers
    )

    assert history.status_code == 200, history.text[:1000]
    assert (DISCARDED_EVENT, draft) in [
        (item["event_type"], item["version"]) for item in history.json()["items"]
    ]


async def test_discard_draft_already_gone_adds_no_second_history_entry(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    draft = await _hand_written_draft(import_client, owner)
    for _ in range(2):
        discarded = await discard(import_client, owner, SLUG, draft)
        assert discarded.status_code == 204, discarded.text[:1000]

    skill = await stored_skill(db_session)
    discards = (
        await db_session.scalars(
            select(SkillAuditEvent).where(
                SkillAuditEvent.skill_id == skill.id,
                SkillAuditEvent.event_type == DISCARDED_EVENT,
            )
        )
    ).all()
    assert len(discards) == 1
