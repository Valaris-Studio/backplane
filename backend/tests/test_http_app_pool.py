# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from contextlib import closing

import pytest
from httpx import ASGITransport, AsyncClient
from starlette.middleware.cors import CORSMiddleware
from starlette.middleware.gzip import GZipMiddleware

from app.config import Settings, settings
from app.core import rate_limit
from app.core.auth import get_current_user
from app.database import get_db
from app.main import create_app
from tests.http_app_pool import HttpAppPool, http_app_key


def test_http_clients_keep_their_own_overrides(client, device_client):
    user_app = client._transport.app
    device_app = device_client._transport.app

    assert user_app is not device_app
    assert set(user_app.dependency_overrides) == {get_current_user, get_db}
    assert set(device_app.dependency_overrides) == {get_db}
    assert user_app.dependency_overrides[get_db] is not device_app.dependency_overrides[get_db]


async def test_http_app_reuse_resets_request_state(monkeypatch, tmp_path):
    pool = HttpAppPool()
    monkeypatch.setattr(rate_limit, "UNAUTHENTICATED_LIMIT", 1)
    with closing(pool.new_test()) as factory:
        app = factory()
        assert factory() is not app
        app.dependency_overrides[get_db] = lambda: None
        app.openapi_schema = {"info": {"title": "previous test"}}
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
            assert (await http.get("/missing")).status_code == 404
            assert (await http.get("/missing")).status_code == 429

    monkeypatch.setattr(settings, "LOCAL_STORAGE_DIR", str(tmp_path))
    with closing(pool.new_test()) as factory:
        # Check by identity so a fresh app for every handout cannot pass.
        next_apps = (factory(), factory())
        assert app in next_apps
        assert not app.dependency_overrides
        assert app.middleware_stack is None
        assert app.openapi_schema is None
        async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
            assert (await http.get("/missing")).status_code == 404


def test_http_app_rebuilds_after_structural_mutations():
    pool = HttpAppPool()

    def replace_state(app):
        app.state.connection_manager = object()

    def change_origins(app):
        cors = next(item for item in app.user_middleware if item.cls is CORSMiddleware)
        cors.kwargs["allow_origins"].append("https://another.test")

    def replace_handler(app):
        app.exception_handlers[ValueError] = lambda request, exc: None

    for mutate in (
        lambda app: app.router.routes.reverse(),
        lambda app: app.add_middleware(GZipMiddleware),
        replace_state,
        replace_handler,
        change_origins,
    ):
        with closing(pool.new_test()) as factory:
            app = factory()
            mutate(app)
        with closing(pool.new_test()) as factory:
            assert factory() is not app


def test_http_app_pool_respects_features_and_refuses_invalid_builds(monkeypatch):
    pool = HttpAppPool()
    monkeypatch.setattr(settings, "FRONTEND_URL", "https://example.test")
    monkeypatch.setattr(settings, "REMOTE_MCP_SERVICE_SECRET", "m" * 32)
    monkeypatch.setattr(settings, "OAUTH_STATE_SIGNING_KEY", "s" * 32)

    for companion, mcp in ((True, False), (False, True), (False, False)):
        monkeypatch.setattr(settings, "COMPANION_ENABLED", companion)
        monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", mcp)
        with closing(pool.new_test()) as factory:
            paths = {route.path for route in factory().routes}
            assert ("/api/companion/pairing" in paths) == companion
            assert ("/.well-known/oauth-authorization-server" in paths) == mcp

    monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", True)
    monkeypatch.setattr(settings, "REMOTE_MCP_SERVICE_SECRET", "")
    with closing(pool.new_test()) as factory:
        for _ in range(2):
            with pytest.raises(RuntimeError, match="REMOTE_MCP_SERVICE_SECRET"):
                factory()
        monkeypatch.setattr(settings, "REMOTE_MCP_SERVICE_SECRET", "m" * 32)
        assert factory() is not None


def test_http_app_key_covers_settings_read_during_real_build(monkeypatch):
    # Patch the class: main and its imported helpers all hold the settings
    # singleton, and derived properties can read more fields on that instance.
    reads = set()
    get_attribute = Settings.__getattribute__
    tracked = set(Settings.model_fields) | {
        name for name, value in vars(Settings).items() if isinstance(value, property)
    }

    def trace(instance, name):
        if instance is settings and name in tracked:
            reads.add(name)
        return get_attribute(instance, name)

    monkeypatch.setattr(Settings, "__getattribute__", trace)
    monkeypatch.setattr(settings, "IAP_AUDIENCE", "")
    monkeypatch.setattr(settings, "TRUSTED_PROXY_AUTH", False)
    monkeypatch.setattr(settings, "OIDC_ISSUER", "")
    monkeypatch.setattr(settings, "LOCAL_AUTH_ENABLED", True)
    monkeypatch.setattr(settings, "OAUTH_STATE_SIGNING_KEY", "s" * 32)
    monkeypatch.setattr(settings, "REMOTE_MCP_SERVICE_SECRET", "m" * 32)
    real_build_reads = set()
    for env, remote, companion, origin in (
        ("development", False, False, "http://localhost"),
        ("development", True, True, "http://localhost"),
        ("production", True, True, "https://example.test"),
    ):
        monkeypatch.setattr(settings, "ENV", env)
        monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", remote)
        monkeypatch.setattr(settings, "COMPANION_ENABLED", companion)
        monkeypatch.setattr(settings, "FRONTEND_URL", origin)
        reads.clear()
        create_app()
        real_build_reads.update(reads)

    monkeypatch.setattr(settings, "LOCAL_AUTH_ENABLED", False)
    reads.clear()
    with pytest.raises(RuntimeError, match="Refusing to start"):
        create_app()
    real_build_reads.update(reads)

    reads.clear()
    http_app_key()
    assert not real_build_reads - reads, sorted(real_build_reads - reads)
    assert "LOCAL_STORAGE_DIR" not in reads


