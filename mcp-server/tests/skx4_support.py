# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Shared helpers for the SKX-4 tests (skill authoring through MCP).

The tools run against the REAL `ValarisClient` wired to an in-process
`httpx.MockTransport`, so a test sees the method, path, query and JSON body
that would reach the backend, and the tool is free to use `client.post`,
`client.get` or `client.request_raw`. Nothing here can reach a network.
"""
from __future__ import annotations

import inspect
import json
import re
from dataclasses import dataclass, field

import httpx
import pytest

from valaris_mcp.client import ValarisClient
from valaris_mcp.server import mcp

from .conftest import make_ctx

WORKSPACE = "acme"
SKILL = "pdf-tools"
API_ROOT = f"/api/workspaces/{WORKSPACE}"
SKILL_ROOT = f"{API_ROOT}/skills/{SKILL}"
SAVE_PATH = f"{SKILL_ROOT}/save"

# Every tool result in this server carries its guidance under `_hint`.
HINT_KEY = "_hint"

EM_DASH = "—"

_DUMMY_ARG = "dummy"


@dataclass
class Recorded:
    method: str
    path: str
    query: dict[str, str]
    body: object


@dataclass
class FakeBackend:
    """Canned responses keyed by (METHOD, path); unknown routes answer 404."""

    routes: dict[tuple[str, str], tuple[int, object]] = field(default_factory=dict)
    requests: list[Recorded] = field(default_factory=list)

    def on(self, method: str, path: str, status: int, payload: object) -> "FakeBackend":
        self.routes[(method.upper(), path)] = (status, payload)
        return self

    def handle(self, request: httpx.Request) -> httpx.Response:
        body = json.loads(request.content) if request.content else None
        self.requests.append(
            Recorded(request.method, request.url.path, dict(request.url.params), body)
        )
        status, payload = self.routes.get(
            (request.method, request.url.path),
            (404, error_body(f"no canned route for {request.method} {request.url.path}")),
        )
        return httpx.Response(status, json=payload)

    def sent(self, method: str, path: str) -> list[Recorded]:
        return [r for r in self.requests if r.method == method.upper() and r.path == path]

    def only(self, method: str, path: str) -> Recorded:
        matching = self.sent(method, path)
        seen = [(r.method, r.path) for r in self.requests]
        assert len(matching) == 1, f"expected one {method} {path}, backend saw {seen}"
        return matching[0]


def error_body(
    detail: object, error_code: str | None = None, context: dict | None = None
) -> dict:
    """The backend's error envelope (backend/app/main.py exception handlers)."""
    return {
        "detail": detail,
        "error_code": error_code,
        "error_params": None,
        "context": context,
    }


@pytest.fixture
def backend() -> FakeBackend:
    return FakeBackend()


@pytest.fixture
def skx_ctx(backend: FakeBackend, monkeypatch: pytest.MonkeyPatch):
    # __init__ would read credentials from the environment; the transport
    # below is the only thing this client can ever talk to.
    monkeypatch.setattr("valaris_mcp.client.IAP_AUDIENCE", "", raising=False)
    client = object.__new__(ValarisClient)
    client._http = httpx.AsyncClient(
        base_url="http://backplane.invalid", transport=httpx.MockTransport(backend.handle)
    )
    client._id_token_credentials = None
    return make_ctx(client)


def skill_tool(name: str):
    """The tool function, or a plain test failure naming the missing tool."""
    import valaris_mcp.tools.skills as skills_module

    fn = getattr(skills_module, name, None)
    if fn is None:
        pytest.fail(f"valaris_mcp.tools.skills.{name} does not exist yet")
    return fn


def registered_tool(name: str):
    tool = mcp._tool_manager._tools.get(name)
    if tool is None:
        pytest.fail(f"MCP tool {name!r} is not registered")
    return tool


async def wire_tool(name: str):
    """The tool as `tools/list` serialises it."""
    for tool in await mcp.list_tools():
        if tool.name == name:
            return tool
    pytest.fail(f"MCP tool {name!r} is not in tools/list")


def schema_properties(name: str) -> dict:
    return registered_tool(name).parameters.get("properties", {})


def schema_required(name: str) -> set[str]:
    return set(registered_tool(name).parameters.get("required", []))


async def call(name: str, ctx, **kwargs) -> dict:
    return json.loads(await skill_tool(name)(ctx=ctx, **kwargs))


def hint_of(result: dict) -> str:
    hint = result.get(HINT_KEY)
    assert isinstance(hint, str) and hint.strip(), f"no {HINT_KEY} in {sorted(result)}"
    return hint


def flat(text: str) -> str:
    """Lowercased with whitespace runs collapsed, so wrapped prose matches."""
    return re.sub(r"\s+", " ", text).lower()


def registered_prompt(name: str):
    from valaris_mcp import prompts as _prompts  # noqa: F401  registers @mcp.prompt

    prompt = mcp._prompt_manager._prompts.get(name)
    if prompt is None:
        pytest.fail(f"MCP prompt {name!r} is not registered")
    return prompt


def render_prompt(name: str, **overrides: str) -> list[str]:
    """Both renderings: optional params left at their defaults, and all filled."""
    prompt = registered_prompt(name)
    params = inspect.signature(prompt.fn).parameters.values()
    required = {p.name: _DUMMY_ARG for p in params if p.default is inspect.Parameter.empty}
    everything = {p.name: _DUMMY_ARG for p in params}
    for kwargs in (required, everything):
        kwargs.update({key: value for key, value in overrides.items() if key in kwargs})
    return [prompt.fn(**required), prompt.fn(**everything)]


# Statements that stopped being true with SKX-4: skill authoring is no longer
# human-only or UI-only, and a person does not review every change.
STALE_SKILL_CLAIMS: tuple[re.Pattern[str], ...] = tuple(
    re.compile(pattern)
    for pattern in (
        r"human approval",
        r"human[- /]+(and[- /]+)?ui[- ]only",
        r"human[- ]only",
        r"ui[- ]only",
        r"humans? (always )?reviews?",
        r"a human decides",
        r"rejects human callers",
        r"human sessions author",
        r"for human ones",
        r"no agent session publishes",
        r"no mcp draft-authoring tool",
    )
)


def stale_skill_claims(text: str) -> list[str]:
    """Stale claims found in the paragraphs of `text` that talk about skills."""
    found: list[str] = []
    for paragraph in re.split(r"\n\s*\n", text):
        prose = flat(paragraph)
        if "skill" not in prose:
            continue
        found.extend(
            f"{pattern.pattern!r} in: {prose[:160]}"
            for pattern in STALE_SKILL_CLAIMS
            if pattern.search(prose)
        )
    return found
