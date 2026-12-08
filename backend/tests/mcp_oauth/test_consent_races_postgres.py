# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""PostgreSQL qualification: a person's consent (or edit) adding a workspace,
and their removal from that workspace, at the same time. However the two
interleave, the connection must not end up holding the workspace once the
membership is gone, or adding the person back later would let the agent in
again without anyone consenting.

Each interleaving is forced: one request is held at the point where the
other can slip in, so the outcome does not depend on scheduling luck.

MCP_OAUTH_TEST_DATABASE_URL names a database already migrated to head on a
DISPOSABLE server. Each test seeds and deletes its own synthetic rows.
"""

import asyncio
import os
import uuid
from dataclasses import dataclass
from pathlib import Path

import pytest
from alembic.config import Config
from alembic.script import ScriptDirectory
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, text
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.database import get_db
from app.main import create_app
from app.models.kanban.board import Board
from app.models.mcp_oauth import McpOAuthClient
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.repositories.mcp_oauth import McpOAuthRepository
from app.services.mcp_oauth import authorization, connections
from app.services.mcp_oauth.client_metadata import get_client_metadata_fetcher
from app.services.mcp_oauth.grants import load_live_grant
from app.services.mcp_oauth.tokens import TokenService
from tests.mcp_oauth.conftest import (
    MCP_RESOURCE,
    PUBLIC_ORIGIN,
    StubMetadataFetcher,
    signed_in,
    start_authorization,
)
from tests.mcp_oauth.workspace_choices import (
    approve_choices,
    change_choices,
    choice,
    connect_choices,
    every_board_of,
)

pytestmark = [pytest.mark.slow, pytest.mark.timeout(120)]

BACKEND_DIR = Path(__file__).resolve().parents[2]
REDIRECT_URI = "http://127.0.0.1:49152/callback"
# Long enough for a request that is not blocked to finish; a request still
# running after it is waiting on the other one's row lock.
SETTLE_SECONDS = 1.0


def database_url() -> str:
    url = os.environ.get("MCP_OAUTH_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Requires an explicit disposable migrated PostgreSQL database")
    assert make_url(url).host in {
        "127.0.0.1",
        "localhost",
        "::1",
    }, "Disposable local PostgreSQL only"
    return url


class Gate:
    """Holds the first request that reaches it until the test lets it go."""

    def __init__(self):
        self.reached = asyncio.Event()
        self.release = asyncio.Event()

    async def hold(self) -> None:
        if self.reached.is_set():
            return
        self.reached.set()
        await asyncio.wait_for(self.release.wait(), timeout=30)

    def after(self, function):
        async def held(*args, **kwargs):
            result = await function(*args, **kwargs)
            await self.hold()
            return result

        return held

    def before(self, function):
        async def held(*args, **kwargs):
            await self.hold()
            return await function(*args, **kwargs)

        return held


@dataclass
class Seeded:
    http: AsyncClient
    factory: async_sessionmaker
    client_id: str
    owner: User
    person: User
    alpha: Workspace
    alpha_board: Board
    beta: Workspace

    async def remove_from_beta(self):
        return await self.http.delete(
            f"/api/workspaces/{self.beta.slug}/members/{self.person.id}",
            headers=signed_in(self.owner),
        )

    async def add_back_to_beta(self) -> None:
        response = await self.http.post(
            f"/api/workspaces/{self.beta.slug}/members",
            headers=signed_in(self.owner),
            json={"email": self.person.email, "role": "member"},
        )
        assert response.status_code == 201, response.text

    async def reached_slugs(self) -> set[str]:
        """Every workspace any of the person's connections reaches right now."""
        async with self.factory() as db:
            repo = McpOAuthRepository(db)
            reached = set()
            for grant in await repo.list_grants_for_user(self.person.id):
                live = await load_live_grant(repo, grant, MCP_RESOURCE)
                if live is not None:
                    reached |= {here.workspace.slug for here in live.workspaces}
            return reached


