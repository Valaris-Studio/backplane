# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The two discovery documents a client reads before it has any credential."""

from app.core.remote_mcp import MCP_RESOURCE_PATH, issuer, mcp_resource, public_origin
from app.services.mcp_oauth import scopes
from app.services.mcp_oauth.clients import (
    PUBLIC_CLIENT_AUTH_METHOD,
    SUPPORTED_GRANT_TYPES,
)
from app.services.mcp_oauth.protocol import (
    AUTHORIZATION_PATH,
    CODE_CHALLENGE_METHOD,
    REVOCATION_PATH,
    TOKEN_PATH,
)

AUTHORIZATION_SERVER_METADATA_PATH = "/.well-known/oauth-authorization-server"
# RFC 9728 §3.1: the well-known segment goes between the host and the
# resource's own path.
PROTECTED_RESOURCE_METADATA_PATH = (
    "/.well-known/oauth-protected-resource" + MCP_RESOURCE_PATH
)


def authorization_server_metadata() -> dict:
    """RFC 8414, with the fields MCP clients decide on: PKCE S256, public
    clients, Client ID Metadata Documents and the RFC 9207 issuer parameter.
    There is no registration_endpoint: dynamic registration is not offered."""
    origin = public_origin()
    return {
        "issuer": issuer(),
        "authorization_endpoint": origin + AUTHORIZATION_PATH,
        "token_endpoint": origin + TOKEN_PATH,
        "revocation_endpoint": origin + REVOCATION_PATH,
        "response_types_supported": ["code"],
        "response_modes_supported": ["query"],
        "grant_types_supported": list(SUPPORTED_GRANT_TYPES),
        "code_challenge_methods_supported": [CODE_CHALLENGE_METHOD],
        "token_endpoint_auth_methods_supported": [PUBLIC_CLIENT_AUTH_METHOD],
        "revocation_endpoint_auth_methods_supported": [PUBLIC_CLIENT_AUTH_METHOD],
        "scopes_supported": list(scopes.ISSUER_SCOPES),
        "client_id_metadata_document_supported": True,
        "authorization_response_iss_parameter_supported": True,
    }


def protected_resource_metadata() -> dict:
    """RFC 9728 for the /mcp resource."""
    return {
        "resource": mcp_resource(),
        "authorization_servers": [issuer()],
        "scopes_supported": list(scopes.RESOURCE_SCOPES),
        "bearer_methods_supported": ["header"],
        "resource_name": "Backplane",
    }


def protected_resource_metadata_url() -> str:
    return public_origin() + PROTECTED_RESOURCE_METADATA_PATH
