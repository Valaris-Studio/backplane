# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Worker-local apps for HTTP fixtures. Lifespan tests call create_app directly
because its background workers capture the current session factory and callbacks.
"""

import os
from collections import deque
from copy import deepcopy
from dataclasses import dataclass, field

from fastapi import FastAPI

from app.config import settings
from app.main import create_app


@dataclass(frozen=True)
class _BuildKey:
    # Startup validation reads authentication settings. Keep their values out
    # of assertion diagnostics and repr while comparing the exact inputs.
    values: tuple = field(repr=False)


def http_app_key() -> _BuildKey:
    return _BuildKey((
        settings.ENV,
        settings.IAP_AUDIENCE,
        settings.TRUSTED_PROXY_AUTH,
        settings.OIDC_ISSUER,
        settings.LOCAL_AUTH_ENABLED,
        settings.OAUTH_STATE_SIGNING_KEY,
        settings.REMOTE_MCP_ENABLED,
        settings.REMOTE_MCP_SERVICE_SECRET,
        settings.FRONTEND_URL,
        settings.COMPANION_ENABLED,
        settings.WORKSPACE_NOTE_DECISION_REQUESTS_ENABLED,
        settings.is_development,
        tuple(settings.cors_origins_list),
        settings.GIT_USER_NAME,
        settings.GIT_USER_EMAIL,
        os.environ.get("MERGE_QUEUE_TICK_SECONDS"),
        os.environ.get("RECONCILER_TICK_SECONDS"),
        os.environ.get("SESSION_RETENTION_TICK_SECONDS"),
        os.environ.get("MERGE_REQUIRE_CI_GREEN"),
        os.environ.get("PATH"),
    ))


def _middleware_configuration(app: FastAPI) -> tuple:
    return tuple((item.cls, item.args, item.kwargs) for item in app.user_middleware)


def _snapshot_value(value):
    return value.copy() if isinstance(value, (dict, list, set)) else value


class _RouteTable:
    def __init__(self, app: FastAPI):
        self.entries = []
        pending = []
        for route in app.routes:
            attributes = vars(route).copy()
            for name, value in attributes.items():
                if name in ("openapi_extra", "responses") and isinstance(value, dict):
                    # FastAPI can share nested schema dictionaries with its source router.
                    setattr(route, name, deepcopy(value))
                    attributes[name] = deepcopy(value)
                else:
                    attributes[name] = _snapshot_value(value)
            self.entries.append((route, type(route), attributes))
            if hasattr(route, "dependant"):
                pending.append(route.dependant)

        # The ASGI handler closes over a compiled tree of dependency callables.
        self.bindings = []
        seen = set()
        while pending:
            dependency = pending.pop()
            if id(dependency) not in seen:
                seen.add(id(dependency))
                config = {
                    name: _snapshot_value(value)
                    for name, value in vars(dependency).items() if name != "dependencies"
                }
                children = tuple(dependency.dependencies)
                self.bindings.append((dependency, config, children))
                pending.extend(children)

    def matches(self, app: FastAPI) -> bool:
        routes = app.routes
        return (
            len(routes) == len(self.entries)
            and all(
                route is original
                and type(route) is route_type
                and getattr(route, "app", None) is attributes.get("app")
                and getattr(route, "endpoint", None) is attributes.get("endpoint")
                and vars(route) == attributes
                and getattr(route, "dependant", None) is attributes.get("dependant")
                and getattr(route, "_flat_dependant", None) is attributes.get("_flat_dependant")
                for route, (original, route_type, attributes) in zip(routes, self.entries)
            )
            and all(
                # FastAPI may memoize additional values during an ordinary request.
                dependency.call is config["call"]
                and config.items() <= vars(dependency).items()
                and len(dependency.dependencies) == len(children)
                and all(child is original for child, original in zip(dependency.dependencies, children))
                for dependency, config, children in self.bindings
            )
        )


class _PooledApp:
    def __init__(self, key: _BuildKey):
        self.key = key
        self.app = create_app()
        self.routes = _RouteTable(self.app)
        self.middleware = deepcopy(_middleware_configuration(self.app))
        self.handlers = self.app.exception_handlers.copy()
        self.state = self.app.state._state.copy()

    def clear_request_state(self) -> None:
        app = self.app
        app.dependency_overrides.clear()
        # Rate-limit buckets live on the middleware instance for the last test.
        app.middleware_stack = None
        app.openapi_schema = None

    def is_pristine(self) -> bool:
        app = self.app
        return (
            self.routes.matches(app)
            and _middleware_configuration(app) == self.middleware
            and app.exception_handlers == self.handlers
            and app.state._state == self.state
        )


# Two simultaneous clients for each of the common default and OAuth builds.
# A test can acquire more, but uncommon configurations cannot grow worker RSS
# by keeping every app they have ever built.
_MAX_IDLE_APPS = 4


class HttpAppPool:
    def __init__(self):
        self._idle: deque[_PooledApp] = deque(maxlen=_MAX_IDLE_APPS)

    def new_test(self) -> "HttpAppFactory":
        return HttpAppFactory(self)

    def _acquire(self) -> _PooledApp:
        key = http_app_key()
        for entry in tuple(self._idle):
            if entry.key == key:
                self._idle.remove(entry)
                entry.clear_request_state()
                if entry.is_pristine():
                    return entry
        return _PooledApp(key)

    def _release(self, entry: _PooledApp) -> None:
        # Drop references to test fixtures now. Check for mutations on checkout,
        # after teardown and any changes through a retained app reference.
        entry.clear_request_state()
        self._idle.appendleft(entry)


class HttpAppFactory:
    """An app stays checked out until every client in this test has finished."""

    def __init__(self, pool: HttpAppPool):
        self._pool = pool
        self._borrowed: list[_PooledApp] = []

    def __call__(self) -> FastAPI:
        entry = self._pool._acquire()
        self._borrowed.append(entry)
        return entry.app

    def close(self) -> None:
        for entry in reversed(self._borrowed):
            self._pool._release(entry)
        self._borrowed.clear()
