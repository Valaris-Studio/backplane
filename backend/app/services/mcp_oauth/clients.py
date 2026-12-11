# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""What the authorization server knows about a client application.

Every client is public: it has no secret, so what holds it to its identity is
the exact redirect URI it published and PKCE on each exchange.
"""

from dataclasses import dataclass
from urllib.parse import urlsplit

from authlib.oauth2.rfc6749 import ClientMixin

from app.models.mcp_oauth import REGISTRATION_METADATA_DOCUMENT, McpOAuthClient
from app.services.mcp_oauth import scopes

GRANT_AUTHORIZATION_CODE = "authorization_code"
GRANT_REFRESH_TOKEN = "refresh_token"
SUPPORTED_GRANT_TYPES = (GRANT_AUTHORIZATION_CODE, GRANT_REFRESH_TOKEN)
PUBLIC_CLIENT_AUTH_METHOD = "none"

MAX_CLIENT_NAME_LENGTH = 255
MAX_URI_LENGTH = 1024
MAX_REDIRECT_URIS = 20

# urlsplit().hostname spelling: brackets stripped from the IPv6 literal.
_LOOPBACK_HOSTS = {"127.0.0.1", "localhost", "::1"}

# Metadata that only a client holding a secret or a private key would publish.
# A document carrying any of them is not a public client's.
_FORBIDDEN_METADATA_FIELDS = ("client_secret", "client_secret_expires_at")


class InvalidClientMetadata(Exception):
    """The document a client published cannot register it here."""


def _is_loopback_http(uri: str) -> bool:
    try:
        parts = urlsplit(uri)
    except ValueError:
        return False
    return parts.scheme == "http" and parts.hostname in _LOOPBACK_HOSTS


def is_registrable_redirect_uri(uri: object) -> bool:
    if not isinstance(uri, str) or not uri or len(uri) > MAX_URI_LENGTH:
        return False
    try:
        parts = urlsplit(uri)
    except ValueError:
        return False
    if parts.fragment or parts.username or parts.password or not parts.hostname:
        return False
    return parts.scheme == "https" or _is_loopback_http(uri)


def redirect_uri_matches(registered: str, requested: str) -> bool:
    if registered == requested:
        return True
    if not (_is_loopback_http(registered) and _is_loopback_http(requested)):
        return False
    # RFC 8252 §7.3: a native app listens on whatever port the OS hands it, so
    # a loopback redirect matches on everything but the port.
    registered_parts, requested_parts = urlsplit(registered), urlsplit(requested)
    return (
        registered_parts.hostname == requested_parts.hostname
        and registered_parts.path == requested_parts.path
        and registered_parts.query == requested_parts.query
        and not requested_parts.fragment
        and requested_parts.username is None
    )


@dataclass(frozen=True)
class OAuthClient(ClientMixin):
    client_id: str
    registration: str
    client_name: str | None
    client_uri: str | None
    logo_uri: str | None
    redirect_uris: tuple[str, ...]
    grant_types: tuple[str, ...]

    @classmethod
    def from_row(cls, row: McpOAuthClient) -> "OAuthClient":
        return cls(
            client_id=row.client_id,
            registration=row.registration,
            client_name=row.client_name,
            client_uri=row.client_uri,
            logo_uri=row.logo_uri,
            redirect_uris=tuple(row.redirect_uris),
            grant_types=tuple(row.grant_types),
        )

    @property
    def may_refresh(self) -> bool:
        return GRANT_REFRESH_TOKEN in self.grant_types

    def requestable_scopes(self, scope: str | None) -> list[str]:
        """What this request may put in front of the person. Unknown scopes are
        dropped (RFC 6749 §3.3 lets the server narrow), reading is always
        asked for, and a client that can refresh is asking to stay connected
        whether or not it spelled out offline_access."""
        requested = set(scopes.parse(scope)) | {scopes.BASELINE_SCOPE}
        if self.may_refresh:
            requested.add(scopes.OFFLINE_ACCESS)
        else:
            requested.discard(scopes.OFFLINE_ACCESS)
        return scopes.canonical(requested)

    def get_client_id(self) -> str:
        return self.client_id

    def get_default_redirect_uri(self) -> str | None:
        # A request that names no redirect_uri is refused: a loopback client's
        # registered URI has no port, so there is no usable default to fall
        # back on.
        return None

    def get_allowed_scope(self, scope: str | None) -> str:
        return scopes.render(self.requestable_scopes(scope))

    def check_redirect_uri(self, redirect_uri: str) -> bool:
        return any(
            redirect_uri_matches(registered, redirect_uri)
            for registered in self.redirect_uris
        )

    def check_client_secret(self, client_secret: str) -> bool:
        return False

    def check_endpoint_auth_method(self, method: str, endpoint: str) -> bool:
        return method == PUBLIC_CLIENT_AUTH_METHOD

    def check_response_type(self, response_type: str) -> bool:
        return response_type == "code"

    def check_grant_type(self, grant_type: str) -> bool:
        return grant_type in self.grant_types


def _display_text(value: object, limit: int) -> str | None:
    if not isinstance(value, str):
        return None
    printable = "".join(char for char in value if char.isprintable()).strip()
    return printable[:limit] or None


def _display_link(value: object) -> str | None:
    if not isinstance(value, str) or len(value) > MAX_URI_LENGTH:
        return None
    try:
        parts = urlsplit(value)
    except ValueError:
        return None
    if parts.scheme != "https" or not parts.hostname or parts.username:
        return None
    return value


def _string_list(document: dict, field: str, default: list[str]) -> list[str]:
    value = document.get(field, default)
    if not isinstance(value, list) or not all(isinstance(item, str) for item in value):
        raise InvalidClientMetadata(f"{field} must be a list of strings")
    return value


def _authenticates_as_public_client(document: dict) -> bool:
    # A client offering several methods lists them in the plural field and
    # lets this server's metadata choose; ChatGPT publishes private_key_jwt as
    # its singular preference next to ["none", "private_key_jwt"]. The plural
    # list, when present, is the client's word on what it can do.
    if "token_endpoint_auth_methods_supported" in document:
        offered = _string_list(document, "token_endpoint_auth_methods_supported", [])
        return PUBLIC_CLIENT_AUTH_METHOD in offered
    # §5: absent means "none" here, never RFC 7591's client_secret_basic.
    preferred = document.get("token_endpoint_auth_method", PUBLIC_CLIENT_AUTH_METHOD)
    return preferred == PUBLIC_CLIENT_AUTH_METHOD


def client_from_metadata_document(client_id: str, document: object) -> OAuthClient:
    """Read a Client ID Metadata Document as the registration of `client_id`.

    Rules from draft-ietf-oauth-client-id-metadata-document §4 and §5, held to
    the public-client subset this server issues tokens to.
    """
    if not isinstance(document, dict):
        raise InvalidClientMetadata("the document is not a JSON object")
    if document.get("client_id") != client_id:
        raise InvalidClientMetadata("client_id does not match the document's URL")
    for forbidden in _FORBIDDEN_METADATA_FIELDS:
        if forbidden in document:
            raise InvalidClientMetadata(f"{forbidden} must not be published")

    if not _authenticates_as_public_client(document):
        raise InvalidClientMetadata(
            "only public clients (token_endpoint_auth_method none) are supported"
        )

    redirect_uris = _string_list(document, "redirect_uris", [])
    if not redirect_uris or len(redirect_uris) > MAX_REDIRECT_URIS:
        raise InvalidClientMetadata("redirect_uris must list the client's redirects")
    if not all(is_registrable_redirect_uri(uri) for uri in redirect_uris):
        raise InvalidClientMetadata(
            "redirect_uris must be https or loopback http, without a fragment"
        )

    if "code" not in _string_list(document, "response_types", ["code"]):
        raise InvalidClientMetadata("response_types must include code")
    declared_grant_types = _string_list(
        document, "grant_types", [GRANT_AUTHORIZATION_CODE]
    )
    grant_types = tuple(
        grant for grant in SUPPORTED_GRANT_TYPES if grant in declared_grant_types
    )
    if GRANT_AUTHORIZATION_CODE not in grant_types:
        raise InvalidClientMetadata("grant_types must include authorization_code")

    return OAuthClient(
        client_id=client_id,
        registration=REGISTRATION_METADATA_DOCUMENT,
        client_name=_display_text(document.get("client_name"), MAX_CLIENT_NAME_LENGTH),
        client_uri=_display_link(document.get("client_uri")),
        logo_uri=_display_link(document.get("logo_uri")),
        redirect_uris=tuple(redirect_uris),
        grant_types=grant_types,
    )
