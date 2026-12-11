# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import datetime

from sqlalchemy import Select, and_, delete, exists, func, or_, select, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models.kanban.board import Board
from app.models.mcp_oauth import (
    TOKEN_KIND_REFRESH,
    McpGrant,
    McpGrantBoard,
    McpGrantWorkspace,
    McpNoteReceipt,
    McpOAuthClient,
    McpOAuthCode,
    McpOAuthToken,
)
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.repositories.dialect_insert import conflict_aware_insert


@dataclass(frozen=True)
class WorkspaceAccess:
    """What a grant reaches in one workspace: every board, or the named ones.
    Named boards of an all-boards workspace are never stored."""

    workspace_id: uuid.UUID
    all_boards: bool = False
    board_ids: tuple[uuid.UUID, ...] = ()


def _holds_workspace(workspace_id: uuid.UUID):
    """A grant holds a workspace by naming it, or, when it names none at all
    (written by code that predates several workspaces), as its primary."""
    names_it = McpGrant.id.in_(
        select(McpGrantWorkspace.grant_id).where(
            McpGrantWorkspace.workspace_id == workspace_id
        )
    )
    names_none = ~exists().where(McpGrantWorkspace.grant_id == McpGrant.id)
    return or_(names_it, and_(McpGrant.workspace_id == workspace_id, names_none))


def _locked_in_order(grant_ids: Select) -> Select:
    # Two workspaces dropped from one grant at once (two removals, a removal
    # and a delete) must not each see the other's row still there and leave
    # the grant naming nothing, unrevoked. Locking in id order keeps
    # concurrent drops over several grants from deadlocking.
    return grant_ids.order_by(McpGrant.id).with_for_update()


