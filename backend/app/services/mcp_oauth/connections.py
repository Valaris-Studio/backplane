# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""A person's own remote MCP connections: seeing them, changing what they
reach and ending them.

Available whether or not the remote MCP is switched on, so a connection can
still be ended while the service is suspended.
"""

import logging
import uuid

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.time import as_utc
from app.exceptions import ConflictError, ResourceNotFoundError
from app.models.kanban.board import Board
from app.models.mcp_oauth import McpGrant
from app.models.user import User
from app.repositories.mcp_oauth import McpOAuthRepository
from app.schemas.mcp_oauth import (
    ConnectionBoard,
    ConnectionChange,
    ConnectionClient,
    ConnectionRead,
    ConnectionWorkspace,
    ConnectionWorkspaceAccess,
    ConsentWorkspace,
    WorkspaceChoice,
)
from app.services.mcp_oauth import clock, scopes
from app.services.mcp_oauth.grants import granted_workspaces
from app.services.mcp_oauth.selection import (
    either_shape,
    grantable_workspaces,
    selection_required,
    validate_selection,
)
from app.services.mcp_oauth.tokens import REVOKED_BY_PERSON, TokenService

logger = logging.getLogger(__name__)


class ConnectionService:
    def __init__(self, db: AsyncSession):
        self.repo = McpOAuthRepository(db)
        self.tokens = TokenService(db)

    async def list_connections(self, user: User) -> list[ConnectionRead]:
        grants = await self.repo.list_grants_for_user(user.id)
        return await self._read(user, grants, drop_abandoned=True)

    async def choices(self, user: User) -> list[ConsentWorkspace]:
        """What the editor may offer: every workspace the person belongs to."""
        return await grantable_workspaces(self.repo, user.id)

    async def change(
        self, user: User, grant_id: uuid.UUID, change: ConnectionChange
    ) -> ConnectionRead:
        """The person's explicit consent to a new set of workspaces, boards and
        actions for a connection they already made. Applies to its next
        request."""
        grant = await self._own_grant(user, grant_id)
        if grant.revoked_at is not None:
            raise ConflictError(
                "This connection was revoked. Connect the agent again instead.",
                error_code="mcp_connection_revoked",
            )
        chosen = await validate_selection(
            self.repo,
            user.id,
            _workspace_choices(grant, change),
            change.scopes,
            requested_scopes=None,
        )
        kept_scopes = set(chosen.scopes)
        if scopes.OFFLINE_ACCESS in grant.scopes:
            kept_scopes.add(scopes.OFFLINE_ACCESS)
        primary = (
            grant.workspace_id
            if grant.workspace_id in chosen.workspace_ids
            else chosen.workspace_ids[0]
        )
        await self.repo.change_grant(
            grant.id,
            scopes=scopes.canonical(kept_scopes),
            workspaces=chosen.workspaces,
            primary=primary,
        )
        logger.info(
            "mcp grant changed grant=%s user=%s workspaces=%d all_boards=%d boards=%d scopes=%s",
            grant.id,
            user.id,
            len(chosen.workspaces),
            chosen.all_boards_count,
            chosen.board_count,
            ",".join(scopes.canonical(kept_scopes)),
        )
        [changed] = await self._read(user, [await self.repo.get_grant(grant.id)])
        return changed

    async def _own_grant(self, user: User, grant_id: uuid.UUID):
        grant = await self.repo.get_grant(grant_id)
        if grant is None or grant.user_id != user.id:
            raise ResourceNotFoundError("Connection not found")
        return grant

    async def _read(
        self, user: User, grants: list[McpGrant], *, drop_abandoned: bool = False
    ) -> list[ConnectionRead]:
        grant_ids = [grant.id for grant in grants]
        token_expiry = await self.repo.latest_live_token_expiry(grant_ids)
        code_expiry = await self.repo.latest_code_expiry(grant_ids)
        reach = {grant.id: granted_workspaces(grant) for grant in grants}
        workspaces = await self.repo.workspaces_by_id(
            {grant.workspace_id for grant in grants}
            | {access.workspace_id for named in reach.values() for access in named}
        )
        writable = {
            membership.workspace_id
            for membership, _ in await self.repo.memberships_with_workspaces(user.id)
            if membership.role in scopes.WRITING_ROLES
        }
        boards = await self.repo.boards_by_id(
            {board.board_id for grant in grants for board in grant.boards}
        )
        now = clock.now()

        connections = []
        for grant in grants:
            if grant.revoked_at is not None:
                status = "revoked"
            elif grant.id in token_expiry:
                live = as_utc(token_expiry[grant.id]) > now
                status = "connected" if live else "expired"
            elif grant.id in code_expiry and as_utc(code_expiry[grant.id]) > now:
                status = "authorized"
            elif drop_abandoned:
                # Consented, and the client never came back for its tokens:
                # there is nothing here for the person to manage.
                continue
            else:
                status = "expired"
            named_boards = _named_boards_by_workspace(grant, boards)
            primary = workspaces[grant.workspace_id]
            connections.append(
                ConnectionRead(
                    id=grant.id,
                    client=ConnectionClient(
                        client_id=grant.client.client_id,
                        name=grant.client.client_name,
                        uri=grant.client.client_uri,
                    ),
                    workspace=ConnectionWorkspace(
                        id=primary.id, slug=primary.slug, name=primary.name
                    ),
                    boards=named_boards.get(primary.id, []),
                    can_write_notes=primary.id in writable,
                    workspaces=sorted(
                        (
                            ConnectionWorkspaceAccess(
                                id=workspace.id,
                                slug=workspace.slug,
                                name=workspace.name,
                                all_boards=access.all_boards,
                                boards=(
                                    []
                                    if access.all_boards
                                    else named_boards.get(workspace.id, [])
                                ),
                                can_write=workspace.id in writable,
                            )
                            for access in reach[grant.id]
                            if (workspace := workspaces.get(access.workspace_id))
                        ),
                        key=lambda workspace: (workspace.name, str(workspace.id)),
                    ),
                    scopes=scopes.canonical(grant.scopes),
                    status=status,
                    created_at=grant.created_at,
                    last_used_at=grant.last_used_at,
                    first_board_read_at=grant.first_board_read_at,
                    revoked_at=grant.revoked_at,
                )
            )
        return connections

    async def revoke(self, user: User, grant_id: uuid.UUID) -> None:
        """Idempotent: ending a connection that is already ended succeeds."""
        grant = await self._own_grant(user, grant_id)
        await self.tokens.revoke_grant(grant, REVOKED_BY_PERSON)


def _workspace_choices(
    grant: McpGrant, change: ConnectionChange
) -> list[WorkspaceChoice]:
    choices = either_shape(change.workspaces, v1_sent=change.board_ids is not None)
    if choices is not None:
        return choices
    if change.board_ids is None:
        raise selection_required("Choose at least one workspace and its boards.")
    held = granted_workspaces(grant)
    if len(held) > 1 or held[0].all_boards:
        # Boards alone name the one workspace a v1 screen knew of; applying
        # them here would silently drop the rest of what the person granted.
        raise ConflictError(
            "This connection now reaches more than this screen can show. "
            "Reload the page to edit it.",
            error_code="mcp_connection_editor_outdated",
        )
    return [
        WorkspaceChoice(workspace_id=grant.workspace_id, board_ids=change.board_ids)
    ]


def _named_boards_by_workspace(
    grant: McpGrant, boards: dict[uuid.UUID, Board]
) -> dict[uuid.UUID, list[ConnectionBoard]]:
    named: dict[uuid.UUID, list[ConnectionBoard]] = {}
    for link in grant.boards:
        board = boards.get(link.board_id)
        if board is not None:
            named.setdefault(board.workspace_id, []).append(
                ConnectionBoard(id=board.id, name=board.name)
            )
    for listed in named.values():
        listed.sort(key=lambda board: (board.name, str(board.id)))
    return named
