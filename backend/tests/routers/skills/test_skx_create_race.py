# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Two callers creating the same new skill slug: no 500 for the one that loses.

RED phase. Found on real Postgres: `POST /skills` and `POST /skills/{slug}/save`
(no base) check that the slug is free and then insert. A request whose check
ran before the winner committed hits `uq_skills_workspace_slug` on its INSERT
and the IntegrityError reaches the caller as a 500.

    create route   the loser gets what any second create of an existing slug
                   gets today: 200 and the existing skill, untouched
    save route     409 `skill_already_exists`, as when the second lookup sees
                   the other caller's row

How the losing request is driven, deterministically and on one connection:

  1. the winner creates the skill through the API and the session COMMITS;
  2. `SkillRepository.get_by_slug` and `get_detail_by_slug` answer None, which
     is what the loser saw under READ COMMITTED before the winner's commit;
  3. they go back to the truth the moment an `INSERT INTO skills` reaches the
     database, whichever code path sends it, so the INSERT itself is what
     meets the row.

The client does not re-raise app exceptions: an untranslated IntegrityError
shows up as the 500 a real caller would get, not as a test error.
"""

from dataclasses import dataclass, field

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.main import create_app
from app.models.user import User
from app.repositories.skills.skill import SkillRepository

from tests.routers.skills.skx4_support import (
    FIRST_BODY,
    PUBLISHED,
    SECOND_BODY,
    SKILLS_URL,
    SLUG,
    Credential,
    assert_save_shape,
    error_text,
    manifest_file,
    owner,  # noqa: F401
    people,  # noqa: F401
    read_form,
    save,
    session_of,
    stored_form,
    stored_skill,
    version_detail,
    written_rows,
)

SKILL_ALREADY_EXISTS_ERROR_CODE = "skill_already_exists"
OTHER_SLUG = "rollback-checklist"
SLUG_LOOKUPS = ("get_by_slug", "get_detail_by_slug")

RACE_NOT_REACHED = (
    "the request never sent an INSERT INTO skills while the slug looked free, "
    "so it did not lose the race: it found the skill through a lookup this "
    "test does not patch. Add that lookup to SLUG_LOOKUPS"
)


@dataclass
class LostRace:
    missed_lookups: list[str] = field(default_factory=list)
    skill_inserts: list[str] = field(default_factory=list)

    def explain(self, response: Response) -> str:
        return (
            f"{response.status_code} {response.text[:2000]} "
            f"(lookups that missed: {self.missed_lookups}, "
            f"skill inserts sent: {len(self.skill_inserts)})"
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
def slug_looks_free_until_the_insert(monkeypatch: pytest.MonkeyPatch, db_engine):
    """Call the fixture's value to start the race; returns what it observed."""
    listeners = []

    def start() -> LostRace:
        race = LostRace()

        def note_skill_insert(conn, cursor, statement, parameters, context, executemany):
            if statement.lstrip().upper().startswith("INSERT INTO SKILLS "):
                race.skill_inserts.append(statement)

        event.listen(db_engine.sync_engine, "before_cursor_execute", note_skill_insert)
        listeners.append(note_skill_insert)

        for lookup_name in SLUG_LOOKUPS:
            real_lookup = getattr(SkillRepository, lookup_name)

            async def lookup(
                self, workspace_id, slug, _real=real_lookup, _name=lookup_name
            ):
                if race.skill_inserts:
                    return await _real(self, workspace_id, slug)
                race.missed_lookups.append(_name)
                return None

            monkeypatch.setattr(SkillRepository, lookup_name, lookup)
        return race

    yield start
    for listener in listeners:
        event.remove(db_engine.sync_engine, "before_cursor_execute", listener)


async def _create(
    client: AsyncClient, credential: Credential, body: str, slug: str = SLUG
) -> Response:
    return await client.post(
        SKILLS_URL,
        json={"slug": slug, "files": [manifest_file(body)]},
        headers=credential.headers,
    )


async def _winner_creates(
    client: AsyncClient, db: AsyncSession, credential: Credential
) -> dict:
    """The existing skill, as an honest second create of its slug answers
    today: the answer the losing request has to get as well."""
    created = await _create(client, credential, FIRST_BODY)
    assert created.status_code == 201, created.text[:2000]
    await db.commit()
    repeated = await _create(client, credential, SECOND_BODY)
    assert repeated.status_code == 200, repeated.text[:2000]
    return repeated.json()


