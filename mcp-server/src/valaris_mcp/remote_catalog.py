# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The tools the remote MCP resource serves, and whose authority they run on.

The names are the local server's, and so are the implementations of the
reads. What changes is the client they call through: here it is built per
request from the caller's own delegation, reaches only the backend's delegated
routes, and holds nothing of this process's environment. The writes call those
routes directly, since the delegated bodies accept fewer fields than the local
ones send. A tool is offered to a caller only if the backend lists it among the
operations that caller's grant may perform right now.
"""
from __future__ import annotations

import json
import logging
import re
import time
from dataclasses import dataclass, field
from datetime import date
from typing import Annotated, Any, Literal
from urllib.parse import quote, unquote, urlencode, urlsplit

import httpx
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.fastmcp import Context, FastMCP
from mcp.server.lowlevel.server import request_ctx
from mcp.types import ToolAnnotations
from pydantic import Field

# The tool modules register on the local server as they load, and that server
# checks its catalog once all of them have. It has to be imported first, and
# whole: reaching a tool module before it leaves the check running against a
# half-built registry, and the process does not start.
import valaris_mcp.server  # noqa: F401
from valaris_mcp.catalog import TOOL_META
from valaris_mcp.errors import api_error_payload, handle_api_errors
from valaris_mcp.tools import boards, notes, search, workspaces
from valaris_mcp.tools.resolution_center import RESPONDER_REFUSAL_HINTS

logger = logging.getLogger("valaris_mcp.remote")

DELEGATED_PREFIX = "/api/delegated"
DELEGATION_HEADER = "X-Backplane-Delegation"
NOTE_TOOL = "create_note"
CARD_TOOLS = frozenset({"create_card", "update_card", "move_card", "add_card_participant"})
RESOLUTION_TOOL = "get_my_resolution_center"
DECISION_TOOL = "request_decision"
DECISION_TOOLS = frozenset({DECISION_TOOL, "get_decision_request"})
DECISIONS_SCOPE = "decisions:request"
QUESTION_SECTIONS = ("questions", "paused_questions", "sent_questions", "question_history")
_FULL_UUID_LENGTH = 36
_GATE_INSTALLED = "_backplane_grant_gate_installed"

# Ids from the model become backend URL path segments, so each must be what it
# claims to be. _SLUG mirrors the backend's SLUG_FORMAT (app/utils).
_SLUG = re.compile(r"[a-z0-9]+(?:-[a-z0-9]+)*")
_UUID = re.compile(r"[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}")
_UUID_PREFIX = re.compile(r"[0-9a-fA-F-]{1,35}")

READ = ToolAnnotations(
    readOnlyHint=True, destructiveHint=False, idempotentHint=True, openWorldHint=False
)
# Not destructive, and idempotent because the request id makes a retry return
# the note or card already written.
WRITE_ONCE = ToolAnnotations(
    readOnlyHint=False, destructiveHint=False, idempotentHint=True, openWorldHint=False
)
# Destructive because it replaces text a person wrote; idempotent because the
# same values sent twice leave the card as sending them once does.
OVERWRITE = ToolAnnotations(
    readOnlyHint=False, destructiveHint=True, idempotentHint=True, openWorldHint=False
)
# Loses nothing and can be undone, and a repeat changes nothing more.
REVERSIBLE = ToolAnnotations(
    readOnlyHint=False, destructiveHint=False, idempotentHint=True, openWorldHint=False
)

WorkspaceSlug = Annotated[
    str, Field(description="Workspace slug, from list_workspaces.")
]
BoardId = Annotated[str, Field(description="Board UUID or slug, from list_boards.")]
CardId = Annotated[str, Field(description="Card UUID, from get_board or search_cards.")]
# The backend's enums, as literals so each tool's schema lists the values.
CardType = Literal["task", "issue", "feature", "bug"]
Priority = Literal["none", "low", "medium", "high", "urgent"]
ParticipantRole = Literal["hero", "helper", "stakeholder", "viewer"]
ClearableCardField = Literal["status", "labels", "due_date"]

BASE_INSTRUCTIONS = """\
Backplane over a remote connection. You act for the person who authorized \
this connection, in the workspaces and on the boards they chose, and nothing \
else.

Start with list_workspaces, then list_boards for the workspace you need: \
every other tool takes a workspace_slug and a board_id they return. A board \
answers only under the slug of its own workspace. get_board shows a board's \
columns and cards; search_cards finds cards by text or by column_type (for \
example blocked); get_card reads one card. list_notes and get_note read the \
notes people left on a card.

A workspace or board the person did not choose, and anything on it, answers \
as not found. That is how this connection works, not an outage: to reach \
more, the person authorizes it in Backplane.\
"""

NOTE_INSTRUCTIONS = """\


create_note leaves an ordinary note on a card, as the person. Write the \
content as markdown. Always send client_request_id: a UUID you generate once \
for that note. If you are unsure a call went through, call again with the \
same client_request_id and you get the same note back instead of a second \
one. Use a new client_request_id for every new note.\
"""

CARD_INSTRUCTIONS = """\


create_card, update_card, move_card and add_card_participant change cards as \
the person, on the boards of this connection, in the workspaces where \
list_workspaces shows cards:write. Take column_id from get_board. Always send \
client_request_id with create_card: a UUID you generate once per new card, \
sent again unchanged if you retry. update_card changes only the fields you \
send; labels replaces the whole list; use clear to empty status, labels or \
due_date. move_card without a position appends; moving a card to the column \
it is in changes nothing. add_card_participant adds only the person. Deleting \
cards and changing columns or boards are not available.\
"""

RESOLUTION_INSTRUCTIONS = """\