@pytest.fixture
async def pg(remote_mcp_enabled):
    engine = create_async_engine(
        database_url(), hide_parameters=True, pool_size=8, max_overflow=4
    )
    factory = async_sessionmaker(engine, expire_on_commit=False)
    marker = uuid.uuid4().hex[:12]
    client_id = f"https://agent-{marker}.example/oauth/client.json"
    async with factory.begin() as db:
        script_head = ScriptDirectory.from_config(
            Config(str(BACKEND_DIR / "alembic.ini"))
        ).get_current_head()
        assert (
            await db.scalar(text("select version_num from alembic_version"))
            == script_head
        )
        owner = User(email=f"ada-{marker}@example.test", name="Ada")
        person = User(email=f"grace-{marker}@example.test", name="Grace")
        db.add_all([owner, person])
        await db.flush()
        workspaces = []
        for label in ("alpha", "beta"):
            workspace = Workspace(
                name=f"{label}-{marker}", slug=f"{label}-{marker}", created_by=owner.id
            )
            db.add(workspace)
            await db.flush()
            db.add_all(
                [
                    WorkspaceMember(
                        workspace_id=workspace.id,
                        user_id=owner.id,
                        role=WorkspaceRole.owner,
                    ),
                    WorkspaceMember(
                        workspace_id=workspace.id,
                        user_id=person.id,
                        role=WorkspaceRole.member,
                    ),
                ]
            )
            workspaces.append(workspace)
        alpha, beta = workspaces
        alpha_board = Board(
            workspace_id=alpha.id, name="Plans", slug="plans", created_by=owner.id
        )
        db.add(alpha_board)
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
            yield Seeded(
                http, factory, client_id, owner, person, alpha, alpha_board, beta
            )
    finally:
        async with factory.begin() as db:
            await db.execute(
                delete(Workspace).where(Workspace.id.in_([alpha.id, beta.id]))
            )
            await db.execute(
                delete(McpOAuthClient).where(McpOAuthClient.client_id == client_id)
            )
            await db.execute(delete(User).where(User.id.in_([owner.id, person.id])))
        await engine.dispose()


async def _consent_adding_beta(pg: Seeded):
    started = await start_authorization(
        pg.http,
        client_id=pg.client_id,
        redirect_uri=REDIRECT_URI,
        scope="boards:read offline_access",
    )

    async def decide():
        return await approve_choices(
            pg.http,
            started,
            pg.person,
            workspaces=[choice(pg.alpha, pg.alpha_board), every_board_of(pg.beta)],
            scopes=["boards:read", "offline_access"],
        )

    return decide


async def _edit_adding_beta(pg: Seeded):
    await connect_choices(
        pg.http,
        pg.person,
        workspaces=[choice(pg.alpha, pg.alpha_board)],
        scopes=["boards:read", "offline_access"],
        client_id=pg.client_id,
        redirect_uri=REDIRECT_URI,
    )
    async with pg.factory() as db:
        [grant] = await McpOAuthRepository(db).list_grants_for_user(pg.person.id)

    async def decide():
        return await change_choices(
            pg.http,
            pg.person,
            grant.id,
            workspaces=[choice(pg.alpha, pg.alpha_board), every_board_of(pg.beta)],
            scopes=["boards:read"],
        )

    return decide


PATHS = {
    "consent": (_consent_adding_beta, authorization),
    "editor": (_edit_adding_beta, connections),
}


@pytest.mark.parametrize("path", sorted(PATHS))
@pytest.mark.parametrize(
    "interleaving",
    ["choice checked, then removal", "removal begun, then choice", "at once"],
)
async def test_pg_choosing_a_workspace_while_removed_from_it_never_reaches_it_later(
    pg, monkeypatch, path, interleaving
):
    prepare, service_module = PATHS[path]
    decide = await prepare(pg)

    if interleaving == "choice checked, then removal":
        # The choice has read the membership and not yet written the grant.
        gate = Gate()
        monkeypatch.setattr(
            service_module,
            "validate_selection",
            gate.after(service_module.validate_selection),
        )
        choosing = asyncio.create_task(decide())
        await asyncio.wait_for(gate.reached.wait(), timeout=30)
        removing = asyncio.create_task(pg.remove_from_beta())
        await asyncio.wait({removing}, timeout=SETTLE_SECONDS)
        gate.release.set()
    elif interleaving == "removal begun, then choice":
        # The membership row is deleted, the connections not yet narrowed.
        gate = Gate()
        monkeypatch.setattr(
            TokenService,
            "end_membership_grants",
            gate.before(TokenService.end_membership_grants),
        )
        removing = asyncio.create_task(pg.remove_from_beta())
        await asyncio.wait_for(gate.reached.wait(), timeout=30)
        choosing = asyncio.create_task(decide())
        await asyncio.wait({choosing}, timeout=SETTLE_SECONDS)
        gate.release.set()
    else:
        choosing = asyncio.create_task(decide())
        removing = asyncio.create_task(pg.remove_from_beta())

    chosen, removed = await asyncio.gather(choosing, removing)

    assert removed.status_code == 204, removed.text
    # Either the choice landed first and the removal took Beta back out, or
    # the removal landed first and the choice was refused as out of reach.
    assert chosen.status_code in (200, 403), chosen.text
    if chosen.status_code == 403:
        assert chosen.json()["error_code"] == "mcp_selection_not_allowed"
    assert pg.beta.slug not in await pg.reached_slugs()

    await pg.add_back_to_beta()

    reached = await pg.reached_slugs()
    assert pg.beta.slug not in reached
    if path == "editor" or chosen.status_code == 200:
        assert reached == {pg.alpha.slug}
