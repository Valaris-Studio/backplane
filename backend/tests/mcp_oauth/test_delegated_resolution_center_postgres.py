# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""PostgreSQL qualification for the resolution center over a remote
connection: the grant-scoped visibility, counts and continuations through the
real route on the real planner and types, each request on its own connection
and transaction, which the single-connection SQLite suite cannot show.

MCP_OAUTH_TEST_DATABASE_URL names a database already migrated to head on a
DISPOSABLE server. Each test seeds and deletes its own synthetic rows.
"""

import uuid
from dataclasses import dataclass
from datetime import timedelta
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.database import get_db
from app.main import create_app
from app.models.agents.agent import Agent, AgentType
from app.models.kanban.board import Board
from app.models.mcp_oauth import McpOAuthClient
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.services.mcp_oauth.client_metadata import get_client_metadata_fetcher
from tests.mcp_oauth.conftest import (
    PUBLIC_ORIGIN,
    StubMetadataFetcher,
    delegated,
    note_on,
)
from tests.mcp_oauth.test_delegated_resolution_center import (
    ASK,
    AT,
    CENTER,
    approval,
    approval_ids,
    card_on,
    connect_center,
    every_page,
    mention,
    read_center,
    set_watch_times,
    track,
    watch_ids,
    workspace_note,
)
from tests.mcp_oauth.test_races_postgres import database_url
from tests.mcp_oauth.workspace_choices import choice, every_board_of

pytestmark = [pytest.mark.slow, pytest.mark.timeout(120)]

BACKEND_DIR = Path(__file__).resolve().parents[2]
REDIRECT_URI = "http://127.0.0.1:49152/callback"


@dataclass
class World:
    """Ada owns the workspace and Grace is a member. It has a chosen board
    and an excluded one."""

    http: AsyncClient
    factory: async_sessionmaker
    client_id: str
    ada: User
    grace: User
    agent: Agent
    workspace: Workspace
    chosen: Board
    excluded: Board

    async def reader(self, person: User, workspaces: list[dict]) -> dict:
        tokens = await connect_center(
            self.http,
            person,
            workspaces=workspaces,
            client_id=self.client_id,
            redirect_uri=REDIRECT_URI,
        )
        return await delegated(self.http, tokens["access_token"])

    def seeding(self):
        return self.factory.begin()


@pytest.fixture
async def world(monkeypatch, remote_mcp_enabled):
    engine = create_async_engine(database_url(), hide_parameters=True, pool_size=4)
    factory = async_sessionmaker(engine, expire_on_commit=False)
    marker = uuid.uuid4().hex[:12]
    client_id = f"https://center-{marker}.example/oauth/client.json"
    async with factory.begin() as db:
        script_head = ScriptDirectory.from_config(
            Config(str(BACKEND_DIR / "alembic.ini"))
        ).get_current_head()
        assert (
            await db.scalar(text("select version_num from alembic_version"))
            == script_head
        )
        ada = User(email=f"ada-{marker}@example.test", name="Ada")
        grace = User(email=f"grace-{marker}@example.test", name="Grace")
        db.add_all([ada, grace])
        await db.flush()
        workspace = Workspace(
            name=f"center-{marker}", slug=f"center-{marker}", created_by=ada.id
        )
        db.add(workspace)
        await db.flush()
        db.add_all(
            [
                WorkspaceMember(
                    workspace_id=workspace.id, user_id=ada.id, role=WorkspaceRole.owner
                ),
                WorkspaceMember(
                    workspace_id=workspace.id,
                    user_id=grace.id,
                    role=WorkspaceRole.member,
                ),
            ]
        )
        chosen = Board(
            workspace_id=workspace.id, name="Chosen", slug="chosen", created_by=ada.id
        )
        excluded = Board(
            workspace_id=workspace.id,
            name="Excluded",
            slug="excluded",
            created_by=ada.id,
        )
        agent = Agent(
            name=f"gatekeeper-{marker}",
            agent_type=AgentType.coding,
            created_by_id=ada.id,
            is_active=True,
        )
        db.add_all([chosen, excluded, agent])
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
                "client_name": "Center Agent",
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
            yield World(
                http, factory, client_id, ada, grace, agent, workspace, chosen, excluded
            )
    finally:
        async with factory.begin() as db:
            # Boards, cards, notes, mentions, watches, approvals and grants of
            # the workspace go with it.
            await db.execute(delete(Workspace).where(Workspace.id == workspace.id))
            await db.execute(delete(Agent).where(Agent.id == agent.id))
            await db.execute(
                delete(McpOAuthClient).where(McpOAuthClient.client_id == client_id)
            )
            await db.execute(delete(User).where(User.id.in_([ada.id, grace.id])))
        await engine.dispose()


async def test_pg_two_people_with_one_mention_each_count_only_their_own(world):
    async with world.seeding() as db:
        note = await note_on(
            db, board=world.chosen, author=world.ada, title="Pilot", content=ASK
        )
        card = await card_on(db, world.chosen, world.ada)
        adas_note = await mention(db, world.ada, note)
        graces_note = await mention(db, world.grace, note)
        adas_card = await mention(db, world.ada, card)
        await mention(db, world.grace, card)
    mine = {
        await track(
            world.http, world.ada, adas_note, label="Ada's", annotation="Ada only"
        ),
        await track(world.http, world.ada, adas_card, label="Ada's card"),
    }
    theirs = {
        await track(
            world.http,
            world.grace,
            graces_note,
            label="Grace's",
            annotation="Grace only",
        )
    }
    everything = [every_board_of(world.workspace)]
    ada = await world.reader(world.ada, everything)
    grace = await world.reader(world.grace, everything)

    adas_response = await world.http.get(CENTER, headers=ada)
    graces_response = await world.http.get(CENTER, headers=grace)

    assert adas_response.status_code == graces_response.status_code == 200
    assert watch_ids(adas_response.json()) == mine
    assert adas_response.json()["watches"]["total"] == 2
    assert "Grace only" not in adas_response.text
    assert watch_ids(graces_response.json()) == theirs
    assert graces_response.json()["watches"]["total"] == 1
    assert "Ada only" not in graces_response.text


async def test_pg_an_excluded_board_is_neither_listed_nor_counted(world):
    async with world.seeding() as db:
        on_chosen = await mention(
            db, world.ada, await card_on(db, world.chosen, world.ada)
        )
        on_excluded = await mention(
            db, world.ada, await card_on(db, world.excluded, world.ada)
        )
        on_no_board = await mention(
            db, world.ada, await workspace_note(db, world.workspace, world.ada)
        )
        approvals = {
            where: str(
                (await approval(db, world.agent, world.workspace, board=board)).id
            )
            for where, board in (
                ("chosen", world.chosen),
                ("excluded", world.excluded),
                ("none", None),
            )
        }
    watches = {
        "chosen": await track(world.http, world.ada, on_chosen, label="Chosen"),
        "excluded": await track(world.http, world.ada, on_excluded, label="Excluded"),
        "none": await track(world.http, world.ada, on_no_board, label="No board"),
    }

    explicit = await world.reader(world.ada, [choice(world.workspace, world.chosen)])
    for params in ({}, {"workspace": world.workspace.slug}):
        center = await read_center(world.http, explicit, **params)
        assert watch_ids(center) == {watches["chosen"]}
        assert center["watches"]["total"] == 1
        assert approval_ids(center) == {approvals["chosen"]}

    every_board = await world.reader(world.ada, [every_board_of(world.workspace)])
    center = await read_center(world.http, every_board)
    assert watch_ids(center) == set(watches.values())
    assert center["watches"]["total"] == 3
    assert approval_ids(center) == set(approvals.values())


async def test_pg_chosen_boards_that_no_longer_exist_read_as_an_empty_center(world):
    async with world.seeding() as db:
        elsewhere = await mention(
            db, world.ada, await card_on(db, world.excluded, world.ada)
        )
        on_no_board = await mention(
            db, world.ada, await workspace_note(db, world.workspace, world.ada)
        )
        await approval(db, world.agent, world.workspace, board=world.excluded)
        await approval(db, world.agent, world.workspace)
        # Left on no board once its board is deleted.
        await approval(db, world.agent, world.workspace, board=world.chosen)
    await track(world.http, world.ada, elsewhere, label="Elsewhere")
    await track(world.http, world.ada, on_no_board, label="No board")
    headers = await world.reader(world.ada, [choice(world.workspace, world.chosen)])
    async with world.seeding() as db:
        await db.execute(delete(Board).where(Board.id == world.chosen.id))

    for params in ({}, {"workspace": world.workspace.slug}):
        center = await read_center(world.http, headers, **params)

        assert center["watches"]["items"] == []
        assert center["watches"]["total"] == 0
        assert center["watches"]["status"] == "complete"
        assert center["approvals"] == {"status": "complete", "items": []}


async def test_pg_a_second_page_keeps_the_total_and_never_shows_the_excluded_board(
    world,
):
    async with world.seeding() as db:
        deliveries = []
        for _ in range(3):
            for board in (world.chosen, world.excluded):
                deliveries.append(
                    (
                        board,
                        await mention(
                            db, world.ada, await card_on(db, board, world.ada)
                        ),
                    )
                )
        chosen_approvals = []
        for minute in range(6):
            board = world.chosen if minute % 2 else world.excluded
            request = await approval(
                db,
                world.agent,
                world.workspace,
                board=board,
                at=AT + timedelta(minutes=minute),
            )
            if board is world.chosen:
                chosen_approvals.append(str(request.id))
    interleaved, chosen_watches = [], []
    for turn, (board, delivered) in enumerate(deliveries):
        watch_id = await track(world.http, world.ada, delivered, label=f"Ask {turn}")
        interleaved.append(watch_id)
        if board is world.chosen:
            chosen_watches.append(watch_id)
    async with world.seeding() as db:
        await set_watch_times(db, interleaved)
    headers = await world.reader(world.ada, [choice(world.workspace, world.chosen)])

    watch_pages = await every_page(world.http, headers, "watches", limit=2)
    approval_pages = await every_page(world.http, headers, "approvals", limit=1)

    assert [len(page["watches"]["items"]) for page in watch_pages] == [2, 1]
    assert [page["watches"]["total"] for page in watch_pages] == [3, 3]
    assert [
        item["id"] for page in watch_pages for item in page["watches"]["items"]
    ] == chosen_watches[::-1]
    assert [
        item["approval_id"]
        for page in approval_pages
        for item in page["approvals"]["items"]
    ] == chosen_approvals[::-1]
