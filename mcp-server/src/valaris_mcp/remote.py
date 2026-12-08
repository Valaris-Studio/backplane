# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The remote MCP resource: Backplane over HTTPS for a person's own agent.

Unlike the local server, this process has no identity of its own. Every
request must carry an access token; the backend says, per request, which
person's grant that token stands for right now, and the request acts as that
grant and nothing else. The service secret only proves this process to the
backend: without a caller's valid token beside it, it resolves to nobody.
"""
from __future__ import annotations

import logging
import os
import re
import sys
from collections.abc import Mapping
from contextlib import asynccontextmanager
from dataclasses import dataclass
from http.cookiejar import CookieJar, DefaultCookiePolicy
from urllib.parse import urlsplit

import httpx
from mcp import types
from mcp.server.auth.middleware.auth_context import get_access_token
from mcp.server.auth.middleware.bearer_auth import AuthenticatedUser, RequireAuthMiddleware
from mcp.server.auth.provider import AccessToken, TokenVerifier
from mcp.server.auth.settings import AuthSettings
from mcp.server.fastmcp import FastMCP
from mcp.server.transport_security import TransportSecuritySettings
from pydantic import AnyHttpUrl
from starlette.applications import Starlette
from starlette.responses import JSONResponse, Response
from starlette.types import ASGIApp, Receive, Scope, Send

from valaris_mcp.remote_catalog import (
    BASE_INSTRUCTIONS,
    caller_context,
    install_grant_gate,
    instructions_for,
    register_tools,
)
from valaris_mcp.server import server_version

logger = logging.getLogger(__name__)

PUBLIC_URL_ENV = "BACKPLANE_URL"
API_URL_ENV = "VALARIS_API_URL"
SERVICE_SECRET_ENV = "REMOTE_MCP_SERVICE_SECRET"

MCP_PATH = "/mcp"
INTROSPECTION_PATH = "/api/internal/mcp/introspect"
# What the backend mints: its prefix, then secrets.token_urlsafe(32).
ACCESS_TOKEN_SHAPE = re.compile(r"bpm_at_[A-Za-z0-9_-]{43}")
MIN_SERVICE_SECRET_LENGTH = 32
LOOPBACK_HOSTS = {"localhost", "127.0.0.1", "::1"}
# The backend is one hop away on the deployment's own network; a client waits
# on this before every request is served.
BACKEND_TIMEOUT_SECONDS = 5.0
# How long a caller is asked to wait when the backend could not say whether its
# token is good. Busy is the backend's rate-limit window, used when it names none.
BUSY_RETRY_AFTER_SECONDS = 60
UNAVAILABLE_RETRY_AFTER_SECONDS = 5

SCOPE_BOARDS_READ = "boards:read"

class RemoteConfigurationError(RuntimeError):
    """This deployment's environment cannot serve the remote MCP."""


@dataclass(frozen=True)
class RemoteSettings:
    # The instance's public origin: the OAuth issuer and the base of /mcp.
    public_url: str
    # Where this service reaches the backend, normally a private address.
    api_url: str
    service_secret: str

    @property
    def resource_url(self) -> str:
        return self.public_url + MCP_PATH

    @classmethod
    def from_env(cls, environ: Mapping[str, str] = os.environ) -> RemoteSettings:
        public_url = environ.get(PUBLIC_URL_ENV, "").strip().rstrip("/")
        api_url = environ.get(API_URL_ENV, "").strip().rstrip("/")
        service_secret = environ.get(SERVICE_SECRET_ENV, "")

        problems = []
        origin = urlsplit(public_url)
        # A loopback origin is only reachable from this machine, so plain http
        # there is local development, never a deployment.
        is_local = origin.scheme == "http" and origin.hostname in LOOPBACK_HOSTS
        if (
            (origin.scheme != "https" and not is_local)
            or not origin.hostname
            or origin.path
            or origin.query
            or origin.fragment
            or origin.username
        ):
            problems.append(
                f"{PUBLIC_URL_ENV} must be the instance's public https:// origin, "
                "with no path: agents reach the remote MCP at that origin's /mcp."
            )
        if urlsplit(api_url).scheme not in ("http", "https"):
            problems.append(
                f"{API_URL_ENV} must be the URL this service reaches the backend at."
            )
        if len(service_secret) < MIN_SERVICE_SECRET_LENGTH:
            problems.append(
                f"{SERVICE_SECRET_ENV} must be the same value the backend has, at "
                f"least {MIN_SERVICE_SECRET_LENGTH} characters."
            )
        if problems:
            raise RemoteConfigurationError(" ".join(problems))
        return cls(public_url=public_url, api_url=api_url, service_secret=service_secret)


