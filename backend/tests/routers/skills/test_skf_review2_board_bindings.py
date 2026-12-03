# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF review 2, finding 1: a board binding of a skill that reads as gone.

RED phase unless a test says PIN.

A bind queued behind the discard that empties a skill used to land after it,
leaving a binding row on a skill that reads as gone (the race itself is pinned
on Postgres in test_skf_discard_race_postgres.py). Such a row, wherever it came
from, must not show and must not stay stuck:

    lists      neither the board's bindings nor its effective set ever name
               an emptied skill.
    unbind     DELETE removes a stale binding of an emptied skill and answers
               204, as the route does for every unbind; again, with nothing
               left, it is still 204. A slug that never held a skill stays 404.
    bind       binding an emptied skill is 404 and writes nothing, also with a
               stale row in place.
    takeover   the next skill at the slug starts bound to no board: a stale
               row must not make the board run it.

Stale rows are written straight into the database here.
"""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board

from tests.routers.skills.skf_review2_support import add_stale_binding, stored_bindings
from tests.routers.skills.skf_support import discard, emptied_skill
from tests.routers.skills.skx4_support import (  # noqa: F401  (fixtures)
    BOARDS_URL,
    FIRST_BODY,
    PUBLISHED,
    SECOND_BODY,
    SKILLS_URL,
    SLUG,
    assert_save_shape,
    base_bundle,
    bind,
    effective_versions,
    manifest_file,
    save,
    seed_published,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    Credential,
    github,
    import_client,
    owner,
    people,
    written_rows,
)

OTHER_SLUG = "release-notes"


def _binding_url(board: Board, slug: str = SLUG) -> str:
    return f"{BOARDS_URL}/{board.id}/skills/{slug}"


async def _emptied_with_a_stale_binding(
    client: AsyncClient, db: AsyncSession, owner: Credential, board: Board
) -> str:
    """A never-published skill whose only draft was discarded, with a binding
    row to `board` left behind. Returns the kept row's id."""
    created = await client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert created.status_code == 201, created.text[:1000]
    discarded = await discard(client, owner, SLUG, 1)
    assert discarded.status_code == 204, discarded.text[:1000]
    skill = await emptied_skill(db)
    await add_stale_binding(db, board, skill.id)
    return str(skill.id)


async def _listed_bindings(
    client: AsyncClient, credential: Credential, board: Board
) -> list[str]:
    response = await client.get(
        f"{BOARDS_URL}/{board.id}/skills/bindings", headers=credential.headers
    )
    assert response.status_code == 200, response.text[:1000]
    return [row["slug"] for row in response.json()["bindings"]]


# --- the lists ------------------------------------------------------------------


async def test_list_board_skill_bindings_leaves_out_a_stale_binding_of_an_emptied_skill(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_board: Board,
):
    await seed_published(import_client, owner, [base_bundle()], slug=OTHER_SLUG)
    await bind(import_client, owner, test_board, OTHER_SLUG)
    await _emptied_with_a_stale_binding(import_client, db_session, owner, test_board)

    listed = await _listed_bindings(import_client, owner, test_board)

    assert listed == [OTHER_SLUG]


async def test_list_board_skills_leaves_out_a_stale_binding_of_an_emptied_skill(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_board: Board,
):
    """PIN: an emptied skill has no version to resolve to, so the effective
    set already leaves it out; this keeps it that way."""
    await seed_published(import_client, owner, [base_bundle()], slug=OTHER_SLUG)
    await bind(import_client, owner, test_board, OTHER_SLUG)
    await _emptied_with_a_stale_binding(import_client, db_session, owner, test_board)

    effective = await effective_versions(import_client, owner, test_board)

    assert effective == {OTHER_SLUG: 1}


# --- unbinding ------------------------------------------------------------------


async def test_unbind_board_skill_removes_a_stale_binding_of_an_emptied_skill(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_board: Board,
):
    await _emptied_with_a_stale_binding(import_client, db_session, owner, test_board)

    response = await import_client.delete(
        _binding_url(test_board), headers=owner.headers
    )

    assert response.status_code == 204, response.text[:1000]
    assert await stored_bindings(db_session) == []


async def test_unbind_board_skill_of_an_emptied_skill_again_is_204(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_board: Board,
):
    await _emptied_with_a_stale_binding(import_client, db_session, owner, test_board)
    first = await import_client.delete(_binding_url(test_board), headers=owner.headers)
    assert first.status_code == 204, first.text[:1000]
    before = await written_rows(db_session)

    again = await import_client.delete(_binding_url(test_board), headers=owner.headers)

    assert again.status_code == 204, again.text[:1000]
    assert await written_rows(db_session) == before


async def test_unbind_board_skill_at_a_slug_that_never_held_a_skill_is_404(
    import_client: AsyncClient, owner: Credential, test_board: Board
):
    """PIN: only a slug that holds a row, emptied or not, is unbound."""
    response = await import_client.delete(
        _binding_url(test_board, "no-such-skill"), headers=owner.headers
    )

    assert response.status_code == 404, response.text[:1000]


# --- binding --------------------------------------------------------------------


async def test_bind_board_skill_emptied_with_a_stale_binding_is_404_and_writes_nothing(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_board: Board,
):
    """PIN: the stale row is not a binding that may still be adjusted."""
    await _emptied_with_a_stale_binding(import_client, db_session, owner, test_board)
    before = await written_rows(db_session)

    response = await import_client.put(
        _binding_url(test_board), json={"enabled": False}, headers=owner.headers
    )

    assert response.status_code == 404, response.text[:1000]
    assert await written_rows(db_session) == before
    assert [binding.enabled for binding in await stored_bindings(db_session)] == [True]


# --- the next skill at the slug ------------------------------------------------------


async def test_take_over_an_emptied_skill_with_a_stale_binding_leaves_the_board_without_it(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    test_board: Board,
):
    skill_id = await _emptied_with_a_stale_binding(
        import_client, db_session, owner, test_board
    )

    response = await save(import_client, owner, files=[manifest_file(SECOND_BODY)])

    assert_save_shape(response, status=PUBLISHED, version=2)
    detail = await import_client.get(f"{SKILLS_URL}/{SLUG}", headers=owner.headers)
    assert detail.json()["id"] == skill_id
    assert await effective_versions(import_client, owner, test_board) == {}
    assert await _listed_bindings(import_client, owner, test_board) == []
    assert await stored_bindings(db_session) == []
