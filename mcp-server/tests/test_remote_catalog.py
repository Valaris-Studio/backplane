# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The remote catalog: the project tools a grant may use, served with the
caller's own delegation on every backend call and nothing from this process's
environment."""
from __future__ import annotations

import json
import logging
import uuid

import anyio
import httpx
import pytest

from valaris_mcp.remote import RemoteSettings, build_remote_server
from valaris_mcp.remote_catalog import DelegatedClient, OutsideDelegatedRoutes, path_segment

pytestmark = pytest.mark.anyio

PUBLIC_URL = "https://backplane.test"
RESOURCE_URL = f"{PUBLIC_URL}/mcp"
API_URL = "http://backend.internal:8000"
SERVICE_SECRET = "test-remote-mcp-service-secret-0123456789abcdef"
HEADERS = {"Accept": "application/json, text/event-stream"}

READS = [
    "whoami",
    "list_workspaces",
    "list_boards",
    "get_board",
    "search_cards",
    "get_card",
    "list_notes",
    "get_note",
]
CARD_TOOLS = ["create_card", "update_card", "move_card", "add_card_participant"]
RESOLUTION_TOOL = "get_my_resolution_center"
DECISION_TOOLS = ["request_decision", "get_decision_request"]
BOARD_ID = "0b0a2d00-0000-4000-8000-000000000001"
BOARD_SLUG = "pilot"
CARD_ID = "0c0a2d00-0000-4000-8000-000000000002"
NOTE_ID = "0d0a2d00-0000-4000-8000-000000000003"
TODO_COLUMN_ID = "0e0a2d00-0000-4000-8000-000000000004"
DOING_COLUMN_ID = "0e0a2d00-0000-4000-8000-000000000005"
INTROSPECTION_PATH = "/api/internal/mcp/introspect"


class Caller:
    def __init__(
        self,
        name: str,
        operations: list[str],
        slug: str | None = None,
        *,
        more_slugs: tuple[str, ...] = (),
        older_backend: bool = False,
    ):
        self.name = name
        # Shaped as the backend mints them: the prefix, then token_urlsafe(32).
        self.token = "bpm_at_" + name.ljust(43, "0")
        self.delegation = f"delegation-of-{name}"
        self.operations = operations
        self.slug = slug or f"{name}-space"
        self.slugs = [self.slug, *more_slugs]
        # A backend from before several workspaces per grant describes only
        # the one it knows, under "workspace".
        self.older_backend = older_backend

    def described(self) -> dict:
        scope = " ".join(
            ["boards:read"]
            + (["notes:write"] if "create_note" in self.operations else [])
            + (["cards:write"] if set(CARD_TOOLS) & set(self.operations) else [])
            + (["resolution:read"] if RESOLUTION_TOOL in self.operations else [])
            + (["decisions:request"] if "request_decision" in self.operations else [])
        )
        described = {
            "active": True,
            "sub": f"user-{self.name}",
            "client_id": "https://agent.example/oauth/client.json",
            "client_name": "Example CLI Agent",
            "grant_id": f"grant-of-{self.name}",
            "aud": RESOURCE_URL,
            "iss": PUBLIC_URL,
            "exp": 4102444800,
            "scope": scope,
            "role": "member",
            "workspace": {"id": f"workspace-of-{self.name}", "slug": self.slug},
            "board_ids": [BOARD_ID],
            "operations": self.operations,
            "delegation": self.delegation,
        }
        if not self.older_backend:
            described["workspaces"] = [
                {
                    "id": f"workspace-{slug}",
                    "slug": slug,
                    "role": "member",
                    "scope": scope,
                    "operations": self.operations,
                    "all_boards": False,
                }
                for slug in self.slugs
            ]
        return described


ADA = Caller("ada", READS)
GRACE = Caller("grace", [*READS, "create_note"])
CARLA = Caller("carla", [*READS, "create_note", *CARD_TOOLS])
DANA = Caller("dana", [*READS, *CARD_TOOLS])
# Workspace slugs were unvalidated before the backend's slug rule, and the
# backend keeps such rows resolving.
LEGACY = Caller("legacy", READS, slug="Legacy_Space")
INES = Caller("ines", READS, slug="north-space", more_slugs=("South_Legacy",))
OTTO = Caller("otto", READS, slug="Otto_Legacy", older_backend=True)
RITA = Caller("rita", [*READS, RESOLUTION_TOOL], more_slugs=("south-space",))
# Asks people to decide, and reads the decision sections of the center.
NORA = Caller("nora", [*READS, RESOLUTION_TOOL, *DECISION_TOOLS])
# Asks people to decide without reading the center.
PAZ = Caller("paz", [*READS, *DECISION_TOOLS])
CALLERS = (ADA, GRACE, CARLA, DANA, LEGACY, INES, OTTO, RITA, NORA, PAZ)

CHECKED_AT = "2026-12-08T10:00:00Z"
WATCH_ON_CARD_ID = "1a0a2d00-0000-4000-8000-000000000006"
WATCH_ON_BOARD_NOTE_ID = "1a0a2d00-0000-4000-8000-000000000007"
WATCH_ON_WORKSPACE_NOTE_ID = "1a0a2d00-0000-4000-8000-000000000008"
WORKSPACE_NOTE_ID = "0d0a2d00-0000-4000-8000-000000000009"
APPROVAL_ID = "2a0a2d00-0000-4000-8000-00000000000a"
DECISION_ID = "4a0a2d00-0000-4000-8000-00000000000c"
SENT_DECISION_ID = "4a0a2d00-0000-4000-8000-00000000000d"
ANSWERED_DECISION_ID = "4a0a2d00-0000-4000-8000-00000000000e"
CONNECTION_NAME = "Example CLI Agent (remote MCP)"


def watch_read(
    watch_id: str, workspace: str, entity_type: str, entity_id: str, board_id: str | None, **shown
) -> dict:
    """A WatchRead as the backend serializes it: None fields are left out."""
    source = {
        "workspace_id": f"workspace-{workspace}",
        "entity_type": entity_type,
        "entity_id": entity_id,
    }
    if board_id:
        source["board_id"] = board_id
    return {
        "id": watch_id,
        "notification_id": "3a0a2d00-0000-4000-8000-00000000000b",
        "workspace": workspace,
        "source": source,
        "source_revision": "a" * 64,
        "occurrence": 0,
        "status": "active",
        "created_at": "2026-12-01T09:00:00Z",
        "updated_at": "2026-12-02T09:00:00Z",
        **shown,
    }


def pending_approval(workspace: str) -> dict:
    return {
        "kind": "approval",
        "reason": "eligible_pending_approval",
        "audience": "shared",
        "status": "pending",
        "approval_id": APPROVAL_ID,
        "created_at": "2026-12-03T09:00:00Z",
        "workspace": workspace,
        "source": {
            "workspace_id": f"workspace-{workspace}",
            "entity_type": "approval",
            "entity_id": APPROVAL_ID,
        },
        "destination": f"/api/workspaces/{workspace}/approvals/{APPROVAL_ID}",
        "category": "deploy",
        "description": "Release the pilot build",
    }


def decision_read(decision_id: str, workspace: str, board_id: str | None = BOARD_ID, **shown) -> dict:
    """A DecisionRead as the backend serializes it."""
    return {
        "id": decision_id,
        "sender_id": "user-nora",
        "sender_name": "Nora",
        "responder_id": "user-sebastian",
        "responder_name": "Sebastián Rojas",
        "workspace": workspace,
        "board_id": board_id,
        "board_frozen": False,
        "source_type": "card",
        "source_id": CARD_ID,
        "source_title": "Vendor proposal",
        "source_scope": "board" if board_id else "workspace",
        "sent_at": "2026-12-11T09:00:00Z",
        "question": "Do we continue with this proposal?",
        "outcome": None,
        "answer": None,
        "resolution_note": None,
        "responded_at": None,
        "can_resolve": False,
        "origin": "agent",
        "requested_via": CONNECTION_NAME,
        **shown,
    }


def answered(decision_id: str, workspace: str) -> dict:
    return decision_read(
        decision_id,
        workspace,
        outcome="answered",
        answer="Yes, continue with the vendor.",
        responded_at="2026-12-11T11:00:00Z",
    )


def question_sections_of(caller: Caller) -> dict:
    if "request_decision" not in caller.operations:
        return {"questions": {"status": "unsupported"}}
    return {
        "questions": {
            "status": "complete",
            "total": 1,
            "items": [decision_read(DECISION_ID, caller.slug, sender_name="Ana", responder_name="Nora")],
        },
        "paused_questions": {"status": "complete", "total": 0, "items": []},
        "sent_questions": {
            "status": "truncated",
            "total": 4,
            "items": [decision_read(SENT_DECISION_ID, caller.slug)],
            "next_cursor": "sent-page-2",
        },
        "question_history": {
            "status": "complete",
            "total": 1,
            "items": [answered(ANSWERED_DECISION_ID, caller.slug)],
        },
    }


def resolution_center_of(caller: Caller) -> dict:
    south = caller.slugs[-1]
    return {
        "checked_at": CHECKED_AT,
        **question_sections_of(caller),
        "watches": {
            "status": "truncated",
            "items": [
                watch_read(
                    WATCH_ON_CARD_ID,
                    caller.slug,
                    "card",
                    CARD_ID,
                    BOARD_ID,
                    current_title="Vendor contract",
                    selection="Can you confirm the renewal date?",
                    label="Answer the vendor",
                    annotation="Before Friday",
                    needs_review=False,
                ),
                watch_read(
                    WATCH_ON_BOARD_NOTE_ID,
                    caller.slug,
                    "note",
                    NOTE_ID,
                    BOARD_ID,
                    current_title="Vendor call",
                    selection="Who owns the follow-up?",
                    label="Pick an owner",
                    annotation="Ask in standup",
                    needs_review=True,
                ),
                watch_read(
                    WATCH_ON_WORKSPACE_NOTE_ID,
                    south,
                    "note",
                    WORKSPACE_NOTE_ID,
                    None,
                    current_title="Office move",
                    selection="Which week works?",
                    label="Choose a week",
                    needs_review=False,
                ),
            ],
            "total": 7,
            "next_cursor": "watches-page-2",
        },
        "approvals": {"status": "complete", "items": [pending_approval(caller.slug)]},
    }


class FakeBackend:
    """The backend's service channel and delegated routes, answering with
    canned project data and recording every request that reached it."""

    def __init__(self):
        self.callers = {caller.token: caller for caller in CALLERS}
        self.by_delegation = {caller.delegation: caller for caller in CALLERS}
        self.requests: list[httpx.Request] = []
        self.delegated_status: int | None = None
        self.delegated_error: dict | None = None
        self.empty = False
        self.sets_cookie: str | None = None
        # Writes answer as a retry of one that already went through.
        self.replays = False
        # A backend from before participations named their board.
        self.participation_without_board = False
        # Replaces the canned resolution center answer.
        self.resolution_center: dict | None = None
        # Replaces the canned decision request read.
        self.decision: dict | None = None

    @property
    def delegated_requests(self) -> list[httpx.Request]:
        return [r for r in self.requests if r.url.path.startswith("/api/delegated")]

    @property
    def writes(self) -> list[tuple[str, str, dict]]:
        return [
            (r.method, r.url.path, json.loads(r.content))
            for r in self.delegated_requests
            if r.method != "GET"
        ]

    @property
    def tool_requests(self) -> list[httpx.Request]:
        """Everything a tool sent, wherever it landed."""
        return [r for r in self.requests if r.url.path != INTROSPECTION_PATH]

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        response = self._answer(request)
        if self.sets_cookie:
            response.headers["set-cookie"] = self.sets_cookie
        return response

    def _answer(self, request: httpx.Request) -> httpx.Response:
        if request.headers.get("authorization") != f"Bearer {SERVICE_SECRET}":
            return httpx.Response(401, json={"detail": "Unauthorized"})
        path = request.url.path
        if path == INTROSPECTION_PATH:
            asked = json.loads(request.content)
            caller = self.callers.get(asked["token"])
            return httpx.Response(200, json=caller.described() if caller else {"active": False})
        caller = self.by_delegation.get(request.headers.get("x-backplane-delegation", ""))
        if caller is None:
            return httpx.Response(401, json={"detail": "Unauthorized"})
        if self.delegated_status is not None:
            return httpx.Response(self.delegated_status, json=self.delegated_error or {})
        return self._delegated(request, caller, path.removeprefix("/api/delegated"))

    def _delegated(self, request, caller, path) -> httpx.Response:
        board = f"/workspaces/{caller.slug}/boards/{BOARD_ID}"
        # The backend resolves a board by UUID or by slug.
        path = path.replace(f"/boards/{BOARD_SLUG}", f"/boards/{BOARD_ID}", 1)
        card = {
            "id": CARD_ID, "board_id": BOARD_ID, "column_id": "col-1",
            "column_name": "Blocked", "column_type": "blocked",
            "title": f"{caller.name}'s blocked card", "description": "Waiting on the vendor",
            "card_type": "task", "priority": "high", "position": 1024.0,
            "status": None, "labels": [],
        }
        note = {
            "id": NOTE_ID, "board_id": BOARD_ID, "card_id": CARD_ID,
            "title": "Vendor call", "content": "They will answer Friday", "kind": "user_note",
        }
        if request.method == "GET" and self.empty:
            return httpx.Response(200, json=[], headers={"X-Total-Count": "0"})
        if request.method == "GET":
            if path == "/me":
                return httpx.Response(200, json={"id": f"user-{caller.name}", "email": f"{caller.name}@example.test", "name": caller.name.title()})
            if path == "/workspaces":
                return httpx.Response(200, json=[{"id": f"workspace-{slug}", "slug": slug, "name": slug.title()} for slug in caller.slugs])
            if path == "/me/resolution-center":
                if request.url.params.get("workspace", caller.slug) not in caller.slugs:
                    return httpx.Response(
                        404, json={"detail": "Workspace not found", "error_code": "not_found"}
                    )
                return httpx.Response(
                    200, json=self.resolution_center or resolution_center_of(caller)
                )
            if path in (f"/workspaces/{slug}/boards" for slug in caller.slugs):
                return httpx.Response(200, json=[{"id": BOARD_ID, "name": "Pilot Board", "slug": "pilot"}])
            if path == board:
                return httpx.Response(200, json={"id": BOARD_ID, "name": "Pilot Board", "columns": [{"id": "col-1", "name": "Blocked", "column_type": "blocked", "position": 1024.0, "cards": [card]}]})
            if path == f"{board}/cards/search":
                return httpx.Response(200, json=[card])
            if path in (f"{board}/cards/{CARD_ID}", f"{board}/cards/resolve"):
                return httpx.Response(200, json=card)
            if path == f"{board}/notes":
                return httpx.Response(200, json=[note], headers={"X-Total-Count": "1"})
            if path in (f"{board}/notes/{NOTE_ID}", f"{board}/notes/resolve"):
                return httpx.Response(200, json=note)
            if path == f"{board}/decision-requests/{DECISION_ID}":
                return httpx.Response(
                    200, json=self.decision or decision_read(DECISION_ID, caller.slug)
                )
        if request.method == "POST" and path == f"{board}/decision-requests":
            sent = json.loads(request.content)
            receipt = {
                **decision_read(DECISION_ID, caller.slug, question=sent["question"]),
                "url": "https://backend.internal/-/resolution-center",
                "delivery": "already_sent" if self.replays else "sent",
            }
            return httpx.Response(200 if self.replays else 201, json=receipt)
        if request.method == "POST" and path == f"{board}/notes":
            sent = json.loads(request.content)
            return httpx.Response(201, json={**note, "id": NOTE_ID, "title": sent["title"], "content": sent["content"], "card_id": sent["card_id"]})
        return self._card_write(request, path, board)

    def _card_write(self, request, path, board) -> httpx.Response:
        summary = {
            "id": CARD_ID, "title": "Ship the pilot", "board_id": BOARD_ID,
            "column_id": TODO_COLUMN_ID, "column_name": "To do", "status": None,
            "description": "Private plan details", "labels": ["pilot"],
        }
        if request.method == "POST" and path == f"{board}/cards":
            sent = json.loads(request.content)
            created = {**summary, "title": sent["title"], "column_id": sent["column_id"]}
            return httpx.Response(200 if self.replays else 201, json=created)
        if request.method == "PATCH" and path == f"{board}/cards/{CARD_ID}":
            sent = json.loads(request.content)
            changed = sorted({*sent} - {"clear"} | set(sent.get("clear", [])))
            return httpx.Response(200, json={"card": summary, "changed": [] if self.replays else changed})
        if request.method == "PATCH" and path == f"{board}/cards/{CARD_ID}/move":
            sent = json.loads(request.content)
            moved_to = {**summary, "column_id": sent["column_id"], "column_name": "Doing"}
            return httpx.Response(200, json={"card": moved_to, "moved": not self.replays})
        if request.method == "PUT" and path == f"{board}/cards/{CARD_ID}/participants/me":
            sent = json.loads(request.content)
            where = {} if self.participation_without_board else {"board_id": BOARD_ID}
            if self.replays:
                return httpx.Response(
                    200, json={"card_id": CARD_ID, **where, "role": "helper", "added": False}
                )
            return httpx.Response(
                201, json={"card_id": CARD_ID, **where, "role": sent["role"], "added": True}
            )
        return httpx.Response(404, json={"detail": "Not found", "error_code": "not_found"})


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def backend() -> FakeBackend:
    return FakeBackend()


@pytest.fixture
async def remote(backend, monkeypatch):
    # Whatever identity this process's environment could lend must stay out
    # of every request the remote resource makes.
    monkeypatch.setenv("VALARIS_API_KEY", "vlr_ambient_process_key_must_never_be_sent")
    monkeypatch.setenv("VALARIS_AGENT_EMAIL", "ambient-agent@example.test")
    server = build_remote_server(
        RemoteSettings(public_url=PUBLIC_URL, api_url=API_URL, service_secret=SERVICE_SECRET),
        backend_transport=httpx.MockTransport(backend),
    )
    app = server.streamable_http_app()
    with anyio.fail_after(15):
        async with server.session_manager.run():
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url=PUBLIC_URL, headers=HEADERS
            ) as http:
                yield http


async def rpc(http, caller: Caller, method: str, params: dict | None = None, request_id: int = 1):
    body = {"jsonrpc": "2.0", "id": request_id, "method": method}
    if params is not None:
        body["params"] = params
    response = await http.post(
        "/mcp", headers={"Authorization": f"Bearer {caller.token}"}, json=body
    )
    assert response.status_code == 200, response.text
    return response.json()


async def call(http, caller: Caller, name: str, arguments: dict | None = None, request_id: int = 2):
    answer = await rpc(
        http, caller, "tools/call", {"name": name, "arguments": arguments or {}}, request_id
    )
    return answer["result"]


def text_of(result: dict) -> dict:
    return json.loads(result["content"][0]["text"])


async def tools_of(http, caller: Caller) -> dict[str, dict]:
    listed = await rpc(http, caller, "tools/list")
    return {tool["name"]: tool for tool in listed["result"]["tools"]}


async def test_catalog_offers_what_the_grant_allows_under_the_usual_names(remote):
    reader_tools = await tools_of(remote, ADA)
    writer_tools = await tools_of(remote, GRACE)
    card_writer_tools = await tools_of(remote, CARLA)
    cards_without_notes_tools = await tools_of(remote, DANA)

    assert list(reader_tools) == READS
    assert list(writer_tools) == [*READS, "create_note"]
    assert list(card_writer_tools) == [*READS, "create_note", *CARD_TOOLS]
    assert list(cards_without_notes_tools) == [*READS, *CARD_TOOLS]


async def test_catalog_schemas_describe_only_arguments_that_are_valid_here(remote):
    tools = await tools_of(remote, GRACE)

    def arguments(name: str) -> set[str]:
        return set(tools[name]["inputSchema"].get("properties", {}))

    def required(name: str) -> set[str]:
        return set(tools[name]["inputSchema"].get("required", []))

    assert arguments("whoami") == set()
    assert "include_context" not in arguments("get_card")
    assert "assignee_id" not in arguments("search_cards")
    assert {"column_type", "q", "summary_only"} <= arguments("search_cards")
    assert not {"pinned_only", "kinds"} & arguments("list_notes")
    assert {"workspace_slug", "board_id"} <= required("list_notes")
    assert arguments("create_note") == {
        "workspace_slug", "board_id", "card_id", "title", "content", "client_request_id",
    }
    assert required("create_note") == {
        "workspace_slug", "board_id", "card_id", "title", "client_request_id",
    }
    request_id_help = tools["create_note"]["inputSchema"]["properties"]["client_request_id"]["description"]
    assert "UUID" in request_id_help and "retry" in request_id_help
    for name, tool in tools.items():
        assert tool["description"], name
        assert tool["annotations"]["readOnlyHint"] is (name != "create_note"), name
        assert "outputSchema" not in tool, name


def allowed_values(schema: dict) -> set[str]:
    """The values a property's schema lists, whether optional or not."""
    if "enum" in schema:
        return set(schema["enum"])
    if "items" in schema:
        return allowed_values(schema["items"])
    return set().union(*(allowed_values(option) for option in schema.get("anyOf", [])))


