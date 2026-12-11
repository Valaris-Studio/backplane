# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The remote MCP resource: a client with no credential is told where to get
one, a credential is accepted only as the backend currently describes it, and
each request carries its own caller and nobody else's."""
from __future__ import annotations

import json
from collections.abc import Callable

import anyio
import httpx
import pytest

from valaris_mcp.remote import (
    BUSY_RETRY_AFTER_SECONDS,
    UNAVAILABLE_RETRY_AFTER_SECONDS,
    BackendTokenVerifier,
    RemoteConfigurationError,
    RemoteSettings,
    build_remote_server,
)
from valaris_mcp.server import server_version

pytestmark = pytest.mark.anyio

PUBLIC_URL = "https://backplane.test"
RESOURCE_URL = f"{PUBLIC_URL}/mcp"
API_URL = "http://backend.internal:8000"
SERVICE_SECRET = "test-remote-mcp-service-secret-0123456789abcdef"
HEADERS = {"Accept": "application/json, text/event-stream"}

def access_token(name: str) -> str:
    """Shaped as the backend mints them: the prefix, then token_urlsafe(32)."""
    return "bpm_at_" + name.ljust(43, "0")


ADA_TOKEN = access_token("ada")
GRACE_TOKEN = access_token("grace")


def initialize_request(request_id: int = 1) -> dict:
    return {
        "jsonrpc": "2.0",
        "id": request_id,
        "method": "initialize",
        "params": {
            "protocolVersion": "2025-06-18",
            "capabilities": {},
            "clientInfo": {"name": "remote-resource-fixture", "version": "1"},
        },
    }


def delegation(subject: str, board_id: str, **overrides) -> dict:
    described = {
        "active": True,
        "sub": subject,
        "client_id": "https://agent.example/oauth/client.json",
        "client_name": "Example CLI Agent",
        "grant_id": f"grant-of-{subject}",
        "aud": RESOURCE_URL,
        "iss": PUBLIC_URL,
        "exp": 4102444800,
        "scope": "boards:read offline_access",
        "role": "member",
        "workspace": {"id": f"workspace-of-{subject}", "slug": f"{subject}-space"},
        "board_ids": [board_id],
        "operations": ["whoami", "list_boards"],
        "delegation": f"delegation-of-{subject}",
    }
    described.update(overrides)
    return described


class FakeBackend:
    """Stands in for the backend's service channel and records what reached it."""

    def __init__(self):
        self.delegations: dict[str, dict] = {
            ADA_TOKEN: delegation("ada", "board-ada"),
            GRACE_TOKEN: delegation("grace", "board-grace"),
        }
        self.requests: list[httpx.Request] = []
        # Answers introspection instead of the canned delegations when set.
        self.trouble: Callable[[httpx.Request], httpx.Response] | None = None

    def __call__(self, request: httpx.Request) -> httpx.Response:
        self.requests.append(request)
        if self.trouble is not None:
            return self.trouble(request)
        if request.headers.get("authorization") != f"Bearer {SERVICE_SECRET}":
            return httpx.Response(401, json={"detail": "Unauthorized"})
        if request.url.path == "/api/delegated/me":
            subject = request.headers["x-backplane-delegation"].removeprefix("delegation-of-")
            return httpx.Response(
                200, json={"id": subject, "email": f"{subject}@example.test", "name": subject.title()}
            )
        asked = json.loads(request.content)
        return httpx.Response(200, json=self.delegations.get(asked["token"], {"active": False}))


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def backend() -> FakeBackend:
    return FakeBackend()


@pytest.fixture
async def remote(backend):
    server = build_remote_server(
        RemoteSettings(
            public_url=PUBLIC_URL, api_url=API_URL, service_secret=SERVICE_SECRET
        ),
        backend_transport=httpx.MockTransport(backend),
    )
    app = server.streamable_http_app()
    with anyio.fail_after(10):
        async with server.session_manager.run():
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url=PUBLIC_URL,
                headers=HEADERS,
            ) as http:
                yield http


def bearer(token: str) -> dict[str, str]:
    return {"Authorization": f"Bearer {token}"}


