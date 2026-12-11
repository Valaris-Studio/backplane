# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The operations a remote MCP grant can perform. Defined once, here.

The remote MCP service offers a tool only if its name is in this list for the
caller's grant, and every delegated route names the operation it implements,
so what is offered and what is enforced cannot drift apart. An operation
missing here does not exist for a delegated caller, whatever role the person
behind the grant holds.
"""

from collections.abc import Iterable
from dataclasses import dataclass

from app.services.mcp_oauth import scopes


@dataclass(frozen=True)
class DelegatedOperation:
    # Also the name of the MCP tool that performs it.
    name: str
    scope: str


WHOAMI = DelegatedOperation("whoami", scopes.BOARDS_READ)
LIST_WORKSPACES = DelegatedOperation("list_workspaces", scopes.BOARDS_READ)
LIST_BOARDS = DelegatedOperation("list_boards", scopes.BOARDS_READ)
GET_BOARD = DelegatedOperation("get_board", scopes.BOARDS_READ)
SEARCH_CARDS = DelegatedOperation("search_cards", scopes.BOARDS_READ)
GET_CARD = DelegatedOperation("get_card", scopes.BOARDS_READ)
LIST_NOTES = DelegatedOperation("list_notes", scopes.BOARDS_READ)
GET_NOTE = DelegatedOperation("get_note", scopes.BOARDS_READ)
GET_MY_RESOLUTION_CENTER = DelegatedOperation(
    "get_my_resolution_center", scopes.RESOLUTION_READ
)
REQUEST_DECISION = DelegatedOperation("request_decision", scopes.DECISIONS_REQUEST)
GET_DECISION_REQUEST = DelegatedOperation(
    "get_decision_request", scopes.DECISIONS_REQUEST
)
CREATE_NOTE = DelegatedOperation("create_note", scopes.NOTES_WRITE)
CREATE_CARD = DelegatedOperation("create_card", scopes.CARDS_WRITE)
UPDATE_CARD = DelegatedOperation("update_card", scopes.CARDS_WRITE)
MOVE_CARD = DelegatedOperation("move_card", scopes.CARDS_WRITE)
ADD_CARD_PARTICIPANT = DelegatedOperation("add_card_participant", scopes.CARDS_WRITE)

OPERATIONS: tuple[DelegatedOperation, ...] = (
    WHOAMI,
    LIST_WORKSPACES,
    LIST_BOARDS,
    GET_BOARD,
    SEARCH_CARDS,
    GET_CARD,
    LIST_NOTES,
    GET_NOTE,
    GET_MY_RESOLUTION_CENTER,
    REQUEST_DECISION,
    GET_DECISION_REQUEST,
    CREATE_NOTE,
    CREATE_CARD,
    UPDATE_CARD,
    MOVE_CARD,
    ADD_CARD_PARTICIPANT,
)


def allowed_operations(effective_scopes: Iterable[str]) -> list[str]:
    held = set(effective_scopes)
    return [operation.name for operation in OPERATIONS if operation.scope in held]