class TokenUnverifiable(Exception):
    """The backend gave no verdict on a token. Answering 401 invalid_token
    instead would make clients throw away tokens that are still good, so a
    flood of bogus tokens that exhausts the backend could log everyone out."""

    def __init__(self, status_code: int, error: str, retry_after_seconds: int):
        super().__init__(error)
        self.status_code = status_code
        self.error = error
        self.retry_after_seconds = retry_after_seconds

    @classmethod
    def busy(cls, backend_retry_after: str | None) -> TokenUnverifiable:
        retry_after = BUSY_RETRY_AFTER_SECONDS
        # Only delta-seconds is passed on; an HTTP-date or junk gets ours.
        if backend_retry_after and re.fullmatch(r"[0-9]{1,6}", backend_retry_after):
            retry_after = int(backend_retry_after)
        return cls(429, "rate_limited", retry_after)

    @classmethod
    def unavailable(cls) -> TokenUnverifiable:
        return cls(503, "temporarily_unavailable", UNAVAILABLE_RETRY_AFTER_SECONDS)

    def response(self) -> Response:
        return JSONResponse(
            {
                "error": self.error,
                "error_description": "Credentials cannot be checked right now. "
                "Retry after the Retry-After interval with the same token.",
            },
            status_code=self.status_code,
            headers={"Retry-After": str(self.retry_after_seconds)},
        )


class AnswerUnverifiableTokens:
    """The SDK's bearer check knows only valid or not, so verification raises
    TokenUnverifiable through it and this, outside it, gives the answer."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await self.app(scope, receive, send)
        except TokenUnverifiable as unverifiable:
            await unverifiable.response()(scope, receive, send)


class BackendTokenVerifier(TokenVerifier):
    """Asks the backend what a caller's access token stands for, on every
    request, so a revoked connection stops at the next one."""

    def __init__(self, settings: RemoteSettings, backend: httpx.AsyncClient):
        self._resource_url = settings.resource_url
        self._http = backend

    async def verify_token(self, token: str) -> AccessToken | None:
        if not ACCESS_TOKEN_SHAPE.fullmatch(token):
            return None
        try:
            response = await self._http.post(
                INTROSPECTION_PATH,
                json={"token": token, "resource": self._resource_url},
            )
        except httpx.HTTPError as exc:
            logger.warning("remote mcp: backend unreachable (%s)", type(exc).__name__)
            raise TokenUnverifiable.unavailable() from None
        if response.status_code == 429:
            logger.info("remote mcp: backend rate-limited token checks")
            raise TokenUnverifiable.busy(response.headers.get("Retry-After"))
        if response.status_code != 200:
            # 401 here means this service's own secret is wrong: an operator
            # problem, and no verdict on the caller's token.
            logger.warning("remote mcp: backend answered HTTP %d", response.status_code)
            raise TokenUnverifiable.unavailable()
        described = response.json()
        if described.get("active") is not True:
            return None
        return AccessToken(
            token=token,
            client_id=described["client_id"],
            scopes=described["scope"].split(),
            expires_at=described["exp"],
            resource=described["aud"],
            subject=described["sub"],
            claims={
                "iss": described["iss"],
                "grant_id": described["grant_id"],
                "client_name": described.get("client_name"),
                "role": described["role"],
                "workspace": described["workspace"],
                # Every workspace of the grant; a backend from before grants
                # could span several names only the one it knows.
                "workspaces": described.get("workspaces") or [described["workspace"]],
                "board_ids": described["board_ids"],
                "operations": described["operations"],
                "delegation": described["delegation"],
            },
        )


class PostOnly:
    """Stateless Streamable HTTP has no server stream to listen on (GET) and no
    session to end (DELETE). The SDK would hold a GET open, idle, until a proxy
    times it out; the spec lets a server answer 405 instead."""

    def __init__(self, app: ASGIApp):
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if scope["type"] == "http" and scope["method"] != "POST":
            await Response(status_code=405, headers={"Allow": "POST"})(scope, receive, send)
            return
        await self.app(scope, receive, send)


def _carries_a_bearer_token(scope: Scope) -> bool:
    for name, value in scope.get("headers", ()):
        if name == b"authorization":
            scheme, _, token = value.decode("latin-1").partition(" ")
            return scheme.lower() == "bearer" and bool(token.strip())
    return False


class ChallengeAnonymousCallers(RequireAuthMiddleware):
    """RFC 6750 §3.1: a request that carried no token is told how to sign in,
    with no error code. Claude's connector dialog fetched nothing after a 401
    saying invalid_token, and could not tell this server signs in with OAuth.
    A token that was sent and refused still gets invalid_token from the SDK."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        if isinstance(scope.get("user"), AuthenticatedUser) or _carries_a_bearer_token(scope):
            await super().__call__(scope, receive, send)
            return
        await JSONResponse(
            {"error_description": "Sign in to use this server."},
            status_code=401,
            headers={"WWW-Authenticate": f'Bearer resource_metadata="{self.resource_metadata_url}"'},
        )(scope, receive, send)


