# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime
from typing import Literal

from pydantic import Field

from app.core.json_response import UTCModel

MAX_WORKSPACES_PER_GRANT = 20
# A v1 grant was one workspace, so its board limit is now a workspace's.
MAX_BOARDS_PER_GRANT = 100
MAX_BOARDS_PER_WORKSPACE = MAX_BOARDS_PER_GRANT


class ConsentClient(UTCModel):
    client_id: str
    # Published by the client itself: shown as its claim, never as verified.
    name: str | None
    uri: str | None
    # Where the person's browser is sent after deciding.
    redirect_host: str


class ConsentAccount(UTCModel):
    id: uuid.UUID
    email: str
    name: str


class ConsentBoard(UTCModel):
    id: uuid.UUID
    name: str
    slug: str


class ConsentWorkspace(UTCModel):
    """A workspace the person may grant, with every board in it: on the
    consent screen and in the connection editor's choices."""

    id: uuid.UUID
    slug: str
    name: str
    role: str
    # Whether the person's current role there allows writing notes and cards.
    can_write: bool
    # The v1 name of can_write, for screens that predate card changes.
    can_write_notes: bool
    boards: list[ConsentBoard]


class ConsentScreen(UTCModel):
    client: ConsentClient
    account: ConsentAccount
    requested_scopes: list[str]
    workspaces: list[ConsentWorkspace]


class WorkspaceChoice(UTCModel):
    """One workspace of a connection: every board in it, including boards
    created later, or the named ones."""

    workspace_id: uuid.UUID
    all_boards: bool = False
    board_ids: list[uuid.UUID] = Field(
        default_factory=list, max_length=MAX_BOARDS_PER_WORKSPACE
    )


class ConsentDecision(UTCModel):
    request: str
    decision: Literal["approve", "deny"]
    # The account the consent screen showed. A browser whose session changed
    # underneath that screen must not grant as somebody else.
    account_id: uuid.UUID
    # In the order chosen; the first becomes the connection's primary.
    workspaces: list[WorkspaceChoice] | None = Field(
        default=None, max_length=MAX_WORKSPACES_PER_GRANT
    )
    # The v1 shape, one workspace and its boards. Never sent with workspaces.
    workspace_id: uuid.UUID | None = None
    board_ids: list[uuid.UUID] | None = Field(
        default=None, max_length=MAX_BOARDS_PER_GRANT
    )
    scopes: list[str] = Field(default_factory=list, max_length=16)


class ConsentOutcome(UTCModel):
    redirect_to: str


class IntrospectionRequest(UTCModel):
    token: str = Field(max_length=512)
    resource: str = Field(max_length=1024)


class ConnectionClient(UTCModel):
    client_id: str
    name: str | None
    uri: str | None


class ConnectionWorkspace(UTCModel):
    id: uuid.UUID
    slug: str
    name: str


class ConnectionBoard(UTCModel):
    id: uuid.UUID
    name: str


class ConnectionWorkspaceAccess(UTCModel):
    id: uuid.UUID
    slug: str
    name: str
    # Every board in it, including boards created later; boards is then empty.
    all_boards: bool
    boards: list[ConnectionBoard]
    # Whether the person's current role there allows writing, so an edit
    # screen can say where a write scope is paused.
    can_write: bool


class ConnectionRead(UTCModel):
    id: uuid.UUID
    client: ConnectionClient
    # The primary workspace, its named boards and whether the person may
    # write there: for screens that predate several workspaces.
    workspace: ConnectionWorkspace
    boards: list[ConnectionBoard]
    can_write_notes: bool
    # In name order.
    workspaces: list[ConnectionWorkspaceAccess]
    # As stored for the whole connection; each workspace's role decides
    # whether a write scope is in effect there.
    scopes: list[str]
    # authorized: consented, the client has not collected its tokens yet.
    # connected: the client holds live tokens. expired: it let them lapse.
    status: Literal["authorized", "connected", "expired", "revoked"]
    created_at: datetime
    last_used_at: datetime | None
    # Set by the connection's first successful read of a granted board.
    first_board_read_at: datetime | None
    revoked_at: datetime | None


class ConnectionChange(UTCModel):
    """The person widening or narrowing one of their connections. Staying
    connected (offline_access) is not part of it and is kept as it was."""

    workspaces: list[WorkspaceChoice] | None = Field(
        default=None, max_length=MAX_WORKSPACES_PER_GRANT
    )
    # The v1 shape: boards of the connection's one workspace. Never sent with
    # workspaces, and refused once the connection is wider than that.
    board_ids: list[uuid.UUID] | None = Field(
        default=None, max_length=MAX_BOARDS_PER_GRANT
    )
    scopes: list[str] = Field(max_length=16)