async def call_tool(http: httpx.AsyncClient, token: str, name: str, request_id: int = 2):
    response = await http.post(
        "/mcp",
        headers=bearer(token),
        json={
            "jsonrpc": "2.0",
            "id": request_id,
            "method": "tools/call",
            "params": {"name": name, "arguments": {}},
        },
    )
    assert response.status_code == 200, response.text
    return response.json()["result"]


async def test_remote_client_without_credential_is_told_where_to_authorize(remote, backend):
    response = await remote.post("/mcp", json=initialize_request())

    assert response.status_code == 401
    challenge = response.headers["www-authenticate"]
    assert challenge.startswith("Bearer ")
    assert (
        f'resource_metadata="{PUBLIC_URL}/.well-known/oauth-protected-resource/mcp"'
        in challenge
    )
    # No scope in the challenge: the client then asks for everything the
    # resource metadata lists, and the person narrows it at consent.
    assert "scope=" not in challenge
    # RFC 6750 §3.1: no credentials, no error code. Claude's connector dialog
    # stopped after a 401 that said invalid_token and could not tell the server
    # signs in with OAuth.
    assert "error=" not in challenge
    # Nothing was asked of the backend for a request that carried no token.
    assert backend.requests == []


@pytest.mark.parametrize(
    "authorization", ["Basic dXNlcjpwYXNz", "Bearer", "Bearer   "]
)
async def test_remote_client_without_a_bearer_token_gets_the_plain_challenge(
    remote, backend, authorization
):
    response = await remote.post(
        "/mcp", headers={"Authorization": authorization}, json=initialize_request()
    )

    assert response.status_code == 401
    assert "error=" not in response.headers["www-authenticate"]
    assert "resource_metadata=" in response.headers["www-authenticate"]
    assert backend.requests == []


async def test_remote_serves_no_discovery_metadata_of_its_own(remote):
    """The backend publishes the resource metadata, behind the same switch as
    the issuer's. This service answering too would be a second source."""
    for path in (
        "/.well-known/oauth-protected-resource/mcp",
        "/.well-known/oauth-protected-resource",
        "/.well-known/oauth-authorization-server",
    ):
        assert (await remote.get(path)).status_code == 404, path


async def test_remote_authorized_client_completes_the_handshake(remote):
    initialized = await remote.post(
        "/mcp", headers=bearer(ADA_TOKEN), json=initialize_request()
    )

    assert initialized.status_code == 200, initialized.text
    server_info = initialized.json()["result"]["serverInfo"]
    assert server_info["name"] == "Backplane"
    # Backplane's own release, not the MCP SDK's version.
    assert server_info["version"] == server_version()


async def test_remote_whoami_is_the_callers_own_identity(remote):
    result = await call_tool(remote, ADA_TOKEN, "whoami")

    assert result.get("isError") is not True
    identity = json.loads(result["content"][0]["text"])
    assert identity == {"id": "ada", "email": "ada@example.test", "name": "Ada"}


async def test_remote_concurrent_callers_each_keep_their_own_identity(remote):
    identities: dict[str, list[str]] = {ADA_TOKEN: [], GRACE_TOKEN: []}

    async def ask(token: str, request_id: int) -> None:
        result = await call_tool(remote, token, "whoami", request_id)
        identities[token].append(json.loads(result["content"][0]["text"])["id"])

    async with anyio.create_task_group() as callers:
        for round_index in range(10):
            callers.start_soon(ask, ADA_TOKEN, 100 + round_index)
            callers.start_soon(ask, GRACE_TOKEN, 200 + round_index)

    assert identities[ADA_TOKEN] == ["ada"] * 10
    assert identities[GRACE_TOKEN] == ["grace"] * 10


async def test_remote_asks_the_backend_over_the_service_channel_only(remote, backend):
    await call_tool(remote, ADA_TOKEN, "whoami")

    introspections = [
        request for request in backend.requests
        if request.url.path == "/api/internal/mcp/introspect"
    ]
    assert introspections
    for request in backend.requests:
        # The caller's token is the question, never this service's credential.
        assert request.headers["authorization"] == f"Bearer {SERVICE_SECRET}"
    for request in introspections:
        assert str(request.url) == f"{API_URL}/api/internal/mcp/introspect"
        assert json.loads(request.content) == {
            "token": ADA_TOKEN,
            "resource": RESOURCE_URL,
        }


