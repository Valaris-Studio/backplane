# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""A grant as it stands right now, and the short internal delegation that lets
the remote MCP service act as it.

Nothing about a grant is trusted from an earlier look: revocation, the person's
membership and role in each workspace, and the boards that exist there are
read again each time.
"""

import uuid
from dataclasses import dataclass

from app.models.mcp_oauth import McpGrant
from app.models.workspace import Workspace, WorkspaceRole
from app.repositories.mcp_oauth import McpOAuthRepository, WorkspaceAccess
from app.services.mcp_oauth import policy, scopes

REMOTE_MCP_CHANNEL = "remote MCP"
# Activity stores the channel in a 255-character column.
MAX_CLIENT_LABEL_LENGTH = 200


@dataclass(frozen=True)
class LiveWorkspace:
    workspace: Workspace
    role: WorkspaceRole
    all_boards: bool
    # Resolved now: every board of the workspace, or the named ones still in it.
    board_ids: frozenset[uuid.UUID]
    # What the grant is worth for the person's current role here.
    scopes: tuple[str, ...]

    @property
    def operations(self) -> list[str]:
        return policy.allowed_operations(self.scopes)


@dataclass(frozen=True)
class LiveGrant:
    grant: McpGrant
    # Only the workspaces where the person is still a member, in name order.
    workspaces: tuple[LiveWorkspace, ...]
    # Everything the grant is worth somewhere: what may be offered, never what
    # a given workspace allows.
    scopes: tuple[str, ...]

    def workspace_by_slug(self, slug: str) -> LiveWorkspace | None:
        return next(
            (live for live in self.workspaces if live.workspace.slug == slug), None
        )

    @property
    def primary(self) -> LiveWorkspace:
        return next(
            (
                live
                for live in self.workspaces
                if live.workspace.id == self.grant.workspace_id
            ),
            self.workspaces[0],
        )

    @property
    def operations(self) -> list[str]:
        return policy.allowed_operations(self.scopes)

    @property
    def board_ids(self) -> frozenset[uuid.UUID]:
        return frozenset().union(*(live.board_ids for live in self.workspaces))

    @property
    def channel(self) -> str:
        """How activity names the route a change arrived by."""
        client = self.grant.client
        label = (client.client_name or client.client_id)[:MAX_CLIENT_LABEL_LENGTH]
        return f"{label} ({REMOTE_MCP_CHANNEL})"


def granted_workspaces(grant: McpGrant) -> list[WorkspaceAccess]:
    """What the grant names. A grant written by code that predates several
    workspaces names none, and reaches its primary's chosen boards; a grant
    that names any workspace reaches only those."""
    if not grant.workspaces:
        return [WorkspaceAccess(workspace_id=grant.workspace_id)]
    return [
        WorkspaceAccess(workspace_id=row.workspace_id, all_boards=row.all_boards)
        for row in grant.workspaces
    ]


async def load_live_grant(
    repo: McpOAuthRepository, grant: McpGrant | None, resource: str
) -> LiveGrant | None:
    """None when the grant is revoked, meant for another resource, or the
    person is no longer a member of any workspace it names."""
    if grant is None or grant.revoked_at is not None or grant.resource != resource:
        return None
    named = granted_workspaces(grant)
    memberships = await repo.memberships_in(
        grant.user_id, [access.workspace_id for access in named]
    )
    held = [access for access in named if access.workspace_id in memberships]
    if not held:
        return None
    workspaces = await repo.workspaces_by_id({access.workspace_id for access in held})
    boards = await repo.granted_boards(
        explicit_board_ids=[board.board_id for board in grant.boards],
        explicit_workspace_ids=[
            access.workspace_id for access in held if not access.all_boards
        ],
        all_boards_workspace_ids=[
            access.workspace_id for access in held if access.all_boards
        ],
    )
    live_workspaces = []
    for access in held:
        workspace = workspaces.get(access.workspace_id)
        if workspace is None:
            continue
        role = memberships[access.workspace_id].role
        live_workspaces.append(
            LiveWorkspace(
                workspace=workspace,
                role=role,
                all_boards=access.all_boards,
                board_ids=frozenset(boards.get(access.workspace_id, ())),
                scopes=tuple(scopes.effective_for_role(grant.scopes, role)),
            )
        )
    if not live_workspaces:
        return None
    live_workspaces.sort(key=lambda live: (live.workspace.name, str(live.workspace.id)))
    return LiveGrant(
        grant=grant,
        workspaces=tuple(live_workspaces),
        scopes=tuple(
            scopes.canonical(scope for live in live_workspaces for scope in live.scopes)
        ),
    )
