# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""PostgreSQL qualification for the remote MCP authorization server: real row
locks and unique constraints under concurrent HTTP requests, each on its own
connection and transaction, which the single-connection SQLite suite cannot
show.

MCP_OAUTH_TEST_DATABASE_URL names a database already migrated to head on a
DISPOSABLE server. Each test seeds and deletes its own synthetic rows.
"""

import asyncio
import os
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from httpx import ASGITransport, AsyncClient
from pathlib import Path
from sqlalchemy import delete, func, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.config import settings
from app.database import get_db
from app.main import create_app
from app.models.kanban.board import Board
from app.models.mcp_oauth import McpGrant, McpOAuthClient, McpOAuthToken
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.services.mcp_oauth import clock
from app.services.mcp_oauth.client_metadata import get_client_metadata_fetcher
from app.services.mcp_oauth.tokens import REFRESH_REUSE_LEEWAY
from tests.mcp_oauth.conftest import (
    MCP_RESOURCE,
    PUBLIC_ORIGIN,
    StubMetadataFetcher,
    approve,
    connect,
    exchange_code,
    introspect,
    query_of,
    signed_in,
    start_authorization,
)

pytestmark = [pytest.mark.slow, pytest.mark.timeout(120)]

CONCURRENCY = 8
BACKEND_DIR = Path(__file__).resolve().parents[2]


def database_url() -> str:
    url = os.environ.get("MCP_OAUTH_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Requires an explicit disposable migrated PostgreSQL database")
    assert make_url(url).host in {"127.0.0.1", "localhost", "::1"}, (
        "Disposable local PostgreSQL only"
    )
    return url


class Seeded:
    def __init__(self, http, factory, client_id, people, workspace, board):
        self.http = http
        self.factory = factory
        self.client_id = client_id
        self.redirect_uri = "http://127.0.0.1:49152/callback"
        self.people = people
        self.workspace = workspace
        self.board = board

    async def approved_code(self, person: User):
        started = await start_authorization(
            self.http, client_id=self.client_id, redirect_uri=self.redirect_uri
        )
        consent = await approve(
            self.http,
            started,
            person,
            workspace=self.workspace,
            boards=[self.board],
            scopes=["boards:read", "offline_access"],
        )
        assert consent.status_code == 200, consent.text
        return started, query_of(consent.json()["redirect_to"])["code"]

    async def connect(self, person: User) -> dict:
        return await connect(
            self.http,
            person,
            workspace=self.workspace,
            boards=[self.board],
            client_id=self.client_id,
            redirect_uri=self.redirect_uri,
        )

    async def refresh(self, refresh_token: str):
        return await self.http.post(
            "/api/mcp/oauth/token",
            data={
                "grant_type": "refresh_token",
                "refresh_token": refresh_token,
                "client_id": self.client_id,
                "resource": MCP_RESOURCE,
            },
        )

    async def grants(self) -> list[McpGrant]:
        async with self.factory() as db:
            result = await db.execute(
                select(McpGrant).where(McpGrant.workspace_id == self.workspace.id)
            )
            return list(result.scalars().all())


@pytest.fixture
async def pg(monkeypatch, remote_mcp_enabled):
    engine = create_async_engine(
        database_url(), hide_parameters=True, pool_size=CONCURRENCY + 4, max_overflow=4
    )
    factory = async_sessionmaker(engine, expire_on_commit=False)
    marker = uuid.uuid4().hex[:12]
    client_id = f"https://agent-{marker}.example/oauth/client.json"
    people = []
    async with factory.begin() as db:
        script_head = ScriptDirectory.from_config(
            Config(str(BACKEND_DIR / "alembic.ini"))
        ).get_current_head()
        assert await db.scalar(text("select version_num from alembic_version")) == script_head
        for label in ("ada", "grace"):
            person = User(email=f"{label}-{marker}@example.test", name=label.title())
            db.add(person)
            people.append(person)
        await db.flush()
        workspace = Workspace(
            name=f"race-{marker}", slug=f"race-{marker}", created_by=people[0].id
        )
        db.add(workspace)
        await db.flush()
        for person in people:
            db.add(
                WorkspaceMember(
                    workspace_id=workspace.id, user_id=person.id, role=WorkspaceRole.owner
                )
            )
        board = Board(
            workspace_id=workspace.id, name="Race", slug="race", created_by=people[0].id
        )
        db.add(board)
        await db.flush()

    app = create_app()

    async def transaction():
        async with factory() as session:
            try:
                yield session
                await session.commit()
            except Exception:
                await session.rollback()
                raise

    fetcher = StubMetadataFetcher(
        documents={
            client_id: {
                "client_id": client_id,
                "client_name": "Race Agent",
                "redirect_uris": ["http://127.0.0.1/callback"],
                "grant_types": ["authorization_code", "refresh_token"],
                "token_endpoint_auth_method": "none",
            }
        }
    )
    app.dependency_overrides[get_db] = transaction
    app.dependency_overrides[get_client_metadata_fetcher] = lambda: fetcher
    try:
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url=PUBLIC_ORIGIN
        ) as http:
            yield Seeded(http, factory, client_id, people, workspace, board)
    finally:
        async with factory.begin() as db:
            await db.execute(delete(Workspace).where(Workspace.id == workspace.id))
            await db.execute(
                delete(McpOAuthClient).where(McpOAuthClient.client_id == client_id)
            )
            await db.execute(
                delete(User).where(User.id.in_([person.id for person in people]))
            )
        await engine.dispose()


async def test_pg_code_redeemed_concurrently_yields_at_most_one_token_set(pg):
    ada = pg.people[0]
    started, code = await pg.approved_code(ada)

    responses = await asyncio.gather(
        *(exchange_code(pg.http, started, code) for _ in range(CONCURRENCY))
    )

    winners = [response for response in responses if response.status_code == 200]
    losers = [response for response in responses if response.status_code == 400]
    assert len(winners) == 1, [response.text for response in responses]
    assert len(losers) == CONCURRENCY - 1
    assert {loser.json()["error"] for loser in losers} == {"invalid_grant"}
    async with pg.factory() as db:
        access_tokens = await db.scalar(
            select(func.count(McpOAuthToken.id)).where(McpOAuthToken.kind == "access")
            .where(McpOAuthToken.grant_id.in_([grant.id for grant in await pg.grants()]))
        )
    assert access_tokens == 1
    # The duplicate presentations mark the code as possibly intercepted: what
    # the one successful exchange issued is withdrawn.
    [grant] = await pg.grants()
    assert grant.revoked_reason == "authorization_code_replayed"
    assert await introspect(pg.http, winners[0].json()["access_token"]) == {"active": False}


async def test_pg_refresh_presented_twice_at_once_keeps_the_connection(pg):
    tokens = await pg.connect(pg.people[0])

    responses = await asyncio.gather(
        *(pg.refresh(tokens["refresh_token"]) for _ in range(2))
    )

    assert [response.status_code for response in responses] == [200, 200]
    renewed = [response.json() for response in responses]
    assert len({body["refresh_token"] for body in renewed}) == 2
    assert len({body["access_token"] for body in renewed}) == 2
    [grant] = await pg.grants()
    assert grant.revoked_at is None
    for body in renewed:
        assert (await introspect(pg.http, body["access_token"]))["active"] is True


async def test_pg_refresh_presented_more_than_twice_at_once_ends_the_connection(pg):
    """The rotation and its one replay are answered; every other concurrent
    presentation is reuse, exactly as if they had arrived one after another."""
    tokens = await pg.connect(pg.people[0])

    responses = await asyncio.gather(
        *(pg.refresh(tokens["refresh_token"]) for _ in range(CONCURRENCY))
    )

    statuses = sorted(response.status_code for response in responses)
    assert statuses == [200, 200] + [400] * (CONCURRENCY - 2), [
        response.text for response in responses
    ]
    [grant] = await pg.grants()
    assert grant.revoked_reason == "refresh_token_reused"
    async with pg.factory() as db:
        refresh_tokens = await db.scalar(
            select(func.count(McpOAuthToken.id))
            .where(McpOAuthToken.kind == "refresh")
            .where(McpOAuthToken.grant_id == grant.id)
        )
    # The one from the code exchange, plus the rotation's and the replay's.
    assert refresh_tokens == 3
    for response in responses:
        if response.status_code == 200:
            assert await introspect(pg.http, response.json()["access_token"]) == {
                "active": False
            }


async def test_pg_refresh_reused_after_the_leeway_ends_every_branch(pg, monkeypatch):
    tokens = await pg.connect(pg.people[0])
    branches = [
        response.json()
        for response in await asyncio.gather(
            *(pg.refresh(tokens["refresh_token"]) for _ in range(2))
        )
    ]
    later = datetime.now(timezone.utc) + REFRESH_REUSE_LEEWAY + timedelta(seconds=1)
    monkeypatch.setattr(clock, "now", lambda: later)

    reuse = await pg.refresh(tokens["refresh_token"])

    assert reuse.status_code == 400
    [grant] = await pg.grants()
    assert grant.revoked_reason == "refresh_token_reused"
    for branch in branches:
        assert (await pg.refresh(branch["refresh_token"])).status_code == 400


async def test_pg_two_people_approving_a_new_client_at_once_share_its_record(pg):
    ada, grace = pg.people

    ada_tokens, grace_tokens = await asyncio.gather(pg.connect(ada), pg.connect(grace))

    async with pg.factory() as db:
        client_rows = await db.scalar(
            select(func.count(McpOAuthClient.id)).where(
                McpOAuthClient.client_id == pg.client_id
            )
        )
    assert client_rows == 1
    assert (await introspect(pg.http, ada_tokens["access_token"]))["sub"] == str(ada.id)
    assert (await introspect(pg.http, grace_tokens["access_token"]))["sub"] == str(grace.id)
    assert len(await pg.grants()) == 2


async def test_pg_revocation_is_idempotent_under_concurrency_and_immediate(pg):
    ada = pg.people[0]
    tokens = await pg.connect(ada)
    [grant] = await pg.grants()

    responses = await asyncio.gather(
        *(
            pg.http.delete(f"/api/me/mcp-connections/{grant.id}", headers=signed_in(ada))
            for _ in range(CONCURRENCY)
        )
    )

    assert [response.status_code for response in responses] == [204] * CONCURRENCY
    # Another connection, another transaction: the very next call is refused.
    assert await introspect(pg.http, tokens["access_token"]) == {"active": False}
    assert (await pg.refresh(tokens["refresh_token"])).status_code == 400
    [revoked] = await pg.grants()
    assert revoked.revoked_reason == "revoked_by_person"


async def _note_destination(pg):
    """A card on the seeded board, and the delegated headers of a connection
    that may leave notes on it."""
    from app.models.kanban.card import Card
    from app.models.kanban.column import Column
    from tests.mcp_oauth.conftest import delegated

    async with pg.factory.begin() as db:
        column = Column(board_id=pg.board.id, name="To Do", position=1024.0)
        db.add(column)
        await db.flush()
        card = Card(
            board_id=pg.board.id,
            column_id=column.id,
            title="Race card",
            description="",
            position=1024.0,
            created_by=pg.people[0].id,
        )
        db.add(card)
        await db.flush()
        card_id = card.id
    tokens = await connect(
        pg.http,
        pg.people[0],
        workspace=pg.workspace,
        boards=[pg.board],
        scopes=["boards:read", "notes:write", "offline_access"],
        client_id=pg.client_id,
        redirect_uri=pg.redirect_uri,
    )
    headers = await delegated(pg.http, tokens["access_token"])
    url = f"/api/delegated/workspaces/{pg.workspace.slug}/boards/{pg.board.id}/notes"
    return url, headers, card_id


async def _notes_on(pg, card_id) -> int:
    from app.models.notes.note import Note

    async with pg.factory() as db:
        return await db.scalar(select(func.count(Note.id)).where(Note.card_id == card_id))


async def test_pg_note_sent_concurrently_with_one_key_is_written_once(pg):
    url, headers, card_id = await _note_destination(pg)
    body = {
        "title": "Left from my phone",
        "content": "Unblocked.",
        "card_id": str(card_id),
        "client_request_id": str(uuid.uuid4()),
    }

    responses = await asyncio.gather(
        *(pg.http.post(url, json=body, headers=headers) for _ in range(CONCURRENCY))
    )

    assert sorted(response.status_code for response in responses) == [200] * (
        CONCURRENCY - 1
    ) + [201], [response.text for response in responses]
    assert len({response.json()["id"] for response in responses}) == 1
    assert await _notes_on(pg, card_id) == 1


async def test_pg_one_key_with_two_contents_at_once_keeps_one_and_refuses_the_other(pg):
    url, headers, card_id = await _note_destination(pg)
    key = str(uuid.uuid4())

    def body(content: str) -> dict:
        return {
            "title": "Left from my phone",
            "content": content,
            "card_id": str(card_id),
            "client_request_id": key,
        }

    responses = await asyncio.gather(
        *(
            pg.http.post(url, json=body(f"version {index % 2}"), headers=headers)
            for index in range(CONCURRENCY)
        )
    )

    statuses = sorted(response.status_code for response in responses)
    assert statuses.count(201) == 1, statuses
    assert set(statuses) == {200, 201, 409}
    assert statuses.count(409) == CONCURRENCY // 2
    assert await _notes_on(pg, card_id) == 1


async def test_pg_note_refused_midway_leaves_the_key_usable(pg):
    """The board is frozen when the first attempt arrives: nothing is written
    and the same key works once the board is open again."""
    from sqlalchemy import update as sql_update

    url, headers, card_id = await _note_destination(pg)
    body = {
        "title": "Left from my phone",
        "content": "Unblocked.",
        "card_id": str(card_id),
        "client_request_id": str(uuid.uuid4()),
    }
    async with pg.factory.begin() as db:
        await db.execute(
            sql_update(Board).where(Board.id == pg.board.id).values(is_frozen=True)
        )

    while_frozen = await pg.http.post(url, json=body, headers=headers)

    async with pg.factory.begin() as db:
        await db.execute(
            sql_update(Board).where(Board.id == pg.board.id).values(is_frozen=False)
        )
    retried = await pg.http.post(url, json=body, headers=headers)

    assert while_frozen.status_code == 409
    assert retried.status_code == 201
    assert await _notes_on(pg, card_id) == 1


async def test_pg_many_people_connect_at_once_without_crossing(pg):
    ada, grace = pg.people

    token_sets = await asyncio.gather(
        *(pg.connect(person) for person in (ada, grace) * (CONCURRENCY // 2))
    )
    delegations = await asyncio.gather(
        *(introspect(pg.http, tokens["access_token"]) for tokens in token_sets)
    )

    expected = [str(person.id) for person in (ada, grace) * (CONCURRENCY // 2)]
    assert [delegation["sub"] for delegation in delegations] == expected
    assert len({delegation["grant_id"] for delegation in delegations}) == CONCURRENCY
    assert settings.REMOTE_MCP_ENABLED


async def _card_destination(pg):
    """A column and a card on the seeded board, and the delegated headers of a
    connection that may change cards there."""
    from app.models.kanban.card import Card
    from app.models.kanban.column import Column
    from tests.mcp_oauth.conftest import delegated

    async with pg.factory.begin() as db:
        column = Column(board_id=pg.board.id, name="To Do", position=1024.0)
        db.add(column)
        await db.flush()
        card = Card(
            board_id=pg.board.id,
            column_id=column.id,
            title="Race card",
            description="",
            position=1024.0,
            created_by=pg.people[0].id,
        )
        db.add(card)
        await db.flush()
        column_id, card_id = column.id, card.id
    started = await start_authorization(
        pg.http,
        client_id=pg.client_id,
        redirect_uri=pg.redirect_uri,
        scope="boards:read cards:write offline_access",
    )
    consent = await approve(
        pg.http,
        started,
        pg.people[0],
        workspace=pg.workspace,
        boards=[pg.board],
        scopes=["boards:read", "cards:write", "offline_access"],
    )
    assert consent.status_code == 200, consent.text
    tokens = await exchange_code(
        pg.http, started, query_of(consent.json()["redirect_to"])["code"]
    )
    headers = await delegated(pg.http, tokens.json()["access_token"])
    board_url = f"/api/delegated/workspaces/{pg.workspace.slug}/boards/{pg.board.id}"
    return board_url, headers, column_id, card_id


async def _cards_titled(pg, title: str) -> int:
    from app.models.kanban.card import Card

    async with pg.factory() as db:
        return await db.scalar(
            select(func.count(Card.id)).where(
                Card.board_id == pg.board.id, Card.title == title
            )
        )


async def test_pg_card_created_concurrently_with_one_key_is_created_once(pg):
    board_url, headers, column_id, _ = await _card_destination(pg)
    body = {
        "title": "Created once",
        "column_id": str(column_id),
        "client_request_id": str(uuid.uuid4()),
    }

    responses = await asyncio.gather(
        *(
            pg.http.post(f"{board_url}/cards", json=body, headers=headers)
            for _ in range(CONCURRENCY)
        )
    )

    assert sorted(response.status_code for response in responses) == [200] * (
        CONCURRENCY - 1
    ) + [201], [response.text for response in responses]
    assert len({response.json()["id"] for response in responses}) == 1
    assert await _cards_titled(pg, "Created once") == 1


async def test_pg_card_refused_midway_leaves_the_key_usable(pg):
    from sqlalchemy import update as sql_update

    board_url, headers, column_id, _ = await _card_destination(pg)
    body = {
        "title": "Waited for the thaw",
        "column_id": str(column_id),
        "client_request_id": str(uuid.uuid4()),
    }
    async with pg.factory.begin() as db:
        await db.execute(
            sql_update(Board).where(Board.id == pg.board.id).values(is_frozen=True)
        )

    while_frozen = await pg.http.post(f"{board_url}/cards", json=body, headers=headers)

    async with pg.factory.begin() as db:
        await db.execute(
            sql_update(Board).where(Board.id == pg.board.id).values(is_frozen=False)
        )
    retried = await pg.http.post(f"{board_url}/cards", json=body, headers=headers)

    assert while_frozen.status_code == 409
    assert retried.status_code == 201, retried.text
    assert await _cards_titled(pg, "Waited for the thaw") == 1


async def test_pg_person_joining_a_card_concurrently_is_added_once(pg):
    from app.models.kanban.card import CardParticipant

    board_url, headers, _, card_id = await _card_destination(pg)

    responses = await asyncio.gather(
        *(
            pg.http.put(
                f"{board_url}/cards/{card_id}/participants/me",
                json={"role": "hero"},
                headers=headers,
            )
            for _ in range(CONCURRENCY)
        )
    )

    assert sorted(response.status_code for response in responses) == [200] * (
        CONCURRENCY - 1
    ) + [201], [response.text for response in responses]
    assert {response.json()["role"] for response in responses} == {"hero"}
    async with pg.factory() as db:
        rows = await db.scalar(
            select(func.count()).where(CardParticipant.card_id == card_id)
        )
    assert rows == 1
