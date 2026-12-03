# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF: a discard meeting another writer of the same skill, on real Postgres.

RED phase. Every writer of a skill waits on its row lock. While the discard
could delete that row, whoever waited behind it woke up holding nothing and
answered 500. The row is never deleted now, so each waiter decides from what
it finds once it holds the lock, and no order of arrival answers 500, hands a
discarded number out again, publishes a version that is gone, or leaves an
archived skill with nothing in it.

Review 2 adds the writers that did not take the lock: a board bind or unbind
waits on the skill row like every other writer and decides from what it finds
once it holds it, so a bind behind the discard that empties the skill (or
behind an archive) writes nothing and no binding outlives its skill. And an
export a discard empties the skill under answers the version it read or 404,
never 500.

Needs `SKILLS_RACE_TEST_DATABASE_URL`, an asyncpg URL of a disposable
Postgres database; skipped without it. Each test builds the current models in
a schema of its own and drops it, so the database's own tables and migration
state are never touched.

How an order of arrival is made certain: the test locks the skill row from a
connection of its own, starts the requests one at a time, waits until each is
queued behind the lock (`pg_stat_activity`), and only then lets go. Postgres
serves the queue in the order it formed.
"""

import asyncio
import io
import os
import uuid
import zipfile
from collections.abc import Awaitable, Callable
from contextlib import asynccontextmanager
from dataclasses import dataclass

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import (
    AsyncEngine,
    AsyncSession,
    async_sessionmaker,
    create_async_engine,
)
from sqlalchemy.pool import NullPool

from app import database
from app.main import create_app
from app.models.activity import Activity
from app.models.base import Base
from app.models.kanban.board import Board
from app.models.skills.skill import BoardSkill, Skill, SkillAuditEvent, SkillVersion
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole

from tests.routers.skills.skf_review2_support import after_first_read_of
from tests.routers.skills.skf_support import (
    ARCHIVED_DRAFT_KEPT_ERROR_CODE,
    DISCARDED_EVENT,
    DRAFT,
    NOT_A_DRAFT_ERROR_CODE,
    discard,
    publish,
    version_url,
)
from tests.routers.skills.skx4_support import (
    BOARDS_URL,
    FIRST_BODY,
    PUBLISHED,
    SECOND_BODY,
    SKILLS_URL,
    SLUG,
    THIRD_BODY,
    Credential,
    add_draft,
    base_bundle,
    manifest_file,
    save,
    seed_published,
    session_of,
    skill_detail,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    SecurityFakeGitHub,
    fresh_import_budget,
    github,
)
from tests.routers.skills.skx6_support import (
    STANDARD_ORIGIN,
    STANDARD_OWNER,
    STANDARD_REPO,
    STANDARD_SLUG,
    error_code,
    import_standard,
    post_import,
    standard_repo_files,
)

pytestmark = pytest.mark.slow

DATABASE_URL_SETTING = "SKILLS_RACE_TEST_DATABASE_URL"
NEW_GUIDE = b"# Guide\n\nMap each field by its label, then validate.\n"
QUEUE_DEADLINE_SECONDS = 10
QUEUE_POLL_SECONDS = 0.02

DISCARD_FIRST = "discard-first"
DISCARD_SECOND = "discard-second"
ORDERS = [DISCARD_FIRST, DISCARD_SECOND]

Request = Callable[[], Awaitable[Response]]


def _database_url() -> str:
    url = os.environ.get(DATABASE_URL_SETTING)
    if not url:
        pytest.skip(f"{DATABASE_URL_SETTING} names no disposable Postgres database")
    return url


@dataclass(frozen=True)
class RaceDatabase:
    engine: AsyncEngine
    # Also the `application_name` of every connection of this test, which is
    # how its backends are told apart in `pg_stat_activity`.
    schema: str


@pytest_asyncio.fixture
async def race_database(monkeypatch):
    url = _database_url()
    schema = f"skf_race_{uuid.uuid4().hex[:16]}"
    janitor = create_async_engine(url, poolclass=NullPool)
    async with janitor.begin() as connection:
        await connection.execute(text(f'CREATE SCHEMA "{schema}"'))
    engine = create_async_engine(
        url,
        pool_size=8,
        max_overflow=8,
        connect_args={
            "server_settings": {"search_path": schema, "application_name": schema}
        },
    )
    try:
        async with engine.begin() as connection:
            await connection.run_sync(Base.metadata.create_all)
        # The real `get_db` opens its sessions from here: one per request,
        # committed at its end, as in production.
        monkeypatch.setattr(
            database,
            "async_session",
            async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False),
        )
        yield RaceDatabase(engine, schema)
    finally:
        await engine.dispose()
        async with janitor.begin() as connection:
            await connection.execute(text(f'DROP SCHEMA "{schema}" CASCADE'))
        await janitor.dispose()


@pytest_asyncio.fixture
async def owner(race_database: RaceDatabase) -> Credential:
    async with database.async_session() as db:
        owner_user = User(email="owner-skf-race@valaris.dev", name="owner")
        db.add(owner_user)
        await db.flush()
        workspace = Workspace(name="Default", slug="default", created_by=owner_user.id)
        db.add(workspace)
        await db.flush()
        db.add(
            WorkspaceMember(
                workspace_id=workspace.id,
                user_id=owner_user.id,
                role=WorkspaceRole.owner,
            )
        )
        await db.commit()
    return session_of(owner_user)


@pytest_asyncio.fixture
async def race_client(
    race_database: RaceDatabase, github: SecurityFakeGitHub
) -> AsyncClient:
    """No `get_db` override. A crash answers 500 instead of raising, so the
    requests of a race are gathered and then looked at one by one."""
    app = create_app()
    github.install(app)
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        client.github = github
        yield client


# --- making an order of arrival certain ----------------------------------------


async def _queued_on_a_lock(race: RaceDatabase) -> int:
    async with race.engine.connect() as connection:
        return await connection.scalar(
            text(
                "SELECT count(*) FROM pg_stat_activity "
                "WHERE application_name = :schema AND wait_event_type = 'Lock'"
            ),
            {"schema": race.schema},
        )


@asynccontextmanager
async def _skill_row_locked(race: RaceDatabase, slug: str):
    async with race.engine.connect() as connection:
        async with connection.begin():
            locked = await connection.scalar(
                text("SELECT id FROM skills WHERE slug = :slug FOR UPDATE"),
                {"slug": slug},
            )
            assert locked is not None, f"no skill row at {slug} to lock"
            yield


async def _until_queued_or_answered(
    race: RaceDatabase, request: asyncio.Task, queued_before: int
) -> None:
    deadline = asyncio.get_running_loop().time() + QUEUE_DEADLINE_SECONDS
    while asyncio.get_running_loop().time() < deadline:
        if request.done() or await _queued_on_a_lock(race) > queued_before:
            return
        await asyncio.sleep(QUEUE_POLL_SECONDS)
    request.cancel()
    pytest.fail(
        "a request neither answered nor queued behind the skill row lock "
        f"within {QUEUE_DEADLINE_SECONDS}s"
    )


async def in_arrival_order(
    race: RaceDatabase, slug: str, requests: list[Request]
) -> list[Response]:
    """Every request queued behind the skill row lock in the order given,
    then let through. Returns their answers in that order."""
    started: list[asyncio.Task] = []
    async with _skill_row_locked(race, slug):
        for request in requests:
            queued_before = await _queued_on_a_lock(race)
            task = asyncio.create_task(request())
            started.append(task)
            await _until_queued_or_answered(race, task, queued_before)
    return list(await asyncio.gather(*started))


def _ordered(order: str, discarding: Request, other: Request) -> list[Request]:
    return [discarding, other] if order == DISCARD_FIRST else [other, discarding]


async def _race(
    race: RaceDatabase, slug: str, order: str, discarding: Request, other: Request
) -> tuple[Response, Response]:
    """Returns (the discard's answer, the other request's answer)."""
    answers = await in_arrival_order(race, slug, _ordered(order, discarding, other))
    assert [answer.status_code for answer in answers].count(500) == 0, [
        (answer.status_code, answer.text[:300]) for answer in answers
    ]
    return (answers[0], answers[1]) if order == DISCARD_FIRST else (answers[1], answers[0])


# --- reading back ---------------------------------------------------------------


async def _only_draft(client: AsyncClient, owner: Credential) -> None:
    created = await client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert created.status_code == 201, created.text[:1000]


async def _skill_status(client: AsyncClient, owner: Credential, slug: str = SLUG) -> int:
    return (await client.get(f"{SKILLS_URL}/{slug}", headers=owner.headers)).status_code


async def _versions(
    client: AsyncClient, owner: Credential, slug: str = SLUG
) -> list[tuple[int, str]]:
    detail = await skill_detail(client, owner, slug)
    return [(version["version"], version["status"]) for version in detail["versions"]]


@dataclass(frozen=True)
class StoredSkill:
    row: Skill
    version_statuses: dict[int, str]
    discarded_event_versions: list[int]
    discard_activities: int


async def _stored(slug: str = SLUG) -> StoredSkill:
    async with database.async_session() as db:
        row = (await db.execute(select(Skill).where(Skill.slug == slug))).scalar_one_or_none()
        assert row is not None, f"the skill row of {slug} is gone"
        versions = await db.execute(
            select(SkillVersion.version, SkillVersion.status).where(
                SkillVersion.skill_id == row.id
            )
        )
        discards = await db.scalars(
            select(SkillAuditEvent.version).where(
                SkillAuditEvent.skill_id == row.id,
                SkillAuditEvent.event_type == DISCARDED_EVENT,
            )
        )
        discard_activities = await db.scalar(
            select(func.count())
            .select_from(Activity)
            .where(Activity.entity_id == row.id, Activity.summary.like("% discarded"))
        )
        return StoredSkill(
            row=row,
            version_statuses=dict(versions.all()),
            discarded_event_versions=sorted(discards.all()),
            discard_activities=discard_activities,
        )


# --- two discards ------------------------------------------------------------------


async def test_discard_draft_twice_at_once_on_the_only_draft_is_204_for_both(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await _only_draft(race_client, owner)

    answers = await in_arrival_order(
        race_database,
        SLUG,
        [lambda: discard(race_client, owner, SLUG, 1) for _ in range(2)],
    )

    assert [answer.status_code for answer in answers] == [204, 204], [
        answer.text[:300] for answer in answers
    ]
    assert await _skill_status(race_client, owner) == 404
    stored = await _stored()
    assert stored.version_statuses == {}
    assert stored.discarded_event_versions == [1]
    assert stored.discard_activities == 1


async def test_discard_draft_twice_at_once_on_a_published_skill_is_204_for_both(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await seed_published(race_client, owner, [base_bundle()])
    draft = await add_draft(race_client, owner, [manifest_file(SECOND_BODY)])

    answers = await in_arrival_order(
        race_database,
        SLUG,
        [lambda: discard(race_client, owner, SLUG, draft) for _ in range(2)],
    )

    assert [answer.status_code for answer in answers] == [204, 204], [
        answer.text[:300] for answer in answers
    ]
    stored = await _stored()
    assert stored.version_statuses == {1: PUBLISHED}
    assert stored.discarded_event_versions == [draft]
    assert stored.discard_activities == 1


# --- a discard and a new version ------------------------------------------------------


@pytest.mark.parametrize("order", ORDERS)
async def test_discard_draft_racing_create_version_never_reissues_the_discarded_number(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential, order: str
):
    await seed_published(race_client, owner, [base_bundle()])
    draft = await add_draft(race_client, owner, [manifest_file(SECOND_BODY)])

    discarded, created = await _race(
        race_database,
        SLUG,
        order,
        lambda: discard(race_client, owner, SLUG, draft),
        lambda: race_client.post(
            f"{SKILLS_URL}/{SLUG}/versions",
            json={"files": [manifest_file(THIRD_BODY)]},
            headers=owner.headers,
        ),
    )

    assert discarded.status_code == 204, discarded.text[:1000]
    assert created.status_code == 201, created.text[:1000]
    assert created.json()["version"] == draft + 1
    assert await _versions(race_client, owner) == [(1, PUBLISHED), (draft + 1, DRAFT)]


async def test_discard_draft_of_the_only_draft_before_create_version_answers_it_404(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await _only_draft(race_client, owner)

    discarded, created = await _race(
        race_database,
        SLUG,
        DISCARD_FIRST,
        lambda: discard(race_client, owner, SLUG, 1),
        lambda: race_client.post(
            f"{SKILLS_URL}/{SLUG}/versions",
            json={"files": [manifest_file(SECOND_BODY)]},
            headers=owner.headers,
        ),
    )

    assert discarded.status_code == 204, discarded.text[:1000]
    assert created.status_code == 404, created.text[:1000]
    assert await _skill_status(race_client, owner) == 404
    assert (await _stored()).version_statuses == {}


async def test_discard_draft_of_the_first_draft_after_create_version_keeps_the_skill(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await _only_draft(race_client, owner)

    discarded, created = await _race(
        race_database,
        SLUG,
        DISCARD_SECOND,
        lambda: discard(race_client, owner, SLUG, 1),
        lambda: race_client.post(
            f"{SKILLS_URL}/{SLUG}/versions",
            json={"files": [manifest_file(SECOND_BODY)]},
            headers=owner.headers,
        ),
    )

    assert created.status_code == 201, created.text[:1000]
    assert created.json()["version"] == 2
    assert discarded.status_code == 204, discarded.text[:1000]
    assert await _versions(race_client, owner) == [(2, DRAFT)]


# --- a discard and a publish ------------------------------------------------------------


async def _publish_request(client: AsyncClient, owner: Credential) -> Response:
    return await client.post(f"{version_url(SLUG, 1)}/publish", headers=owner.headers)


async def test_discard_draft_before_its_publish_answers_the_publish_404(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await _only_draft(race_client, owner)

    discarded, published = await _race(
        race_database,
        SLUG,
        DISCARD_FIRST,
        lambda: discard(race_client, owner, SLUG, 1),
        lambda: _publish_request(race_client, owner),
    )

    assert discarded.status_code == 204, discarded.text[:1000]
    assert published.status_code == 404, published.text[:1000]
    assert await _skill_status(race_client, owner) == 404
    stored = await _stored()
    assert stored.version_statuses == {}
    assert stored.row.latest_published_version is None


async def test_discard_draft_after_its_publish_is_409_and_the_version_keeps_its_content(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await _only_draft(race_client, owner)

    discarded, published = await _race(
        race_database,
        SLUG,
        DISCARD_SECOND,
        lambda: discard(race_client, owner, SLUG, 1),
        lambda: _publish_request(race_client, owner),
    )

    assert published.status_code == 200, published.text[:1000]
    assert discarded.status_code == 409, discarded.text[:1000]
    assert error_code(discarded) == NOT_A_DRAFT_ERROR_CODE
    version = await race_client.get(version_url(SLUG, 1), headers=owner.headers)
    assert version.status_code == 200, version.text[:1000]
    assert (version.json()["status"], len(version.json()["files"])) == (PUBLISHED, 1)
    stored = await _stored()
    assert stored.row.latest_published_version == 1
    assert (stored.discarded_event_versions, stored.discard_activities) == ([], 0)


# --- a discard and an import landing ------------------------------------------------------


@pytest.mark.parametrize("order", ORDERS)
async def test_discard_draft_racing_a_reimport_lands_the_import_under_a_new_number(
    race_database: RaceDatabase,
    race_client: AsyncClient,
    github: SecurityFakeGitHub,
    owner: Credential,
    order: str,
):
    repo = github.add_repo(STANDARD_OWNER, STANDARD_REPO, standard_repo_files())
    await import_standard(race_client, owner)
    repo.commit(standard_repo_files(guide=NEW_GUIDE))

    discarded, imported = await _race(
        race_database,
        STANDARD_SLUG,
        order,
        lambda: discard(race_client, owner, STANDARD_SLUG, 1),
        lambda: post_import(
            race_client,
            owner,
            source=repo.full_name,
            path="skills/pdf-forms",
        ),
    )

    assert discarded.status_code == 204, discarded.text[:1000]
    assert imported.status_code == 201, imported.text[:1000]
    receipt = imported.json()
    assert receipt["version"] == 2
    assert receipt["status"] == ("created" if order == DISCARD_FIRST else "new_version")
    assert receipt["commit"] == repo.head
    assert await _versions(race_client, owner, STANDARD_SLUG) == [(2, DRAFT)]
    assert (await _stored(STANDARD_SLUG)).row.origin == STANDARD_ORIGIN


async def test_discard_draft_racing_a_reimport_of_a_published_skill_keeps_both_numbers_apart(
    race_database: RaceDatabase,
    race_client: AsyncClient,
    github: SecurityFakeGitHub,
    owner: Credential,
):
    repo = github.add_repo(STANDARD_OWNER, STANDARD_REPO, standard_repo_files())
    await import_standard(race_client, owner)
    await publish(race_client, owner, STANDARD_SLUG, 1)
    draft = await add_draft(
        race_client, owner, [manifest_file(SECOND_BODY)], STANDARD_SLUG
    )
    repo.commit(standard_repo_files(guide=NEW_GUIDE))

    discarded, imported = await _race(
        race_database,
        STANDARD_SLUG,
        DISCARD_FIRST,
        lambda: discard(race_client, owner, STANDARD_SLUG, draft),
        lambda: post_import(
            race_client, owner, source=repo.full_name, path="skills/pdf-forms"
        ),
    )

    assert discarded.status_code == 204, discarded.text[:1000]
    assert imported.status_code == 201, imported.text[:1000]
    assert imported.json()["version"] == draft + 1
    assert await _versions(race_client, owner, STANDARD_SLUG) == [
        (1, PUBLISHED),
        (draft + 1, DRAFT),
    ]


# --- a discard and an archive ----------------------------------------------------------------


async def _archive_request(client: AsyncClient, owner: Credential) -> Response:
    return await client.post(f"{SKILLS_URL}/{SLUG}/archive", headers=owner.headers)


async def test_discard_draft_of_the_only_draft_before_an_archive_answers_the_archive_404(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await _only_draft(race_client, owner)

    discarded, archived = await _race(
        race_database,
        SLUG,
        DISCARD_FIRST,
        lambda: discard(race_client, owner, SLUG, 1),
        lambda: _archive_request(race_client, owner),
    )

    assert discarded.status_code == 204, discarded.text[:1000]
    assert archived.status_code == 404, archived.text[:1000]
    stored = await _stored()
    assert (stored.version_statuses, stored.row.archived_at) == ({}, None)


async def test_discard_draft_of_the_only_draft_after_an_archive_is_409_and_keeps_it(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await _only_draft(race_client, owner)

    discarded, archived = await _race(
        race_database,
        SLUG,
        DISCARD_SECOND,
        lambda: discard(race_client, owner, SLUG, 1),
        lambda: _archive_request(race_client, owner),
    )

    assert archived.status_code == 200, archived.text[:1000]
    assert discarded.status_code == 409, discarded.text[:1000]
    assert error_code(discarded) == ARCHIVED_DRAFT_KEPT_ERROR_CODE
    stored = await _stored()
    assert stored.version_statuses == {1: DRAFT}
    assert stored.row.archived_at is not None


# --- after the race --------------------------------------------------------------------------


async def test_discard_draft_twice_at_once_leaves_a_slug_the_next_create_takes_over(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await _only_draft(race_client, owner)
    emptied = (await _stored()).row.id
    await in_arrival_order(
        race_database,
        SLUG,
        [lambda: discard(race_client, owner, SLUG, 1) for _ in range(2)],
    )

    created = await race_client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(SECOND_BODY)]},
        headers=owner.headers,
    )

    assert created.status_code == 201, created.text[:1000]
    assert created.json()["id"] == str(emptied)
    assert [version["version"] for version in created.json()["versions"]] == [2]


# --- a board binding and a discard or an archive (review 2) -------------------------

ARCHIVE_FIRST = "archive-first"
BIND_FIRST = "bind-first"


async def _in_arrival_order_noting_early_answers(
    race: RaceDatabase, slug: str, requests: list[Request]
) -> tuple[list[Response], list[bool]]:
    """`in_arrival_order`, also saying which requests had answered before the
    skill row lock was let go: one that did never waited for it."""
    started: list[asyncio.Task] = []
    async with _skill_row_locked(race, slug):
        for request in requests:
            queued_before = await _queued_on_a_lock(race)
            task = asyncio.create_task(request())
            started.append(task)
            await _until_queued_or_answered(race, task, queued_before)
        answered_while_locked = [task.done() for task in started]
    return list(await asyncio.gather(*started)), answered_while_locked


async def _board(owner: Credential) -> Board:
    async with database.async_session() as db:
        workspace = await db.scalar(select(Workspace).where(Workspace.slug == "default"))
        board = Board(
            workspace_id=workspace.id,
            name="Race board",
            slug="race-board",
            description="",
            created_by=owner.user.id,
        )
        db.add(board)
        await db.commit()
        return board


def _binding_url(board: Board, slug: str = SLUG) -> str:
    return f"{BOARDS_URL}/{board.id}/skills/{slug}"


async def _bind_request(client: AsyncClient, owner: Credential, board: Board) -> Response:
    return await client.put(_binding_url(board), json={}, headers=owner.headers)


async def _binding_rows() -> int:
    async with database.async_session() as db:
        return await db.scalar(select(func.count()).select_from(BoardSkill))


async def _listed_bindings(
    client: AsyncClient, owner: Credential, board: Board
) -> list[str]:
    response = await client.get(
        f"{BOARDS_URL}/{board.id}/skills/bindings", headers=owner.headers
    )
    assert response.status_code == 200, response.text[:1000]
    return [row["slug"] for row in response.json()["bindings"]]


async def _effective_slugs(
    client: AsyncClient, owner: Credential, board: Board
) -> list[str]:
    response = await client.get(f"{BOARDS_URL}/{board.id}/skills", headers=owner.headers)
    assert response.status_code == 200, response.text[:1000]
    return [item["slug"] for item in response.json()["skills"]]


async def _unbound_activities(slug: str = SLUG) -> int:
    async with database.async_session() as db:
        return await db.scalar(
            select(func.count())
            .select_from(Activity)
            .where(Activity.summary == f"skill {slug} unbound")
        )


@pytest.mark.parametrize("order", ORDERS)
async def test_bind_board_skill_racing_a_discard_that_empties_the_skill_leaves_no_binding(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential, order: str
):
    await _only_draft(race_client, owner)
    board = await _board(owner)

    discarded, bound = await _race(
        race_database,
        SLUG,
        order,
        lambda: discard(race_client, owner, SLUG, 1),
        lambda: _bind_request(race_client, owner, board),
    )

    assert discarded.status_code == 204, discarded.text[:1000]
    # Behind the discard the bind finds the skill gone and writes nothing;
    # ahead of it, the discard takes the binding away with the skill.
    expected_bind_status = 404 if order == DISCARD_FIRST else 200
    assert bound.status_code == expected_bind_status, bound.text[:1000]
    assert await _skill_status(race_client, owner) == 404
    assert await _listed_bindings(race_client, owner, board) == []
    assert await _binding_rows() == 0


async def test_bind_board_skill_behind_a_discard_leaves_the_next_skill_at_the_slug_unbound(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await _only_draft(race_client, owner)
    board = await _board(owner)
    await in_arrival_order(
        race_database,
        SLUG,
        [
            lambda: discard(race_client, owner, SLUG, 1),
            lambda: _bind_request(race_client, owner, board),
        ],
    )

    taken_over = await save(race_client, owner, files=[manifest_file(SECOND_BODY)])

    assert taken_over.status_code == 201, taken_over.text[:1000]
    assert await _effective_slugs(race_client, owner, board) == []
    assert await _listed_bindings(race_client, owner, board) == []


async def test_unbind_board_skill_behind_a_discard_that_empties_the_skill_waits_for_it(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    await _only_draft(race_client, owner)
    board = await _board(owner)
    bound = await _bind_request(race_client, owner, board)
    assert bound.status_code == 200, bound.text[:1000]

    (discarded, unbound), answered_while_locked = (
        await _in_arrival_order_noting_early_answers(
            race_database,
            SLUG,
            [
                lambda: discard(race_client, owner, SLUG, 1),
                lambda: race_client.delete(_binding_url(board), headers=owner.headers),
            ],
        )
    )

    assert answered_while_locked == [False, False], (
        "the unbind answered while the skill row was locked: it never waited "
        "for the lock"
    )
    assert (discarded.status_code, unbound.status_code) == (204, 204), [
        discarded.text[:300],
        unbound.text[:300],
    ]
    assert await _binding_rows() == 0
    # The discard took the binding with the skill; behind it the unbind found
    # nothing left to remove, so it records no unbinding.
    assert await _unbound_activities() == 0


@pytest.mark.parametrize("order", [ARCHIVE_FIRST, BIND_FIRST])
async def test_bind_board_skill_racing_an_archive_binds_only_ahead_of_it(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential, order: str
):
    await seed_published(race_client, owner, [base_bundle()])
    board = await _board(owner)
    archiving = lambda: _archive_request(race_client, owner)  # noqa: E731
    binding = lambda: _bind_request(race_client, owner, board)  # noqa: E731

    answers = await in_arrival_order(
        race_database,
        SLUG,
        [archiving, binding] if order == ARCHIVE_FIRST else [binding, archiving],
    )

    assert [answer.status_code for answer in answers].count(500) == 0, [
        (answer.status_code, answer.text[:300]) for answer in answers
    ]
    archived, bound = answers if order == ARCHIVE_FIRST else answers[::-1]
    assert archived.status_code == 200, archived.text[:1000]
    if order == ARCHIVE_FIRST:
        # A fresh bind of an archived skill, as refused outside a race.
        assert bound.status_code == 422, bound.text[:1000]
        assert await _binding_rows() == 0
        assert await _listed_bindings(race_client, owner, board) == []
    else:
        # Archive closes new attachment points only: this binding was first.
        assert bound.status_code == 200, bound.text[:1000]
        assert await _listed_bindings(race_client, owner, board) == [SLUG]


# --- an export and a discard (review 2) ---------------------------------------------


async def test_export_skill_version_meeting_a_discard_that_empties_the_skill_never_answers_500(
    race_database: RaceDatabase, race_client: AsyncClient, owner: Credential
):
    """The discard commits right after the export read the version. What the
    export read is one consistent answer; nothing it reads after may turn
    into a 500."""
    await _only_draft(race_client, owner)
    discards: list[Response] = []

    async def discard_elsewhere() -> None:
        discards.append(await discard(race_client, owner, SLUG, 1))

    with after_first_read_of(SkillVersion, discard_elsewhere) as fired:
        exported = await race_client.get(
            f"{version_url(SLUG, 1)}/export", headers=owner.headers
        )

    assert fired, "the export never read the version row"
    assert [answer.status_code for answer in discards] == [204]
    assert exported.status_code in (200, 404), exported.text[:1000]
    if exported.status_code == 200:
        names = zipfile.ZipFile(io.BytesIO(exported.content)).namelist()
        assert names == [f"{SLUG}/SKILL.md"]
    assert await _skill_status(race_client, owner) == 404
