# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The OAuth 2.1 wire protocol, delegated to Authlib.

Authlib validates requests and renders responses; it never reaches the
database. A service loads what a request refers to into an `Exchange`, lets
Authlib decide, then makes the outcome durable itself, so every write stays in
the request's own transaction behind its own conditional update.
"""

import secrets
from dataclasses import dataclass
from urllib.parse import urlsplit

from authlib.common.urls import add_params_to_uri
from authlib.oauth2 import OAuth2Error
from authlib.oauth2.rfc6749 import (
    AuthorizationCodeMixin,
    AuthorizationServer,
    InvalidGrantError,
    InvalidRequestError,
    OAuth2Request,
    TokenMixin,
    grants,
)
from authlib.oauth2.rfc6749.requests import OAuth2Payload
from authlib.oauth2.rfc6750 import BearerTokenGenerator
from authlib.oauth2.rfc7009 import RevocationEndpoint
from authlib.oauth2.rfc7636 import CodeChallenge
from authlib.oauth2.rfc9207 import IssuerParameter

from app.services.mcp_oauth import scopes
from app.services.mcp_oauth.clients import PUBLIC_CLIENT_AUTH_METHOD, OAuthClient

AUTHORIZATION_PATH = "/api/mcp/oauth/authorize"
TOKEN_PATH = "/api/mcp/oauth/token"
REVOCATION_PATH = "/api/mcp/oauth/revoke"

ACCESS_TOKEN_PREFIX = "bpm_at_"
REFRESH_TOKEN_PREFIX = "bpm_rt_"
# Every credential this server mints for an agent starts with this, which is
# how the REST API recognizes one and refuses it.
MCP_TOKEN_PREFIX = "bpm_"

CODE_CHALLENGE_METHOD = "S256"

Pairs = list[tuple[str, str]]


class InvalidTargetError(OAuth2Error):
    """RFC 8707 §2: the requested resource is not one this server issues for."""

    error = "invalid_target"
    description = "The requested resource is not served by this authorization server."


@dataclass
class ProtocolResponse:
    status_code: int
    body: dict | str
    headers: dict[str, str]

    @property
    def location(self) -> str | None:
        return self.headers.get("Location")

    @location.setter
    def location(self, value: str) -> None:
        self.headers["Location"] = value


class AuthorizationRefused(Exception):
    """An authorization request that goes no further. `redirect_to` is set only
    when the client and its redirect URI were proven first; otherwise nobody
    is sent anywhere the request named (RFC 6749 §4.1.2.1)."""

    def __init__(self, error: str, description: str, redirect_to: str | None):
        super().__init__(error)
        self.error = error
        self.description = description
        self.redirect_to = redirect_to


@dataclass(frozen=True)
class CodeRecord(AuthorizationCodeMixin):
    client_id: str
    redirect_uri: str
    scope: str
    code_challenge: str
    code_challenge_method: str = CODE_CHALLENGE_METHOD

    def get_redirect_uri(self) -> str:
        return self.redirect_uri

    def get_scope(self) -> str:
        return self.scope


@dataclass(frozen=True)
class TokenRecord(TokenMixin):
    client_id: str
    scope: str

    def check_client(self, client: OAuthClient) -> bool:
        return client.get_client_id() == self.client_id

    def get_scope(self) -> str:
        return self.scope


@dataclass
class Exchange:
    """What one request refers to, loaded before Authlib runs, and what Authlib
    decided, read after it returns."""

    client: OAuthClient | None = None
    code: CodeRecord | None = None
    refresh_token: TokenRecord | None = None
    revocable_token: TokenRecord | None = None
    # Authlib only asks whether there is a resource owner; who it is stays
    # with the service that loaded the grant.
    subject: object | None = None

    issued_code: str | None = None
    issued_tokens: dict | None = None
    code_redeemed: bool = False
    refresh_token_rotated: bool = False
    revocation_requested: bool = False


@dataclass(frozen=True)
class ValidatedAuthorization:
    redirect_uri: str
    requested_scopes: list[str]
    code_challenge: str


class _Payload(OAuth2Payload):
    def __init__(self, pairs: Pairs):
        self._datalist: dict[str, list[str]] = {}
        for key, value in pairs:
            self._datalist.setdefault(key, []).append(value)
        self._data = {key: values[0] for key, values in self._datalist.items()}

    @property
    def data(self) -> dict[str, str]:
        return self._data

    @property
    def datalist(self) -> dict[str, list[str]]:
        return self._datalist


class _Request(OAuth2Request):
    def __init__(self, method: str, uri: str, pairs: Pairs):
        super().__init__(method, uri)
        self.payload = _Payload(pairs)

    @property
    def args(self) -> dict[str, str]:
        return self.payload.data

    @property
    def form(self) -> dict[str, str]:
        return self.payload.data


class _S256CodeChallenge(CodeChallenge):
    DEFAULT_CODE_CHALLENGE_METHOD = CODE_CHALLENGE_METHOD
    SUPPORTED_CODE_CHALLENGE_METHOD = [CODE_CHALLENGE_METHOD]
    CODE_CHALLENGE_METHODS = {
        CODE_CHALLENGE_METHOD: CodeChallenge.CODE_CHALLENGE_METHODS[CODE_CHALLENGE_METHOD]
    }

    def validate_code_challenge(self, grant, redirect_uri):
        # Authlib treats PKCE as optional at the authorization endpoint and
        # reads an absent method as `plain`. OAuth 2.1 and MCP allow neither:
        # demanding the method here makes Authlib demand the challenge too.
        method = grant.request.payload.data.get("code_challenge_method")
        if method != CODE_CHALLENGE_METHOD:
            raise InvalidRequestError("'code_challenge_method' must be S256")
        super().validate_code_challenge(grant, redirect_uri)


class _ResourceIndicator:
    """RFC 8707: a request that names a resource must name this server's MCP
    endpoint. A request that names none is bound to it all the same, because
    it is the only resource tokens are issued for."""

    def __init__(self, resource: str):
        self._resource = resource

    def __call__(self, grant):
        grant.register_hook(
            "after_validate_authorization_request_payload", self._validate
        )
        grant.register_hook("after_validate_token_request", self._validate)

    def _validate(self, grant, _result):
        self.check(grant.request)

    def check(self, request: OAuth2Request) -> None:
        requested = request.payload.datalist.get("resource", [])
        if any(resource != self._resource for resource in requested):
            raise InvalidTargetError()


class _Issuer(IssuerParameter):
    def __init__(self, issuer: str):
        self._issuer = issuer

    def get_issuer(self) -> str:
        return self._issuer


class _TokenGenerator(BearerTokenGenerator):
    @staticmethod
    def get_allowed_scope(client, scope):
        # The scope reaching the generator is the grant's consented scope; the
        # client-side widening Authlib would apply here belongs to the
        # authorization request only.
        return scope

    def generate(
        self,
        grant_type,
        client,
        user=None,
        scope=None,
        expires_in=None,
        include_refresh_token=True,
    ):
        stays_connected = scopes.OFFLINE_ACCESS in (scope or "").split()
        return super().generate(
            grant_type,
            client,
            user,
            scope,
            expires_in,
            include_refresh_token and stays_connected,
        )


class _AuthorizationCodeGrant(grants.AuthorizationCodeGrant):
    TOKEN_ENDPOINT_AUTH_METHODS = [PUBLIC_CLIENT_AUTH_METHOD]

    def generate_authorization_code(self) -> str:
        return secrets.token_urlsafe(32)

    def save_authorization_code(self, code, request):
        self.server.exchange.issued_code = code

    def query_authorization_code(self, code, client):
        record = self.server.exchange.code
        if record is None or record.client_id != client.get_client_id():
            return None
        return record

    def delete_authorization_code(self, authorization_code):
        self.server.exchange.code_redeemed = True

    def authenticate_user(self, authorization_code):
        return self.server.exchange.subject


class _RefreshTokenGrant(grants.RefreshTokenGrant):
    TOKEN_ENDPOINT_AUTH_METHODS = [PUBLIC_CLIENT_AUTH_METHOD]
    INCLUDE_NEW_REFRESH_TOKEN = True

    def validate_token_request(self):
        super().validate_token_request()
        self.server.resource_indicator.check(self.request)

    def authenticate_refresh_token(self, refresh_token):
        return self.server.exchange.refresh_token

    def authenticate_user(self, refresh_token):
        return self.server.exchange.subject

    def issue_token(self, user, refresh_token):
        # A refresh never changes what the person consented to: the scope is
        # the grant's, whatever narrower scope the request asked for.
        return self.generate_token(
            user=user, scope=refresh_token.get_scope(), include_refresh_token=True
        )

    def revoke_old_credential(self, refresh_token):
        self.server.exchange.refresh_token_rotated = True


class _Revocation(RevocationEndpoint):
    CLIENT_AUTH_METHODS = [PUBLIC_CLIENT_AUTH_METHOD]

    def query_token(self, token_string, token_type_hint):
        return self.server.exchange.revocable_token

    def revoke_token(self, token, request):
        self.server.exchange.revocation_requested = True


class _Server(AuthorizationServer):
    def __init__(
        self, exchange: Exchange, *, issuer: str, resource: str, access_token_ttl: int
    ):
        super().__init__()
        self.exchange = exchange
        self.resource_indicator = _ResourceIndicator(resource)
        self.register_token_generator(
            "default",
            _TokenGenerator(
                access_token_generator=lambda **_: ACCESS_TOKEN_PREFIX
                + secrets.token_urlsafe(32),
                refresh_token_generator=lambda **_: REFRESH_TOKEN_PREFIX
                + secrets.token_urlsafe(32),
                expires_generator=access_token_ttl,
            ),
        )
        self.register_grant(
            _AuthorizationCodeGrant,
            [_S256CodeChallenge(required=True), self.resource_indicator],
        )
        self.register_grant(_RefreshTokenGrant)
        self.register_endpoint(_Revocation)
        self.register_extension(_Issuer(issuer))

    def query_client(self, client_id):
        client = self.exchange.client
        return client if client is not None and client.client_id == client_id else None

    def save_token(self, token, request):
        self.exchange.issued_tokens = token

    def send_signal(self, name, *args, **kwargs):
        pass

    def create_oauth2_request(self, request):
        return request

    def create_json_request(self, request):
        return request

    def handle_response(self, status, body, headers):
        return ProtocolResponse(status_code=status, body=body, headers=dict(headers))


class OAuthProtocol:
    def __init__(self, *, issuer: str, resource: str, access_token_ttl: int):
        self._issuer = issuer
        self._resource = resource
        self._access_token_ttl = access_token_ttl

    def _server(self, exchange: Exchange) -> _Server:
        return _Server(
            exchange,
            issuer=self._issuer,
            resource=self._resource,
            access_token_ttl=self._access_token_ttl,
        )

    def _authorization_request(self, pairs: Pairs) -> _Request:
        return _Request("GET", self._issuer + AUTHORIZATION_PATH, pairs)

    def _refusal(self, error: OAuth2Error) -> AuthorizationRefused:
        redirect_to = None
        if error.redirect_uri:
            _status, _body, headers = error()
            # RFC 9207: error responses carry the issuer too.
            redirect_to = add_params_to_uri(
                dict(headers)["Location"], {"iss": self._issuer}
            )
        return AuthorizationRefused(
            error.error, error.description or "", redirect_to
        )

    def validate_authorization(
        self, pairs: Pairs, exchange: Exchange
    ) -> ValidatedAuthorization:
        request = self._authorization_request(pairs)
        try:
            grant = self._server(exchange).get_consent_grant(request=request)
        except OAuth2Error as error:
            raise self._refusal(error) from None
        return ValidatedAuthorization(
            redirect_uri=grant.redirect_uri,
            requested_scopes=scopes.parse(request.scope),
            code_challenge=request.payload.data["code_challenge"],
        )

    def complete_authorization(
        self, pairs: Pairs, exchange: Exchange, *, approved: bool
    ) -> str:
        """Where to send the person's browser: back to the client with a code,
        or with access_denied. On approval `exchange.issued_code` holds the code
        to store."""
        request = self._authorization_request(pairs)
        server = self._server(exchange)
        try:
            grant = server.get_consent_grant(request=request)
        except OAuth2Error as error:
            raise self._refusal(error) from None
        response = server.create_authorization_response(
            request, grant_user=exchange.subject if approved else None, grant=grant
        )
        return response.location

    def token(self, pairs: Pairs, exchange: Exchange) -> ProtocolResponse:
        request = _Request("POST", self._issuer + TOKEN_PATH, pairs)
        return self._server(exchange).create_token_response(request)

    def revoke(self, pairs: Pairs, exchange: Exchange) -> ProtocolResponse:
        request = _Request("POST", self._issuer + REVOCATION_PATH, pairs)
        return self._server(exchange).create_endpoint_response("revocation", request)

    def invalid_grant(self) -> ProtocolResponse:
        status, body, headers = InvalidGrantError()()
        return ProtocolResponse(status_code=status, body=body, headers=dict(headers))


def redirect_host(redirect_uri: str) -> str:
    return urlsplit(redirect_uri).hostname or ""
