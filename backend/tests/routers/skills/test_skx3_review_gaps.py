# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-3 round 2 — the gaps the independent review of a52a29f92 found.

RED phase.

1. Every path that reads `latest_published_version` to decide takes a row
   lock on the skill before it writes (see "the row lock" below for how that
   is observed on SQLite).
2. A proposal's stale-base check runs before its pending-proposal
   idempotency, and a pending proposal whose own base is behind is no match.
4. Restore on an archived skill is refused as a proposal on one is.
5. Only the `(skill_id, version)` unique violation is a number collision.
6. A version path parameter outside 1..2147483647 is a 422.
7. A null or dangling `latest_published_version` beside published rows never
   makes restore or publish a 500.

Ruling 3 (a draft numbered below the latest published version cannot be
published) is pinned beside the stale-base rule in test_skx3_stale_base.py.
"""

import re
import uuid
from contextlib import contextmanager

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import event, select, update
from sqlalchemy.dialects import postgresql, sqlite
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.main import create_app
from app.models.approvals.approval import ApprovalRequest, ApprovalStatus
from app.models.skills.skill import Skill, SkillVersion
from app.models.user import User
from app.models.workspace import Workspace
from app.repositories.skills.skill import SkillVersionRepository

from tests.routers.skills.conftest import mint_agent_key
from tests.routers.skills.skx3_support import (
    APPROVALS_URL,
    BAD_BODY,
    GOOD_BODY,
    PROPOSALS_URL,
    RESTORED_MESSAGE_KEY,
    SKILLS_URL,
    SLUG,
    STALE_BASE_ERROR_CODE,
    THIRD_BODY,
    add_version,
    bundle,
    publish,
    restore,
    seed_published_versions,
    skill_activities,
    skill_detail,
    version_url,
    written_rows,
)

VERSION_NUMBER_TAKEN = "skill_version_number_taken"
POSTGRES_INTEGER_MAX = 2147483647


@pytest_asyncio.fixture
async def http_client(db_session: AsyncSession) -> AsyncClient:
    """Does not re-raise app exceptions: an unhandled error is the 500 a real
    caller would get, not a test error."""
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


@pytest_asyncio.fixture
async def runner_headers(db_session: AsyncSession, test_user: User) -> dict[str, str]:
    return {"Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"}


async def _propose(
    client: AsyncClient, headers: dict, body: str, **fields
) -> Response:
    return await client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": bundle(body), **fields},
        headers=headers,
    )


async def _approve(client: AsyncClient, headers: dict, approval_id: str) -> Response:
    return await client.post(
        f"{APPROVALS_URL}/{approval_id}/decide",
        json={"decision": "approved", "reason": "one click"},
        headers=headers,
    )


def _error_code(response: Response) -> str | None:
    try:
        return response.json().get("error_code")
    except ValueError:
        return None


# --- ruling 1: the row lock ---------------------------------------------------------
#
# The race itself (two transactions reading the same latest, the later commit
# moving the pointer down) cannot happen on one SQLite connection, so the
# mechanism is pinned instead: a `SELECT ... FOR UPDATE` on `skills` before the
# first write to a skill table.
#
# SQLite's dialect drops FOR UPDATE when it compiles, so the emitted SQL shows
# nothing. The clause is still on the ORM statement: the session's
# `do_orm_execute` event hands over the statement before compilation, and
# `_for_update_arg` is set on it whether it came from `select().with_for_update()`,
# `session.get(..., with_for_update=True)` or `session.refresh(...,
# with_for_update=True)`. Writes are read off the engine's cursor events, and
# both land on one timeline. A lock taken with raw `text()` SQL would not be
# seen; take it through the ORM.

_SKILL_TABLE_WRITE = re.compile(
    r'^\s*(INSERT\s+INTO|UPDATE)\s+"?(skills|skill_versions|skill_audit_events)\b',
    re.IGNORECASE,
)
LOCK = "lock skills"
WRITE = "write"


def _locks_the_skills_row(statement) -> bool:
    if getattr(statement, "_for_update_arg", None) is None:
        return False
    return Skill.__table__ in statement.get_final_froms()


@contextmanager
def skill_locks_and_writes(db_session: AsyncSession):
    timeline: list[str] = []

    def on_orm_execute(orm_execute_state):
        if _locks_the_skills_row(orm_execute_state.statement):
            timeline.append(LOCK)

    def on_cursor_execute(conn, cursor, statement, parameters, context, executemany):
        if _SKILL_TABLE_WRITE.match(statement):
            timeline.append(WRITE)

    session = db_session.sync_session
    engine = db_session.bind.sync_engine
    event.listen(session, "do_orm_execute", on_orm_execute)
    event.listen(engine, "before_cursor_execute", on_cursor_execute)
    try:
        yield timeline
    finally:
        event.remove(session, "do_orm_execute", on_orm_execute)
        event.remove(engine, "before_cursor_execute", on_cursor_execute)


def _assert_locked_before_first_write(timeline: list[str]) -> None:
    assert WRITE in timeline, "the request wrote nothing to a skill table"
    assert LOCK in timeline, (
        "no SELECT ... FOR UPDATE on skills was issued through the ORM; "
        f"timeline: {timeline}"
    )
    assert timeline.index(LOCK) < timeline.index(WRITE), (
        f"the skill row was locked only after a write; timeline: {timeline}"
    )


async def test_lock_observer_sees_the_for_update_that_sqlite_drops_from_its_sql(
    db_session: AsyncSession, test_workspace: Workspace
):
    locking_read = select(Skill).where(Skill.slug == SLUG).with_for_update()
    assert "FOR UPDATE" in str(locking_read.compile(dialect=postgresql.dialect()))
    assert "FOR UPDATE" not in str(locking_read.compile(dialect=sqlite.dialect()))

    with skill_locks_and_writes(db_session) as timeline:
        await db_session.execute(select(Skill).where(Skill.slug == SLUG))
        assert timeline == []
        await db_session.execute(
            select(SkillVersion).where(SkillVersion.version == 1).with_for_update()
        )
        assert timeline == []
        await db_session.execute(locking_read)
        assert timeline == [LOCK]
        db_session.add(
            Skill(
                workspace_id=test_workspace.id,
                slug=SLUG,
                name="n",
                description="d",
            )
        )
        await db_session.flush()

    assert timeline == [LOCK, WRITE]


async def test_create_version_with_base_locks_the_skill_row_before_writing(
    http_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY])

    with skill_locks_and_writes(db_session) as timeline:
        response = await add_version(
            http_client, owner_headers, BAD_BODY, base_version=1
        )

    assert response.status_code == 201, response.text
    _assert_locked_before_first_write(timeline)


async def test_propose_skill_locks_the_skill_row_before_writing(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    runner_headers: dict,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY])

    with skill_locks_and_writes(db_session) as timeline:
        response = await _propose(
            http_client, runner_headers, BAD_BODY, base_version=1
        )

    assert response.status_code == 201, response.text
    _assert_locked_before_first_write(timeline)


async def test_publish_version_locks_the_skill_row_before_writing(
    http_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(http_client, owner_headers, BAD_BODY, base_version=1)
    assert drafted.status_code == 201, drafted.text

    with skill_locks_and_writes(db_session) as timeline:
        response = await publish(http_client, owner_headers, 2)

    assert response.status_code == 200, response.text
    _assert_locked_before_first_write(timeline)


async def test_restore_version_locks_the_skill_row_before_writing(
    http_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])

    with skill_locks_and_writes(db_session) as timeline:
        response = await restore(http_client, owner_headers, 1)

    assert response.status_code == 201, response.text
    _assert_locked_before_first_write(timeline)


async def test_approve_proposal_locks_the_skill_row_before_publishing(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    runner_headers: dict,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY])
    proposed = await _propose(http_client, runner_headers, BAD_BODY, base_version=1)
    assert proposed.status_code == 201, proposed.text

    with skill_locks_and_writes(db_session) as timeline:
        response = await _approve(
            http_client, owner_headers, proposed.json()["approval_id"]
        )

    assert response.status_code == 200, response.text
    _assert_locked_before_first_write(timeline)


# --- ruling 2: a stale base beats proposal idempotency --------------------------------


async def _pending_proposal_whose_base_fell_behind(
    client: AsyncClient, owner_headers: dict, runner_headers: dict
) -> dict:
    """v1 published; BAD_BODY proposed on base 1 as v2; v3 published since."""
    await seed_published_versions(client, owner_headers, [GOOD_BODY])
    proposed = await _propose(client, runner_headers, BAD_BODY, base_version=1)
    assert proposed.status_code == 201, proposed.text
    newer = await add_version(client, owner_headers, THIRD_BODY, base_version=1)
    assert newer.status_code == 201, newer.text
    assert (await publish(client, owner_headers, 3)).status_code == 200
    return proposed.json()


async def test_propose_skill_same_bytes_again_on_stale_base_409_not_the_old_proposal(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    runner_headers: dict,
):
    await _pending_proposal_whose_base_fell_behind(
        http_client, owner_headers, runner_headers
    )
    before = await written_rows(db_session)

    response = await _propose(http_client, runner_headers, BAD_BODY, base_version=1)

    assert response.status_code == 409, response.text
    assert response.json()["error_code"] == STALE_BASE_ERROR_CODE
    assert response.json()["context"]["current_version"] == 3
    assert await written_rows(db_session) == before


async def test_propose_skill_same_bytes_rebased_on_current_version_is_a_new_proposal(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    runner_headers: dict,
):
    stale = await _pending_proposal_whose_base_fell_behind(
        http_client, owner_headers, runner_headers
    )
    before = await written_rows(db_session)

    response = await _propose(http_client, runner_headers, BAD_BODY, base_version=3)

    assert response.status_code == 201, response.text
    rebased = response.json()
    assert rebased["version"] == 4
    assert rebased["status"] == "proposed"
    assert rebased["approval_id"] != stale["approval_id"]
    after = await written_rows(db_session)
    assert after.versions == before.versions + 1
    assert after.approvals == before.approvals + 1
    stored_base = (
        await db_session.execute(
            select(SkillVersion.base_version).where(SkillVersion.version == 4)
        )
    ).scalar_one()
    assert stored_base == 3


async def test_propose_skill_rebased_retry_matches_the_rebased_proposal(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    runner_headers: dict,
):
    await _pending_proposal_whose_base_fell_behind(
        http_client, owner_headers, runner_headers
    )
    rebased = await _propose(http_client, runner_headers, BAD_BODY, base_version=3)
    assert rebased.status_code == 201, rebased.text
    before = await written_rows(db_session)

    retry = await _propose(http_client, runner_headers, BAD_BODY, base_version=3)

    assert retry.status_code == 200, retry.text
    assert retry.json()["approval_id"] == rebased.json()["approval_id"]
    assert retry.json()["version"] == rebased.json()["version"]
    assert await written_rows(db_session) == before


async def test_stale_proposal_stays_pending_beside_its_rebase_and_still_409s_on_approval(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    runner_headers: dict,
):
    stale = await _pending_proposal_whose_base_fell_behind(
        http_client, owner_headers, runner_headers
    )
    rebased = await _propose(http_client, runner_headers, BAD_BODY, base_version=3)
    assert rebased.status_code == 201, rebased.text

    response = await _approve(http_client, owner_headers, stale["approval_id"])

    assert response.status_code == 409, response.text
    assert response.json()["error_code"] == STALE_BASE_ERROR_CODE
    assert response.json()["context"]["current_version"] == 3
    statuses = dict(
        (
            await db_session.execute(
                select(ApprovalRequest.id, ApprovalRequest.status).where(
                    ApprovalRequest.id.in_(
                        [
                            uuid.UUID(stale["approval_id"]),
                            uuid.UUID(rebased.json()["approval_id"]),
                        ]
                    )
                )
            )
        ).all()
    )
    assert set(statuses.values()) == {ApprovalStatus.pending}
    approved = await _approve(
        http_client, owner_headers, rebased.json()["approval_id"]
    )
    assert approved.status_code == 200, approved.text
    assert (await skill_detail(http_client, owner_headers))[
        "latest_published_version"
    ] == 4


async def test_propose_skill_same_bytes_on_a_still_current_base_stays_idempotent(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    runner_headers: dict,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY])
    first = await _propose(http_client, runner_headers, BAD_BODY, base_version=1)
    assert first.status_code == 201, first.text
    before = await written_rows(db_session)

    retry = await _propose(http_client, runner_headers, BAD_BODY, base_version=1)

    assert retry.status_code == 200, retry.text
    assert retry.json()["approval_id"] == first.json()["approval_id"]
    assert await written_rows(db_session) == before


# --- ruling 4: restore on an archived skill -------------------------------------------


async def _archive(client: AsyncClient, headers: dict) -> None:
    archived = await client.post(f"{SKILLS_URL}/{SLUG}/archive", headers=headers)
    assert archived.status_code == 200, archived.text


async def test_restore_version_on_archived_skill_refused_like_a_proposal(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    runner_headers: dict,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])
    await _archive(http_client, owner_headers)
    proposal = await _propose(http_client, runner_headers, THIRD_BODY)
    assert proposal.status_code == 422, proposal.text
    before = await written_rows(db_session)

    response = await restore(http_client, owner_headers, 1, reason="undo")

    assert response.status_code == proposal.status_code, response.text
    assert response.json()["error_code"] == proposal.json()["error_code"]
    assert "archived" in str(response.json()["detail"]).lower()
    assert SLUG in str(response.json()["detail"])
    assert await written_rows(db_session) == before
    assert (await skill_detail(http_client, owner_headers))[
        "latest_published_version"
    ] == 2


async def test_restore_version_works_again_once_the_skill_is_unarchived(
    http_client: AsyncClient, owner_headers: dict
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])
    await _archive(http_client, owner_headers)
    refused = await restore(http_client, owner_headers, 1)
    assert refused.status_code == 422, refused.text
    unarchived = await http_client.post(
        f"{SKILLS_URL}/{SLUG}/unarchive", headers=owner_headers
    )
    assert unarchived.status_code == 200, unarchived.text

    response = await restore(http_client, owner_headers, 1)

    assert response.status_code == 201, response.text
    assert response.json()["version"] == 3


# --- ruling 5: only the number collision is a number collision -------------------------


def _create_failing_with(message: str):
    async def create(repository, **fields):
        raise IntegrityError("INSERT INTO skill_versions ...", {}, Exception(message))

    return create


async def test_create_version_real_check_constraint_violation_is_not_a_number_collision(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    monkeypatch,
):
    """A real IntegrityError from the same INSERT, on `ck_skill_versions_status`."""
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY])
    await db_session.commit()
    create_version_row = SkillVersionRepository.create

    async def create_with_a_status_the_check_refuses(repository, **fields):
        return await create_version_row(
            repository, **{**fields, "status": "not-a-status"}
        )

    monkeypatch.setattr(
        SkillVersionRepository, "create", create_with_a_status_the_check_refuses
    )

    response = await add_version(http_client, owner_headers, BAD_BODY)
    await db_session.rollback()

    assert _error_code(response) != VERSION_NUMBER_TAKEN, response.text
    assert response.status_code != 409, response.text
    detail = await skill_detail(http_client, owner_headers)
    assert [v["version"] for v in detail["versions"]] == [1]


@pytest.mark.parametrize(
    "other_constraint_message",
    [
        'new row for relation "skill_versions" violates check constraint '
        '"ck_skill_versions_status"',
        'insert or update on table "skill_versions" violates foreign key '
        'constraint "skill_versions_skill_id_fkey"',
        'null value in column "content_hash" of relation "skill_versions" '
        "violates not-null constraint",
        "CHECK constraint failed: ck_skill_versions_status",
        "FOREIGN KEY constraint failed",
    ],
)
async def test_create_version_other_integrity_error_is_not_a_number_collision(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    monkeypatch,
    other_constraint_message: str,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY])
    await db_session.commit()
    monkeypatch.setattr(
        SkillVersionRepository, "create", _create_failing_with(other_constraint_message)
    )

    response = await add_version(http_client, owner_headers, BAD_BODY)
    await db_session.rollback()

    assert _error_code(response) != VERSION_NUMBER_TAKEN, response.text
    assert response.status_code != 409, response.text


@pytest.mark.parametrize(
    "unique_violation_message",
    [
        # asyncpg / psycopg wording: names the constraint.
        'duplicate key value violates unique constraint '
        '"uq_skill_versions_skill_version"\n'
        "DETAIL:  Key (skill_id, version)=(6f1c, 2) already exists.",
        # SQLite wording: names the columns, never the constraint.
        "UNIQUE constraint failed: skill_versions.skill_id, skill_versions.version",
    ],
)
async def test_create_version_unique_violation_in_either_database_wording_is_the_409(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    monkeypatch,
    unique_violation_message: str,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY])
    await db_session.commit()
    monkeypatch.setattr(
        SkillVersionRepository, "create", _create_failing_with(unique_violation_message)
    )

    response = await add_version(http_client, owner_headers, BAD_BODY)
    await db_session.rollback()

    assert response.status_code == 409, response.text
    assert response.json()["error_code"] == VERSION_NUMBER_TAKEN
    assert response.json()["context"]["version"] == 2


# --- ruling 6: version path parameter bounds --------------------------------------------


OUT_OF_RANGE_VERSIONS = [0, -1, POSTGRES_INTEGER_MAX + 1, 10**20]


@pytest.mark.parametrize("version", OUT_OF_RANGE_VERSIONS)
@pytest.mark.parametrize("action", ["restore", "publish"])
async def test_version_path_parameter_out_of_range_422(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    action: str,
    version: int,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])
    before = await written_rows(db_session)

    response = await http_client.post(
        f"{version_url(version)}/{action}", headers=owner_headers
    )

    assert response.status_code == 422, response.text
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("action", ["restore", "publish"])
async def test_version_path_parameter_at_the_integer_maximum_is_a_plain_404(
    http_client: AsyncClient, owner_headers: dict, action: str
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])

    response = await http_client.post(
        f"{version_url(POSTGRES_INTEGER_MAX)}/{action}", headers=owner_headers
    )

    assert response.status_code == 404, response.text


# --- ruling 7: a null or dangling latest pointer beside published rows ------------------


async def _point_latest_at(db: AsyncSession, latest: int | None) -> None:
    """Hand-seeded: no endpoint leaves the pointer null or dangling while
    published rows exist, but an old row or a manual repair can."""
    await db.execute(
        update(Skill).where(Skill.slug == SLUG).values(latest_published_version=latest)
    )
    await db.flush()


@pytest.mark.parametrize("broken_latest", [None, 9])
async def test_restore_version_with_null_or_dangling_latest_creates_the_new_version(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    broken_latest: int | None,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])
    await _point_latest_at(db_session, broken_latest)

    response = await restore(http_client, owner_headers, 1, reason="repair")

    assert response.status_code == 201, response.text
    restored = response.json()
    assert restored["version"] == 3
    assert restored["status"] == "published"
    assert restored["base_version"] is None
    assert restored["provenance"]["restored_from_version"] == 1
    activity = (await skill_activities(db_session))[-1]
    assert activity.message_key == RESTORED_MESSAGE_KEY
    assert activity.message_params["skill_version"] == 3
    assert activity.message_params["diff_from_version"] == 0
    assert activity.message_params["diff_to_version"] == 3
    # The pointer ends on a version that exists, whatever it said before.
    assert (await skill_detail(http_client, owner_headers))[
        "latest_published_version"
    ] == 3


async def test_restore_the_newest_published_version_with_null_latest_is_not_a_noop(
    http_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    """With no current latest there are no bytes "boards already run" to
    compare against, so even the newest published row is restored."""
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])
    await _point_latest_at(db_session, None)

    response = await restore(http_client, owner_headers, 2)

    assert response.status_code == 201, response.text
    assert response.json()["version"] == 3
    assert (await skill_detail(http_client, owner_headers))[
        "latest_published_version"
    ] == 3


async def test_publish_draft_with_null_latest_beside_published_rows_publishes(
    http_client: AsyncClient, db_session: AsyncSession, owner_headers: dict
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])
    drafted = await add_version(http_client, owner_headers, THIRD_BODY)
    assert drafted.status_code == 201, drafted.text
    await _point_latest_at(db_session, None)

    response = await publish(http_client, owner_headers, 3)

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "published"
    assert (await skill_detail(http_client, owner_headers))[
        "latest_published_version"
    ] == 3


@pytest.mark.parametrize("action", ["publish_draft", "republish_published"])
async def test_publish_with_dangling_latest_never_500(
    http_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    action: str,
):
    await seed_published_versions(http_client, owner_headers, [GOOD_BODY, BAD_BODY])
    drafted = await add_version(http_client, owner_headers, THIRD_BODY)
    assert drafted.status_code == 201, drafted.text
    await _point_latest_at(db_session, 9)

    response = await publish(
        http_client, owner_headers, 3 if action == "publish_draft" else 2
    )

    assert response.status_code < 500, response.text
