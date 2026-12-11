# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""What a person chooses for a connection, on the consent screen and in the
connection editor: workspaces, in each every board or the named ones, and the
scopes. One set of rules for both, so a connection can never be edited into a
shape consent would refuse."""

import uuid
from collections.abc import Collection, Iterable, Sequence
from dataclasses import dataclass

from app.exceptions import ForbiddenError, ValidationError
from app.models.workspace import WorkspaceMember
from app.repositories.mcp_oauth import McpOAuthRepository, WorkspaceAccess
from app.schemas.mcp_oauth import ConsentBoard, ConsentWorkspace, WorkspaceChoice
from app.services.mcp_oauth import scopes

ROLE_REFUSALS = {
    scopes.NOTES_WRITE: "Your role in the chosen workspaces cannot leave notes.",
    scopes.CARDS_WRITE: "Your role in the chosen workspaces cannot change cards.",
}


@dataclass(frozen=True)
class Selection:
    # In the order chosen.
    workspaces: tuple[WorkspaceAccess, ...]
    scopes: tuple[str, ...]

    @property
    def workspace_ids(self) -> list[uuid.UUID]:
        return [access.workspace_id for access in self.workspaces]

    @property
    def all_boards_count(self) -> int:
        return sum(access.all_boards for access in self.workspaces)

    @property
    def board_count(self) -> int:
        return sum(len(access.board_ids) for access in self.workspaces)


def selection_required(detail: str) -> ValidationError:
    return ValidationError(detail, error_code="mcp_selection_required")


def either_shape(
    workspaces: Sequence[WorkspaceChoice] | None, *, v1_sent: bool
) -> list[WorkspaceChoice] | None:
    """The chosen workspaces, or None when the request uses the v1 shape (one
    workspace and its boards) instead."""
    if workspaces is not None and v1_sent:
        raise ValidationError(
            "Send the chosen workspaces, or one workspace and its boards, not both.",
            error_code="mcp_selection_ambiguous",
        )
    return None if workspaces is None else list(workspaces)


async def validate_selection(
    repo: McpOAuthRepository,
    user_id: uuid.UUID,
    choices: Sequence[WorkspaceChoice],
    chosen_scopes: Iterable[str],
    *,
    requested_scopes: Collection[str] | None,
) -> Selection:
    """`requested_scopes` is what the client asked for, at consent. None in
    the connection editor, where the person may set any scope the resource
    offers. Refuses before anything is written."""
    workspaces = _complete_workspaces(choices)
    chosen = set(chosen_scopes)
    _check_scopes(chosen, requested_scopes)
    memberships = await _memberships_reaching(repo, user_id, workspaces)
    _check_writing_allowed(chosen, memberships.values())
    return Selection(
        workspaces=tuple(workspaces), scopes=tuple(scopes.canonical(chosen))
    )


async def grantable_workspaces(
    repo: McpOAuthRepository, user_id: uuid.UUID
) -> list[ConsentWorkspace]:
    """Every workspace the person belongs to, in name order, with all its
    boards and whether their role there allows writing."""
    memberships = await repo.memberships_with_workspaces(user_id)
    boards = await repo.boards_of_workspaces(
        [workspace.id for _, workspace in memberships]
    )
    grantable = []
    for membership, workspace in memberships:
        can_write = membership.role in scopes.WRITING_ROLES
        grantable.append(
            ConsentWorkspace(
                id=workspace.id,
                slug=workspace.slug,
                name=workspace.name,
                role=membership.role.value,
                can_write=can_write,
                can_write_notes=can_write,
                boards=[
                    ConsentBoard(id=board.id, name=board.name, slug=board.slug)
                    for board in boards
                    if board.workspace_id == workspace.id
                ],
            )
        )
    return grantable


def _complete_workspaces(choices: Sequence[WorkspaceChoice]) -> list[WorkspaceAccess]:
    if not choices:
        raise selection_required("Choose at least one workspace.")
    chosen: dict[uuid.UUID, WorkspaceAccess] = {}
    for choice in choices:
        if choice.workspace_id in chosen:
            raise selection_required("Choose each workspace once.")
        board_ids = tuple(dict.fromkeys(choice.board_ids))
        if choice.all_boards and board_ids:
            raise selection_required(
                "In a workspace, choose all boards or name boards, not both."
            )
        if not choice.all_boards and not board_ids:
            raise selection_required(
                "In each workspace, choose all boards or at least one board."
            )
        chosen[choice.workspace_id] = WorkspaceAccess(
            workspace_id=choice.workspace_id,
            all_boards=choice.all_boards,
            board_ids=board_ids,
        )
    return list(chosen.values())


def _check_scopes(chosen: set[str], requested_scopes: Collection[str] | None) -> None:
    if requested_scopes is None:
        if not chosen <= set(scopes.RESOURCE_SCOPES):
            raise ValidationError(
                "Only reading boards, reading your resolution center, requesting "
                "decisions, leaving notes and changing cards can be changed here.",
                error_code="mcp_scope_not_editable",
            )
    elif not chosen <= set(requested_scopes):
        raise ValidationError(
            "A scope was selected that the client did not ask for.",
            error_code="mcp_scope_not_requested",
        )
    if scopes.BASELINE_SCOPE not in chosen:
        raise ValidationError(
            "A connection always includes reading the chosen boards.",
            error_code="mcp_scope_baseline_required",
        )


async def _memberships_reaching(
    repo: McpOAuthRepository, user_id: uuid.UUID, workspaces: list[WorkspaceAccess]
) -> dict[uuid.UUID, WorkspaceMember]:
    # One refusal for every way the selection can be out of reach, so the
    # answer never tells a workspace or board the person cannot see from one
    # that does not exist.
    out_of_reach = ForbiddenError(
        "You cannot connect the selected workspaces or boards.",
        error_code="mcp_selection_not_allowed",
    )
    # Locked until the grant is written: a removal racing this choice must not
    # slip between reading the membership and writing the workspace.
    memberships = await repo.lock_memberships_in(
        user_id, [access.workspace_id for access in workspaces]
    )
    if len(memberships) != len(workspaces):
        raise out_of_reach
    named = [access for access in workspaces if not access.all_boards]
    existing = await repo.granted_boards(
        explicit_board_ids=[
            board_id for access in named for board_id in access.board_ids
        ],
        explicit_workspace_ids=[access.workspace_id for access in named],
        all_boards_workspace_ids=[],
    )
    for access in named:
        if not set(access.board_ids) <= existing.get(access.workspace_id, set()):
            raise out_of_reach
    return memberships


def _check_writing_allowed(
    chosen: set[str], memberships: Iterable[WorkspaceMember]
) -> None:
    """A write scope stands when the person may write in at least one chosen
    workspace; it then takes effect only there."""
    wanted_writes = [
        scope for scope in scopes.canonical(chosen) if scope in scopes.WRITE_SCOPES
    ]
    if not wanted_writes:
        return
    if any(membership.role in scopes.WRITING_ROLES for membership in memberships):
        return
    refused = wanted_writes[0]
    raise ForbiddenError(
        ROLE_REFUSALS[refused],
        error_code="mcp_scope_not_allowed_for_role",
        error_params={"scope": refused},
    )