get_my_resolution_center reads the person's resolution center: the asks they \
track from mentions, and approvals waiting in their workspaces, limited to the \
workspaces and boards of this connection. It is read only. To read more of a \
section, call it again with that section, its next_cursor as cursor, and the \
same workspace_slug and status.\
"""

DECISION_INSTRUCTIONS = """\


request_decision asks a workspace member to decide on a card, or on a note on \
a card, as the person, in one call: Backplane sends it at once, records that \
an agent sent it through this connection, and returns its id and a link. It \
needs a member, admin or owner role in that workspace; a viewer cannot send \
one. Name the responder by user id, email or name. When several members \
match, nothing is sent and the error lists them: ask the person which one \
they mean, then call again with that user_id or email. Always send \
client_request_id: a UUID you generate once for that request. If you are \
unsure a call went through, call again with the same client_request_id and \
you get the same request back, with no second notification. Use a new \
client_request_id for every new request. Only the responder answers, signed \
in to Backplane; no tool here answers, declines or closes a request, and \
sending one approves or runs nothing. Read the outcome with \
get_decision_request.\
"""

RESOLUTION_HINT = (
    "Read only: nothing here changes in Backplane. To read more of a section, call "
    "get_my_resolution_center again with that section, its next_cursor as cursor, "
    "and the same workspace_slug and status."
)

ROLE_REFUSAL = (
    "Your role in this workspace does not allow changing cards or notes. "
    "Work in a workspace where list_workspaces shows the permission."
)
# Any role may hold decisions:request to read the requests it received; only
# sending needs a role above viewer, so list_workspaces cannot tell them apart.
DECISION_ROLE_REFUSAL = (
    "Asking people to decide needs a member, admin or owner role in this workspace. "
    "This connection can still read the person's decision requests here. Ask in a "
    "workspace where the person holds such a role."
)

NOTE_REFUSAL = (
    "This connection can read but not leave notes. The person can allow "
    "notes for it in Backplane, under their connected agents."
)
CARD_REFUSAL = (
    "This connection can read but not change cards. The person can allow "
    "card changes for it in Backplane, under their connected agents."
)
RESOLUTION_REFUSAL = (
    "This connection cannot read the person's resolution center. They can "
    "allow it in Backplane, under their connected agents."
)
DECISION_REFUSAL = (
    "This connection cannot ask people to decide. The person can allow "
    "decision requests for it in Backplane, under their connected agents."
)
DECISIONS_NOT_ALLOWED = (
    "Decision requests are not allowed for this connection. The person can "
    "allow them in Backplane, under their connected agents."
)
# Told whether the catalog withheld the tool, or the backend refused it because
# the person removed the permission after this caller listed the tools.
SCOPE_REFUSALS = {
    "notes:write": NOTE_REFUSAL,
    "cards:write": CARD_REFUSAL,
    "resolution:read": RESOLUTION_REFUSAL,
    DECISIONS_SCOPE: DECISION_REFUSAL,
}


class OutsideDelegatedRoutes(ValueError):
    """A backend path built from caller input that would not stay on the
    delegated routes. Never sent: it would carry the service secret and the
    caller's delegation to wherever it points."""

    def __init__(self) -> None:
        super().__init__("Refused: that request would leave the routes this connection may use.")


def path_segment(value: str) -> str:
    """Caller input as exactly one URL path segment: '/', '?', '#' and '%'
    are encoded. Dots are not, so '..' is left to DelegatedClient to refuse."""
    return quote(value, safe="")


def _leaves_its_route(path: str) -> bool:
    # httpx removes dot segments and reads '?' and '#'; the backend's server
    # decodes '%2e%2e' to '..' before routing.
    return (
        "?" in path
        or "#" in path
        or any(unquote(segment) in (".", "..") for segment in path.split("/"))
    )


class DelegatedClient:
    """The backend as one grant sees it: the delegated routes, reached with
    this deployment's service credential plus that caller's delegation."""

    def __init__(self, backend: httpx.AsyncClient, delegation: str):
        self._backend = backend
        self._delegation = delegation
        self._delegated_root = backend.build_request("GET", f"{DELEGATED_PREFIX}/").url.path

    async def _request(self, method: str, path: str, **kwargs) -> httpx.Response:
        if _leaves_its_route(path):
            raise OutsideDelegatedRoutes()
        headers = {**(kwargs.pop("headers", None) or {}), DELEGATION_HEADER: self._delegation}
        request = self._backend.build_request(
            method, f"{DELEGATED_PREFIX}{path}", headers=headers, **kwargs
        )
        if not request.url.path.startswith(self._delegated_root):
            raise OutsideDelegatedRoutes()
        response = await self._backend.send(request)
        response.raise_for_status()
        return response

    async def get(self, path: str, *, headers: dict[str, str] | None = None, **params):
        response = await self._request("GET", path, params=params or None, headers=headers)
        return response.json()

    async def post(self, path: str, body: dict | None = None):
        return (await self._request("POST", path, json=body)).json()

    async def patch(self, path: str, body: dict):
        return (await self._request("PATCH", path, json=body)).json()

    async def put(self, path: str, body: dict):
        return (await self._request("PUT", path, json=body)).json()

    async def request_raw(self, method: str, path: str, **kwargs) -> httpx.Response:
        return await self._request(method, path, **kwargs)

    def ws(self, slug: str) -> str:
        return f"/workspaces/{path_segment(slug)}"

    def board(self, slug: str, board_id: str) -> str:
        return f"{self.ws(slug)}/boards/{path_segment(board_id)}"


@dataclass
class RemoteContext:
    """One request's caller. Built when the request arrives and dropped when
    it ends: nothing here outlives or is shared between requests."""

    client: DelegatedClient
    offered: frozenset[str]
    grant_id: str = "-"
    workspace_slugs: frozenset[str] = field(default_factory=frozenset)
    client_host: str = "-"
    outcome: str = "ok"
    foreign_tools: frozenset[str] = field(default_factory=frozenset)


