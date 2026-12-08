# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import base64
import hashlib
import secrets
import uuid
from dataclasses import dataclass, field
from urllib.parse import parse_qs, urlsplit

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.main import create_app
from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole

PUBLIC_ORIGIN = "https://backplane.test"
MCP_RESOURCE = f"{PUBLIC_ORIGIN}/mcp"
SERVICE_SECRET = "test-remote-mcp-service-secret-0123456789abcdef"

CLI_CLIENT_ID = "https://agent.example/oauth/client.json"
CLI_REDIRECT_URI = "http://127.0.0.1:49152/callback"
HOSTED_CLIENT_ID = "https://hosted.example/oauth/client-metadata"
HOSTED_REDIRECT_URI = "https://hosted.example/api/mcp/auth_callback"

CLIENT_METADATA_DOCUMENTS = {
    CLI_CLIENT_ID: {
        "client_id": CLI_CLIENT_ID,
        "client_name": "Example CLI Agent",
        "client_uri": "https://agent.example",
        "application_type": "native",
        "redirect_uris": ["http://127.0.0.1/callback", "http://localhost/callback"],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    },
    HOSTED_CLIENT_ID: {
        "client_id": HOSTED_CLIENT_ID,
        "client_name": "Example Hosted Assistant",
        "client_uri": "https://hosted.example",
        "redirect_uris": [HOSTED_REDIRECT_URI],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    },
}


@dataclass
class StubMetadataFetcher:
    """Stands in for the network: serves the documents above, counts fetches."""

    documents: dict = field(default_factory=lambda: dict(CLIENT_METADATA_DOCUMENTS))
    max_age_seconds: int | None = 300
    fetched_urls: list[str] = field(default_factory=list)

    async def fetch(self, url: str):
        from app.services.mcp_oauth.client_metadata import (
            ClientMetadataUnavailable,
            FetchedClientMetadata,
        )

        self.fetched_urls.append(url)
        if url not in self.documents:
            raise ClientMetadataUnavailable("document not found")
        return FetchedClientMetadata(
            document=self.documents[url], max_age_seconds=self.max_age_seconds
        )


@pytest.fixture
def metadata_fetcher() -> StubMetadataFetcher:
    return StubMetadataFetcher()


@pytest.fixture
def remote_mcp_enabled(monkeypatch):
    monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", True)
    monkeypatch.setattr(settings, "REMOTE_MCP_SERVICE_SECRET", SERVICE_SECRET)
    monkeypatch.setattr(settings, "FRONTEND_URL", PUBLIC_ORIGIN)


@pytest_asyncio.fixture
async def oauth_http(
    db_session: AsyncSession, remote_mcp_enabled, metadata_fetcher
) -> AsyncClient:
    """The real app with the real auth chain: people are told apart by the
    development-tier `X-User-Email` header, exactly as the rest of the suite
    simulates sign-in."""
    from app.services.mcp_oauth.client_metadata import get_client_metadata_fetcher

    app = create_app()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_client_metadata_fetcher] = lambda: metadata_fetcher
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url=PUBLIC_ORIGIN
    ) as http:
        yield http


@pytest_asyncio.fixture
async def other_workspace(db_session: AsyncSession, second_user: User) -> Workspace:
    workspace = Workspace(name="Other", slug="other", created_by=second_user.id)
    db_session.add(workspace)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(
            workspace_id=workspace.id,
            user_id=second_user.id,
            role=WorkspaceRole.owner,
        )
    )
    await db_session.flush()
    return workspace


@pytest_asyncio.fixture
async def other_board(
    db_session: AsyncSession, other_workspace: Workspace, second_user: User
) -> Board:
    board = Board(
        workspace_id=other_workspace.id,
        name="Other Board",
        slug="other-board",
        created_by=second_user.id,
    )
    db_session.add(board)
    await db_session.flush()
    return board