async def test_card_tool_schemas_list_their_arguments_and_allowed_values(remote):
    tools = await tools_of(remote, CARLA)

    def arguments(name: str) -> set[str]:
        return set(tools[name]["inputSchema"]["properties"])

    def required(name: str) -> set[str]:
        return set(tools[name]["inputSchema"].get("required", []))

    def prop(name: str, argument: str) -> dict:
        return tools[name]["inputSchema"]["properties"][argument]

    assert arguments("create_card") == {
        "workspace_slug", "board_id", "column_id", "title", "client_request_id",
        "description", "card_type", "priority", "status", "labels", "due_date",
    }
    assert required("create_card") == {
        "workspace_slug", "board_id", "column_id", "title", "client_request_id",
    }
    assert arguments("update_card") == {
        "workspace_slug", "board_id", "card_id", "title", "description", "status",
        "priority", "labels", "card_type", "due_date", "clear",
    }
    assert required("update_card") == {"workspace_slug", "board_id", "card_id"}
    assert arguments("move_card") == {
        "workspace_slug", "board_id", "card_id", "column_id", "position",
    }
    assert required("move_card") == {"workspace_slug", "board_id", "card_id", "column_id"}
    # Only the person can be added: there is no one else to name.
    assert arguments("add_card_participant") == {
        "workspace_slug", "board_id", "card_id", "role",
    }
    assert required("add_card_participant") == {"workspace_slug", "board_id", "card_id"}

    card_types = {"task", "issue", "feature", "bug"}
    priorities = {"none", "low", "medium", "high", "urgent"}
    for name in ("create_card", "update_card"):
        assert allowed_values(prop(name, "card_type")) == card_types, name
        assert allowed_values(prop(name, "priority")) == priorities, name
    assert allowed_values(prop("update_card", "clear")) == {"status", "labels", "due_date"}
    assert allowed_values(prop("add_card_participant", "role")) == {
        "hero", "helper", "stakeholder", "viewer",
    }
    assert prop("create_card", "description")["default"] == ""
    assert prop("create_card", "card_type")["default"] == "task"
    assert prop("create_card", "priority")["default"] == "none"
    assert prop("add_card_participant", "role")["default"] == "hero"
    request_id_help = prop("create_card", "client_request_id")["description"]
    assert "UUID" in request_id_help and "retry" in request_id_help
    for name in CARD_TOOLS:
        assert tools[name]["description"], name
        assert "outputSchema" not in tools[name], name