def caller_context(backend: httpx.AsyncClient, tool_names: frozenset[str]) -> RemoteContext:
    access = get_access_token()
    claims = (access.claims or {}) if access is not None else {}
    offered = frozenset(claims.get("operations", [])) & tool_names
    return RemoteContext(
        client=DelegatedClient(backend, claims.get("delegation", "")),
        offered=offered,
        grant_id=str(claims.get("grant_id", "-")),
        workspace_slugs=frozenset(
            workspace["slug"]
            for workspace in claims.get("workspaces", [])
            if workspace.get("slug")
        ),
        client_host=urlsplit(access.client_id).hostname or access.client_id
        if access is not None
        else "-",
        foreign_tools=frozenset(TOOL_META) - offered,
    )


def instructions_for(offered: frozenset[str]) -> str:
    return (
        BASE_INSTRUCTIONS
        + (NOTE_INSTRUCTIONS if NOTE_TOOL in offered else "")
        + (CARD_INSTRUCTIONS if offered & CARD_TOOLS else "")
        + (RESOLUTION_INSTRUCTIONS if RESOLUTION_TOOL in offered else "")
        + (DECISION_INSTRUCTIONS if DECISION_TOOL in offered else "")
    )


def _current() -> RemoteContext | None:
    try:
        context = request_ctx.get().lifespan_context
    except LookupError:
        return None
    return context if isinstance(context, RemoteContext) else None


def install_grant_gate(server: FastMCP, tool_names: frozenset[str]) -> None:
    """List and run only what the current caller's grant allows, and keep a
    record of every call. Installed once; the caller is resolved per request,
    so one caller's catalog can never answer another's."""
    manager = server._tool_manager
    if getattr(manager, _GATE_INSTALLED, False):
        return
    setattr(manager, _GATE_INSTALLED, True)
    list_registered, call_registered = manager.list_tools, manager.call_tool

    def offered_tools():
        current = _current()
        offered = current.offered if current is not None else frozenset()
        return [tool for tool in list_registered() if tool.name in offered]

    async def gated(name, arguments, **kwargs):
        current = _current()
        started = time.monotonic()
        outcome = "denied"
        try:
            if current is None or name not in current.offered:
                raise PermissionError(json.dumps(_refusal(name, tool_names)))
            result = await call_registered(name, arguments, **kwargs)
            outcome = current.outcome
            return result
        except PermissionError:
            raise
        except BaseException:
            outcome = "failed"
            raise
        finally:
            # Identifiers and an outcome. Arguments and results are board
            # content and never belong in a log.
            logger.info(
                "mcp remote tool=%s grant=%s client=%s outcome=%s ms=%d",
                name if name in tool_names else "unknown",
                current.grant_id if current else "-",
                current.client_host if current else "-",
                outcome,
                (time.monotonic() - started) * 1000,
            )

    manager.list_tools = offered_tools
    manager.call_tool = gated


def _refusal(name: str, tool_names: frozenset[str]) -> dict[str, Any]:
    if name == NOTE_TOOL:
        message = NOTE_REFUSAL
    elif name in CARD_TOOLS:
        message = CARD_REFUSAL
    elif name == RESOLUTION_TOOL:
        message = RESOLUTION_REFUSAL
    elif name in DECISION_TOOLS:
        message = DECISION_REFUSAL
    elif name in tool_names:
        message = "This connection is not allowed to use this tool."
    else:
        message = "This tool is not available on a remote connection."
    return {"error": True, "error_code": "tool_not_available", "tool": name, "message": message}


def _mentions(text: str, tool_names: frozenset[str]) -> bool:
    return any(re.search(rf"\b{re.escape(name)}\b", text) for name in tool_names)


def _without_foreign_hints(value: Any, foreign_tools: frozenset[str]) -> Any:
    """Drop advice that points at tools this caller does not have. The local
    implementations write their hints for the full local catalog."""
    if isinstance(value, dict):
        return {
            key: _without_foreign_hints(item, foreign_tools)
            for key, item in value.items()
            if not (
                key == "_hint" and isinstance(item, str) and _mentions(item, foreign_tools)
            )
        }
    if isinstance(value, list):
        return [_without_foreign_hints(item, foreign_tools) for item in value]
    return value


def _for_remote(text: str, ctx: Context) -> str:
    """A local implementation's answer, made true for this caller."""
    current: RemoteContext = ctx.request_context.lifespan_context
    try:
        payload = json.loads(text)
    except ValueError:
        return text
    if isinstance(payload, dict) and payload.get("error") is True:
        status = payload.get("status")
        current.outcome = f"error_{status}" if status else "error"
        if status == 401:
            payload["message"] = (
                "This connection is no longer authorized: it was revoked or the "
                "person lost access. They can connect Backplane again from this agent."
            )
        refusal_params = payload.get("error_params")
        if status == 403 and isinstance(refusal_params, dict):
            scope_refusal = SCOPE_REFUSALS.get(str(refusal_params.get("scope")))
            # The grant allows the write, but the person's role in this one
            # workspace does not; other workspaces of the grant may.
            if refusal_params.get("reason") == "role":
                payload["message"] = (
                    DECISION_ROLE_REFUSAL
                    if refusal_params.get("scope") == DECISIONS_SCOPE
                    else ROLE_REFUSAL
                )
            elif payload.get("error_code") == "insufficient_scope" and scope_refusal:
                payload["message"] = scope_refusal
        return json.dumps(payload, indent=2, default=str)
    return json.dumps(
        _without_foreign_hints(payload, current.foreign_tools), indent=2, default=str
    )


