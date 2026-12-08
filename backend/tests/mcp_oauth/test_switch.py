# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The remote MCP is one deployment decision: off it does not exist, on with
an incomplete configuration the backend refuses to start."""

import pytest
from httpx import ASGITransport, AsyncClient

from app.config import settings
from app.database import get_db
from app.main import create_app
from tests.mcp_oauth.conftest import (
    PUBLIC_ORIGIN,
    SERVICE_SECRET,
    connect,
    service_channel,
    signed_in,
)

REMOTE_MCP_ROUTES = [
    ("GET", "/.well-known/oauth-authorization-server"),
    ("GET", "/.well-known/oauth-protected-resource/mcp"),
    ("GET", "/api/mcp/oauth/authorize"),
    ("GET", "/api/mcp/oauth/consent"),
    ("POST", "/api/mcp/oauth/consent"),
    ("POST", "/api/mcp/oauth/token"),
    ("POST", "/api/mcp/oauth/revoke"),
    ("POST", "/api/internal/mcp/introspect"),
]


@pytest.fixture
async def switched_off_http(db_session, monkeypatch):
    monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", False)
    app = create_app()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url=PUBLIC_ORIGIN
    ) as http:
        yield http


@pytest.mark.parametrize(("method", "path"), REMOTE_MCP_ROUTES)
async def test_switch_off_route_does_not_exist(switched_off_http, method, path):
    response = await switched_off_http.request(method, path, headers=service_channel())

    # 404, never 401/405/422: any of those would confirm the feature is there.
    assert response.status_code == 404


async def test_switch_off_routes_are_absent_from_the_api_schema(switched_off_http):
    schema = (await switched_off_http.get("/api/openapi.json")).json()

    assert not [path for path in schema["paths"] if "mcp/oauth" in path]
    assert not [path for path in schema["paths"] if "well-known" in path]
    assert not [path for path in schema["paths"] if "internal/mcp" in path]


async def test_switch_runtime_flip_off_closes_mounted_routes(oauth_http, monkeypatch):
    monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", False)

    for method, path in REMOTE_MCP_ROUTES:
        response = await oauth_http.request(method, path, headers=service_channel())
        assert response.status_code == 404, (method, path)


async def test_switch_on_capability_is_reported_to_the_signed_out_app(oauth_http):
    modes = (await oauth_http.get("/api/auth/modes")).json()

    assert modes["remote_mcp_enabled"] is True
    # The exact URL agents are given comes from the instance's configuration,
    # never from whatever origin the browser happens to be on.
    assert modes["remote_mcp_url"] == "https://backplane.test/mcp"


async def test_switch_off_capability_is_reported_to_the_signed_out_app(
    switched_off_http,
):
    modes = (await switched_off_http.get("/api/auth/modes")).json()

    assert modes["remote_mcp_enabled"] is False
    assert modes["remote_mcp_url"] is None


async def test_switch_off_person_can_still_end_their_connection(
    oauth_http, db_session, monkeypatch, test_user, test_workspace, test_board
):
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", False)
    app = create_app()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url=PUBLIC_ORIGIN
    ) as suspended:
        listed = await suspended.get(
            "/api/me/mcp-connections", headers=signed_in(test_user)
        )
        assert listed.status_code == 200
        [connection] = listed.json()
        assert connection["status"] == "connected"

        ended = await suspended.delete(
            f"/api/me/mcp-connections/{connection['id']}", headers=signed_in(test_user)
        )
        assert ended.status_code == 204
        [after] = (
            await suspended.get("/api/me/mcp-connections", headers=signed_in(test_user))
        ).json()
        assert after["status"] == "revoked"


@pytest.fixture
def complete_configuration(monkeypatch):
    monkeypatch.setattr(settings, "ENV", "production")
    monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", True)
    monkeypatch.setattr(settings, "REMOTE_MCP_SERVICE_SECRET", SERVICE_SECRET)
    monkeypatch.setattr(settings, "FRONTEND_URL", PUBLIC_ORIGIN)
    monkeypatch.setattr(settings, "OAUTH_STATE_SIGNING_KEY", "k" * 64)
    monkeypatch.setattr(settings, "LOCAL_AUTH_ENABLED", True)


def test_startup_complete_configuration_starts(complete_configuration):
    create_app()


@pytest.mark.parametrize(
    ("setting", "value", "named_in_diagnostic"),
    [
        ("FRONTEND_URL", "http://backplane.example", "FRONTEND_URL"),
        ("FRONTEND_URL", "https://backplane.example/app", "FRONTEND_URL"),
        ("FRONTEND_URL", "https://user@backplane.example", "FRONTEND_URL"),
        ("FRONTEND_URL", "http://localhost:8080", "FRONTEND_URL"),
        ("REMOTE_MCP_SERVICE_SECRET", "", "REMOTE_MCP_SERVICE_SECRET"),
        ("REMOTE_MCP_SERVICE_SECRET", "short", "REMOTE_MCP_SERVICE_SECRET"),
    ],
)
def test_startup_incomplete_configuration_refuses_with_a_diagnostic(
    complete_configuration, monkeypatch, setting, value, named_in_diagnostic
):
    monkeypatch.setattr(settings, setting, value)

    with pytest.raises(RuntimeError) as refusal:
        create_app()

    diagnostic = str(refusal.value)
    assert "REMOTE_MCP_ENABLED" in diagnostic
    assert named_in_diagnostic in diagnostic
    # The diagnostic names settings, never their values.
    assert SERVICE_SECRET not in diagnostic


def test_startup_switch_off_ignores_remote_mcp_settings(
    complete_configuration, monkeypatch
):
    monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", False)
    monkeypatch.setattr(settings, "REMOTE_MCP_SERVICE_SECRET", "")
    monkeypatch.setattr(settings, "FRONTEND_URL", "http://192.168.1.20:8080")

    create_app()


def test_startup_development_allows_a_loopback_origin(monkeypatch):
    monkeypatch.setattr(settings, "ENV", "development")
    monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", True)
    monkeypatch.setattr(settings, "REMOTE_MCP_SERVICE_SECRET", SERVICE_SECRET)
    monkeypatch.setattr(settings, "FRONTEND_URL", "http://localhost:5173")

    create_app()


def test_switch_on_every_remote_mcp_route_makes_a_stability_decision(remote_mcp_enabled):
    """Mounted only when the switch is on, so the general surface test never
    sees these routes; none of them may inherit a public API promise by
    accident."""
    from fastapi.routing import APIRoute

    from app.core.api_surfaces import classify_route

    routes = [
        route
        for route in create_app().routes
        if isinstance(route, APIRoute)
        and (
            "/mcp/" in route.path
            or "mcp-connections" in route.path
            or route.path.startswith("/api/delegated")
        )
        and route.path.startswith("/api/")
    ]

    assert len(routes) >= 19
    assert {route.path: classify_route(route) for route in routes} == {
        route.path: "internal" for route in routes
    }