@pytest.mark.parametrize(
    "described",
    [
        {"active": False},
        delegation("ada", "board-ada", aud="https://other.example/mcp"),
        delegation("ada", "board-ada", exp=1),
    ],
)
async def test_remote_token_the_backend_does_not_vouch_for_is_refused(
    remote, backend, described
):
    backend.delegations[ADA_TOKEN] = described

    response = await remote.post(
        "/mcp", headers=bearer(ADA_TOKEN), json=initialize_request()
    )

    assert response.status_code == 401
    assert 'error="invalid_token"' in response.headers["www-authenticate"]
    assert "resource_metadata=" in response.headers["www-authenticate"]


async def test_remote_revocation_applies_to_the_next_request(remote, backend):
    assert (await call_tool(remote, ADA_TOKEN, "whoami")).get("isError") is not True

    backend.delegations[ADA_TOKEN] = {"active": False}
    after = await remote.post(
        "/mcp",
        headers=bearer(ADA_TOKEN),
        json={
            "jsonrpc": "2.0",
            "id": 3,
            "method": "tools/call",
            "params": {"name": "whoami", "arguments": {}},
        },
    )

    assert after.status_code == 401


SETTINGS = RemoteSettings(public_url=PUBLIC_URL, api_url=API_URL, service_secret=SERVICE_SECRET)


async def claims_for(backend: FakeBackend, token: str) -> dict:
    async with httpx.AsyncClient(
        base_url=API_URL,
        headers={"Authorization": f"Bearer {SERVICE_SECRET}"},
        transport=httpx.MockTransport(backend),
    ) as http:
        access = await BackendTokenVerifier(SETTINGS, http).verify_token(token)
    assert access is not None
    return access.claims


async def test_remote_token_claims_list_every_workspace_of_the_grant(backend):
    granted = [
        {
            "id": "workspace-north", "slug": "north-space", "role": "member",
            "scope": "boards:read cards:write", "operations": ["whoami", "create_card"],
            "all_boards": True,
        },
        {
            "id": "workspace-south", "slug": "South_Legacy", "role": "viewer",
            "scope": "boards:read", "operations": ["whoami"], "all_boards": False,
        },
    ]
    backend.delegations[ADA_TOKEN] = delegation(
        "ada", "board-ada", workspaces=granted, operations=["whoami", "create_card"]
    )

    claims = await claims_for(backend, ADA_TOKEN)

    assert claims["workspaces"] == granted
    assert claims["operations"] == ["whoami", "create_card"]


async def test_remote_token_from_an_older_backend_keeps_its_one_workspace(backend):
    # Before several workspaces per grant, introspection named only one.
    claims = await claims_for(backend, ADA_TOKEN)

    assert claims["workspaces"] == [{"id": "workspace-of-ada", "slug": "ada-space"}]


async def test_remote_token_without_the_read_scope_is_insufficient(remote, backend):
    backend.delegations[ADA_TOKEN] = delegation("ada", "board-ada", scope="offline_access")

    response = await remote.post(
        "/mcp", headers=bearer(ADA_TOKEN), json=initialize_request()
    )

    assert response.status_code == 403
    assert 'error="insufficient_scope"' in response.headers["www-authenticate"]


BACKEND_DETAIL = "psycopg.OperationalError: connection to db-primary.internal refused"


def backend_answers(status: int, **headers: str) -> Callable[[httpx.Request], httpx.Response]:
    return lambda request: httpx.Response(status, text=BACKEND_DETAIL, headers=headers)


def backend_raises(error: type[httpx.TransportError]) -> Callable[[httpx.Request], httpx.Response]:
    def fail(request: httpx.Request) -> httpx.Response:
        raise error(BACKEND_DETAIL, request=request)

    return fail


def assert_not_a_verdict_on_the_token(response: httpx.Response) -> None:
    """A client told invalid_token discards its tokens and starts authorization
    over; a backend that could not answer is no reason to."""
    assert "invalid_token" not in response.headers.get("www-authenticate", "")
    assert "invalid_token" not in response.text
    assert BACKEND_DETAIL not in response.text