def _client(ctx: Context) -> DelegatedClient:
    return ctx.request_context.lifespan_context.client


def _invalid_argument(argument: str, expected: str) -> str:
    return json.dumps(
        {
            "error": True,
            "error_code": "invalid_argument",
            "argument": argument,
            "message": f"{argument} must be {expected}.",
        },
        indent=2,
    )


def _check_where(ctx: Context, workspace_slug: str, board_id: str | None = None) -> str | None:
    """A tool error for a workspace or board reference that cannot be one."""
    granted_slugs = ctx.request_context.lifespan_context.workspace_slugs
    # The grant's own slugs as the backend gave them: older workspaces predate
    # the slug rule and still resolve.
    if not (_SLUG.fullmatch(workspace_slug) or workspace_slug in granted_slugs):
        return _invalid_argument("workspace_slug", "a workspace slug, as list_workspaces gives it")
    if board_id is not None and not (_UUID.fullmatch(board_id) or _SLUG.fullmatch(board_id)):
        return _invalid_argument("board_id", "a board UUID or slug, as list_boards gives it")
    return None


def _check_id(argument: str, value: str | None, *, prefix_allowed: bool = False) -> str | None:
    """A tool error for a card, note or column id that cannot be one."""
    if value is None or _UUID.fullmatch(value):
        return None
    if prefix_allowed and _UUID_PREFIX.fullmatch(value):
        return None
    return _invalid_argument(
        argument, "a UUID or its first characters" if prefix_allowed else "a UUID"
    )


def _given(**fields: Any) -> dict[str, Any]:
    return {name: value for name, value in fields.items() if value is not None}


def _card_url(public_url: str, workspace_slug: str, board_id: str, card_id: str) -> str:
    return (
        f"{public_url}/{path_segment(workspace_slug)}/boards/{path_segment(board_id)}"
        f"/kanban?card={path_segment(card_id)}"
    )


def _card_receipt(
    public_url: str,
    workspace_slug: str,
    board_id: str,
    card: dict[str, Any],
    outcome: dict[str, Any],
    hint: str,
) -> str:
    """What a card write did, in a few fields: the card's content stays in
    Backplane, where card_url points."""
    board_id = card.get("board_id") or board_id
    return json.dumps(
        {
            "id": card["id"],
            "title": card.get("title"),
            "board_id": board_id,
            "column_id": card.get("column_id"),
            "column_name": card.get("column_name"),
            "status": card.get("status"),
            **outcome,
            "card_url": _card_url(public_url, workspace_slug, board_id, card["id"]),
            "_hint": hint,
        },
        indent=2,
        default=str,
    )


async def _read_by_id_or_prefix(client: DelegatedClient, collection: str, id_or_prefix: str):
    full_id = id_or_prefix
    if len(id_or_prefix) < _FULL_UUID_LENGTH:
        full_id = (await client.get(f"{collection}/resolve", prefix=id_or_prefix))["id"]
    return await client.get(f"{collection}/{path_segment(full_id)}", format="markdown")


def _watch_url(public_url: str, watch: dict[str, Any]) -> str | None:
    workspace_slug, source = watch["workspace"], watch["source"]
    # The backend leaves out a board_id that is None: a note can live on the
    # workspace, outside any board.
    board_id = source.get("board_id")
    if source.get("entity_type") == "card" and board_id:
        return _card_url(public_url, workspace_slug, board_id, source["entity_id"])
    if source.get("entity_type") == "note":
        if board_id:
            return (
                f"{public_url}/{path_segment(workspace_slug)}/boards/{path_segment(board_id)}"
                "/notes"
            )
        return f"{public_url}/{path_segment(workspace_slug)}/notes"
    return None


def _compact_watches(public_url: str, section: dict[str, Any]) -> dict[str, Any]:
    if section.get("status") == "unavailable":
        return section
    return {
        "status": section.get("status"),
        "total": section.get("total"),
        "next_cursor": section.get("next_cursor"),
        "items": [
            {
                "id": watch["id"],
                "workspace": watch["workspace"],
                "title": watch.get("current_title"),
                "label": watch.get("label"),
                "annotation": watch.get("annotation"),
                "selection": watch.get("selection"),
                "needs_review": watch.get("needs_review"),
                "status": watch.get("status"),
                "created_at": watch.get("created_at"),
                "url": _watch_url(public_url, watch),
            }
            for watch in section.get("items", [])
        ],
    }


def _compact_approvals(public_url: str, section: dict[str, Any]) -> dict[str, Any]:
    if section.get("status") == "unavailable":
        return section
    return {
        "status": section.get("status"),
        "next_cursor": section.get("next_cursor"),
        "items": [
            {
                "approval_id": approval["approval_id"],
                "workspace": approval["workspace"],
                "category": approval.get("category"),
                "description": approval.get("description"),
                "created_at": approval.get("created_at"),
                "url": f"{public_url}/{path_segment(approval['workspace'])}/approvals",
            }
            for approval in section.get("items", [])
        ],
    }


def _decision_url(public_url: str, decision: dict[str, Any]) -> str:
    """The request in the person's Resolution center, linked as the backend
    links it. A note on the workspace has no board."""
    workspace_slug = decision["workspace"]
    where = (
        {"board": decision["board_id"]}
        if decision.get("board_id")
        else {"source_scope": "workspace"}
    )
    query = urlencode(
        {"workspace": workspace_slug, **where, "question": decision["id"], "scope": workspace_slug}
    )
    return f"{public_url}/-/resolution-center?{query}"