@pytest_asyncio.fixture
async def unchosen_board(
    db_session: AsyncSession, test_workspace: Workspace, test_user: User
) -> Board:
    board = Board(
        workspace_id=test_workspace.id,
        name="Unchosen Board",
        slug="unchosen-board",
        created_by=test_user.id,
    )
    db_session.add(board)
    await db_session.flush()
    return board


def signed_in(user: User) -> dict[str, str]:
    return {"X-User-Email": user.email}


def service_channel() -> dict[str, str]:
    return {"Authorization": f"Bearer {SERVICE_SECRET}"}


@dataclass
class PkcePair:
    verifier: str
    challenge: str


def new_pkce_pair() -> PkcePair:
    verifier = secrets.token_urlsafe(48)
    digest = hashlib.sha256(verifier.encode("ascii")).digest()
    return PkcePair(
        verifier=verifier,
        challenge=base64.urlsafe_b64encode(digest).rstrip(b"=").decode("ascii"),
    )


def query_of(url: str) -> dict[str, str]:
    return {key: values[0] for key, values in parse_qs(urlsplit(url).query).items()}


@dataclass
class StartedAuthorization:
    consent_request: str
    pkce: PkcePair
    state: str
    client_id: str
    redirect_uri: str


async def start_authorization(
    http: AsyncClient,
    *,
    client_id: str = CLI_CLIENT_ID,
    redirect_uri: str = CLI_REDIRECT_URI,
    scope: str | None = "boards:read notes:write offline_access",
    resource: str | None = MCP_RESOURCE,
    state: str | None = None,
    **overrides: str,
) -> StartedAuthorization:
    """What a client's browser hop does: hit the authorization endpoint and get
    sent to the Backplane consent screen."""
    pkce = new_pkce_pair()
    state = state or secrets.token_urlsafe(16)
    params = {
        "response_type": "code",
        "client_id": client_id,
        "redirect_uri": redirect_uri,
        "code_challenge": pkce.challenge,
        "code_challenge_method": "S256",
        "state": state,
    }
    if scope is not None:
        params["scope"] = scope
    if resource is not None:
        params["resource"] = resource
    params.update(overrides)
    response = await http.get("/api/mcp/oauth/authorize", params=params)
    assert response.status_code == 302, response.text
    location = response.headers["location"]
    assert location.startswith(f"{PUBLIC_ORIGIN}/-/connect?"), location
    return StartedAuthorization(
        consent_request=query_of(location)["request"],
        pkce=pkce,
        state=state,
        client_id=client_id,
        redirect_uri=redirect_uri,
    )


async def approve(
    http: AsyncClient,
    started: StartedAuthorization,
    user: User,
    *,
    workspace: Workspace,
    boards: list[Board],
    scopes: list[str],
):
    return await http.post(
        "/api/mcp/oauth/consent",
        headers=signed_in(user),
        json={
            "request": started.consent_request,
            "decision": "approve",
            "account_id": str(user.id),
            "workspace_id": str(workspace.id),
            "board_ids": [str(board.id) for board in boards],
            "scopes": scopes,
        },
    )


async def exchange_code(
    http: AsyncClient,
    started: StartedAuthorization,
    code: str,
    *,
    resource: str | None = MCP_RESOURCE,
    **overrides: str,
):
    form = {
        "grant_type": "authorization_code",
        "code": code,
        "redirect_uri": started.redirect_uri,
        "client_id": started.client_id,
        "code_verifier": started.pkce.verifier,
    }
    if resource is not None:
        form["resource"] = resource
    form.update(overrides)
    return await http.post("/api/mcp/oauth/token", data=form)


async def connect(
    http: AsyncClient,
    user: User,
    *,
    workspace: Workspace,
    boards: list[Board],
    scopes: list[str] | None = None,
    client_id: str = CLI_CLIENT_ID,
    redirect_uri: str = CLI_REDIRECT_URI,
) -> dict:
    """The whole happy path: authorize, consent, exchange. Returns the token
    response body."""
    started = await start_authorization(
        http, client_id=client_id, redirect_uri=redirect_uri
    )
    consent = await approve(
        http,
        started,
        user,
        workspace=workspace,
        boards=boards,
        scopes=scopes or ["boards:read", "offline_access"],
    )
    assert consent.status_code == 200, consent.text
    callback = query_of(consent.json()["redirect_to"])
    token_response = await exchange_code(http, started, callback["code"])
    assert token_response.status_code == 200, token_response.text
    return token_response.json()