async def _winner_saves(
    client: AsyncClient, db: AsyncSession, people: dict[str, User]  # noqa: F811
) -> None:
    saved = await save(client, session_of(people["admin"]), files=[manifest_file(FIRST_BODY)])
    assert_save_shape(saved, status=PUBLISHED, version=1)
    await db.commit()


async def _assert_version_one_is_the_winners(
    client: AsyncClient, credential: Credential, status: str
) -> None:
    untouched = await version_detail(client, credential, 1)
    assert untouched["status"] == status
    assert read_form(untouched["files"]) == stored_form([manifest_file(FIRST_BODY)])


# --- create route ----------------------------------------------------------------------


async def test_create_skill_slug_taken_before_the_insert_answers_as_an_existing_slug(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner,  # noqa: F811
    slug_looks_free_until_the_insert,
):
    existing_skill_answer = await _winner_creates(http_client, db_session, owner)
    race = slug_looks_free_until_the_insert()

    response = await _create(http_client, owner, SECOND_BODY)

    assert response.status_code != 500, race.explain(response)
    assert race.missed_lookups and race.skill_inserts, RACE_NOT_REACHED
    assert response.status_code == 200, race.explain(response)
    assert response.json() == existing_skill_answer
    assert response.json()["warnings"] == []
    assert [(v["version"], v["status"]) for v in response.json()["versions"]] == [
        (1, "draft")
    ]


async def test_create_skill_slug_taken_before_the_insert_writes_nothing(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner,  # noqa: F811
    slug_looks_free_until_the_insert,
):
    await _winner_creates(http_client, db_session, owner)
    before = await written_rows(db_session)
    race = slug_looks_free_until_the_insert()

    response = await _create(http_client, owner, SECOND_BODY)
    assert response.status_code == 200, race.explain(response)
    # A 200 is committed by `get_db`: whatever the loser left behind would stay.
    await db_session.commit()

    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version is None
    await _assert_version_one_is_the_winners(http_client, owner, "draft")


async def test_create_skill_after_losing_the_race_the_session_serves_the_next_request(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner,  # noqa: F811
    slug_looks_free_until_the_insert,
):
    await _winner_creates(http_client, db_session, owner)
    race = slug_looks_free_until_the_insert()
    lost = await _create(http_client, owner, SECOND_BODY)
    assert lost.status_code == 200, race.explain(lost)
    assert race.skill_inserts, RACE_NOT_REACHED

    # No rollback in between: the refused INSERT alone must have been undone.
    following = await _create(http_client, owner, FIRST_BODY, slug=OTHER_SLUG)

    assert following.status_code == 201, following.text[:2000]
    assert following.json()["slug"] == OTHER_SLUG
    await db_session.commit()
    assert (await written_rows(db_session)).skills == 2


# --- save route ------------------------------------------------------------------------


async def test_save_new_skill_slug_taken_before_the_insert_409_skill_already_exists(
    http_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],  # noqa: F811
    owner,  # noqa: F811
    slug_looks_free_until_the_insert,
):
    await _winner_saves(http_client, db_session, people)
    before = await written_rows(db_session)
    race = slug_looks_free_until_the_insert()

    response = await save(http_client, owner, files=[manifest_file(SECOND_BODY)])
    # What `get_db` does for a refused request.
    await db_session.rollback()

    assert response.status_code != 500, race.explain(response)
    assert race.missed_lookups and race.skill_inserts, RACE_NOT_REACHED
    assert response.status_code == 409, race.explain(response)
    assert response.json()["error_code"] == SKILL_ALREADY_EXISTS_ERROR_CODE
    message = error_text(response)
    assert "read" in message, message
    assert "base_version" in message, message
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version == 1
    await _assert_version_one_is_the_winners(http_client, owner, "published")


async def test_save_new_skill_after_losing_the_race_the_session_serves_the_next_request(
    http_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],  # noqa: F811
    owner,  # noqa: F811
    slug_looks_free_until_the_insert,
):
    await _winner_saves(http_client, db_session, people)
    race = slug_looks_free_until_the_insert()
    lost = await save(http_client, owner, files=[manifest_file(SECOND_BODY)])
    assert lost.status_code == 409, race.explain(lost)
    assert race.skill_inserts, RACE_NOT_REACHED

    # No rollback in between: the refused INSERT alone must have been undone.
    following = await save(
        http_client, owner, slug=OTHER_SLUG, files=[manifest_file(FIRST_BODY)]
    )

    assert_save_shape(following, status=PUBLISHED, version=1, slug=OTHER_SLUG)
    assert (await stored_skill(db_session, OTHER_SLUG)).latest_published_version == 1
    assert (await stored_skill(db_session)).latest_published_version == 1
    await _assert_version_one_is_the_winners(http_client, owner, "published")