def _compact_decision(public_url: str, decision: dict[str, Any]) -> dict[str, Any]:
    return {
        "id": decision["id"],
        "workspace": decision["workspace"],
        "board_id": decision.get("board_id"),
        "question": decision.get("question"),
        "sender_name": decision.get("sender_name"),
        "responder_name": decision.get("responder_name"),
        "origin": decision.get("origin"),
        "requested_via": decision.get("requested_via"),
        "source_type": decision.get("source_type"),
        "source_title": decision.get("source_title"),
        "sent_at": decision.get("sent_at"),
        "outcome": decision.get("outcome"),
        "answer": decision.get("answer"),
        "resolution_note": decision.get("resolution_note"),
        "responded_at": decision.get("responded_at"),
        "url": _decision_url(public_url, decision),
    }


def _compact_questions(public_url: str, section: dict[str, Any]) -> dict[str, Any]:
    # A connection without decisions:request is told how to get them.
    if section.get("status") == "unsupported":
        return {"status": "unsupported", "_hint": DECISIONS_NOT_ALLOWED}
    if section.get("status") == "unavailable":
        return section
    return {
        "status": section.get("status"),
        "total": section.get("total"),
        "next_cursor": section.get("next_cursor"),
        "items": [_compact_decision(public_url, item) for item in section.get("items", [])],
    }


def _compact_center(public_url: str, center: dict[str, Any]) -> dict[str, Any]:
    """The resolution center as an agent reads it: each item's words and a
    Backplane page, without the backend's routes or revisions. A section the
    backend left out stays out."""
    compact: dict[str, Any] = {"checked_at": center.get("checked_at")}
    for name in QUESTION_SECTIONS:
        if name in center:
            compact[name] = _compact_questions(public_url, center[name])
    if "watches" in center:
        compact["watches"] = _compact_watches(public_url, center["watches"])
    if "approvals" in center:
        compact["approvals"] = _compact_approvals(public_url, center["approvals"])
    compact["_hint"] = RESOLUTION_HINT
    return compact


