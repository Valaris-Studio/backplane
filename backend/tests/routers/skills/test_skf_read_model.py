# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF R2: what the skill detail and the skill listing say for the frontend.

RED phase.

Detail (`SkillRead`)
    `source`          the stored `provenance.source` of the newest version that
                      was imported, with that version's number; null for a
                      skill that was never imported. A hand-written version on
                      top of an import does not hide where the skill came from.
    `upstream_check`  the stored result of the last upstream check, null until
                      one ran. The check route is another card: here the
                      column `skills.upstream_check` is only read back.

Listing (`SkillListItem`)
    `latest_version_status`  the newest version's status in the words the save
                             route already uses: `published`, `draft`, or
                             `pending_review` for a stored `proposed`.
    `has_pending_proposal`   a version waits behind a pending approval, whether
                             or not it is the newest one.

The listing reads both for every skill in a fixed number of statements.
"""

from httpx import AsyncClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board

from tests.routers.skills.skf_support import (
    DRAFT,
    listed_skills,
    propose,
    publish,
)
from tests.routers.skills.skx4_support import (  # noqa: F401  (fixtures)
    FIRST_BODY,
    PENDING_REVIEW,
    PUBLISHED,
    SECOND_BODY,
    SLUG,
    THIRD_BODY,
    add_draft,
    base_bundle,
    decide,
    manifest_file,
    runner,
    seed_published,
    skill_detail,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    SKILLS_URL,
    STANDARD_DECLARED_LICENSE,
    STANDARD_PATH,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    STANDARD_SPDX,
    Credential,
    FakeRepo,
    github,
    import_client,
    import_source,
    import_standard,
    owner,
    people,
    session_of,
    standard_repo,
    standard_repo_files,
    stored_skill,
)

NEW_GUIDE = b"# Guide\n\nMap each field by its label, then validate.\n"
OVERSIZED_PATH = "assets/sample.bin"
STORED_SOURCE_KEYS = {
    "source",
    "source_url",
    "ref",
    "ref_kind",
    "commit",
    "skill_path",
    "tree_sha",
    "license",
    "imported_at",
    "incomplete",
    "excluded",
}
UPSTREAM_CHECK = {
    "result": "update_available",
    "checked_at": "2026-11-29T10:00:00+00:00",
    "checked_by": {
        "user_id": "5f0c1d0e-6a7b-4c8d-9e0f-1a2b3c4d5e6f",
        "user_name": "Dana",
    },
    "imported": {"commit": "a" * 40, "tree_sha": "b" * 40, "version": 1},
    "upstream": {"commit": "c" * 40, "tree_sha": "d" * 40},
    "gone_reason": None,
    "candidates": [],
}


# --- detail: where the skill came from -------------------------------------------


async def test_get_skill_never_imported_has_no_source_and_no_upstream_check(
    import_client: AsyncClient, owner: Credential
):
    await seed_published(import_client, owner, [base_bundle()])

    detail = await skill_detail(import_client, owner)

    assert "source" in detail and detail["source"] is None
    assert "upstream_check" in detail and detail["upstream_check"] is None


async def test_get_skill_imported_carries_the_stored_source_of_the_import(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    stored = await import_source(db_session, STANDARD_SLUG)

    source = (await skill_detail(import_client, owner, STANDARD_SLUG))["source"]

    assert STORED_SOURCE_KEYS <= set(source), sorted(STORED_SOURCE_KEYS - set(source))
    for key in STORED_SOURCE_KEYS - {"imported_at"}:
        assert source[key] == stored[key], key
    assert source["source"] == STANDARD_SOURCE
    assert source["commit"] == standard_repo.head
    assert source["tree_sha"] == standard_repo.tree_sha(STANDARD_PATH)
    assert source["ref"] is None
    assert source["ref_kind"] == "default_branch"
    assert source["license"] == {
        "declared": STANDARD_DECLARED_LICENSE,
        "files": ["LICENSE.txt"],
        "repo_spdx": STANDARD_SPDX,
    }
    assert source["incomplete"] is False
    assert source["excluded"] == []
    assert source["version"] == 1


async def test_get_skill_imported_at_a_tag_says_so_in_its_source(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    standard_repo.tag("v1.2.0", standard_repo.head)
    await import_standard(import_client, owner, ref="v1.2.0")

    source = (await skill_detail(import_client, owner, STANDARD_SLUG))["source"]

    assert source["ref"] == "v1.2.0"
    assert source["ref_kind"] != "default_branch"


async def test_get_skill_imported_with_files_left_out_lists_them_in_its_source(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner, exclude=["references/"])

    source = (await skill_detail(import_client, owner, STANDARD_SLUG))["source"]

    assert source["incomplete"] is True
    assert [
        (left_out["path"], left_out["reason"]) for left_out in source["excluded"]
    ] == [("references/guide.md", "excluded_by_caller")]


async def test_get_skill_reimported_carries_the_source_of_the_newest_import(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    first_commit = standard_repo.head
    await publish(import_client, owner, STANDARD_SLUG, 1)
    second_commit = standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    await import_standard(import_client, owner)

    source = (await skill_detail(import_client, owner, STANDARD_SLUG))["source"]

    assert second_commit != first_commit
    assert (source["commit"], source["version"]) == (second_commit, 2)


async def test_get_skill_edited_by_hand_after_an_import_keeps_the_source_of_the_import(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)
    await publish(import_client, owner, STANDARD_SLUG, 1)
    edited = await add_draft(
        import_client, owner, [manifest_file(SECOND_BODY, name=STANDARD_SLUG)], STANDARD_SLUG
    )
    await publish(import_client, owner, STANDARD_SLUG, edited)

    detail = await skill_detail(import_client, owner, STANDARD_SLUG)

    assert detail["latest_published_version"] == edited
    assert (detail["source"]["commit"], detail["source"]["version"]) == (
        standard_repo.head,
        1,
    )


async def test_get_skill_source_is_readable_by_a_viewer(
    import_client: AsyncClient, owner: Credential, people, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)

    detail = await skill_detail(import_client, session_of(people["viewer"]), STANDARD_SLUG)

    assert detail["source"]["commit"] == standard_repo.head


async def test_get_skill_returns_the_stored_upstream_check(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    skill = await stored_skill(db_session, STANDARD_SLUG)
    skill.upstream_check = UPSTREAM_CHECK
    await db_session.flush()

    detail = await skill_detail(import_client, owner, STANDARD_SLUG)

    assert detail["upstream_check"] == UPSTREAM_CHECK


async def test_create_skill_answer_carries_the_new_detail_fields(
    import_client: AsyncClient, owner: Credential
):
    created = await import_client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )

    assert created.status_code == 201, created.text[:1000]
    assert created.json()["source"] is None
    assert created.json()["upstream_check"] is None


# --- listing: the chips ------------------------------------------------------------


async def _listed(client: AsyncClient, credential: Credential, slug: str = SLUG) -> dict:
    return (await listed_skills(client, credential))[slug]


async def test_list_skills_published_skill_says_published_and_no_pending_proposal(
    import_client: AsyncClient, owner: Credential
):
    await seed_published(import_client, owner, [base_bundle()])

    item = await _listed(import_client, owner)

    assert item["latest_version_status"] == PUBLISHED
    assert item["has_pending_proposal"] is False


async def test_list_skills_draft_on_top_of_a_published_version_says_draft(
    import_client: AsyncClient, owner: Credential
):
    await seed_published(import_client, owner, [base_bundle()])
    await add_draft(import_client, owner, [manifest_file(SECOND_BODY)])

    item = await _listed(import_client, owner)

    assert item["latest_published_version"] == 1
    assert item["latest_version_status"] == DRAFT
    assert item["has_pending_proposal"] is False


async def test_list_skills_first_import_says_draft(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    await import_standard(import_client, owner)

    item = await _listed(import_client, owner, STANDARD_SLUG)

    assert item["latest_published_version"] is None
    assert item["latest_version_status"] == DRAFT
    assert item["has_pending_proposal"] is False


async def test_list_skills_proposal_on_top_says_pending_review_and_pending_proposal(
    import_client: AsyncClient, owner: Credential, runner: Credential, test_board: Board
):
    await seed_published(import_client, owner, [base_bundle()])
    await propose(import_client, runner, test_board, SECOND_BODY, base_version=1)

    item = await _listed(import_client, owner)

    assert item["latest_version_status"] == PENDING_REVIEW
    assert item["has_pending_proposal"] is True


async def test_list_skills_proposed_new_skill_says_pending_review(
    import_client: AsyncClient, owner: Credential, runner: Credential, test_board: Board
):
    await propose(import_client, runner, test_board, FIRST_BODY)

    item = await _listed(import_client, owner)

    assert item["latest_published_version"] is None
    assert item["latest_version_status"] == PENDING_REVIEW
    assert item["has_pending_proposal"] is True


async def test_list_skills_proposal_under_a_newer_draft_still_counts_as_pending(
    import_client: AsyncClient, owner: Credential, runner: Credential, test_board: Board
):
    await seed_published(import_client, owner, [base_bundle()])
    await propose(import_client, runner, test_board, SECOND_BODY, base_version=1)
    await add_draft(import_client, owner, [manifest_file(THIRD_BODY)])

    item = await _listed(import_client, owner)

    assert item["latest_version_status"] == DRAFT
    assert item["has_pending_proposal"] is True


async def test_list_skills_approved_proposal_says_published_and_nothing_pending(
    import_client: AsyncClient, owner: Credential, runner: Credential, test_board: Board
):
    await seed_published(import_client, owner, [base_bundle()])
    proposal = await propose(import_client, runner, test_board, SECOND_BODY, base_version=1)
    approved = await decide(import_client, owner, proposal["approval_id"])
    assert approved.status_code == 200, approved.text[:1000]

    item = await _listed(import_client, owner)

    assert item["latest_published_version"] == proposal["version"]
    assert item["latest_version_status"] == PUBLISHED
    assert item["has_pending_proposal"] is False


async def test_list_skills_rejected_proposal_is_no_longer_pending(
    import_client: AsyncClient, owner: Credential, runner: Credential, test_board: Board
):
    await seed_published(import_client, owner, [base_bundle()])
    proposal = await propose(import_client, runner, test_board, SECOND_BODY, base_version=1)
    rejected = await decide(import_client, owner, proposal["approval_id"], "rejected")
    assert rejected.status_code == 200, rejected.text[:1000]

    item = await _listed(import_client, owner)

    assert item["has_pending_proposal"] is False


async def test_list_skills_pending_proposal_of_one_skill_does_not_mark_another(
    import_client: AsyncClient, owner: Credential, runner: Credential, test_board: Board
):
    await seed_published(import_client, owner, [base_bundle()])
    await seed_published(import_client, owner, [base_bundle()], slug="quiet-skill")
    await propose(import_client, runner, test_board, SECOND_BODY, base_version=1)

    skills = await listed_skills(import_client, owner)

    assert skills[SLUG]["has_pending_proposal"] is True
    assert skills["quiet-skill"]["has_pending_proposal"] is False
    assert skills["quiet-skill"]["latest_version_status"] == PUBLISHED


async def test_list_skills_reads_status_and_proposals_in_a_fixed_number_of_statements(
    import_client: AsyncClient,
    db_engine,
    owner: Credential,
    runner: Credential,
    test_board: Board,
):
    statement_count = 0

    def count_statement(*_):
        nonlocal statement_count
        statement_count += 1

    async def statements_of_one_listing() -> int:
        nonlocal statement_count
        statement_count = 0
        event.listen(db_engine.sync_engine, "before_cursor_execute", count_statement)
        try:
            skills = await listed_skills(import_client, owner)
        finally:
            event.remove(db_engine.sync_engine, "before_cursor_execute", count_statement)
        assert all(item["has_pending_proposal"] is True for item in skills.values())
        assert all(
            item["latest_version_status"] == PENDING_REVIEW for item in skills.values()
        )
        return statement_count

    async def add_skills_with_a_pending_proposal(slugs: list[str]) -> None:
        for slug in slugs:
            await seed_published(import_client, owner, [base_bundle()], slug=slug)
            await propose(
                import_client, runner, test_board, SECOND_BODY, slug=slug, base_version=1
            )

    await add_skills_with_a_pending_proposal(["skill-a", "skill-b"])
    for_two_skills = await statements_of_one_listing()
    await add_skills_with_a_pending_proposal(["skill-c", "skill-d", "skill-e", "skill-f"])
    for_six_skills = await statements_of_one_listing()

    assert for_six_skills == for_two_skills