async def test_card_tools_carry_the_annotations_of_what_they_change(remote):
    tools = await tools_of(remote, CARLA)

    expected = {
        # Idempotent through client_request_id.
        "create_card": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": True},
        # Overwrites a title or description the person may have written.
        "update_card": {"readOnlyHint": False, "destructiveHint": True, "idempotentHint": True},
        "move_card": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": True},
        "add_card_participant": {"readOnlyHint": False, "destructiveHint": False, "idempotentHint": True},
    }
    for name, hints in expected.items():
        annotations = tools[name]["annotations"]
        assert {key: annotations[key] for key in hints} == hints, name
        assert annotations["openWorldHint"] is False, name
        assert tools[name]["title"], name


async def test_every_backend_call_carries_the_callers_own_delegation(remote, backend):
    await call(remote, ADA, "list_boards", {"workspace_slug": ADA.slug})
    await call(remote, GRACE, "list_boards", {"workspace_slug": GRACE.slug})

    paths = [request.url.path for request in backend.delegated_requests]
    assert paths == [
        f"/api/delegated/workspaces/{ADA.slug}/boards",
        f"/api/delegated/workspaces/{GRACE.slug}/boards",
    ]
    assert [r.headers["x-backplane-delegation"] for r in backend.delegated_requests] == [
        ADA.delegation,
        GRACE.delegation,
    ]
    for request in backend.requests:
        sent = "\n".join(f"{key}: {value}" for key, value in request.headers.items())
        sent += "\n" + str(request.url)
        assert request.headers["authorization"] == f"Bearer {SERVICE_SECRET}"
        assert "vlr_ambient" not in sent
        assert "ambient-agent" not in sent
        # The caller's public token is only ever the question asked of the
        # introspection route, never a credential on the wire.
        assert ADA.token not in sent and GRACE.token not in sent
        assert "x-user-email" not in request.headers
        assert "cookie" not in request.headers
    for request in backend.delegated_requests:
        assert ADA.token.encode() not in request.content
        assert GRACE.token.encode() not in request.content


async def test_concurrent_callers_never_borrow_each_others_delegation(remote, backend):
    answers: list[tuple[Caller, dict]] = []

    async def ask(caller: Caller, request_id: int) -> None:
        result = await call(remote, caller, "whoami", request_id=request_id)
        answers.append((caller, text_of(result)))

    async with anyio.create_task_group() as callers:
        for round_index in range(12):
            callers.start_soon(ask, ADA, 100 + round_index)
            callers.start_soon(ask, GRACE, 200 + round_index)

    assert len(answers) == 24
    for caller, identity in answers:
        assert identity["id"] == f"user-{caller.name}"
    for request in backend.delegated_requests:
        assert request.url.path == "/api/delegated/me"


async def test_read_tools_reach_their_delegated_routes(remote, backend):
    board = f"/api/delegated/workspaces/{ADA.slug}/boards/{BOARD_ID}"
    where = {"workspace_slug": ADA.slug, "board_id": BOARD_ID}

    assert text_of(await call(remote, ADA, "whoami"))["email"] == "ada@example.test"
    assert text_of(await call(remote, ADA, "list_workspaces"))["workspaces"][0]["slug"] == ADA.slug
    assert text_of(await call(remote, ADA, "get_board", where))["columns"][0]["name"] == "Blocked"
    found = text_of(await call(remote, ADA, "search_cards", {**where, "column_type": "blocked"}))
    assert found["total"] == 1 and found["cards"][0]["id"] == CARD_ID
    assert text_of(await call(remote, ADA, "get_card", {**where, "card_id": CARD_ID}))["title"] == "ada's blocked card"
    assert text_of(await call(remote, ADA, "get_card", {**where, "card_id": CARD_ID[:8]}))["id"] == CARD_ID
    notes = text_of(await call(remote, ADA, "list_notes", {**where, "card_id": CARD_ID}))
    assert notes["total"] == 1 and notes["notes"][0]["id"] == NOTE_ID
    assert text_of(await call(remote, ADA, "get_note", {**where, "note_id": NOTE_ID}))["title"] == "Vendor call"

    requested = [(r.method, r.url.path) for r in backend.delegated_requests]
    assert requested == [
        ("GET", "/api/delegated/me"),
        ("GET", "/api/delegated/workspaces"),
        ("GET", board),
        ("GET", f"{board}/cards/search"),
        ("GET", f"{board}/cards/{CARD_ID}"),
        ("GET", f"{board}/cards/resolve"),
        ("GET", f"{board}/cards/{CARD_ID}"),
        ("GET", f"{board}/notes"),
        ("GET", f"{board}/notes/{NOTE_ID}"),
    ]
    search = backend.delegated_requests[3]
    assert search.url.params["column_type"] == "blocked"
    for request in backend.delegated_requests:
        assert "include_context" not in str(request.url)


async def test_create_note_sends_one_ordinary_note_and_returns_where_it_is(remote, backend):
    request_id = str(uuid.uuid4())

    result = await call(
        remote,
        GRACE,
        "create_note",
        {
            "workspace_slug": GRACE.slug,
            "board_id": BOARD_ID,
            "card_id": CARD_ID,
            "title": "Left from my phone",
            "content": "Unblocked.",
            "client_request_id": request_id,
        },
    )

    assert result.get("isError") is not True
    receipt = text_of(result)
    assert receipt["id"] == NOTE_ID
    assert receipt["card_id"] == CARD_ID
    assert receipt["card_url"] == f"{PUBLIC_URL}/{GRACE.slug}/boards/{BOARD_ID}/kanban?card={CARD_ID}"
    [posted] = [r for r in backend.delegated_requests if r.method == "POST"]
    assert posted.url.path == f"/api/delegated/workspaces/{GRACE.slug}/boards/{BOARD_ID}/notes"
    assert json.loads(posted.content) == {
        "title": "Left from my phone",
        "content": "Unblocked.",
        "card_id": CARD_ID,
        "client_request_id": request_id,
    }


async def test_create_note_without_a_request_id_is_refused_before_any_write(remote, backend):
    answer = await rpc(
        remote,
        GRACE,
        "tools/call",
        {
            "name": "create_note",
            "arguments": {
                "workspace_slug": GRACE.slug,
                "board_id": BOARD_ID,
                "card_id": CARD_ID,
                "title": "No key",
            },
        },
    )

    result = answer.get("result", {})
    assert "error" in answer or result.get("isError") is True
    assert "client_request_id" in json.dumps(answer)
    assert [r for r in backend.delegated_requests if r.method == "POST"] == []


CARLA_BOARD = f"/api/delegated/workspaces/{CARLA.slug}/boards/{BOARD_ID}"
CARLA_CARD_URL = f"{PUBLIC_URL}/{CARLA.slug}/boards/{BOARD_ID}/kanban?card={CARD_ID}"
CARLA_WHERE = {"workspace_slug": CARLA.slug, "board_id": BOARD_ID}
CARD_RECEIPT_FIELDS = {"id", "title", "board_id", "column_id", "column_name", "status", "card_url", "_hint"}


async def test_create_card_sends_only_the_documented_fields_and_returns_a_receipt(remote, backend):
    request_id = str(uuid.uuid4())

    result = await call(
        remote,
        CARLA,
        "create_card",
        {
            **CARLA_WHERE,
            "column_id": TODO_COLUMN_ID,
            "title": "Ship the pilot",
            "client_request_id": request_id,
        },
    )

    assert result.get("isError") is not True
    assert backend.writes == [
        (
            "POST",
            f"{CARLA_BOARD}/cards",
            {
                "title": "Ship the pilot",
                "column_id": TODO_COLUMN_ID,
                "description": "",
                "card_type": "task",
                "priority": "none",
                "client_request_id": request_id,
            },
        )
    ]
    receipt = text_of(result)
    assert set(receipt) == CARD_RECEIPT_FIELDS | {"saved"}
    assert receipt["id"] == CARD_ID
    assert receipt["title"] == "Ship the pilot"
    assert receipt["board_id"] == BOARD_ID
    assert receipt["column_id"] == TODO_COLUMN_ID
    assert receipt["column_name"] == "To do"
    assert receipt["saved"] == "created"
    assert receipt["card_url"] == CARLA_CARD_URL


async def test_create_card_sends_every_optional_field_it_is_given(remote, backend):
    request_id = str(uuid.uuid4())

    await call(
        remote,
        CARLA,
        "create_card",
        {
            **CARLA_WHERE,
            "column_id": TODO_COLUMN_ID,
            "title": "Ship the pilot",
            "client_request_id": request_id,
            "description": "## Plan\n- call the vendor",
            "card_type": "feature",
            "priority": "high",
            "status": "waiting",
            "labels": ["pilot", "vendor"],
            "due_date": "2026-12-31",
        },
    )

    [(_, _, body)] = backend.writes
    assert body == {
        "title": "Ship the pilot",
        "column_id": TODO_COLUMN_ID,
        "description": "## Plan\n- call the vendor",
        "card_type": "feature",
        "priority": "high",
        "status": "waiting",
        "labels": ["pilot", "vendor"],
        "due_date": "2026-12-31",
        "client_request_id": request_id,
    }


async def test_create_card_retried_returns_the_card_already_saved(remote, backend):
    backend.replays = True

    receipt = text_of(
        await call(
            remote,
            CARLA,
            "create_card",
            {
                **CARLA_WHERE,
                "column_id": TODO_COLUMN_ID,
                "title": "Ship the pilot",
                "client_request_id": str(uuid.uuid4()),
            },
        )
    )

    assert receipt["saved"] == "already_saved"
    assert receipt["id"] == CARD_ID
    assert "nothing new" in receipt["_hint"]


async def test_create_card_without_a_request_id_is_refused_before_any_write(remote, backend):
    answer = await rpc(
        remote,
        CARLA,
        "tools/call",
        {
            "name": "create_card",
            "arguments": {**CARLA_WHERE, "column_id": TODO_COLUMN_ID, "title": "No key"},
        },
    )

    result = answer.get("result", {})
    assert "error" in answer or result.get("isError") is True
    assert "client_request_id" in json.dumps(answer)
    assert backend.writes == []