@pytest.mark.parametrize(
    "trouble",
    [
        backend_answers(500),
        backend_answers(502),
        backend_answers(503, **{"Retry-After": "120"}),
        backend_raises(httpx.ConnectError),
        backend_raises(httpx.ConnectTimeout),
        backend_raises(httpx.ReadTimeout),
    ],
    ids=["500", "502", "503", "connect-error", "connect-timeout", "read-timeout"],
)
async def test_remote_backend_outage_refuses_instead_of_guessing(remote, backend, trouble):
    backend.trouble = trouble

    response = await remote.post(
        "/mcp", headers=bearer(ADA_TOKEN), json=initialize_request()
    )

    assert response.status_code == 503
    assert response.headers["retry-after"] == str(UNAVAILABLE_RETRY_AFTER_SECONDS)
    assert_not_a_verdict_on_the_token(response)
    assert backend.requests


@pytest.mark.parametrize(
    ("backend_retry_after", "answered_retry_after"),
    [
        ("17", "17"),
        (None, str(BUSY_RETRY_AFTER_SECONDS)),
        ("Wed, 21 Oct 2026 07:28:00 GMT", str(BUSY_RETRY_AFTER_SECONDS)),
    ],
)
async def test_remote_backend_rate_limit_is_passed_on_not_a_logout(
    remote, backend, backend_retry_after, answered_retry_after
):
    headers = {"Retry-After": backend_retry_after} if backend_retry_after else {}
    backend.trouble = backend_answers(429, **headers)

    response = await remote.post(
        "/mcp", headers=bearer(ADA_TOKEN), json=initialize_request()
    )

    assert response.status_code == 429
    assert response.headers["retry-after"] == answered_retry_after
    assert_not_a_verdict_on_the_token(response)


@pytest.mark.parametrize(
    "token",
    [
        "bpm_at_",
        "bpm_at_short",
        access_token("ada")[:-1],
        access_token("ada") + "0",
        access_token("ada")[:-1] + "=",
        access_token("ada")[:-1] + "/",
        access_token("ada").replace("bpm_at_", "bpm_rt_"),
        "vlr_" + "0" * 43,
    ],
    ids=["prefix-only", "short", "one-short", "one-long", "padding", "slash", "refresh-token", "api-key"],
)
async def test_remote_token_that_cannot_be_ours_is_refused_without_asking(
    remote, backend, token
):
    response = await remote.post("/mcp", headers=bearer(token), json=initialize_request())

    assert response.status_code == 401
    assert 'error="invalid_token"' in response.headers["www-authenticate"]
    assert backend.requests == []


async def test_remote_wrong_service_secret_authorizes_nobody(backend):
    server = build_remote_server(
        RemoteSettings(
            public_url=PUBLIC_URL,
            api_url=API_URL,
            service_secret="not-the-secret-the-backend-expects-000000",
        ),
        backend_transport=httpx.MockTransport(backend),
    )
    app = server.streamable_http_app()
    with anyio.fail_after(10):
        async with server.session_manager.run():
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url=PUBLIC_URL, headers=HEADERS
            ) as http:
                response = await http.post(
                    "/mcp", headers=bearer(ADA_TOKEN), json=initialize_request()
                )

    # The backend refused this service, not the caller: an operator problem
    # (or a secret rotation half done) must not make every client log out.
    assert response.status_code == 503
    assert_not_a_verdict_on_the_token(response)


def test_remote_settings_come_from_the_deployment_environment():
    settings = RemoteSettings.from_env(
        {
            "BACKPLANE_URL": "https://backplane.example/",
            "VALARIS_API_URL": "http://backend:8000",
            "REMOTE_MCP_SERVICE_SECRET": SERVICE_SECRET,
        }
    )

    assert settings.public_url == "https://backplane.example"
    assert settings.resource_url == "https://backplane.example/mcp"
    assert settings.api_url == "http://backend:8000"


@pytest.mark.parametrize(
    "loopback_origin", ["http://localhost:8080", "http://127.0.0.1:5173"]
)
def test_remote_settings_allow_a_loopback_origin_for_local_work(loopback_origin):
    settings = RemoteSettings.from_env(
        {
            "BACKPLANE_URL": loopback_origin,
            "VALARIS_API_URL": "http://localhost:8000",
            "REMOTE_MCP_SERVICE_SECRET": SERVICE_SECRET,
        }
    )

    assert settings.resource_url == f"{loopback_origin}/mcp"