def register_tools(server: FastMCP, public_url: str) -> frozenset[str]:
    """Register the remote catalog on `server` and return its tool names."""

    def tool(title: str, annotations: ToolAnnotations = READ):
        return server.tool(title=title, annotations=annotations, structured_output=False)

    @tool("Who am I")
    async def whoami(ctx: Context) -> str:
        """The person this connection acts for: id, email and name."""
        return _for_remote(await workspaces.whoami(ctx=ctx), ctx)

    @tool("List workspaces")
    async def list_workspaces(ctx: Context) -> str:
        """The workspaces this connection covers, and what it may change in each.
        Their slugs scope every other tool."""
        return _for_remote(await workspaces.list_workspaces(ctx=ctx), ctx)

    @tool("List boards")
    async def list_boards(workspace_slug: WorkspaceSlug, ctx: Context) -> str:
        """The boards the person chose for this connection in one workspace."""
        if refused := _check_where(ctx, workspace_slug):
            return _for_remote(refused, ctx)
        return _for_remote(await boards.list_boards(workspace_slug, ctx=ctx), ctx)

    @tool("Get board")
    async def get_board(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        ctx: Context,
        summary_only: Annotated[
            bool, Field(description="Per-column counts only, no cards.")
        ] = False,
        titles_only: Annotated[
            bool,
            Field(description="Cards slimmed to id, title, status, priority, type and labels."),
        ] = False,
    ) -> str:
        """A board with its columns and cards. On a large board pass summary_only or titles_only."""
        if refused := _check_where(ctx, workspace_slug, board_id):
            return _for_remote(refused, ctx)
        return _for_remote(
            await boards.get_board(
                workspace_slug, board_id, summary_only=summary_only,
                titles_only=titles_only, ctx=ctx,
            ),
            ctx,
        )

    @tool("Search cards")
    async def search_cards(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        ctx: Context,
        q: Annotated[
            str | None, Field(description="Text to match in titles and descriptions.")
        ] = None,
        priority: Annotated[
            str | None, Field(description="none, low, medium, high or urgent.")
        ] = None,
        card_type: Annotated[
            str | None, Field(description="task, issue, feature or bug.")
        ] = None,
        status: Annotated[str | None, Field(description="Exact status label.")] = None,
        label: Annotated[str | None, Field(description="Cards carrying this label.")] = None,
        has_assignee: Annotated[
            bool | None,
            Field(description="True for cards with a responsible person, False for unassigned."),
        ] = None,
        column_id: Annotated[str | None, Field(description="Column UUID, from get_board.")] = None,
        column_type: Annotated[
            str | None, Field(description="backlog, active, review, done or blocked.")
        ] = None,
        exclude_column_type: Annotated[
            str | None, Field(description="Leave out columns of this type.")
        ] = None,
        include_untyped: Annotated[
            bool | None, Field(description="Include columns with no type. Default true.")
        ] = None,
        overdue: Annotated[
            bool | None, Field(description="True for cards past their due date.")
        ] = None,
        summary_only: Annotated[
            bool,
            Field(description="Leave out descriptions. Use it to browse, then get_card."),
        ] = False,
        limit: Annotated[int, Field(description="1 to 100.", ge=1, le=100)] = 50,
    ) -> str:
        """Find cards on one board by text and filters, for example column_type=blocked."""
        if refused := _check_where(ctx, workspace_slug, board_id) or _check_id(
            "column_id", column_id
        ):
            return _for_remote(refused, ctx)
        return _for_remote(
            await search.search_cards(
                workspace_slug, board_id, q=q, priority=priority, card_type=card_type,
                status=status, label=label, has_assignee=has_assignee,
                column_id=column_id, column_type=column_type,
                exclude_column_type=exclude_column_type, include_untyped=include_untyped,
                overdue=overdue, summary_only=summary_only, limit=limit, ctx=ctx,
            ),
            ctx,
        )

    @tool("Get card")
    async def get_card(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        card_id: Annotated[
            str, Field(description="Card UUID, or the first 4 or more characters of it.")
        ],
        ctx: Context,
    ) -> str:
        """One card, with its description as markdown."""
        if refused := _check_where(ctx, workspace_slug, board_id) or _check_id(
            "card_id", card_id, prefix_allowed=True
        ):
            return _for_remote(refused, ctx)

        @handle_api_errors
        async def read() -> str:
            client = _client(ctx)
            cards = f"{client.board(workspace_slug, board_id)}/cards"
            card = await _read_by_id_or_prefix(client, cards, card_id)
            return json.dumps(card, indent=2, default=str)

        return _for_remote(await read(), ctx)

    @tool("List notes")
    async def list_notes(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        ctx: Context,
        card_id: Annotated[
            str | None, Field(description="Only the notes on this card (UUID).")
        ] = None,
        q: Annotated[
            str | None, Field(description="Text to match in titles and bodies.")
        ] = None,
        summary_only: Annotated[
            bool, Field(description="Titles and previews only, no bodies.")
        ] = True,
        limit: Annotated[int, Field(description="Page size, 1 to 100.", ge=1, le=100)] = 25,
        offset: Annotated[
            int, Field(description="Where to start; follow next_offset.", ge=0)
        ] = 0,
    ) -> str:
        """The notes people left on cards of one board, a page at a time."""
        if refused := _check_where(ctx, workspace_slug, board_id) or _check_id(
            "card_id", card_id
        ):
            return _for_remote(refused, ctx)
        return _for_remote(
            await notes.list_notes(
                workspace_slug, board_id=board_id, card_id=card_id,
                summary_only=summary_only, q=q, limit=limit, offset=offset, ctx=ctx,
            ),
            ctx,
        )

    @tool("Get note")
    async def get_note(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        note_id: Annotated[
            str, Field(description="Note UUID, or the first 4 or more characters of it.")
        ],
        ctx: Context,
    ) -> str:
        """One note left on a card, with its body as markdown."""
        if refused := _check_where(ctx, workspace_slug, board_id) or _check_id(
            "note_id", note_id, prefix_allowed=True
        ):
            return _for_remote(refused, ctx)

        @handle_api_errors
        async def read() -> str:
            client = _client(ctx)
            notes_path = f"{client.board(workspace_slug, board_id)}/notes"
            note = await _read_by_id_or_prefix(client, notes_path, note_id)
            return json.dumps(note, indent=2, default=str)

        return _for_remote(await read(), ctx)

    @tool("Get my resolution center")
    async def get_my_resolution_center(
        ctx: Context,
        workspace_slug: Annotated[
            str | None,
            Field(description="Only this workspace, a slug from list_workspaces."),
        ] = None,
        status: Annotated[
            Literal["active", "closed"],
            Field(description="Tracked asks still open (active) or closed."),
        ] = "active",
        section: Annotated[
            Literal[
                "watches",
                "approvals",
                "questions",
                "paused_questions",
                "sent_questions",
                "question_history",
            ]
            | None,
            Field(
                description=(
                    "Only this section. Required with cursor. questions wait for the "
                    "person's answer, paused_questions are on frozen boards, "
                    "sent_questions are theirs still open, question_history is closed."
                )
            ),
        ] = None,
        cursor: Annotated[
            str | None, Field(description="A section's next_cursor, to read its next page.")
        ] = None,
        limit: Annotated[
            int, Field(description="Items per section, 1 to 100.", ge=1, le=100)
        ] = 20,
    ) -> str:
        """The person's resolution center: the asks they track from mentions,
        the approvals waiting in their workspaces and, when this connection may
        ask people to decide, the decision requests they received or sent. Read
        only."""
        if cursor is not None and section is None:
            return _for_remote(
                _invalid_argument("section", "the section the cursor continues"), ctx
            )
        if workspace_slug is not None and (refused := _check_where(ctx, workspace_slug)):
            return _for_remote(refused, ctx)

        @handle_api_errors
        async def read() -> str:
            center = await _client(ctx).get(
                "/me/resolution-center",
                status=status,
                limit=limit,
                **_given(workspace=workspace_slug, section=section, cursor=cursor),
            )
            return json.dumps(_compact_center(public_url, center), indent=2, default=str)

        return _for_remote(await read(), ctx)

    @tool("Request decision", WRITE_ONCE)
    async def request_decision(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        source_type: Annotated[
            Literal["card", "note"],
            Field(description="What the person decides on: a card, or a note on a card."),
        ],
        source_id: Annotated[
            str, Field(description="UUID of the card or note, from get_board or list_notes.")
        ],
        responder: Annotated[
            str,
            Field(
                description="Who decides: a workspace member's user id, email or name.",
                min_length=1,
                max_length=320,
            ),
        ],
        question: Annotated[
            str,
            Field(
                description="What they decide, up to 4000 characters.",
                min_length=1,
                max_length=4000,
            ),
        ],
        client_request_id: Annotated[
            str,
            Field(
                description=(
                    "A UUID you generate once for this request. If you retry, send the "
                    "same value: you get the same request back and no one is notified again."
                )
            ),
        ],
        ctx: Context,
    ) -> str:
        """Ask a workspace member to decide on a card or a note on it, as the
        person, in one call. Only the responder answers, signed in to
        Backplane; sending approves or runs nothing."""
        if refused := (
            _check_where(ctx, workspace_slug, board_id)
            or _check_id("source_id", source_id)
            or _check_id("client_request_id", client_request_id)
        ):
            return _for_remote(refused, ctx)

        @handle_api_errors
        async def send() -> str:
            client = _client(ctx)
            try:
                response = await client.request_raw(
                    "POST",
                    f"{client.board(workspace_slug, board_id)}/decision-requests",
                    json={
                        "source_type": source_type,
                        "source_id": source_id,
                        "responder": responder,
                        "question": question,
                        "client_request_id": client_request_id,
                    },
                )
            except httpx.HTTPStatusError as error:
                refusal = api_error_payload(error)
                hint = RESPONDER_REFUSAL_HINTS.get(refusal.get("error_code"))
                if hint is None:
                    raise
                refusal["_hint"] = hint
                return json.dumps(refusal, indent=2, default=str)
            decision = response.json()
            responder_name = decision.get("responder_name") or "the responder"
            already_sent = decision.get("delivery") == "already_sent"
            return json.dumps(
                {
                    "id": decision["id"],
                    "question": decision.get("question"),
                    "responder_name": decision.get("responder_name"),
                    "sender_name": decision.get("sender_name"),
                    "requested_via": decision.get("requested_via"),
                    "source_type": decision.get("source_type"),
                    "source_title": decision.get("source_title"),
                    "outcome": decision.get("outcome"),
                    "delivery": decision.get("delivery"),
                    "url": _decision_url(public_url, decision),
                    "_hint": (
                        f"This request was already sent to {responder_name}: nothing new "
                        "was sent and no one was notified again. Read the outcome with "
                        f"get_decision_request, request_id {decision['id']}."
                        if already_sent
                        else f"Sent to {responder_name}, as the person. Only they can "
                        "answer, signed in to Backplane at url. Read the outcome later "
                        f"with get_decision_request, request_id {decision['id']}."
                    ),
                },
                indent=2,
                default=str,
            )

        return _for_remote(await send(), ctx)

    @tool("Get decision request")
    async def get_decision_request(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        request_id: Annotated[
            str, Field(description="Decision request UUID, as request_decision returned it.")
        ],
        ctx: Context,
    ) -> str:
        """One decision request the person sent or received on this board, with
        its outcome and answer once given. Read only."""
        if refused := _check_where(ctx, workspace_slug, board_id) or _check_id(
            "request_id", request_id
        ):
            return _for_remote(refused, ctx)

        @handle_api_errors
        async def read() -> str:
            client = _client(ctx)
            decision = await client.get(
                f"{client.board(workspace_slug, board_id)}/decision-requests/"
                f"{path_segment(request_id)}"
            )
            compact = _compact_decision(public_url, decision)
            if compact["outcome"] is None:
                compact["_hint"] = (
                    "Not answered yet. Only the responder answers, signed in to Backplane."
                )
            return json.dumps(compact, indent=2, default=str)

        return _for_remote(await read(), ctx)

    @tool("Create note", WRITE_ONCE)
    async def create_note(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        card_id: Annotated[str, Field(description="UUID of the card the note belongs to.")],
        title: Annotated[str, Field(description="Note title, up to 500 characters.")],
        client_request_id: Annotated[
            str,
            Field(
                description=(
                    "A UUID you generate once for this note. If you retry, send the "
                    "same value: you get the same note back instead of a second one."
                )
            ),
        ],
        ctx: Context,
        content: Annotated[str, Field(description="The note's body, as markdown.")] = "",
    ) -> str:
        """Leave an ordinary note on a card, as the person, exactly once."""
        if refused := _check_where(ctx, workspace_slug, board_id) or _check_id(
            "card_id", card_id
        ):
            return _for_remote(refused, ctx)

        @handle_api_errors
        async def save() -> str:
            client = _client(ctx)
            response = await client.request_raw(
                "POST",
                f"{client.board(workspace_slug, board_id)}/notes",
                json={
                    "title": title,
                    "content": content,
                    "card_id": card_id,
                    "client_request_id": client_request_id,
                },
            )
            note = response.json()
            already_saved = response.status_code == 200
            return json.dumps(
                {
                    "id": note["id"],
                    "title": note["title"],
                    "board_id": note["board_id"],
                    "card_id": note["card_id"],
                    "saved": "already_saved" if already_saved else "created",
                    "card_url": _card_url(
                        public_url, workspace_slug, note["board_id"], note["card_id"]
                    ),
                    "_hint": (
                        "This request id had already saved this note; nothing new was written."
                        if already_saved
                        else "Saved on the card. The person sees it in Backplane at card_url."
                    ),
                },
                indent=2,
                default=str,
            )

        return _for_remote(await save(), ctx)

    @tool("Create card", WRITE_ONCE)
    async def create_card(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        column_id: Annotated[
            str, Field(description="UUID of the column the card starts in, from get_board.")
        ],
        title: Annotated[str, Field(description="Card title, up to 500 characters.")],
        client_request_id: Annotated[
            str,
            Field(
                description=(
                    "A UUID you generate once for this card. If you retry, send the "
                    "same value: you get the same card back instead of a second one."
                )
            ),
        ],
        ctx: Context,
        description: Annotated[
            str, Field(description="The card's description, as markdown.")
        ] = "",
        card_type: Annotated[CardType, Field(description="The kind of card.")] = "task",
        priority: Annotated[Priority, Field(description="How urgent the card is.")] = "none",
        status: Annotated[
            str | None, Field(description="A short state label, up to 255 characters.")
        ] = None,
        labels: Annotated[list[str] | None, Field(description="Label strings.")] = None,
        due_date: Annotated[date | None, Field(description="Due date, YYYY-MM-DD.")] = None,
    ) -> str:
        """Create a card in a column, as the person, exactly once."""
        if refused := _check_where(ctx, workspace_slug, board_id) or _check_id(
            "column_id", column_id
        ):
            return _for_remote(refused, ctx)

        @handle_api_errors
        async def save() -> str:
            client = _client(ctx)
            response = await client.request_raw(
                "POST",
                f"{client.board(workspace_slug, board_id)}/cards",
                json={
                    "title": title,
                    "column_id": column_id,
                    "description": description,
                    "card_type": card_type,
                    "priority": priority,
                    **_given(
                        status=status,
                        labels=labels,
                        due_date=due_date.isoformat() if due_date else None,
                    ),
                    "client_request_id": client_request_id,
                },
            )
            already_saved = response.status_code == 200
            return _card_receipt(
                public_url,
                workspace_slug,
                board_id,
                response.json(),
                {"saved": "already_saved" if already_saved else "created"},
                "This request id had already created this card; nothing new was written. "
                "This is the card as it is now."
                if already_saved
                else "Created on the board. The person sees it in Backplane at card_url.",
            )

        return _for_remote(await save(), ctx)

    @tool("Update card", OVERWRITE)
    async def update_card(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        card_id: CardId,
        ctx: Context,
        title: Annotated[str | None, Field(description="New title, up to 500 characters.")] = None,
        description: Annotated[
            str | None,
            Field(description="New description, as markdown. An empty string clears it."),
        ] = None,
        status: Annotated[
            str | None, Field(description="New short state label. To remove it, use clear.")
        ] = None,
        priority: Annotated[Priority | None, Field(description="New priority.")] = None,
        labels: Annotated[
            list[str] | None,
            Field(description="Replaces the whole label list. To remove every label, use clear."),
        ] = None,
        card_type: Annotated[CardType | None, Field(description="New kind of card.")] = None,
        due_date: Annotated[
            date | None, Field(description="New due date, YYYY-MM-DD. To remove it, use clear.")
        ] = None,
        clear: Annotated[
            list[ClearableCardField] | None,
            Field(description="Fields to empty. Do not also send a new value for them."),
        ] = None,
    ) -> str:
        """Change a card's fields, as the person. Only the fields you send change."""
        if refused := _check_where(ctx, workspace_slug, board_id) or _check_id("card_id", card_id):
            return _for_remote(refused, ctx)

        @handle_api_errors
        async def save() -> str:
            client = _client(ctx)
            answer = await client.patch(
                f"{client.board(workspace_slug, board_id)}/cards/{path_segment(card_id)}",
                _given(
                    title=title,
                    description=description,
                    status=status,
                    priority=priority,
                    labels=labels,
                    card_type=card_type,
                    due_date=due_date.isoformat() if due_date else None,
                    clear=clear or None,
                ),
            )
            changed = answer["changed"]
            return _card_receipt(
                public_url,
                workspace_slug,
                board_id,
                answer["card"],
                {"changed": changed},
                "Saved. The person sees the change in Backplane at card_url."
                if changed
                else "The card already had these values; nothing was written.",
            )

        return _for_remote(await save(), ctx)

    @tool("Move card", REVERSIBLE)
    async def move_card(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        card_id: CardId,
        column_id: Annotated[
            str,
            Field(
                description="UUID of the column to move the card to, on the same board, from get_board."
            ),
        ],
        ctx: Context,
        position: Annotated[
            float | None,
            Field(
                description=(
                    "Where in that column: a number between the positions of the two "
                    "cards it goes between, from get_board. Omit to put it at the end."
                ),
                allow_inf_nan=False,
            ),
        ] = None,
    ) -> str:
        """Move a card to a column of the same board, as the person."""
        if refused := (
            _check_where(ctx, workspace_slug, board_id)
            or _check_id("card_id", card_id)
            or _check_id("column_id", column_id)
        ):
            return _for_remote(refused, ctx)

        @handle_api_errors
        async def save() -> str:
            client = _client(ctx)
            answer = await client.patch(
                f"{client.board(workspace_slug, board_id)}/cards/{path_segment(card_id)}/move",
                {"column_id": column_id, **_given(position=position)},
            )
            moved = answer["moved"]
            return _card_receipt(
                public_url,
                workspace_slug,
                board_id,
                answer["card"],
                {"moved": moved},
                "Moved. The person sees it in Backplane at card_url."
                if moved
                else "The card was already there; nothing changed.",
            )

        return _for_remote(await save(), ctx)

    @tool("Add card participant", REVERSIBLE)
    async def add_card_participant(
        workspace_slug: WorkspaceSlug,
        board_id: BoardId,
        card_id: CardId,
        ctx: Context,
        role: Annotated[
            ParticipantRole,
            Field(
                description=(
                    "How the person takes part: hero (responsible for the card), "
                    "helper, stakeholder or viewer."
                )
            ),
        ] = "hero",
    ) -> str:
        """Add the person this connection acts for to a card. No one else can be added."""
        if refused := _check_where(ctx, workspace_slug, board_id) or _check_id("card_id", card_id):
            return _for_remote(refused, ctx)

        @handle_api_errors
        async def save() -> str:
            client = _client(ctx)
            participation = await client.put(
                f"{client.board(workspace_slug, board_id)}/cards/{path_segment(card_id)}"
                "/participants/me",
                {"role": role},
            )
            role_held = participation["role"]
            added = participation["added"]
            return json.dumps(
                {
                    "card_id": participation.get("card_id", card_id),
                    "role": role_held,
                    "added": added,
                    "card_url": _card_url(
                        public_url,
                        workspace_slug,
                        participation.get("board_id") or board_id,
                        card_id,
                    ),
                    "_hint": f"The person is now on this card as {role_held}."
                    if added
                    else f"The person was already on this card as {role_held}; nothing changed.",
                },
                indent=2,
                default=str,
            )

        return _for_remote(await save(), ctx)

    return frozenset(tool.name for tool in server._tool_manager.list_tools())