async def test_update_card_sends_only_the_fields_given(remote, backend):
    result = await call(
        remote,
        CARLA,
        "update_card",
        {
            **CARLA_WHERE,
            "card_id": CARD_ID,
            "title": "Ship the pilot on Friday",
            "description": "",
            "priority": "urgent",
            "clear": ["due_date"],
        },
    )

    assert backend.writes == [
        (
            "PATCH",
            f"{CARLA_BOARD}/cards/{CARD_ID}",
            {
                "title": "Ship the pilot on Friday",
                "description": "",
                "priority": "urgent",
                "clear": ["due_date"],
            },
        )
    ]
    receipt = text_of(result)
    assert set(receipt) == CARD_RECEIPT_FIELDS | {"changed"}
    assert receipt["changed"] == ["description", "due_date", "priority", "title"]
    assert receipt["id"] == CARD_ID
    assert receipt["card_url"] == CARLA_CARD_URL


async def test_update_card_sends_labels_status_type_and_due_date(remote, backend):
    await call(
        remote,
        CARLA,
        "update_card",
        {
            **CARLA_WHERE,
            "card_id": CARD_ID,
            "status": "in review",
            "labels": [],
            "card_type": "bug",
            "due_date": "2027-01-15",
        },
    )

    [(_, _, body)] = backend.writes
    assert body == {
        "status": "in review",
        "labels": [],
        "card_type": "bug",
        "due_date": "2027-01-15",
    }


async def test_update_card_replayed_reports_that_nothing_changed(remote, backend):
    backend.replays = True

    receipt = text_of(
        await call(
            remote, CARLA, "update_card", {**CARLA_WHERE, "card_id": CARD_ID, "title": "Same"}
        )
    )

    assert receipt["changed"] == []
    assert "nothing" in receipt["_hint"]


async def test_move_card_sends_a_position_only_when_given(remote, backend):
    appended = text_of(
        await call(
            remote,
            CARLA,
            "move_card",
            {**CARLA_WHERE, "card_id": CARD_ID, "column_id": DOING_COLUMN_ID},
        )
    )
    placed = text_of(
        await call(
            remote,
            CARLA,
            "move_card",
            {**CARLA_WHERE, "card_id": CARD_ID, "column_id": DOING_COLUMN_ID, "position": 1536.5},
        )
    )

    assert backend.writes == [
        ("PATCH", f"{CARLA_BOARD}/cards/{CARD_ID}/move", {"column_id": DOING_COLUMN_ID}),
        (
            "PATCH",
            f"{CARLA_BOARD}/cards/{CARD_ID}/move",
            {"column_id": DOING_COLUMN_ID, "position": 1536.5},
        ),
    ]
    for receipt in (appended, placed):
        assert set(receipt) == CARD_RECEIPT_FIELDS | {"moved"}
        assert receipt["moved"] is True
        assert receipt["column_id"] == DOING_COLUMN_ID
        assert receipt["column_name"] == "Doing"
        assert receipt["card_url"] == CARLA_CARD_URL


async def test_move_card_to_where_it_already_is_reports_not_moved(remote, backend):
    backend.replays = True

    receipt = text_of(
        await call(
            remote,
            CARLA,
            "move_card",
            {**CARLA_WHERE, "card_id": CARD_ID, "column_id": DOING_COLUMN_ID},
        )
    )

    assert receipt["moved"] is False
    assert "nothing" in receipt["_hint"]


async def test_add_card_participant_adds_only_the_person(remote, backend):
    as_hero = text_of(
        await call(remote, CARLA, "add_card_participant", {**CARLA_WHERE, "card_id": CARD_ID})
    )
    as_helper = text_of(
        await call(
            remote,
            CARLA,
            "add_card_participant",
            {**CARLA_WHERE, "card_id": CARD_ID, "role": "helper"},
        )
    )

    participants = f"{CARLA_BOARD}/cards/{CARD_ID}/participants/me"
    assert backend.writes == [
        ("PUT", participants, {"role": "hero"}),
        ("PUT", participants, {"role": "helper"}),
    ]
    assert set(as_hero) == {"card_id", "role", "added", "card_url", "_hint"}
    assert as_hero["added"] is True and as_hero["role"] == "hero"
    assert as_helper["role"] == "helper"
    assert as_hero["card_url"] == CARLA_CARD_URL


async def test_add_card_participant_when_already_on_the_card_reports_the_role_kept(remote, backend):
    backend.replays = True

    receipt = text_of(
        await call(remote, CARLA, "add_card_participant", {**CARLA_WHERE, "card_id": CARD_ID})
    )

    assert receipt["added"] is False
    assert receipt["role"] == "helper"
    assert "helper" in receipt["_hint"] and "nothing" in receipt["_hint"]


async def test_add_card_participant_links_the_card_on_the_board_the_backend_resolved(
    remote, backend
):
    receipt = text_of(
        await call(
            remote,
            CARLA,
            "add_card_participant",
            {"workspace_slug": CARLA.slug, "board_id": BOARD_SLUG, "card_id": CARD_ID},
        )
    )

    assert receipt["card_url"] == CARLA_CARD_URL


async def test_add_card_participant_from_an_older_backend_links_the_board_it_was_given(
    remote, backend
):
    backend.participation_without_board = True

    receipt = text_of(
        await call(
            remote,
            CARLA,
            "add_card_participant",
            {"workspace_slug": CARLA.slug, "board_id": BOARD_SLUG, "card_id": CARD_ID},
        )
    )

    assert receipt["card_url"] == (
        f"{PUBLIC_URL}/{CARLA.slug}/boards/{BOARD_SLUG}/kanban?card={CARD_ID}"
    )


async def test_card_writes_accept_a_board_slug(remote, backend):
    await call(
        remote,
        CARLA,
        "move_card",
        {
            "workspace_slug": CARLA.slug,
            "board_id": BOARD_SLUG,
            "card_id": CARD_ID,
            "column_id": DOING_COLUMN_ID,
        },
    )

    [(method, path, _)] = backend.writes
    assert (method, path) == (
        "PATCH",
        f"/api/delegated/workspaces/{CARLA.slug}/boards/{BOARD_SLUG}/cards/{CARD_ID}/move",
    )


def card_arguments(tool: str) -> dict:
    where = {**CARLA_WHERE}
    if tool == "create_card":
        return where | {
            "column_id": TODO_COLUMN_ID, "title": "Payroll review", "client_request_id": str(uuid.uuid4()),
        }
    where["card_id"] = CARD_ID
    if tool == "move_card":
        where["column_id"] = DOING_COLUMN_ID
    return where


@pytest.mark.parametrize("caller", [ADA, GRACE], ids=["reader", "note-writer"])
@pytest.mark.parametrize("name", CARD_TOOLS)
async def test_card_tools_outside_the_grant_say_how_the_person_allows_them(
    remote, backend, caller, name
):
    answer = await rpc(remote, caller, "tools/call", {"name": name, "arguments": card_arguments(name)})

    result = answer.get("result", {})
    assert "error" in answer or result.get("isError") is True
    said = json.dumps(answer)
    assert "can read but not change cards" in said
    assert "connected agents" in said
    assert backend.delegated_requests == []


@pytest.mark.parametrize(
    ("caller", "name", "arguments"),
    [
        (CARLA, "create_card", card_arguments("create_card")),
        (CARLA, "move_card", card_arguments("move_card")),
        (GRACE, "create_note", {
            "workspace_slug": GRACE.slug, "board_id": BOARD_ID, "card_id": CARD_ID,
            "title": "Note", "client_request_id": str(uuid.uuid4()),
        }),
    ],
)
async def test_a_write_the_role_does_not_allow_says_where_to_work_instead(
    remote, backend, caller, name, arguments
):
    backend.delegated_status = 403
    backend.delegated_error = {
        "detail": "This connection is not allowed to do that here.",
        "error_code": "insufficient_scope",
        "error_params": {"scope": "cards:write", "reason": "role"},
    }

    payload = text_of(await call(remote, caller, name, arguments))

    assert payload["error"] is True
    assert payload["status"] == 403
    assert payload["error_code"] == "insufficient_scope"
    assert payload["message"] == (
        "Your role in this workspace does not allow changing cards or notes. "
        "Work in a workspace where list_workspaces shows the permission."
    )


NOTE_REFUSAL = (
    "This connection can read but not leave notes. The person can allow notes for it in "
    "Backplane, under their connected agents."
)
CARD_REFUSAL = (
    "This connection can read but not change cards. The person can allow card changes for it "
    "in Backplane, under their connected agents."
)
RESOLUTION_REFUSAL = (
    "This connection cannot read the person's resolution center. "
    "They can allow it in Backplane, under their connected agents."
)


# The person can take a permission away in the editor after tools/list and
# before the call: the backend then refuses what the catalog still offered.
@pytest.mark.parametrize(
    ("caller", "name", "arguments", "scope", "refusal"),
    [
        (
            GRACE,
            "create_note",
            {
                "workspace_slug": GRACE.slug,
                "board_id": BOARD_ID,
                "card_id": CARD_ID,
                "title": "Note",
                "client_request_id": str(uuid.uuid4()),
            },
            "notes:write",
            NOTE_REFUSAL,
        ),
        (CARLA, "create_card", card_arguments("create_card"), "cards:write", CARD_REFUSAL),
        (CARLA, "move_card", card_arguments("move_card"), "cards:write", CARD_REFUSAL),
        (RITA, RESOLUTION_TOOL, {}, "resolution:read", RESOLUTION_REFUSAL),
    ],
    ids=["notes", "create-card", "move-card", "resolution"],
)
async def test_a_permission_removed_since_the_listing_says_how_the_person_allows_it_again(
    remote, backend, caller, name, arguments, scope, refusal
):
    backend.delegated_status = 403
    backend.delegated_error = {
        "detail": f"This connection is not allowed to {name}.",
        "error_code": "insufficient_scope",
        "error_params": {"scope": scope},
    }

    payload = text_of(await call(remote, caller, name, arguments))

    assert payload["error"] is True
    assert payload["status"] == 403
    assert payload["error_code"] == "insufficient_scope"
    assert payload["error_params"] == {"scope": scope}
    assert payload["message"] == refusal


async def test_a_scope_refusal_for_another_scope_keeps_the_backends_words(remote, backend):
    backend.delegated_status = 403
    backend.delegated_error = {
        "detail": "This connection is not allowed to read this board.",
        "error_code": "insufficient_scope",
        "error_params": {"scope": "boards:read"},
    }

    payload = text_of(
        await call(
            remote, CARLA, "get_board", {"workspace_slug": CARLA.slug, "board_id": BOARD_ID}
        )
    )

    assert payload["message"] == "This connection is not allowed to read this board."
    assert payload["error_params"] == {"scope": "boards:read"}


@pytest.mark.parametrize(
    "name",
    ["create_note", "create_card", "delete_note", "move_card", "update_card",
     "create_board", "get_server_info", "enable_toolsets", "next_assignment",
     "list_workspace_members", "get_project_context", "list_activity"],
)
async def test_tool_outside_the_grant_is_neither_listed_nor_callable(remote, backend, name):
    assert name not in await tools_of(remote, ADA)

    answer = await rpc(remote, ADA, "tools/call", {"name": name, "arguments": {}})

    result = answer.get("result", {})
    assert "error" in answer or result.get("isError") is True
    assert backend.delegated_requests == []