async def introspect(http: AsyncClient, access_token: str, **overrides: str):
    response = await http.post(
        "/api/internal/mcp/introspect",
        headers=service_channel(),
        json={"token": access_token, "resource": MCP_RESOURCE, **overrides},
    )
    assert response.status_code == 200, response.text
    return response.json()


@pytest.fixture(autouse=True)
def _empty_client_metadata_cache():
    # Process-wide cache: a document one test served must not answer the next.
    from app.services.mcp_oauth.client_metadata import client_metadata_cache

    client_metadata_cache.clear()
    yield
    client_metadata_cache.clear()


DELEGATION_HEADER = "X-Backplane-Delegation"


async def delegated(http: AsyncClient, access_token: str) -> dict[str, str]:
    """What the remote MCP service presents to the delegated routes for one
    caller: its own service secret plus the short delegation the backend
    minted when it resolved that caller's access token."""
    delegation = (await introspect(http, access_token))["delegation"]
    return {**service_channel(), DELEGATION_HEADER: delegation}


@pytest_asyncio.fixture
async def blocked_card(db_session: AsyncSession, test_board: Board, test_user: User):
    from app.models.kanban.card import Card
    from app.models.kanban.column import Column, ColumnType

    column = Column(
        board_id=test_board.id,
        name="Blocked",
        position=2048.0,
        column_type=ColumnType.blocked,
    )
    db_session.add(column)
    await db_session.flush()
    card = Card(
        board_id=test_board.id,
        column_id=column.id,
        title="Waiting on the vendor",
        description="Blocked until the vendor answers",
        position=1024.0,
        created_by=test_user.id,
    )
    db_session.add(card)
    await db_session.flush()
    return card


async def _card_on(db_session: AsyncSession, board: Board, user: User, title: str):
    from app.models.kanban.card import Card
    from app.models.kanban.column import Column

    column = Column(board_id=board.id, name="To Do", position=1024.0)
    db_session.add(column)
    await db_session.flush()
    card = Card(
        board_id=board.id,
        column_id=column.id,
        title=title,
        description="",
        position=1024.0,
        created_by=user.id,
    )
    db_session.add(card)
    await db_session.flush()
    return card


@pytest_asyncio.fixture
async def unchosen_card(db_session: AsyncSession, unchosen_board: Board, test_user: User):
    return await _card_on(db_session, unchosen_board, test_user, "Card on the unchosen board")


@pytest_asyncio.fixture
async def other_card(db_session: AsyncSession, other_board: Board, second_user: User):
    return await _card_on(db_session, other_board, second_user, "Card of another tenant")


async def note_on(
    db_session: AsyncSession,
    *,
    board: Board,
    author: User,
    title: str,
    card=None,
    kind: str = "user_note",
    content: str = "",
):
    from app.models.notes.note import Note

    note = Note(
        workspace_id=board.workspace_id,
        board_id=board.id,
        card_id=card.id if card is not None else None,
        title=title,
        content=content or f"Body of {title}",
        kind=kind,
        created_by=author.id,
    )
    db_session.add(note)
    await db_session.flush()
    return note


@pytest_asyncio.fixture
async def beta_workspace(
    db_session: AsyncSession, test_user: User, second_user: User
) -> Workspace:
    """A second workspace the person also belongs to, as a plain member.
    Someone else owns it."""
    workspace = Workspace(name="Beta", slug="beta", created_by=second_user.id)
    db_session.add(workspace)
    await db_session.flush()
    await join(db_session, workspace, second_user, WorkspaceRole.owner)
    await join(db_session, workspace, test_user, WorkspaceRole.member)
    return workspace


