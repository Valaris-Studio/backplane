# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-3 — two writers taking the same version number: one success, one 409.

RED phase. The next version number is `max(version) + 1`, read and then
inserted, so two concurrent writers can compute the same number. The loser
hits `uq_skill_versions_skill_version` and today that surfaces as a 500.

How the race is driven, deterministically and on one connection:

  1. writer A adds a version through the API and wins number N (the success);
     everything so far is COMMITTED, as it would be once A's request ended;
  2. `SkillVersionRepository.max_version` is patched so its next read answers
     N - 1: exactly what writer B saw if it read before A's row was visible;
  3. writer B's request therefore computes N as well and its INSERT violates
     the unique constraint.

Nothing here is SQLite-specific: the same constraint fires on Postgres, where
READ COMMITTED lets B read the stale maximum for real. After B's response the
test rolls the session back, which is what `get_db` does for a failed request,
so an implementation may either wrap the insert in a savepoint or let the
flush failure abort the transaction and raise the conflict.

The client does not re-raise app exceptions: an unmapped IntegrityError shows
up as the 500 a real caller would get, not as a test error.
"""

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.main import create_app
from app.models.user import User
from app.models.workspace import Workspace
from app.repositories.skills.skill import SkillVersionRepository

from tests.routers.skills.conftest import mint_agent_key
from tests.routers.skills.skx3_support import (
    BAD_BODY,
    GOOD_BODY,
    PROPOSALS_URL,
    SLUG,
    THIRD_BODY,
    add_version,
    bundle,
    restore,
    seed_published_versions,
    skill_detail,
    version_detail,
    written_rows,
)

LOSING_BODY = "## Steps\n\n1. The edit that lost the race.\n"

VERSION_NUMBER_TAKEN = "skill_version_number_taken"

PATCH_NOT_REACHED = (
    "the 409 did not come from the version-number collision: the next version "
    "number is no longer read through SkillVersionRepository.max_version, so "
    "re-point this test's patch"
)


@pytest_asyncio.fixture
async def http_client(db_session: AsyncSession) -> AsyncClient:
    app = create_app()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest.fixture
def owner_headers(test_workspace: Workspace, test_user: User) -> dict[str, str]:
    return {"X-User-Email": test_user.email}


def _next_read_of_max_version_is_one_behind(monkeypatch) -> list[int]:
    """Returns the list the stale answers are recorded in, so a test can tell
    a real 409 from a patch that the code under test no longer goes through."""
    read_max_version = SkillVersionRepository.max_version
    stale_answers: list[int] = []

    async def max_version_read_before_the_winner_committed(repository, skill_id):
        current = await read_max_version(repository, skill_id)
        if stale_answers:
            return current
        stale_answers.append(current - 1)
        return current - 1

    monkeypatch.setattr(
        SkillVersionRepository,
        "max_version",
        max_version_read_before_the_winner_committed,
    )
    return stale_answers


async def _losing_add_version(client: AsyncClient, owner_headers: dict) -> Response:
    return await add_version(client, owner_headers, LOSING_BODY)


async def _losing_restore(client: AsyncClient, owner_headers: dict) -> Response:
    return await restore(client, owner_headers, 1, reason="undo")


LOSING_WRITERS = {
    "add_version": _losing_add_version,
    "restore": _losing_restore,
}


@pytest.mark.parametrize("losing_writer", list(LOSING_WRITERS))
async def test_create_version_number_taken_by_concurrent_writer_409_not_500(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    monkeypatch,
    losing_writer: str,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])
    winner = await add_version(http_client, owner_headers, THIRD_BODY)
    assert winner.status_code == 201, winner.text
    assert winner.json()["version"] == 3
    await db_session.commit()
    before = await written_rows(db_session)
    stale_answers = _next_read_of_max_version_is_one_behind(monkeypatch)

    response = await LOSING_WRITERS[losing_writer](http_client, owner_headers)
    await db_session.rollback()

    assert response.status_code == 409, (
        f"{response.status_code} {response.text} "
        f"(stale max_version answers served: {stale_answers})"
    )
    assert stale_answers == [2], PATCH_NOT_REACHED
    assert response.json()["error_code"] == VERSION_NUMBER_TAKEN
    assert response.json()["context"]["version"] == 3
    assert await written_rows(db_session) == before
    detail = await skill_detail(http_client, owner_headers)
    assert [(v["version"], v["status"]) for v in detail["versions"]] == [
        (1, "published"),
        (2, "published"),
        (3, "draft"),
    ]
    assert detail["latest_published_version"] == 2
    assert (await version_detail(http_client, owner_headers, 3))[
        "content_hash"
    ] == winner.json()["content_hash"]


async def test_propose_skill_version_number_taken_by_concurrent_writer_409_not_500(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
    monkeypatch,
):
    """The two-agents case: a proposal that loses the number leaves neither a
    version nor a pending approval behind."""
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])
    runner_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }
    winner = await http_client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": bundle(THIRD_BODY)},
        headers=runner_headers,
    )
    assert winner.status_code == 201, winner.text
    assert winner.json()["version"] == 3
    await db_session.commit()
    before = await written_rows(db_session)
    stale_answers = _next_read_of_max_version_is_one_behind(monkeypatch)

    response = await http_client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": bundle(LOSING_BODY)},
        headers=runner_headers,
    )
    await db_session.rollback()

    assert response.status_code == 409, (
        f"{response.status_code} {response.text} "
        f"(stale max_version answers served: {stale_answers})"
    )
    assert stale_answers == [2], PATCH_NOT_REACHED
    assert response.json()["error_code"] == VERSION_NUMBER_TAKEN
    assert response.json()["context"]["version"] == 3
    assert await written_rows(db_session) == before
    assert before.approvals == 1
    detail = await skill_detail(http_client, owner_headers)
    assert [(v["version"], v["status"]) for v in detail["versions"]] == [
        (1, "published"),
        (2, "published"),
        (3, "proposed"),
    ]


async def test_create_version_after_losing_the_race_retry_takes_the_next_number(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    monkeypatch,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])
    winner = await add_version(http_client, owner_headers, THIRD_BODY)
    assert winner.status_code == 201, winner.text
    await db_session.commit()
    _next_read_of_max_version_is_one_behind(monkeypatch)
    lost = await add_version(http_client, owner_headers, LOSING_BODY)
    await db_session.rollback()
    assert lost.status_code == 409, lost.text
    assert lost.json()["error_code"] == VERSION_NUMBER_TAKEN

    retried = await add_version(http_client, owner_headers, LOSING_BODY)

    assert retried.status_code == 201, retried.text
    assert retried.json()["version"] == 4