async def test_only_tools_are_served_remotely(remote):
    """No resource, template or prompt of the local server crosses over: the
    methods are not offered at all."""
    for method in ("resources/list", "resources/templates/list", "prompts/list"):
        answer = await rpc(remote, ADA, method)
        assert answer["error"]["code"] == -32601, method

    read = await rpc(remote, ADA, "resources/read", {"uri": "valaris://workspaces"})
    prompt = await rpc(remote, ADA, "prompts/get", {"name": "pickup"})
    assert read["error"]["code"] == -32601
    assert prompt["error"]["code"] == -32601


async def initialize(http, caller: Caller) -> dict:
    answer = await rpc(
        http,
        caller,
        "initialize",
        {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}},
    )
    return answer["result"]


async def test_handshake_describes_only_what_this_connection_can_do(remote):
    reader = await initialize(remote, ADA)
    writer = await initialize(remote, GRACE)

    for result in (reader, writer):
        for foreign in ("next_assignment", "runner", "pipeline", "create_board", "enable_toolsets", "get_server_info"):
            assert foreign not in result["instructions"]
        assert set(result["capabilities"]) <= {"tools", "experimental"}
        assert result["capabilities"]["tools"].get("listChanged") is not True
    # A connection that cannot leave notes is not told how to.
    assert "create_note" not in reader["instructions"]
    assert "client_request_id" not in reader["instructions"]
    assert "create_note" in writer["instructions"]
    assert "client_request_id" in writer["instructions"]


CARD_RULES = (
    "create_card, update_card, move_card and add_card_participant change cards as the person, "
    "on the boards of this connection, in the workspaces where list_workspaces shows cards:write. "
    "Take column_id from get_board. Always send client_request_id with create_card: a UUID you "
    "generate once per new card, sent again unchanged if you retry. update_card changes only the "
    "fields you send; labels replaces the whole list; use clear to empty status, labels or "
    "due_date. move_card without a position appends; moving a card to the column it is in changes "
    "nothing. add_card_participant adds only the person. Deleting cards and changing columns or "
    "boards are not available."
)


def flowing(text: str) -> str:
    return " ".join(text.split())


async def test_handshake_gives_card_rules_only_to_connections_that_change_cards(remote):
    reader = (await initialize(remote, ADA))["instructions"]
    note_writer = (await initialize(remote, GRACE))["instructions"]
    card_writer = (await initialize(remote, CARLA))["instructions"]
    cards_only = (await initialize(remote, DANA))["instructions"]

    for told in (reader, note_writer):
        for card_word in ("create_card", "update_card", "move_card", "add_card_participant", "cards:write"):
            assert card_word not in told
    assert CARD_RULES in flowing(card_writer)
    assert CARD_RULES in flowing(cards_only)
    assert "create_note" in card_writer and "create_note" not in cards_only
    # The base speaks of the several workspaces a connection may cover.
    for told in (reader, note_writer, card_writer, cards_only):
        assert "workspaces" in told
        # Plain punctuation only in what agents are told.
        assert "\u2014" not in told and "\u2013" not in told


async def test_hints_never_point_at_tools_this_connection_lacks(remote, backend):
    backend.empty = True

    boards = text_of(await call(remote, ADA, "list_boards", {"workspace_slug": ADA.slug}))
    cards = text_of(
        await call(remote, ADA, "search_cards", {"workspace_slug": ADA.slug, "board_id": BOARD_ID})
    )

    said = json.dumps([boards, cards])
    for foreign in ("create_board", "create_column", "list_cards", "create_workspace"):
        assert foreign not in said
    assert boards["total"] == 0 and cards["total"] == 0


@pytest.mark.parametrize(
    ("status", "body", "says"),
    [
        (401, {"detail": "Unauthorized"}, "authorize"),
        (403, {"detail": "This connection is not allowed to create_note.", "error_code": "insufficient_scope", "error_params": {"scope": "notes:write"}}, "notes:write"),
        (404, {"detail": "Not found", "error_code": "not_found"}, "Not found"),
        (409, {"detail": "This client_request_id was already used for a different note.", "error_code": "client_request_conflict"}, "client_request_id"),
    ],
)
async def test_backend_refusals_become_tool_errors_an_agent_can_act_on(
    remote, backend, status, body, says
):
    backend.delegated_status = status
    backend.delegated_error = body

    result = await call(remote, ADA, "get_board", {"workspace_slug": ADA.slug, "board_id": BOARD_ID})

    payload = text_of(result)
    assert payload["error"] is True
    assert payload["status"] == status
    assert says in json.dumps(payload)


async def test_tool_calls_leave_a_record_without_arguments_or_results(remote, caplog):
    with caplog.at_level(logging.INFO, logger="valaris_mcp.remote"):
        await call(
            remote,
            ADA,
            "search_cards",
            {"workspace_slug": ADA.slug, "board_id": BOARD_ID, "q": "salary review"},
        )

    lines = [r.getMessage() for r in caplog.records if r.name == "valaris_mcp.remote"]
    record = next(line for line in lines if "tool=search_cards" in line)
    assert "grant=grant-of-ada" in record
    assert "client=agent.example" in record
    assert "outcome=ok" in record
    everything = "\n".join(lines)
    for private in ("salary", "Waiting on the vendor", ADA.token, ADA.delegation, SERVICE_SECRET):
        assert private not in everything


async def test_card_tool_calls_leave_a_record_without_arguments_or_results(remote, caplog):
    private = "Payroll review for the north office"
    with caplog.at_level(logging.INFO, logger="valaris_mcp.remote"):
        for name in CARD_TOOLS:
            arguments = card_arguments(name)
            if name == "create_card":
                arguments |= {"title": private, "description": private, "labels": ["salary"]}
            if name == "update_card":
                arguments |= {"title": private, "status": "salary talks"}
            result = await call(remote, CARLA, name, arguments)
            assert result.get("isError") is not True, name

    lines = [r.getMessage() for r in caplog.records if r.name == "valaris_mcp.remote"]
    for name in CARD_TOOLS:
        record = next(line for line in lines if f"tool={name} " in line)
        assert "grant=grant-of-carla" in record
        assert "outcome=ok" in record
    everything = "\n".join(lines)
    for secret in (
        private, "salary", "Private plan details", "Ship the pilot", CARD_ID, TODO_COLUMN_ID,
        CARLA.token, CARLA.delegation, SERVICE_SECRET,
    ):
        assert secret not in everything


def test_remote_process_does_not_log_backend_urls():
    """httpx logs each request URL at INFO; here that would put search text and
    board paths in the service log."""
    build_remote_server(
        RemoteSettings(public_url=PUBLIC_URL, api_url=API_URL, service_secret=SERVICE_SECRET)
    )

    assert logging.getLogger("httpx").level >= logging.WARNING


# Without checks, httpx drops the dot segments and this card_id reaches
# GET /api/workspaces/other/boards with the service secret and the delegation.
TRAVERSAL = "../../../../../../../api/workspaces/other/boards"


def arguments_for(tool: str, **overrides: str) -> dict:
    if tool in CARD_TOOLS:
        return card_arguments(tool) | overrides
    where = {"workspace_slug": CARLA.slug}
    if tool != "list_boards":
        where["board_id"] = BOARD_ID
    if tool in ("get_card", "create_note"):
        where["card_id"] = CARD_ID
    if tool == "get_note":
        where["note_id"] = NOTE_ID
    if tool == "create_note":
        where |= {"title": "Note", "client_request_id": str(uuid.uuid4())}
    return where | overrides


@pytest.mark.parametrize(
    ("tool", "argument", "value"),
    [
        ("get_card", "card_id", TRAVERSAL),
        ("get_card", "card_id", "0c0a2d00?format=raw"),
        ("get_card", "card_id", "0c0a2d00#fragment"),
        ("get_card", "card_id", "%2e%2e%2f%2e%2e%2fworkspaces%2fother%2fboards"),
        ("get_note", "note_id", TRAVERSAL),
        ("get_note", "note_id", "0d0a2d00?format=raw"),
        ("get_note", "note_id", "%2E%2E"),
        ("list_notes", "card_id", TRAVERSAL),
        ("list_notes", "card_id", CARD_ID[:8]),
        ("create_note", "card_id", TRAVERSAL),
        ("search_cards", "column_id", "../columns"),
        ("get_board", "board_id", "../../other/boards/x"),
        ("get_board", "board_id", f"{BOARD_SLUG}?format=markdown"),
        ("get_board", "board_id", f"{BOARD_SLUG}#x"),
        ("get_board", "board_id", "%2e%2e"),
        ("get_board", "board_id", ".."),
        ("search_cards", "board_id", f"{BOARD_ID}/../../other"),
        ("list_boards", "workspace_slug", "other/boards"),
        ("list_boards", "workspace_slug", "../other"),
        ("list_boards", "workspace_slug", f"{CARLA.slug}?x=1"),
        ("list_boards", "workspace_slug", "%2e%2e"),
        ("get_board", "workspace_slug", "other%2Fboards"),
        ("create_card", "workspace_slug", "../other"),
        ("create_card", "board_id", "../../other/boards/x"),
        ("create_card", "column_id", TRAVERSAL),
        ("update_card", "card_id", TRAVERSAL),
        ("update_card", "board_id", ".."),
        ("move_card", "card_id", "%2e%2e"),
        ("move_card", "column_id", "../columns"),
        ("add_card_participant", "card_id", "0c0a2d00?format=raw"),
        ("add_card_participant", "workspace_slug", "other%2Fboards"),
        # Writes name a card or column by its full id, never a prefix.
        ("update_card", "card_id", CARD_ID[:8]),
        ("move_card", "card_id", CARD_ID[:8]),
        ("move_card", "column_id", DOING_COLUMN_ID[:8]),
        ("add_card_participant", "card_id", CARD_ID[:8]),
        ("create_card", "column_id", TODO_COLUMN_ID[:8]),
    ],
)
async def test_ids_that_could_leave_their_route_are_refused_before_any_backend_call(
    remote, backend, tool, argument, value
):
    result = await call(remote, CARLA, tool, arguments_for(tool, **{argument: value}))

    payload = text_of(result)
    assert payload["error"] is True
    assert payload["error_code"] == "invalid_argument"
    assert payload["argument"] == argument
    assert backend.tool_requests == []


async def test_board_slugs_and_id_prefixes_still_reach_their_routes(remote, backend):
    where = {"workspace_slug": ADA.slug, "board_id": BOARD_SLUG}

    assert text_of(await call(remote, ADA, "get_board", where))["name"] == "Pilot Board"
    uppercase = await call(remote, ADA, "get_card", {**where, "card_id": CARD_ID.upper()})
    assert text_of(uppercase).get("error_code") != "invalid_argument"
    assert text_of(await call(remote, ADA, "get_note", {**where, "note_id": NOTE_ID[:8]}))["id"] == NOTE_ID
    found = text_of(await call(remote, ADA, "search_cards", {**where, "column_id": CARD_ID}))
    assert found["total"] == 1

    board = f"/api/delegated/workspaces/{ADA.slug}/boards/{BOARD_SLUG}"
    assert [(r.method, r.url.path) for r in backend.delegated_requests] == [
        ("GET", board),
        ("GET", f"{board}/cards/{CARD_ID.upper()}"),
        ("GET", f"{board}/notes/resolve"),
        ("GET", f"{board}/notes/{NOTE_ID}"),
        ("GET", f"{board}/cards/search"),
    ]
    assert backend.delegated_requests[2].url.params["prefix"] == NOTE_ID[:8]
    assert backend.delegated_requests[3].url.params["format"] == "markdown"