@pytest_asyncio.fixture
async def beta_board(
    db_session: AsyncSession, beta_workspace: Workspace, second_user: User
) -> Board:
    board = Board(
        workspace_id=beta_workspace.id,
        name="Beta Board",
        slug="beta-board",
        created_by=second_user.id,
    )
    db_session.add(board)
    await db_session.flush()
    return board


@pytest_asyncio.fixture
async def beta_card(db_session: AsyncSession, beta_board: Board, second_user: User):
    return await _card_on(db_session, beta_board, second_user, "Card in Beta")


async def join(
    db_session: AsyncSession, workspace: Workspace, user: User, role: WorkspaceRole
) -> None:
    db_session.add(
        WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=role)
    )
    await db_session.flush()


async def grant_id_of(http: AsyncClient, access_token: str) -> uuid.UUID:
    return uuid.UUID((await introspect(http, access_token))["grant_id"])


def explicit(workspace: Workspace, *boards: Board):
    from app.repositories.mcp_oauth import WorkspaceAccess

    return WorkspaceAccess(
        workspace_id=workspace.id, board_ids=tuple(board.id for board in boards)
    )


def every_board(workspace: Workspace):
    from app.repositories.mcp_oauth import WorkspaceAccess

    return WorkspaceAccess(workspace_id=workspace.id, all_boards=True)


async def reshape_grant(
    db_session: AsyncSession,
    grant_id: uuid.UUID,
    *workspaces,
    scopes: list[str],
    primary: Workspace | None = None,
) -> None:
    """Writes a grant over several workspaces the way the v2 consent screen
    and connection editor do, through the one repository method they share."""
    from app.repositories.mcp_oauth import McpOAuthRepository

    await McpOAuthRepository(db_session).change_grant(
        grant_id,
        scopes=scopes,
        workspaces=list(workspaces),
        primary=primary.id if primary is not None else None,
    )


@dataclass(frozen=True)
class GrantShape:
    primary: uuid.UUID
    revoked_reason: str | None
    # workspace id -> all_boards
    workspaces: dict[uuid.UUID, bool]
    board_ids: set[uuid.UUID]


async def grant_shape(db_session: AsyncSession, grant_id: uuid.UUID) -> GrantShape:
    """What is stored for a grant, read past anything this session cached."""
    from app.models.mcp_oauth import McpGrant, McpGrantBoard, McpGrantWorkspace

    grant = await db_session.scalar(
        select(McpGrant)
        .where(McpGrant.id == grant_id)
        .execution_options(populate_existing=True)
    )
    rows = (
        await db_session.execute(
            select(McpGrantWorkspace.workspace_id, McpGrantWorkspace.all_boards).where(
                McpGrantWorkspace.grant_id == grant_id
            )
        )
    ).all()
    board_ids = await db_session.scalars(
        select(McpGrantBoard.board_id).where(McpGrantBoard.grant_id == grant_id)
    )
    return GrantShape(
        primary=grant.workspace_id,
        revoked_reason=grant.revoked_reason,
        workspaces={workspace_id: all_boards for workspace_id, all_boards in rows},
        board_ids=set(board_ids.all()),
    )


async def assert_grant_invariants(
    db_session: AsyncSession, grant_id: uuid.UUID
) -> None:
    """I1-I3 of a live grant after any mutation."""
    shape = await grant_shape(db_session, grant_id)
    workspace_of_board = dict(
        (
            await db_session.execute(
                select(Board.id, Board.workspace_id).where(
                    Board.id.in_(shape.board_ids)
                )
            )
        ).all()
    )
    assert shape.primary in shape.workspaces, "I1: the primary is a granted workspace"
    for workspace_id, all_boards in shape.workspaces.items():
        named = {
            board_id
            for board_id, owner in workspace_of_board.items()
            if owner == workspace_id
        }
        if all_boards:
            assert not named, "I2: an all-boards workspace names no board"
        else:
            assert named, "I2: an explicit workspace names at least one board"
    board_workspaces = set(workspace_of_board.values())
    assert board_workspaces <= set(shape.workspaces), "I3: boards of granted workspaces"