def test_http_app_pool_cannot_hide_invalid_environment(monkeypatch):
    pool = HttpAppPool()
    with closing(pool.new_test()) as factory:
        factory()
    monkeypatch.setenv("MERGE_QUEUE_TICK_SECONDS", "invalid")
    with closing(pool.new_test()) as factory:
        with pytest.raises(ValueError):
            factory()


def test_http_app_pool_retries_a_failed_build_with_the_same_settings(monkeypatch):
    from app.services import merge_executor

    real_builder = merge_executor.make_merge_executor
    attempts = []

    def build_executor(**kwargs):
        attempts.append(None)
        if len(attempts) == 1:
            raise RuntimeError("first attempt")
        return real_builder(**kwargs)

    monkeypatch.setattr(merge_executor, "make_merge_executor", build_executor)
    with closing(HttpAppPool().new_test()) as factory:
        with pytest.raises(RuntimeError, match="first attempt"):
            factory()
        assert factory() is not None
    assert len(attempts) == 2


async def _get_health(app):
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as http:
        return await http.get("/api/health")


def _health_route(app):
    return next(route for route in app.routes if route.path == "/api/health")


async def test_http_app_pool_discards_in_place_route_method_changes():
    pool = HttpAppPool()
    with closing(pool.new_test()) as factory:
        app = factory()
        assert (await _get_health(app)).status_code == 200
        methods = _health_route(app).methods
        methods.remove("GET")
        methods.add("POST")
        assert (await _get_health(app)).status_code == 405

    assert (await _get_health(create_app())).status_code == 200
    with closing(pool.new_test()) as factory:
        assert (await _get_health(factory())).status_code == 200


async def test_http_app_pool_discards_replaced_route_handler():
    from starlette.responses import Response

    pool = HttpAppPool()
    with closing(pool.new_test()) as factory:
        app = factory()
        _health_route(app).app = Response(status_code=410)
        assert (await _get_health(app)).status_code == 410

    with closing(pool.new_test()) as factory:
        assert (await _get_health(factory())).status_code == 200


def test_http_app_pool_discards_equal_route_replacement():
    from copy import copy

    pool = HttpAppPool()
    with closing(pool.new_test()) as factory:
        app = factory()
        health = _health_route(app)
        replacement = copy(health)
        assert replacement == health
        assert replacement is not health
        app.routes[app.routes.index(health)] = replacement

    with closing(pool.new_test()) as factory:
        assert factory() is not app


async def test_http_app_pool_discards_changed_route_pattern():
    import re

    pool = HttpAppPool()
    with closing(pool.new_test()) as factory:
        app = factory()
        _health_route(app).path_regex = re.compile(r"^/elsewhere$")
        assert (await _get_health(app)).status_code == 404

    with closing(pool.new_test()) as factory:
        assert (await _get_health(factory())).status_code == 200


def test_http_app_pool_isolates_nested_route_schema(monkeypatch):
    monkeypatch.setattr(settings, "COMPANION_ENABLED", True)
    pool = HttpAppPool()

    def request_body(app):
        route = next(route for route in app.routes if route.path == "/api/companion/ingest")
        return route.openapi_extra["requestBody"]

    with closing(pool.new_test()) as factory:
        first, second = factory(), factory()
        body = request_body(first)
        expected = body["description"]
        with monkeypatch.context() as patch:
            patch.setitem(body, "description", "edited in one lease")
            assert request_body(second)["description"] == expected
            assert request_body(create_app())["description"] == expected

        body["description"] = "edited again"

    with closing(pool.new_test()) as factory:
        for app in (factory(), factory()):
            assert app is not first
            assert request_body(app)["description"] == expected


async def test_http_app_pool_discards_changed_dependency_callable():
    async def changed_health():
        return {"status": "changed"}

    pool = HttpAppPool()
    with closing(pool.new_test()) as factory:
        app = factory()
        _health_route(app).dependant.call = changed_health
        assert (await _get_health(app)).json()["status"] == "changed"

    with closing(pool.new_test()) as factory:
        assert (await _get_health(factory())).json()["status"] == "ok"


async def test_http_app_pool_discards_changed_route_class():
    from fastapi.routing import APIRoute
    from starlette.responses import Response

    class GoneRoute(APIRoute):
        async def handle(self, scope, receive, send):
            await Response(status_code=410)(scope, receive, send)

    pool = HttpAppPool()
    with closing(pool.new_test()) as factory:
        app = factory()
        _health_route(app).__class__ = GoneRoute
        assert (await _get_health(app)).status_code == 410

    with closing(pool.new_test()) as factory:
        assert (await _get_health(factory())).status_code == 200


def test_http_app_pool_discards_changed_dependency_cache_key():
    pool = HttpAppPool()
    with closing(pool.new_test()) as factory:
        app = factory()
        child = next(
            dep
            for route in app.routes if hasattr(route, "dependant")
            for dep in route.dependant.dependencies if "cache_key" in vars(dep)
        )
        child.cache_key = (object(), *child.cache_key[1:])

    with closing(pool.new_test()) as factory:
        assert factory() is not app