async def test_a_grants_own_legacy_workspace_slug_is_still_accepted(remote, backend):
    boards = text_of(await call(remote, LEGACY, "list_boards", {"workspace_slug": LEGACY.slug}))
    someone_elses = text_of(
        await call(remote, LEGACY, "list_boards", {"workspace_slug": "Other_Space"})
    )

    assert boards["total"] == 1
    assert someone_elses["error_code"] == "invalid_argument"
    assert [r.url.path for r in backend.tool_requests] == [
        f"/api/delegated/workspaces/{LEGACY.slug}/boards"
    ]


async def test_a_legacy_slug_is_accepted_for_any_workspace_of_the_grant(remote, backend):
    north = text_of(await call(remote, INES, "list_boards", {"workspace_slug": "north-space"}))
    south = text_of(await call(remote, INES, "list_boards", {"workspace_slug": "South_Legacy"}))
    elsewhere = text_of(
        await call(remote, INES, "list_boards", {"workspace_slug": "Other_Legacy"})
    )

    assert north["total"] == 1 and south["total"] == 1
    assert elsewhere["error_code"] == "invalid_argument"
    assert [r.url.path for r in backend.tool_requests] == [
        "/api/delegated/workspaces/north-space/boards",
        "/api/delegated/workspaces/South_Legacy/boards",
    ]


async def test_an_older_backend_still_scopes_the_one_workspace_it_describes(remote, backend):
    boards = text_of(await call(remote, OTTO, "list_boards", {"workspace_slug": OTTO.slug}))
    someone_elses = text_of(
        await call(remote, OTTO, "list_boards", {"workspace_slug": "Other_Legacy"})
    )

    assert boards["total"] == 1
    assert someone_elses["error_code"] == "invalid_argument"
    assert [r.url.path for r in backend.tool_requests] == [
        f"/api/delegated/workspaces/{OTTO.slug}/boards"
    ]


def test_delegated_paths_encode_every_segment_from_the_caller():
    client = DelegatedClient(httpx.AsyncClient(base_url=API_URL), "delegation")

    assert client.ws("a/b?c#d%e") == "/workspaces/a%2Fb%3Fc%23d%25e"
    assert client.board("ada-space", "x/../y") == "/workspaces/ada-space/boards/x%2F..%2Fy"
    # Encoding is a no-op on everything a valid id is made of.
    assert path_segment(CARD_ID) == CARD_ID
    assert path_segment("Legacy_Space.v2~") == "Legacy_Space.v2~"


@pytest.mark.parametrize(
    "path",
    [
        f"/workspaces/{ADA.slug}/boards/../../../workspaces/other/boards",
        f"/workspaces/{ADA.slug}/boards/%2e%2e/%2E%2E/other",
        f"/workspaces/{ADA.slug}/boards/./{BOARD_ID}",
        f"/workspaces/{ADA.slug}/boards?format=markdown",
        f"/workspaces/{ADA.slug}/boards#fragment",
        "workspaces/other",
    ],
)
async def test_delegated_client_never_sends_a_path_outside_the_delegated_routes(path):
    sent: list[httpx.Request] = []

    def record(request: httpx.Request) -> httpx.Response:
        sent.append(request)
        return httpx.Response(200, json={})

    async with httpx.AsyncClient(
        base_url=API_URL, transport=httpx.MockTransport(record)
    ) as backend:
        client = DelegatedClient(backend, "delegation")
        for send in (
            lambda: client.get(path),
            lambda: client.post(path, {}),
            lambda: client.patch(path, {}),
            lambda: client.put(path, {}),
        ):
            with pytest.raises(OutsideDelegatedRoutes):
                await send()

    assert sent == []


async def test_a_cookie_the_backend_sets_for_one_caller_never_reaches_another(remote, backend):
    backend.sets_cookie = "session=ada-only; Path=/"
    await call(remote, ADA, "whoami")
    backend.sets_cookie = None

    await call(remote, GRACE, "whoami")
    await call(remote, ADA, "whoami")

    assert len(backend.delegated_requests) == 3
    for request in backend.requests:
        assert "cookie" not in request.headers


RESOLUTION_CENTER_PATH = "/api/delegated/me/resolution-center"
DECISIONS_NOT_ALLOWED = (
    "Decision requests are not allowed for this connection. The person can allow them in "
    "Backplane, under their connected agents."
)
RESOLUTION_RULES = (
    "get_my_resolution_center reads the person's resolution center: the asks they track from "
    "mentions, and approvals waiting in their workspaces, limited to the workspaces and boards "
    "of this connection. It is read only. To read more of a section, call it again with that "
    "section, its next_cursor as cursor, and the same workspace_slug and status."
)


async def test_resolution_center_is_offered_only_to_grants_that_allow_it(remote):
    tools = await tools_of(remote, RITA)

    assert list(tools) == [*READS, RESOLUTION_TOOL]
    for caller in (ADA, GRACE, CARLA, DANA):
        assert RESOLUTION_TOOL not in await tools_of(remote, caller), caller.name


async def test_resolution_center_schema_lists_its_filters_and_reads_only(remote):
    tool = (await tools_of(remote, RITA))[RESOLUTION_TOOL]
    schema = tool["inputSchema"]
    properties = schema["properties"]

    assert set(properties) == {"workspace_slug", "status", "section", "cursor", "limit"}
    assert set(schema.get("required", [])) == set()
    assert allowed_values(properties["status"]) == {"active", "closed"}
    assert properties["status"]["default"] == "active"
    assert allowed_values(properties["section"]) == {
        "watches",
        "approvals",
        "questions",
        "paused_questions",
        "sent_questions",
        "question_history",
    }
    assert properties["limit"] | {"description": None} == {
        "default": 20,
        "minimum": 1,
        "maximum": 100,
        "title": "Limit",
        "type": "integer",
        "description": None,
    }
    assert tool["description"] and tool["title"]
    assert "outputSchema" not in tool
    assert {
        key: tool["annotations"][key]
        for key in (
            "readOnlyHint",
            "destructiveHint",
            "idempotentHint",
            "openWorldHint",
        )
    } == {
        "readOnlyHint": True,
        "destructiveHint": False,
        "idempotentHint": True,
        "openWorldHint": False,
    }


@pytest.mark.parametrize(
    ("arguments", "query"),
    [
        ({}, {"status": "active", "limit": "20"}),
        (
            {"workspace_slug": "south-space", "status": "closed", "limit": 5},
            {"workspace": "south-space", "status": "closed", "limit": "5"},
        ),
        ({"section": "approvals"}, {"status": "active", "limit": "20", "section": "approvals"}),
        (
            {"workspace_slug": RITA.slug, "section": "watches", "cursor": "watches-page-2"},
            {
                "workspace": RITA.slug,
                "status": "active",
                "limit": "20",
                "section": "watches",
                "cursor": "watches-page-2",
            },
        ),
    ],
    ids=["defaults", "workspace-closed-limit", "one-section", "continuation"],
)
async def test_resolution_center_sends_the_filters_given_and_nothing_unset(
    remote, backend, arguments, query
):
    result = await call(remote, RITA, RESOLUTION_TOOL, arguments)

    assert result.get("isError") is not True
    [request] = backend.tool_requests
    assert (request.method, request.url.path) == ("GET", RESOLUTION_CENTER_PATH)
    assert dict(request.url.params) == query
    assert request.headers["x-backplane-delegation"] == RITA.delegation


async def test_resolution_center_answers_with_a_compact_page_and_where_each_item_is(remote):
    center = text_of(await call(remote, RITA, RESOLUTION_TOOL))
    hint = center.pop("_hint")

    assert center == {
        "checked_at": CHECKED_AT,
        "questions": {"status": "unsupported", "_hint": DECISIONS_NOT_ALLOWED},
        "watches": {
            "status": "truncated",
            "total": 7,
            "next_cursor": "watches-page-2",
            "items": [
                {
                    "id": WATCH_ON_CARD_ID,
                    "workspace": RITA.slug,
                    "title": "Vendor contract",
                    "label": "Answer the vendor",
                    "annotation": "Before Friday",
                    "selection": "Can you confirm the renewal date?",
                    "needs_review": False,
                    "status": "active",
                    "created_at": "2026-12-01T09:00:00Z",
                    "url": f"{PUBLIC_URL}/{RITA.slug}/boards/{BOARD_ID}/kanban?card={CARD_ID}",
                },
                {
                    "id": WATCH_ON_BOARD_NOTE_ID,
                    "workspace": RITA.slug,
                    "title": "Vendor call",
                    "label": "Pick an owner",
                    "annotation": "Ask in standup",
                    "selection": "Who owns the follow-up?",
                    "needs_review": True,
                    "status": "active",
                    "created_at": "2026-12-01T09:00:00Z",
                    "url": f"{PUBLIC_URL}/{RITA.slug}/boards/{BOARD_ID}/notes",
                },
                {
                    "id": WATCH_ON_WORKSPACE_NOTE_ID,
                    "workspace": "south-space",
                    "title": "Office move",
                    "label": "Choose a week",
                    "annotation": None,
                    "selection": "Which week works?",
                    "needs_review": False,
                    "status": "active",
                    "created_at": "2026-12-01T09:00:00Z",
                    "url": f"{PUBLIC_URL}/south-space/notes",
                },
            ],
        },
        "approvals": {
            "status": "complete",
            "next_cursor": None,
            "items": [
                {
                    "approval_id": APPROVAL_ID,
                    "workspace": RITA.slug,
                    "category": "deploy",
                    "description": "Release the pilot build",
                    "created_at": "2026-12-03T09:00:00Z",
                    "url": f"{PUBLIC_URL}/{RITA.slug}/approvals",
                },
            ],
        },
    }
    assert "Read only" in hint
    assert "section" in hint and "next_cursor" in hint
    assert "workspace_slug" in hint and "status" in hint


async def test_resolution_center_links_encode_what_the_backend_named(remote, backend):
    odd_workspace = "Odd Space/2"
    answer = resolution_center_of(RITA)
    answer["watches"]["items"] = [
        watch_read(
            WATCH_ON_CARD_ID,
            odd_workspace,
            "card",
            CARD_ID,
            BOARD_ID,
            current_title="Vendor contract",
            selection="Renewal?",
            label="Answer",
            needs_review=False,
        )
    ]
    answer["approvals"]["items"] = [pending_approval(odd_workspace)]
    backend.resolution_center = answer

    center = text_of(await call(remote, RITA, RESOLUTION_TOOL))

    [watch] = center["watches"]["items"]
    [approval] = center["approvals"]["items"]
    assert watch["url"] == f"{PUBLIC_URL}/Odd%20Space%2F2/boards/{BOARD_ID}/kanban?card={CARD_ID}"
    assert approval["url"] == f"{PUBLIC_URL}/Odd%20Space%2F2/approvals"