@pytest.mark.parametrize(
    ("environ", "named_in_diagnostic"),
    [
        ({"VALARIS_API_URL": "http://backend:8000", "REMOTE_MCP_SERVICE_SECRET": SERVICE_SECRET}, "BACKPLANE_URL"),
        ({"BACKPLANE_URL": "http://backplane.example", "VALARIS_API_URL": "http://backend:8000", "REMOTE_MCP_SERVICE_SECRET": SERVICE_SECRET}, "BACKPLANE_URL"),
        ({"BACKPLANE_URL": "https://backplane.example/app", "VALARIS_API_URL": "http://backend:8000", "REMOTE_MCP_SERVICE_SECRET": SERVICE_SECRET}, "BACKPLANE_URL"),
        ({"BACKPLANE_URL": "https://backplane.example", "REMOTE_MCP_SERVICE_SECRET": SERVICE_SECRET}, "VALARIS_API_URL"),
        ({"BACKPLANE_URL": "https://backplane.example", "VALARIS_API_URL": "http://backend:8000"}, "REMOTE_MCP_SERVICE_SECRET"),
        ({"BACKPLANE_URL": "https://backplane.example", "VALARIS_API_URL": "http://backend:8000", "REMOTE_MCP_SERVICE_SECRET": "short"}, "REMOTE_MCP_SERVICE_SECRET"),
    ],
)
def test_remote_incomplete_environment_is_a_readable_refusal(environ, named_in_diagnostic):
    with pytest.raises(RemoteConfigurationError) as refusal:
        RemoteSettings.from_env(environ)

    assert named_in_diagnostic in str(refusal.value)
    assert SERVICE_SECRET not in str(refusal.value)


def test_remote_module_leaves_the_local_tool_surface_alone():
    """Building the remote resource must not register anything on the stdio
    server that runners and local agents use."""
    from valaris_mcp.server import mcp as local_server

    before = sorted(tool.name for tool in local_server._tool_manager.list_tools())
    build_remote_server(
        RemoteSettings(
            public_url=PUBLIC_URL, api_url=API_URL, service_secret=SERVICE_SECRET
        )
    )
    after = sorted(tool.name for tool in local_server._tool_manager.list_tools())

    assert before == after
    assert "whoami" in before


def test_remote_service_logs_one_plain_line_per_record(capsys):
    """The SDK's default handler wraps records at terminal width, which splits
    an identifier across lines; a service log has to stay greppable."""
    import logging

    from valaris_mcp.remote import use_plain_service_logging

    root = logging.getLogger()
    before = list(root.handlers), root.level
    try:
        build_remote_server(
            RemoteSettings(
                public_url=PUBLIC_URL, api_url=API_URL, service_secret=SERVICE_SECRET
            )
        )
        use_plain_service_logging()
        grant = "4d580883-f95a-4e7b-b52a-93be3a75b72d"
        logging.getLogger("valaris_mcp.remote").info(
            "mcp remote tool=list_notes grant=%s client=agent.example outcome=ok ms=30", grant
        )
    finally:
        handlers = list(root.handlers)
        root.handlers[:], root.level = before[0], before[1]

    written = capsys.readouterr().err
    [line] = [line for line in written.splitlines() if "tool=list_notes" in line]
    assert f"grant={grant} client=agent.example outcome=ok ms=30" in line
    assert all(type(handler).__name__ != "RichHandler" for handler in handlers)


@pytest.mark.parametrize("method", ["GET", "DELETE"])
async def test_remote_offers_no_stream_or_session_to_open_or_close(remote, method):
    """Stateless: there is no server stream to listen on and no session to end.
    Saying so (405) beats an idle stream held open per client until a proxy
    timeout, then reopened."""
    with anyio.fail_after(5):
        response = await remote.request(
            method, "/mcp", headers={**bearer(ADA_TOKEN), "Accept": "text/event-stream"}
        )

    assert response.status_code == 405
    assert response.headers["allow"] == "POST"


async def test_remote_anonymous_get_is_still_told_to_authorize(remote):
    with anyio.fail_after(5):
        response = await remote.get("/mcp", headers={"Accept": "text/event-stream"})

    assert response.status_code == 401
    assert "resource_metadata=" in response.headers["www-authenticate"]
