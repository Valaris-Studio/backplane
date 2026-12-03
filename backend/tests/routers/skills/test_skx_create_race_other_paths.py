# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Losing the new-slug race on the paths that insert a skill row besides the
create route and the human save: runner proposals, import, catalog activation.

Same driver as `test_skx_create_race.py`: the winner commits, the slug lookups
answer None until an `INSERT INTO skills` is sent, so the INSERT itself meets
the winner's row.

    runner proposal / runner save   409 `skill_already_exists`
    catalog activation              200 and the existing copy, as any
                                    re-activation
"""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board

from tests.routers.skills.skx4_support import (
    FIRST_BODY,
    PENDING_REVIEW,
    PROPOSALS_URL,
    SECOND_BODY,
    SLUG,
    assert_save_shape,
    manifest_file,
    owner,  # noqa: F401
    people,  # noqa: F401
    runner,  # noqa: F401
    save,
    written_rows,
)
from tests.routers.skills.test_skx_create_race import (
    RACE_NOT_REACHED,
    SKILL_ALREADY_EXISTS_ERROR_CODE,
    http_client,  # noqa: F401
    slug_looks_free_until_the_insert,  # noqa: F401
)

CATALOG_URL = "/api/workspaces/default/skill-catalog"


def _assert_skill_already_exists(response, race) -> None:
    assert race.missed_lookups and race.skill_inserts, RACE_NOT_REACHED
    assert response.status_code == 409, race.explain(response)
    assert response.json()["error_code"] == SKILL_ALREADY_EXISTS_ERROR_CODE


# --- runner proposal -------------------------------------------------------------------


async def _propose(client: AsyncClient, credential, body: str):
    return await client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": [manifest_file(body)]},
        headers=credential.headers,
    )


async def test_propose_new_skill_slug_taken_before_the_insert_409_skill_already_exists(
    http_client: AsyncClient,  # noqa: F811
    db_session: AsyncSession,
    runner,  # noqa: F811
    slug_looks_free_until_the_insert,  # noqa: F811
):
    won = await _propose(http_client, runner, FIRST_BODY)
    assert won.status_code == 201, won.text[:2000]
    await db_session.commit()
    before = await written_rows(db_session)
    race = slug_looks_free_until_the_insert()

    response = await _propose(http_client, runner, SECOND_BODY)
    await db_session.rollback()

    _assert_skill_already_exists(response, race)
    assert await written_rows(db_session) == before


async def test_propose_after_losing_the_race_the_retry_takes_the_existing_skill_path(
    http_client: AsyncClient,  # noqa: F811
    db_session: AsyncSession,
    runner,  # noqa: F811
    monkeypatch,
    slug_looks_free_until_the_insert,  # noqa: F811
):
    won = await _propose(http_client, runner, FIRST_BODY)
    assert won.status_code == 201, won.text[:2000]
    await db_session.commit()
    race = slug_looks_free_until_the_insert()
    lost = await _propose(http_client, runner, SECOND_BODY)
    await db_session.rollback()
    assert lost.status_code == 409, race.explain(lost)
    monkeypatch.undo()

    retried = await _propose(http_client, runner, SECOND_BODY)

    assert retried.status_code == 201, retried.text[:2000]
    assert retried.json()["version"] == 2


async def test_save_new_skill_by_runner_slug_taken_before_the_insert_409_skill_already_exists(
    http_client: AsyncClient,  # noqa: F811
    db_session: AsyncSession,
    test_board: Board,
    runner,  # noqa: F811
    slug_looks_free_until_the_insert,  # noqa: F811
):
    won = await save(
        http_client, runner, files=[manifest_file(FIRST_BODY)], board_id=test_board.id
    )
    assert_save_shape(won, status=PENDING_REVIEW, version=1)
    await db_session.commit()
    before = await written_rows(db_session)
    race = slug_looks_free_until_the_insert()

    response = await save(
        http_client, runner, files=[manifest_file(SECOND_BODY)], board_id=test_board.id
    )
    await db_session.rollback()

    _assert_skill_already_exists(response, race)
    assert await written_rows(db_session) == before


# --- catalog activation ----------------------------------------------------------------


async def test_activate_catalog_slug_taken_before_the_insert_answers_as_a_reactivation(
    http_client: AsyncClient,  # noqa: F811
    db_session: AsyncSession,
    owner,  # noqa: F811
    slug_looks_free_until_the_insert,  # noqa: F811
):
    listing = await http_client.get(CATALOG_URL, headers=owner.headers)
    catalog_id = listing.json()["entries"][0]["catalog_id"]
    activate_url = f"{CATALOG_URL}/{catalog_id}/activate"
    won = await http_client.post(activate_url, headers=owner.headers)
    assert won.status_code == 201, won.text[:2000]
    await db_session.commit()
    reactivated = await http_client.post(activate_url, headers=owner.headers)
    assert reactivated.status_code == 200, reactivated.text[:2000]
    before = await written_rows(db_session)
    race = slug_looks_free_until_the_insert()

    response = await http_client.post(activate_url, headers=owner.headers)
    await db_session.commit()

    assert race.missed_lookups and race.skill_inserts, RACE_NOT_REACHED
    assert response.status_code == 200, race.explain(response)
    assert response.json() == reactivated.json()
    assert await written_rows(db_session) == before