async def test_resolution_center_keeps_an_unavailable_section_and_omits_one_not_returned(
    remote, backend
):
    backend.resolution_center = {
        "checked_at": CHECKED_AT,
        "questions": {"status": "unsupported"},
        "watches": {"status": "unavailable"},
    }

    center = text_of(await call(remote, RITA, RESOLUTION_TOOL))

    assert center["watches"] == {"status": "unavailable"}
    assert "approvals" not in center
    assert center["questions"] == {"status": "unsupported", "_hint": DECISIONS_NOT_ALLOWED}
    for section in ("paused_questions", "sent_questions", "question_history"):
        assert section not in center


async def test_resolution_center_passes_on_where_approvals_continue(remote, backend):
    backend.resolution_center = {
        "checked_at": CHECKED_AT,
        "questions": {"status": "unsupported"},
        "approvals": {
            "status": "truncated",
            "items": [pending_approval(RITA.slug)],
            "next_cursor": "approvals-page-2",
        },
    }

    center = text_of(await call(remote, RITA, RESOLUTION_TOOL, {"section": "approvals"}))

    assert "watches" not in center
    assert center["approvals"]["status"] == "truncated"
    assert center["approvals"]["next_cursor"] == "approvals-page-2"
    assert [item["approval_id"] for item in center["approvals"]["items"]] == [APPROVAL_ID]


async def test_resolution_center_leaves_out_what_only_the_backend_can_use(remote):
    center = text_of(await call(remote, RITA, RESOLUTION_TOOL))
    said = json.dumps(center)

    assert center["watches"]["items"] and center["approvals"]["items"]
    for backend_only in (
        "destination",
        "/api/",
        "source_revision",
        "occurrence",
        "notification_id",
        "updated_at",
        "workspace_id",
    ):
        assert backend_only not in said, backend_only


async def test_resolution_center_cursor_without_its_section_is_refused_before_any_request(
    remote, backend
):
    payload = text_of(await call(remote, RITA, RESOLUTION_TOOL, {"cursor": "watches-page-2"}))

    assert payload["error"] is True
    assert payload["error_code"] == "invalid_argument"
    assert payload["argument"] == "section"
    assert backend.tool_requests == []


@pytest.mark.parametrize("workspace_slug", ["../other", "other/boards", "%2e%2e", "Other_Legacy"])
async def test_resolution_center_workspace_that_cannot_be_one_is_refused_before_any_request(
    remote, backend, workspace_slug
):
    payload = text_of(
        await call(remote, RITA, RESOLUTION_TOOL, {"workspace_slug": workspace_slug})
    )

    assert payload["error_code"] == "invalid_argument"
    assert payload["argument"] == "workspace_slug"
    assert backend.tool_requests == []


async def test_resolution_center_workspace_outside_the_grant_answers_as_not_found(remote, backend):
    payload = text_of(await call(remote, RITA, RESOLUTION_TOOL, {"workspace_slug": "other-space"}))

    assert payload["error"] is True
    assert payload["status"] == 404
    assert payload["error_code"] == "not_found"
    [request] = backend.tool_requests
    assert request.url.params["workspace"] == "other-space"


async def test_resolution_center_outside_the_grant_says_how_the_person_allows_it(remote, backend):
    answer = await rpc(remote, ADA, "tools/call", {"name": RESOLUTION_TOOL, "arguments": {}})

    result = answer.get("result", {})
    assert "error" in answer or result.get("isError") is True
    assert RESOLUTION_REFUSAL in json.dumps(answer)
    assert backend.delegated_requests == []


@pytest.mark.parametrize(
    ("status", "body", "says"),
    [
        (401, {"detail": "Unauthorized"}, "authorize"),
        (
            403,
            {
                "detail": "This connection is not allowed to get_my_resolution_center.",
                "error_code": "insufficient_scope",
                "error_params": {"scope": "resolution:read"},
            },
            "resolution:read",
        ),
    ],
)
async def test_resolution_center_backend_refusals_become_tool_errors(
    remote, backend, status, body, says
):
    backend.delegated_status = status
    backend.delegated_error = body

    payload = text_of(await call(remote, RITA, RESOLUTION_TOOL))

    assert payload["error"] is True
    assert payload["status"] == status
    assert says in json.dumps(payload)


async def test_handshake_explains_the_resolution_center_only_when_offered(remote):
    reader = (await initialize(remote, RITA))["instructions"]

    assert RESOLUTION_RULES in flowing(reader)
    assert "—" not in reader and "–" not in reader
    for caller in (ADA, GRACE, CARLA, DANA):
        told = (await initialize(remote, caller))["instructions"]
        assert RESOLUTION_TOOL not in told, caller.name
        assert "resolution center" not in told, caller.name


async def test_resolution_center_calls_leave_a_record_without_arguments_or_results(remote, caplog):
    with caplog.at_level(logging.INFO, logger="valaris_mcp.remote"):
        result = await call(
            remote,
            RITA,
            RESOLUTION_TOOL,
            {"workspace_slug": RITA.slug, "section": "watches", "cursor": "watches-page-2"},
        )
        assert result.get("isError") is not True
        await call(remote, ADA, RESOLUTION_TOOL)

    lines = [r.getMessage() for r in caplog.records if r.name == "valaris_mcp.remote"]
    [served] = [line for line in lines if "grant=grant-of-rita" in line]
    [refused] = [line for line in lines if "grant=grant-of-ada" in line]
    assert f"tool={RESOLUTION_TOOL} " in served and "outcome=ok" in served
    assert f"tool={RESOLUTION_TOOL} " in refused and "outcome=denied" in refused
    everything = "\n".join(lines)
    for private in (
        RITA.slug,
        "watches-page-2",
        "Vendor contract",
        "Answer the vendor",
        "Before Friday",
        "renewal date",
        "Release the pilot build",
        WATCH_ON_CARD_ID,
        APPROVAL_ID,
        CARD_ID,
        RITA.token,
        RITA.delegation,
        SERVICE_SECRET,
    ):
        assert private not in everything, private


# ---------- decision requests ----------

NORA_BOARD = f"/api/delegated/workspaces/{NORA.slug}/boards/{BOARD_ID}"
NORA_WHERE = {"workspace_slug": NORA.slug, "board_id": BOARD_ID}
ASK = "Do we continue with this proposal?"
DECISION_REFUSAL = (
    "This connection cannot ask people to decide. The person can allow decision requests "
    "for it in Backplane, under their connected agents."
)
DECISION_ROLE_REFUSAL = (
    "Asking people to decide needs a member, admin or owner role in this workspace. This "
    "connection can still read the person's decision requests here. Ask in a workspace where "
    "the person holds such a role."
)
DECISION_RULES = (
    "request_decision asks a workspace member to decide on a card, or on a note on a card, as "
    "the person, in one call: Backplane sends it at once, records that an agent sent it through "
    "this connection, and returns its id and a link. It needs a member, admin or owner role in "
    "that workspace; a viewer cannot send one. Name the responder by user id, email or name. "
    "When several members match, nothing is sent and the error lists them: ask the person which "
    "one they mean, then call again with that user_id or email. Always send client_request_id: "
    "a UUID you generate once for that request. If you are unsure a call went through, call "
    "again with the same client_request_id and you get the same request back, with no second "
    "notification. Use a new client_request_id for every new request. Only the responder "
    "answers, signed in to Backplane; no "
    "tool here answers, declines or closes a request, and sending one approves or runs nothing. "
    "Read the outcome with get_decision_request."
)


def decision_url(workspace: str, decision_id: str, board_id: str = BOARD_ID) -> str:
    return (
        f"{PUBLIC_URL}/-/resolution-center?workspace={workspace}&board={board_id}"
        f"&question={decision_id}&scope={workspace}"
    )


def ask_arguments(**overrides) -> dict:
    return {
        **NORA_WHERE,
        "source_type": "card",
        "source_id": CARD_ID,
        "responder": "Sebastián",
        "question": ASK,
        "client_request_id": str(uuid.uuid4()),
        **overrides,
    }


async def test_decision_tools_are_offered_only_to_grants_that_allow_them(remote):
    assert list(await tools_of(remote, NORA)) == [*READS, RESOLUTION_TOOL, *DECISION_TOOLS]
    assert list(await tools_of(remote, PAZ)) == [*READS, *DECISION_TOOLS]
    for caller in (ADA, GRACE, CARLA, DANA, RITA):
        assert not set(DECISION_TOOLS) & set(await tools_of(remote, caller)), caller.name


async def test_decision_tool_schemas_list_their_arguments_and_what_they_change(remote):
    tools = await tools_of(remote, NORA)
    sending, reading = tools["request_decision"], tools["get_decision_request"]

    assert set(sending["inputSchema"]["properties"]) == {
        "workspace_slug", "board_id", "source_type", "source_id", "responder", "question",
        "client_request_id",
    }
    assert set(sending["inputSchema"]["required"]) == {
        "workspace_slug", "board_id", "source_type", "source_id", "responder", "question",
        "client_request_id",
    }
    assert allowed_values(sending["inputSchema"]["properties"]["source_type"]) == {"card", "note"}
    responder = sending["inputSchema"]["properties"]["responder"]
    assert (responder["minLength"], responder["maxLength"]) == (1, 320)
    request_id_help = sending["inputSchema"]["properties"]["client_request_id"]["description"]
    assert "UUID" in request_id_help and "retry" in request_id_help
    assert set(reading["inputSchema"]["properties"]) == {"workspace_slug", "board_id", "request_id"}
    assert set(reading["inputSchema"]["required"]) == {"workspace_slug", "board_id", "request_id"}
    hints = ("readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint")
    assert {key: sending["annotations"][key] for key in hints} == {
        "readOnlyHint": False, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False,
    }
    assert {key: reading["annotations"][key] for key in hints} == {
        "readOnlyHint": True, "destructiveHint": False, "idempotentHint": True, "openWorldHint": False,
    }
    for tool in (sending, reading):
        assert tool["description"] and tool["title"]
        assert "outputSchema" not in tool
        assert "—" not in json.dumps(tool) and "–" not in json.dumps(tool)


async def test_request_decision_sends_once_and_returns_a_compact_receipt(remote, backend):
    retry_key = str(uuid.uuid4())

    result = await call(remote, NORA, "request_decision", ask_arguments(client_request_id=retry_key))

    assert result.get("isError") is not True
    assert backend.writes == [
        (
            "POST",
            f"{NORA_BOARD}/decision-requests",
            {
                "source_type": "card",
                "source_id": CARD_ID,
                "responder": "Sebastián",
                "question": ASK,
                "client_request_id": retry_key,
            },
        )
    ]
    receipt = text_of(result)
    hint = receipt.pop("_hint")
    assert receipt == {
        "id": DECISION_ID,
        "question": ASK,
        "responder_name": "Sebastián Rojas",
        "sender_name": "Nora",
        "requested_via": CONNECTION_NAME,
        "source_type": "card",
        "source_title": "Vendor proposal",
        "outcome": None,
        "delivery": "sent",
        "url": decision_url(NORA.slug, DECISION_ID),
    }
    assert "Sebastián Rojas" in hint and "Backplane" in hint
    assert "get_decision_request" in hint


async def test_request_decision_on_a_note_sends_its_request_id(remote, backend):
    retry_key = str(uuid.uuid4())

    await call(
        remote,
        NORA,
        "request_decision",
        ask_arguments(source_type="note", source_id=NOTE_ID, client_request_id=retry_key),
    )

    [(_, _, sent)] = backend.writes
    assert sent == {
        "source_type": "note",
        "source_id": NOTE_ID,
        "responder": "Sebastián",
        "question": ASK,
        "client_request_id": retry_key,
    }


