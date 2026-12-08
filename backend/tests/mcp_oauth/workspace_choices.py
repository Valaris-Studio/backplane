# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""What the consent screen and the connection editor send since a connection
can reach several workspaces: one choice per workspace, every board in it or
the named ones."""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceRole
from tests.mcp_oauth.conftest import (
    CLI_CLIENT_ID,
    CLI_REDIRECT_URI,
    StartedAuthorization,
    exchange_code,
    join,
    query_of,
    signed_in,
    start_authorization,
)

# What a client asks for when it would like everything the resource offers.
EVERY_SCOPE_REQUEST = "boards:read notes:write cards:write offline_access"


def choice(workspace: Workspace, *boards: Board) -> dict:
    return {
        "workspace_id": str(workspace.id),
        "all_boards": False,
        "board_ids": [str(board.id) for board in boards],
    }


def every_board_of(workspace: Workspace) -> dict:
    return {"workspace_id": str(workspace.id), "all_boards": True, "board_ids": []}


async def approve_choices(
    http: AsyncClient,
    started: StartedAuthorization,
    user: User,
    *,
    workspaces: list[dict],
    scopes: list[str],
):
    return await http.post(
        "/api/mcp/oauth/consent",
        headers=signed_in(user),
        json={
            "request": started.consent_request,
            "decision": "approve",
            "account_id": str(user.id),
            "workspaces": workspaces,
            "scopes": scopes,
        },
    )


async def connect_choices(
    http: AsyncClient,
    user: User,
    *,
    workspaces: list[dict],
    scopes: list[str],
    client_id: str = CLI_CLIENT_ID,
    redirect_uri: str = CLI_REDIRECT_URI,
) -> dict:
    """Authorize, consent to several workspaces, exchange. Returns the token
    response body."""
    started = await start_authorization(
        http, client_id=client_id, redirect_uri=redirect_uri, scope=EVERY_SCOPE_REQUEST
    )
    consent = await approve_choices(
        http, started, user, workspaces=workspaces, scopes=scopes
    )
    assert consent.status_code == 200, consent.text
    callback = query_of(consent.json()["redirect_to"])
    token_response = await exchange_code(http, started, callback["code"])
    assert token_response.status_code == 200, token_response.text
    return token_response.json()


async def change_choices(
    http: AsyncClient,
    user: User,
    connection_id,
    *,
    workspaces: list[dict],
    scopes: list[str],
):
    return await http.patch(
        f"/api/me/mcp-connections/{connection_id}",
        headers=signed_in(user),
        json={"workspaces": workspaces, "scopes": scopes},
    )


async def workspace_where(
    db_session: AsyncSession,
    person: User,
    role: WorkspaceRole,
    *,
    owner: User,
    name: str,
    board_name: str,
) -> tuple[Workspace, Board]:
    """A workspace someone else owns, where the person holds `role`, with one
    board."""
    slug = name.lower().replace(" ", "-")
    workspace = Workspace(name=name, slug=slug, created_by=owner.id)
    db_session.add(workspace)
    await db_session.flush()
    await join(db_session, workspace, owner, WorkspaceRole.owner)
    await join(db_session, workspace, person, role)
    board = Board(
        workspace_id=workspace.id,
        name=board_name,
        slug=board_name.lower().replace(" ", "-"),
        created_by=owner.id,
    )
    db_session.add(board)
    await db_session.flush()
    return workspace, board
