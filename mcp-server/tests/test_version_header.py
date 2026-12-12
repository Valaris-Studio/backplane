# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Every request to the Backplane API says which backplane-mcp sent it, so the
instance can tell an outdated install apart; a signed storage URL never does."""
from __future__ import annotations

import httpx
import pytest

from valaris_mcp import client as client_module
from valaris_mcp.client import MCP_VERSION_HEADER, ValarisClient
from valaris_mcp.version import server_version

pytestmark = pytest.mark.anyio

SIGNED_PUT = (
    "https://storage.googleapis.com/bucket/object.png"
    "?X-Goog-Algorithm=GOOG4-RSA-SHA256&X-Goog-Signature=abc123"
)


def _capturing_client(monkeypatch, *, api_key: str) -> tuple[ValarisClient, list[httpx.Request]]:
    monkeypatch.setattr(client_module, "API_KEY", api_key)
    monkeypatch.setattr(client_module, "IAP_AUDIENCE", "")
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json={"status": "ok"})

    transport = httpx.MockTransport(handler)
    api = ValarisClient()
    # Keep the client's own default headers: they are what is under test.
    api._http = httpx.AsyncClient(
        base_url="http://backend", headers=api._http.headers, transport=transport
    )
    api._storage_transport = transport
    return api, seen


def test_the_header_name_is_the_one_the_backend_reads():
    assert MCP_VERSION_HEADER == "X-Backplane-MCP-Version"


@pytest.mark.parametrize("api_key", ["vlr_test_key", ""])
async def test_every_api_request_carries_the_server_version(monkeypatch, api_key):
    api, seen = _capturing_client(monkeypatch, api_key=api_key)

    await api.get("/me")
    await api.post("/me/mcp-invocations", {"id": "x"})
    await api.patch("/workspaces/w", {"name": "n"})
    await api.put("/workspaces/w/boards/b", {"name": "n"})
    await api.delete("/workspaces/w/boards/b")
    await api.request_raw("GET", "/health")
    await api.put_bytes("/api/local-storage/upload/w/a.png", b"png", "image/png")

    assert len(seen) == 7
    for request in seen:
        assert request.url.path.startswith("/api/"), request.url
        assert request.headers[MCP_VERSION_HEADER] == server_version()


async def test_an_explicit_per_request_header_does_not_drop_the_version(monkeypatch):
    api, seen = _capturing_client(monkeypatch, api_key="vlr_test_key")

    await api.get("/me", headers={"X-Session": "s"})

    (request,) = seen
    assert request.headers[MCP_VERSION_HEADER] == server_version()
    assert request.headers["X-Session"] == "s"


async def test_a_signed_storage_url_never_receives_the_server_version(monkeypatch):
    api, seen = _capturing_client(monkeypatch, api_key="vlr_test_key")

    await api.put_bytes(SIGNED_PUT, b"png", "image/png")

    (request,) = seen
    assert str(request.url) == SIGNED_PUT
    assert MCP_VERSION_HEADER.lower() not in request.headers