async def test_request_decision_without_a_request_id_is_refused_before_any_write(remote, backend):
    arguments = ask_arguments()
    del arguments["client_request_id"]

    answer = await rpc(remote, NORA, "tools/call", {"name": "request_decision", "arguments": arguments})

    result = answer.get("result", {})
    assert "error" in answer or result.get("isError") is True
    assert "client_request_id" in json.dumps(answer)
    assert backend.writes == []


async def test_request_decision_with_a_request_id_that_is_no_uuid_is_refused(remote, backend):
    payload = text_of(
        await call(remote, NORA, "request_decision", ask_arguments(client_request_id="retry-1"))
    )

    assert payload["error_code"] == "invalid_argument"
    assert payload["argument"] == "client_request_id"
    assert backend.tool_requests == []


async def test_request_decision_retried_says_nothing_new_was_sent(remote, backend):
    backend.replays = True

    receipt = text_of(await call(remote, NORA, "request_decision", ask_arguments()))

    assert receipt["id"] == DECISION_ID
    assert receipt["delivery"] == "already_sent"
    assert "nothing new was sent" in receipt["_hint"]


async def test_request_decision_ambiguous_responder_lists_who_to_ask_about(remote, backend):
    candidates = [
        {"user_id": "user-1", "name": "Sebastián Rojas", "email": "sebastian.r@example.test"},
        {"user_id": "user-2", "name": "Sebastian Mena", "email": "sebastian.m@example.test"},
    ]
    backend.delegated_status = 409
    backend.delegated_error = {
        "detail": "More than one member matches this responder.",
        "error_code": "decision_responder_ambiguous",
        "error_params": {"candidates": candidates},
    }

    payload = text_of(await call(remote, NORA, "request_decision", ask_arguments(responder="Sebastian")))

    assert payload["error"] is True
    assert payload["status"] == 409
    assert payload["error_code"] == "decision_responder_ambiguous"
    assert payload["error_params"] == {"candidates": candidates}
    assert "Nothing was sent" in payload["_hint"]
    assert "user_id" in payload["_hint"] and "email" in payload["_hint"]


async def test_request_decision_unknown_responder_says_nothing_was_sent(remote, backend):
    backend.delegated_status = 422
    backend.delegated_error = {
        "detail": "No member of this workspace matches this responder.",
        "error_code": "decision_responder_not_found",
    }

    payload = text_of(await call(remote, NORA, "request_decision", ask_arguments(responder="Nobody")))

    assert payload["error_code"] == "decision_responder_not_found"
    assert "Nothing was sent" in payload["_hint"]


async def test_get_decision_request_reads_the_outcome_and_where_it_is(remote, backend):
    backend.decision = answered(DECISION_ID, NORA.slug)

    decision = text_of(
        await call(remote, NORA, "get_decision_request", {**NORA_WHERE, "request_id": DECISION_ID})
    )

    [request] = backend.tool_requests
    assert (request.method, request.url.path) == ("GET", f"{NORA_BOARD}/decision-requests/{DECISION_ID}")
    assert decision == {
        "id": DECISION_ID,
        "workspace": NORA.slug,
        "board_id": BOARD_ID,
        "question": ASK,
        "sender_name": "Nora",
        "responder_name": "Sebastián Rojas",
        "origin": "agent",
        "requested_via": CONNECTION_NAME,
        "source_type": "card",
        "source_title": "Vendor proposal",
        "sent_at": "2026-12-11T09:00:00Z",
        "outcome": "answered",
        "answer": "Yes, continue with the vendor.",
        "resolution_note": None,
        "responded_at": "2026-12-11T11:00:00Z",
        "url": decision_url(NORA.slug, DECISION_ID),
    }


async def test_get_decision_request_says_an_open_request_waits_for_the_responder(remote):
    decision = text_of(
        await call(remote, PAZ, "get_decision_request", {"workspace_slug": PAZ.slug, "board_id": BOARD_ID, "request_id": DECISION_ID})
    )

    assert decision["outcome"] is None
    assert "Not answered yet" in decision["_hint"]


@pytest.mark.parametrize("name", DECISION_TOOLS)
async def test_decision_tools_outside_the_grant_say_how_the_person_allows_them(remote, backend, name):
    arguments = ask_arguments() if name == "request_decision" else {**NORA_WHERE, "request_id": DECISION_ID}

    answer = await rpc(remote, RITA, "tools/call", {"name": name, "arguments": arguments})

    result = answer.get("result", {})
    assert "error" in answer or result.get("isError") is True
    assert DECISION_REFUSAL in json.dumps(answer)
    assert backend.delegated_requests == []


@pytest.mark.parametrize(
    ("name", "arguments"),
    [
        ("request_decision", ask_arguments()),
        ("get_decision_request", {**NORA_WHERE, "request_id": DECISION_ID}),
    ],
    ids=DECISION_TOOLS,
)
async def test_a_decision_permission_removed_since_the_listing_says_how_to_allow_it(
    remote, backend, name, arguments
):
    backend.delegated_status = 403
    backend.delegated_error = {
        "detail": f"This connection is not allowed to {name}.",
        "error_code": "insufficient_scope",
        "error_params": {"scope": "decisions:request"},
    }

    payload = text_of(await call(remote, NORA, name, arguments))

    assert payload["status"] == 403
    assert payload["error_params"] == {"scope": "decisions:request"}
    assert payload["message"] == DECISION_REFUSAL


async def test_a_viewer_is_told_their_role_does_not_allow_asking(remote, backend):
    backend.delegated_status = 403
    backend.delegated_error = {
        "detail": "Your role in this workspace does not allow request_decision.",
        "error_code": "insufficient_scope",
        "error_params": {"scope": "decisions:request", "reason": "role"},
    }

    payload = text_of(await call(remote, NORA, "request_decision", ask_arguments()))

    assert payload["error_code"] == "insufficient_scope"
    assert payload["message"] == DECISION_ROLE_REFUSAL


@pytest.mark.parametrize(
    ("tool", "argument", "value"),
    [
        ("request_decision", "source_id", TRAVERSAL),
        ("request_decision", "source_id", CARD_ID[:8]),
        ("request_decision", "board_id", "../../other/boards/x"),
        ("request_decision", "workspace_slug", "other%2Fboards"),
        ("get_decision_request", "request_id", TRAVERSAL),
        ("get_decision_request", "request_id", f"{DECISION_ID}?x=1"),
        ("get_decision_request", "request_id", DECISION_ID[:8]),
        ("get_decision_request", "board_id", ".."),
    ],
)
async def test_decision_ids_that_could_leave_their_route_are_refused_before_any_call(
    remote, backend, tool, argument, value
):
    base = ask_arguments() if tool == "request_decision" else {**NORA_WHERE, "request_id": DECISION_ID}

    payload = text_of(await call(remote, NORA, tool, {**base, argument: value}))

    assert payload["error_code"] == "invalid_argument"
    assert payload["argument"] == argument
    assert backend.tool_requests == []


async def test_resolution_center_compacts_each_decision_section_with_where_it_is(remote):
    center = text_of(await call(remote, NORA, RESOLUTION_TOOL))

    def compact(decision: dict) -> dict:
        return {
            "id": decision["id"],
            "workspace": NORA.slug,
            "board_id": BOARD_ID,
            "question": decision["question"],
            "sender_name": decision["sender_name"],
            "responder_name": decision["responder_name"],
            "origin": "agent",
            "requested_via": CONNECTION_NAME,
            "source_type": "card",
            "source_title": "Vendor proposal",
            "sent_at": "2026-12-11T09:00:00Z",
            "outcome": decision["outcome"],
            "answer": decision["answer"],
            "resolution_note": None,
            "responded_at": decision["responded_at"],
            "url": decision_url(NORA.slug, decision["id"]),
        }

    sections = question_sections_of(NORA)
    assert center["questions"] == {
        "status": "complete", "total": 1, "next_cursor": None,
        "items": [compact(sections["questions"]["items"][0])],
    }
    assert center["paused_questions"] == {"status": "complete", "total": 0, "next_cursor": None, "items": []}
    assert center["sent_questions"] == {
        "status": "truncated", "total": 4, "next_cursor": "sent-page-2",
        "items": [compact(sections["sent_questions"]["items"][0])],
    }
    assert center["question_history"]["items"] == [compact(answered(ANSWERED_DECISION_ID, NORA.slug))]
    said = json.dumps(center)
    for backend_only in ("sender_id", "responder_id", "source_id", "can_resolve", "board_frozen", "source_scope"):
        assert backend_only not in said, backend_only


async def test_resolution_center_links_a_workspace_note_decision_without_a_board(remote, backend):
    on_workspace_note = decision_read(DECISION_ID, "south-space", board_id=None, source_type="note")
    backend.resolution_center = {
        "checked_at": CHECKED_AT,
        "questions": {"status": "complete", "total": 1, "items": [on_workspace_note]},
    }

    center = text_of(await call(remote, NORA, RESOLUTION_TOOL, {"section": "questions"}))

    [item] = center["questions"]["items"]
    assert item["board_id"] is None
    assert item["url"] == (
        f"{PUBLIC_URL}/-/resolution-center?workspace=south-space&source_scope=workspace"
        f"&question={DECISION_ID}&scope=south-space"
    )


async def test_resolution_center_continues_a_decision_section(remote, backend):
    await call(
        remote,
        NORA,
        RESOLUTION_TOOL,
        {"workspace_slug": NORA.slug, "section": "sent_questions", "cursor": "sent-page-2"},
    )

    [request] = backend.tool_requests
    assert dict(request.url.params) == {
        "workspace": NORA.slug,
        "status": "active",
        "limit": "20",
        "section": "sent_questions",
        "cursor": "sent-page-2",
    }


async def test_handshake_explains_decision_requests_only_when_offered(remote):
    asking = (await initialize(remote, NORA))["instructions"]
    asking_only = (await initialize(remote, PAZ))["instructions"]

    assert DECISION_RULES in flowing(asking)
    assert DECISION_RULES in flowing(asking_only)
    assert "—" not in asking and "–" not in asking
    # Without the resolution center, nothing points at it.
    assert RESOLUTION_TOOL not in asking_only
    for caller in (ADA, GRACE, CARLA, DANA, RITA):
        told = (await initialize(remote, caller))["instructions"]
        assert "request_decision" not in told, caller.name
        assert "get_decision_request" not in told, caller.name


async def test_decision_calls_leave_a_record_without_arguments_or_results(remote, caplog):
    with caplog.at_level(logging.INFO, logger="valaris_mcp.remote"):
        sent = await call(remote, NORA, "request_decision", ask_arguments())
        read = await call(remote, NORA, "get_decision_request", {**NORA_WHERE, "request_id": DECISION_ID})
        assert sent.get("isError") is not True and read.get("isError") is not True

    lines = [r.getMessage() for r in caplog.records if r.name == "valaris_mcp.remote"]
    for name in DECISION_TOOLS:
        record = next(line for line in lines if f"tool={name} " in line)
        assert "grant=grant-of-nora" in record and "outcome=ok" in record
    everything = "\n".join(lines)
    for private in (ASK, "Sebastián", "Vendor proposal", DECISION_ID, CARD_ID, NORA.slug, NORA.delegation):
        assert private not in everything, private