class RemoteMCP(FastMCP):
    def streamable_http_app(self) -> Starlette:
        app = super().streamable_http_app()
        # The backend publishes the resource metadata, next to the issuer's,
        # from the same configuration and behind the same switch. A second
        # copy served here could only drift from it.
        app.router.routes[:] = [
            route
            for route in app.router.routes
            if not getattr(route, "path", "").startswith("/.well-known/")
        ]
        # Inside the bearer check, so an anonymous caller still learns how to
        # authorize from its 401 whatever the method.
        [resource] = [route for route in app.router.routes if route.path == MCP_PATH]
        bearer_check = resource.app
        resource.app = ChallengeAnonymousCallers(
            PostOnly(bearer_check.app),
            bearer_check.required_scopes,
            bearer_check.resource_metadata_url,
        )
        # Outermost, so it wraps the SDK's authentication middleware.
        app.add_middleware(AnswerUnverifiableTokens)
        return app


# Handlers FastMCP installs for capabilities this resource does not offer.
# With them gone the handshake advertises tools only.
_UNOFFERED_REQUESTS = (
    types.ListResourcesRequest,
    types.ReadResourceRequest,
    types.ListResourceTemplatesRequest,
    types.ListPromptsRequest,
    types.GetPromptRequest,
)


def build_remote_server(
    settings: RemoteSettings,
    *,
    backend_transport: httpx.AsyncBaseTransport | None = None,
) -> RemoteMCP:
    # httpx logs every request URL at INFO. Here those URLs carry board paths
    # and search text, which have no place in a service log.
    logging.getLogger("httpx").setLevel(logging.WARNING)
    backend = httpx.AsyncClient(
        base_url=settings.api_url,
        headers={"Authorization": f"Bearer {settings.service_secret}"},
        # One client serves every caller: a cookie the backend set for one
        # would ride on the next caller's requests.
        cookies=CookieJar(policy=DefaultCookiePolicy(allowed_domains=[])),
        timeout=BACKEND_TIMEOUT_SECONDS,
        transport=backend_transport,
    )
    tool_names: frozenset[str] = frozenset()

    @asynccontextmanager
    async def caller_lifespan(_server: FastMCP):
        # Entered once per request (the transport is stateless), inside that
        # request's own context: the caller is whoever this request's bearer
        # token resolved to, and is gone when the request ends.
        yield caller_context(backend, tool_names)

    server = RemoteMCP(
        "Backplane",
        instructions=BASE_INSTRUCTIONS,
        lifespan=caller_lifespan,
        token_verifier=BackendTokenVerifier(settings, backend),
        auth=AuthSettings(
            issuer_url=AnyHttpUrl(settings.public_url),
            resource_server_url=AnyHttpUrl(settings.resource_url),
            required_scopes=[SCOPE_BOARDS_READ],
            validate_token_resource=True,
        ),
        streamable_http_path=MCP_PATH,
        # No state kept between requests: any replica serves any request, and
        # one caller's session can never be resumed as another's.
        stateless_http=True,
        json_response=True,
        # Host and Origin checks defend an unauthenticated local server from
        # a browser. Here every request is refused without a bearer token the
        # backend vouches for, and the public host is the proxy's to enforce.
        transport_security=TransportSecuritySettings(
            enable_dns_rebinding_protection=False
        ),
    )
    lowlevel = server._mcp_server
    # FastMCP has no version parameter; unset, the handshake advertises the
    # MCP SDK's version instead of this server's release.
    lowlevel.version = server_version()
    for request_type in _UNOFFERED_REQUESTS:
        lowlevel.request_handlers.pop(request_type, None)

    tool_names = register_tools(server, settings.public_url)
    install_grant_gate(server, tool_names)

    create_initialization_options = lowlevel.create_initialization_options

    def describe_this_caller(notification_options=None, experimental_capabilities=None):
        # Called per request: the handshake tells a caller about the tools its
        # own grant allows, not about the catalog at large.
        options = create_initialization_options(
            notification_options, experimental_capabilities
        )
        access = get_access_token()
        offered = frozenset((access.claims or {}).get("operations", [])) if access else frozenset()
        return options.model_copy(update={"instructions": instructions_for(offered & tool_names)})

    lowlevel.create_initialization_options = describe_this_caller
    return server


def use_plain_service_logging() -> None:
    """One line per record on stderr. The SDK installs a console handler that
    wraps at terminal width, which splits identifiers across lines and makes a
    service log unsearchable."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s %(levelname)s %(name)s %(message)s",
        handlers=[logging.StreamHandler()],
        force=True,
    )


def main() -> None:
    try:
        settings = RemoteSettings.from_env()
    except RemoteConfigurationError as exc:
        print(f"backplane-mcp-remote: {exc}", file=sys.stderr)
        sys.exit(2)
    server = build_remote_server(settings)
    use_plain_service_logging()
    server.settings.host = os.environ.get("MCP_HOST", "0.0.0.0")
    server.settings.port = int(os.environ.get("MCP_PORT", "8001"))
    server.run(transport="streamable-http")


if __name__ == "__main__":
    main()