class McpOAuthRepository:
    def __init__(self, db: AsyncSession):
        self.db = db

    async def get_client(self, client_id: str) -> McpOAuthClient | None:
        result = await self.db.execute(
            select(McpOAuthClient).where(McpOAuthClient.client_id == client_id)
        )
        return result.scalar_one_or_none()

    async def save_client(
        self,
        *,
        client_id: str,
        registration: str,
        client_name: str | None,
        client_uri: str | None,
        logo_uri: str | None,
        redirect_uris: list[str],
        grant_types: list[str],
        metadata_expires_at: datetime | None,
    ) -> McpOAuthClient:
        published = {
            "registration": registration,
            "client_name": client_name,
            "client_uri": client_uri,
            "logo_uri": logo_uri,
            "redirect_uris": redirect_uris,
            "grant_types": grant_types,
            "metadata_expires_at": metadata_expires_at,
        }
        # Two people approving the same new client at once must both end up
        # pointing at one row.
        statement = conflict_aware_insert(self.db, McpOAuthClient).values(
            client_id=client_id, **published
        )
        await self.db.execute(
            statement.on_conflict_do_update(
                index_elements=[McpOAuthClient.client_id],
                set_={**published, "updated_at": func.now()},
            )
        )
        result = await self.db.execute(
            select(McpOAuthClient)
            .where(McpOAuthClient.client_id == client_id)
            .execution_options(populate_existing=True)
        )
        return result.scalar_one()

    async def memberships_with_workspaces(
        self, user_id: uuid.UUID
    ) -> list[tuple[WorkspaceMember, Workspace]]:
        result = await self.db.execute(
            select(WorkspaceMember, Workspace)
            .join(Workspace, Workspace.id == WorkspaceMember.workspace_id)
            .where(WorkspaceMember.user_id == user_id)
            .order_by(Workspace.name, Workspace.id)
        )
        return [(membership, workspace) for membership, workspace in result.all()]

    async def memberships_in(
        self, user_id: uuid.UUID, workspace_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, WorkspaceMember]:
        if not workspace_ids:
            return {}
        result = await self.db.execute(
            select(WorkspaceMember).where(
                WorkspaceMember.user_id == user_id,
                WorkspaceMember.workspace_id.in_(workspace_ids),
            )
        )
        return {membership.workspace_id: membership for membership in result.scalars()}

    async def lock_memberships_in(
        self, user_id: uuid.UUID, workspace_ids: Collection[uuid.UUID]
    ) -> dict[uuid.UUID, WorkspaceMember]:
        """memberships_in, for writing a grant on the strength of them. The
        rows stay share-locked until the transaction ends, so a removal from
        one of the workspaces waits for the grant and then finds it to narrow;
        a removal already under way makes its row read as gone. Never for the
        per-call reads, which must not hold up membership changes."""
        if not workspace_ids:
            return {}
        result = await self.db.execute(
            select(WorkspaceMember)
            .where(
                WorkspaceMember.user_id == user_id,
                WorkspaceMember.workspace_id.in_(workspace_ids),
            )
            # One order for every locker, so two of them cannot deadlock.
            .order_by(WorkspaceMember.workspace_id)
            .with_for_update(read=True)
        )
        return {membership.workspace_id: membership for membership in result.scalars()}

    async def membership(
        self, workspace_id: uuid.UUID, user_id: uuid.UUID
    ) -> WorkspaceMember | None:
        result = await self.db.execute(
            select(WorkspaceMember).where(
                WorkspaceMember.workspace_id == workspace_id,
                WorkspaceMember.user_id == user_id,
            )
        )
        return result.scalar_one_or_none()

    async def boards_of_workspaces(self, workspace_ids: list[uuid.UUID]) -> list[Board]:
        if not workspace_ids:
            return []
        result = await self.db.execute(
            select(Board)
            .where(Board.workspace_id.in_(workspace_ids))
            .order_by(Board.name, Board.id)
        )
        return list(result.scalars().all())

    async def board_ids_in_workspace(
        self, workspace_id: uuid.UUID, board_ids: list[uuid.UUID]
    ) -> set[uuid.UUID]:
        result = await self.db.execute(
            select(Board.id).where(
                Board.workspace_id == workspace_id, Board.id.in_(board_ids)
            )
        )
        return set(result.scalars().all())

    async def granted_boards(
        self,
        *,
        explicit_board_ids: Collection[uuid.UUID],
        explicit_workspace_ids: Collection[uuid.UUID],
        all_boards_workspace_ids: Collection[uuid.UUID],
    ) -> dict[uuid.UUID, set[uuid.UUID]]:
        """Board ids per workspace, as they exist now: every board of the
        all-boards workspaces, and the named boards that still sit in one of
        the explicit workspaces."""
        reach = []
        if all_boards_workspace_ids:
            reach.append(Board.workspace_id.in_(all_boards_workspace_ids))
        if explicit_board_ids and explicit_workspace_ids:
            reach.append(
                and_(
                    Board.id.in_(explicit_board_ids),
                    Board.workspace_id.in_(explicit_workspace_ids),
                )
            )
        if not reach:
            return {}
        result = await self.db.execute(
            select(Board.workspace_id, Board.id).where(or_(*reach))
        )
        boards: dict[uuid.UUID, set[uuid.UUID]] = {}
        for workspace_id, board_id in result.all():
            boards.setdefault(workspace_id, set()).add(board_id)
        return boards

    async def create_grant(
        self,
        *,
        user_id: uuid.UUID,
        client_row_id: uuid.UUID,
        scopes: list[str],
        resource: str,
        workspaces: Sequence[WorkspaceAccess] | None = None,
        workspace_id: uuid.UUID | None = None,
        board_ids: Sequence[uuid.UUID] = (),
    ) -> McpGrant:
        """`workspaces` in the order chosen, the first one primary; or the v1
        shape, one `workspace_id` with its `board_ids`."""
        workspaces = _workspaces_or_v1(workspaces, workspace_id, board_ids)
        grant = McpGrant(
            user_id=user_id,
            client_id=client_row_id,
            workspace_id=workspaces[0].workspace_id,
            scopes=scopes,
            resource=resource,
        )
        self.db.add(grant)
        await self.db.flush()
        await self._replace_access(grant.id, workspaces)
        return grant

    async def get_grant(self, grant_id: uuid.UUID) -> McpGrant | None:
        # populate_existing: a grant another request revoked must read as
        # revoked here even if this session loaded it earlier.
        result = await self.db.execute(
            select(McpGrant)
            .where(McpGrant.id == grant_id)
            .options(
                selectinload(McpGrant.client),
                selectinload(McpGrant.workspaces),
                selectinload(McpGrant.boards),
            )
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def list_grants_for_user(self, user_id: uuid.UUID) -> list[McpGrant]:
        result = await self.db.execute(
            select(McpGrant)
            .where(McpGrant.user_id == user_id)
            .options(
                selectinload(McpGrant.client),
                selectinload(McpGrant.workspaces),
                selectinload(McpGrant.boards),
            )
            .order_by(McpGrant.created_at.desc(), McpGrant.id)
        )
        return list(result.scalars().all())

    async def change_grant(
        self,
        grant_id: uuid.UUID,
        *,
        scopes: list[str],
        workspaces: Sequence[WorkspaceAccess] | None = None,
        primary: uuid.UUID | None = None,
        board_ids: Sequence[uuid.UUID] | None = None,
    ) -> None:
        """Replaces what the grant reaches. `primary` defaults to the first of
        `workspaces`. The v1 shape, `board_ids` alone, names boards of the
        current primary: the grant becomes that one explicit workspace."""
        if workspaces is None:
            current_primary = await self.db.scalar(
                select(McpGrant.workspace_id).where(McpGrant.id == grant_id)
            )
            workspaces = _workspaces_or_v1(None, current_primary, board_ids or ())
        if not workspaces:
            raise ValueError("A grant reaches at least one workspace")
        chosen = [access.workspace_id for access in workspaces]
        primary = chosen[0] if primary is None else primary
        if primary not in chosen:
            raise ValueError("The primary workspace must be one of the grant's")
        await self.db.execute(
            update(McpGrant)
            .where(McpGrant.id == grant_id)
            .values(scopes=scopes, workspace_id=primary, updated_at=func.now())
        )
        await self._replace_access(grant_id, workspaces)

    async def _replace_access(
        self, grant_id: uuid.UUID, workspaces: Sequence[WorkspaceAccess]
    ) -> None:
        # Rows of workspaces that stay chosen are updated, not re-inserted, so
        # their created_at keeps saying since when they were granted.
        chosen = {access.workspace_id: access for access in workspaces}
        await self.db.execute(
            delete(McpGrantWorkspace).where(
                McpGrantWorkspace.grant_id == grant_id,
                McpGrantWorkspace.workspace_id.not_in(list(chosen)),
            )
        )
        kept = set(
            await self.db.scalars(
                select(McpGrantWorkspace.workspace_id).where(
                    McpGrantWorkspace.grant_id == grant_id
                )
            )
        )
        for workspace_id, access in chosen.items():
            if workspace_id in kept:
                await self.db.execute(
                    update(McpGrantWorkspace)
                    .where(
                        McpGrantWorkspace.grant_id == grant_id,
                        McpGrantWorkspace.workspace_id == workspace_id,
                    )
                    .values(all_boards=access.all_boards)
                )
            else:
                self.db.add(
                    McpGrantWorkspace(
                        grant_id=grant_id,
                        workspace_id=workspace_id,
                        all_boards=access.all_boards,
                    )
                )
        await self.db.execute(
            delete(McpGrantBoard).where(McpGrantBoard.grant_id == grant_id)
        )
        named_boards = dict.fromkeys(
            board_id
            for access in chosen.values()
            if not access.all_boards
            for board_id in access.board_ids
        )
        self.db.add_all(
            McpGrantBoard(grant_id=grant_id, board_id=board_id)
            for board_id in named_boards
        )
        await self.db.flush()

    async def drop_member_workspace(
        self, workspace_id: uuid.UUID, user_id: uuid.UUID, *, reason: str, at: datetime
    ) -> tuple[int, int]:
        """(dropped, revoked): how many of the person's live grants lost the
        workspace, and how many of those were left with none and revoked."""
        holding = await self.db.scalars(
            _locked_in_order(
                select(McpGrant.id).where(
                    McpGrant.user_id == user_id,
                    McpGrant.revoked_at.is_(None),
                    _holds_workspace(workspace_id),
                )
            )
        )
        return await self._drop_workspace(
            list(holding), workspace_id, reason=reason, at=at
        )

    async def drop_deleted_workspace(
        self, workspace_id: uuid.UUID, *, reason: str, at: datetime
    ) -> tuple[int, int]:
        """Like drop_member_workspace, for every grant holding a workspace that
        is about to be deleted, revoked ones included: re-pointing their
        primary first keeps the workspace's cascade from deleting grants that
        still hold other workspaces."""
        holding = await self.db.scalars(
            _locked_in_order(select(McpGrant.id).where(_holds_workspace(workspace_id)))
        )
        return await self._drop_workspace(
            list(holding), workspace_id, reason=reason, at=at
        )

    async def _drop_workspace(
        self,
        grant_ids: list[uuid.UUID],
        workspace_id: uuid.UUID,
        *,
        reason: str,
        at: datetime,
    ) -> tuple[int, int]:
        if not grant_ids:
            return 0, 0
        await self.db.execute(
            delete(McpGrantWorkspace).where(
                McpGrantWorkspace.grant_id.in_(grant_ids),
                McpGrantWorkspace.workspace_id == workspace_id,
            )
        )
        await self.db.execute(
            delete(McpGrantBoard).where(
                McpGrantBoard.grant_id.in_(grant_ids),
                McpGrantBoard.board_id.in_(
                    select(Board.id).where(Board.workspace_id == workspace_id)
                ),
            )
        )
        remaining = await self.db.execute(
            select(McpGrantWorkspace.grant_id, McpGrantWorkspace.workspace_id)
            .where(McpGrantWorkspace.grant_id.in_(grant_ids))
            .order_by(McpGrantWorkspace.created_at, McpGrantWorkspace.workspace_id)
        )
        longest_held: dict[uuid.UUID, uuid.UUID] = {}
        for grant_id, remaining_workspace_id in remaining.all():
            longest_held.setdefault(grant_id, remaining_workspace_id)
        for grant_id, new_primary in longest_held.items():
            await self.db.execute(
                update(McpGrant)
                .where(McpGrant.id == grant_id, McpGrant.workspace_id == workspace_id)
                .values(workspace_id=new_primary)
            )
        # A grant left naming no workspace must not fall back to its primary,
        # which is the workspace it just lost.
        emptied = [grant_id for grant_id in grant_ids if grant_id not in longest_held]
        revoked = 0
        if emptied:
            result = await self.db.execute(
                update(McpGrant)
                .where(McpGrant.id.in_(emptied), McpGrant.revoked_at.is_(None))
                .values(revoked_at=at, revoked_reason=reason)
            )
            revoked = result.rowcount
        await self.db.flush()
        return len(grant_ids), revoked

    async def revoke_grant(
        self, grant_id: uuid.UUID, *, reason: str, at: datetime
    ) -> bool:
        """True when this call revoked it, False when it already was."""
        result = await self.db.execute(
            update(McpGrant)
            .where(McpGrant.id == grant_id, McpGrant.revoked_at.is_(None))
            .values(revoked_at=at, revoked_reason=reason)
        )
        return result.rowcount == 1

    async def touch_grant(self, grant_id: uuid.UUID, at: datetime) -> None:
        await self.db.execute(
            update(McpGrant).where(McpGrant.id == grant_id).values(last_used_at=at)
        )

    async def mark_first_board_read(self, grant_id: uuid.UUID, at: datetime) -> bool:
        """True for the one read that was the grant's first."""
        result = await self.db.execute(
            update(McpGrant)
            .where(McpGrant.id == grant_id, McpGrant.first_board_read_at.is_(None))
            .values(first_board_read_at=at)
        )
        return result.rowcount == 1

    async def get_user(self, user_id: uuid.UUID) -> User | None:
        return await self.db.get(User, user_id)

    async def get_workspace(self, workspace_id: uuid.UUID) -> Workspace | None:
        return await self.db.get(Workspace, workspace_id)

    async def workspaces_by_id(
        self, workspace_ids: set[uuid.UUID]
    ) -> dict[uuid.UUID, Workspace]:
        if not workspace_ids:
            return {}
        result = await self.db.execute(
            select(Workspace).where(Workspace.id.in_(workspace_ids))
        )
        return {workspace.id: workspace for workspace in result.scalars().all()}

    async def boards_by_id(self, board_ids: set[uuid.UUID]) -> dict[uuid.UUID, Board]:
        if not board_ids:
            return {}
        result = await self.db.execute(select(Board).where(Board.id.in_(board_ids)))
        return {board.id: board for board in result.scalars().all()}

    async def create_code(
        self,
        *,
        code_hash: str,
        grant_id: uuid.UUID,
        redirect_uri: str,
        code_challenge: str,
        expires_at: datetime,
    ) -> McpOAuthCode:
        code = McpOAuthCode(
            code_hash=code_hash,
            grant_id=grant_id,
            redirect_uri=redirect_uri,
            code_challenge=code_challenge,
            expires_at=expires_at,
        )
        self.db.add(code)
        await self.db.flush()
        return code

    async def get_code(self, code_hash: str) -> McpOAuthCode | None:
        result = await self.db.execute(
            select(McpOAuthCode)
            .where(McpOAuthCode.code_hash == code_hash)
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def consume_code(self, code_id: uuid.UUID, at: datetime) -> bool:
        """True for the one caller that redeems the code; every other caller,
        concurrent or later, gets False."""
        result = await self.db.execute(
            update(McpOAuthCode)
            .where(McpOAuthCode.id == code_id, McpOAuthCode.consumed_at.is_(None))
            .values(consumed_at=at)
        )
        return result.rowcount == 1

    async def latest_code_expiry(self, grant_ids: list[uuid.UUID]) -> dict[uuid.UUID, datetime]:
        if not grant_ids:
            return {}
        result = await self.db.execute(
            select(McpOAuthCode.grant_id, McpOAuthCode.expires_at).where(
                McpOAuthCode.grant_id.in_(grant_ids),
                McpOAuthCode.consumed_at.is_(None),
            )
        )
        return {grant_id: expires_at for grant_id, expires_at in result.all()}

    async def create_token(
        self, *, token_hash: str, kind: str, grant_id: uuid.UUID, expires_at: datetime
    ) -> McpOAuthToken:
        token = McpOAuthToken(
            token_hash=token_hash, kind=kind, grant_id=grant_id, expires_at=expires_at
        )
        self.db.add(token)
        await self.db.flush()
        return token

    async def get_token(self, token_hash: str) -> McpOAuthToken | None:
        result = await self.db.execute(
            select(McpOAuthToken)
            .where(McpOAuthToken.token_hash == token_hash)
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def rotate_refresh_token(self, token_id: uuid.UUID, at: datetime) -> bool:
        """True for the caller whose exchange retires the token."""
        result = await self.db.execute(
            update(McpOAuthToken)
            .where(
                McpOAuthToken.id == token_id,
                McpOAuthToken.kind == TOKEN_KIND_REFRESH,
                McpOAuthToken.rotated_at.is_(None),
            )
            .values(rotated_at=at)
        )
        return result.rowcount == 1

    async def claim_refresh_replay(self, token_id: uuid.UUID, at: datetime) -> bool:
        """True for the one caller that answers a rotated token once more."""
        result = await self.db.execute(
            update(McpOAuthToken)
            .where(
                McpOAuthToken.id == token_id,
                McpOAuthToken.kind == TOKEN_KIND_REFRESH,
                McpOAuthToken.rotated_at.is_not(None),
                McpOAuthToken.replayed_at.is_(None),
            )
            .values(replayed_at=at)
        )
        return result.rowcount == 1

    async def latest_live_token_expiry(
        self, grant_ids: list[uuid.UUID]
    ) -> dict[uuid.UUID, datetime]:
        """Per grant, the furthest expiry among tokens not yet retired."""
        if not grant_ids:
            return {}
        result = await self.db.execute(
            select(McpOAuthToken.grant_id, McpOAuthToken.expires_at).where(
                McpOAuthToken.grant_id.in_(grant_ids),
                McpOAuthToken.rotated_at.is_(None),
            )
        )
        latest: dict[uuid.UUID, datetime] = {}
        for grant_id, expires_at in result.all():
            if grant_id not in latest or expires_at > latest[grant_id]:
                latest[grant_id] = expires_at
        return latest

    async def claim_note_receipt(
        self,
        *,
        grant_id: uuid.UUID,
        client_request_id: uuid.UUID,
        board_id: uuid.UUID,
        card_id: uuid.UUID,
        fingerprint: str,
    ) -> uuid.UUID | None:
        """The new receipt's id, or None when this connection already used the
        request id. On PostgreSQL a concurrent claim of the same key waits here
        until the holder's transaction ends, so None means a committed receipt
        exists (or the holder rolled back and this claim won instead)."""
        return await self.db.scalar(
            conflict_aware_insert(self.db, McpNoteReceipt)
            .values(
                id=uuid.uuid4(),
                grant_id=grant_id,
                client_request_id=client_request_id,
                board_id=board_id,
                card_id=card_id,
                fingerprint=fingerprint,
            )
            .on_conflict_do_nothing(index_elements=["grant_id", "client_request_id"])
            .returning(McpNoteReceipt.id)
        )

    async def get_note_receipt(
        self, grant_id: uuid.UUID, client_request_id: uuid.UUID
    ) -> McpNoteReceipt | None:
        return await self.db.scalar(
            select(McpNoteReceipt)
            .where(
                McpNoteReceipt.grant_id == grant_id,
                McpNoteReceipt.client_request_id == client_request_id,
            )
            .execution_options(populate_existing=True)
        )

    async def complete_note_receipt(
        self, receipt_id: uuid.UUID, note_id: uuid.UUID
    ) -> None:
        await self.db.execute(
            update(McpNoteReceipt)
            .where(McpNoteReceipt.id == receipt_id)
            .values(note_id=note_id)
        )


def _workspaces_or_v1(
    workspaces: Sequence[WorkspaceAccess] | None,
    workspace_id: uuid.UUID | None,
    board_ids: Sequence[uuid.UUID],
) -> Sequence[WorkspaceAccess]:
    if workspaces is not None:
        if workspace_id is not None or board_ids:
            raise ValueError("Name the workspaces, or one workspace and its boards")
        if not workspaces:
            raise ValueError("A grant reaches at least one workspace")
        return workspaces
    if workspace_id is None:
        raise ValueError("A grant reaches at least one workspace")
    return [WorkspaceAccess(workspace_id=workspace_id, board_ids=tuple(board_ids))]