async def test_save_skill_retried_on_the_winners_version_after_losing_the_race_publishes(
    http_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],  # noqa: F811
    owner,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
    slug_looks_free_until_the_insert,
):
    """What the 409 tells the caller to do has to work."""
    await _winner_saves(http_client, db_session, people)
    race = slug_looks_free_until_the_insert()
    lost = await save(http_client, owner, files=[manifest_file(SECOND_BODY)])
    await db_session.rollback()
    assert lost.status_code == 409, race.explain(lost)
    monkeypatch.undo()

    retried = await save(
        http_client, owner, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert_save_shape(retried, status=PUBLISHED, version=2)


# --- pins: green before the fix --------------------------------------------------------


async def test_create_skill_on_a_free_slug_with_missing_lookups_still_creates(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner,  # noqa: F811
    slug_looks_free_until_the_insert,
):
    """A lookup that misses because the slug really is free is not a race."""
    race = slug_looks_free_until_the_insert()

    created = await _create(http_client, owner, FIRST_BODY)
    following = await _create(http_client, owner, FIRST_BODY, slug=OTHER_SLUG)

    assert created.status_code == 201, race.explain(created)
    assert following.status_code == 201, following.text[:2000]
    assert race.missed_lookups and race.skill_inserts
    assert (await written_rows(db_session)).skills == 2


async def test_save_new_skill_on_a_free_slug_with_missing_lookups_still_publishes(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner,  # noqa: F811
    slug_looks_free_until_the_insert,
):
    race = slug_looks_free_until_the_insert()

    saved = await save(http_client, owner, files=[manifest_file(FIRST_BODY)])
    following = await save(
        http_client, owner, slug=OTHER_SLUG, files=[manifest_file(FIRST_BODY)]
    )

    assert_save_shape(saved, status=PUBLISHED, version=1)
    assert_save_shape(following, status=PUBLISHED, version=1, slug=OTHER_SLUG)
    assert race.missed_lookups and race.skill_inserts


def _skill_insert_violates_another_constraint(monkeypatch: pytest.MonkeyPatch) -> list[dict]:
    """The skill row is sent without its name: a real NOT NULL violation on
    the same INSERT that can lose the slug race."""
    real_create = SkillRepository.create
    attempts: list[dict] = []

    async def create_without_a_name(self, **columns):
        attempts.append(columns)
        return await real_create(self, **{**columns, "name": None})

    monkeypatch.setattr(SkillRepository, "create", create_without_a_name)
    return attempts


async def _create_first_body(client: AsyncClient, credential: Credential) -> Response:
    return await _create(client, credential, FIRST_BODY)


async def _save_first_body(client: AsyncClient, credential: Credential) -> Response:
    return await save(client, credential, files=[manifest_file(FIRST_BODY)])


NEW_SKILL_WRITERS = {"create": _create_first_body, "save": _save_first_body}


@pytest.mark.parametrize("route", list(NEW_SKILL_WRITERS))
async def test_new_skill_insert_violating_another_constraint_is_not_swallowed(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
    route: str,
):
    before = await written_rows(db_session)
    attempts = _skill_insert_violates_another_constraint(monkeypatch)

    response = await NEW_SKILL_WRITERS[route](http_client, owner)
    await db_session.rollback()

    assert attempts, "the skill row is no longer inserted through SkillRepository.create"
    assert response.status_code == 500, response.text[:2000]
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("route", list(NEW_SKILL_WRITERS))
async def test_new_skill_insert_violating_another_constraint_on_a_taken_slug_is_not_swallowed(
    http_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],  # noqa: F811
    owner,  # noqa: F811
    monkeypatch: pytest.MonkeyPatch,
    slug_looks_free_until_the_insert,
    route: str,
):
    """The skill is really there, yet the INSERT failed for another reason:
    answering "already exists" would hide the defect."""
    await _winner_saves(http_client, db_session, people)
    before = await written_rows(db_session)
    race = slug_looks_free_until_the_insert()
    attempts = _skill_insert_violates_another_constraint(monkeypatch)

    response = await NEW_SKILL_WRITERS[route](http_client, owner)
    await db_session.rollback()

    assert attempts and race.skill_inserts, RACE_NOT_REACHED
    assert response.status_code == 500, race.explain(response)
    assert await written_rows(db_session) == before
