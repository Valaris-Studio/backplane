# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""What the authorization endpoint accepts from a browser hop nobody has
authenticated yet, and where it sends that browser when it refuses."""

import time

import pytest
from itsdangerous import URLSafeTimedSerializer

from app.config import settings
from app.models.mcp_oauth import REGISTRATION_PREREGISTERED, McpOAuthClient
from app.services.mcp_oauth.authorization import (
    CONSENT_REQUEST_MAX_AGE_SECONDS,
    CONSENT_REQUEST_SALT,
)
from app.services.mcp_oauth.client_metadata import (
    FAILED_FETCH_CACHE_SECONDS,
    client_metadata_cache,
)
from tests.mcp_oauth.conftest import (
    CLI_CLIENT_ID,
    CLI_REDIRECT_URI,
    HOSTED_CLIENT_ID,
    HOSTED_REDIRECT_URI,
    MCP_RESOURCE,
    PUBLIC_ORIGIN,
    new_pkce_pair,
    query_of,
    signed_in,
    start_authorization,
)


def authorization_params(**overrides) -> dict[str, str]:
    params = {
        "response_type": "code",
        "client_id": CLI_CLIENT_ID,
        "redirect_uri": CLI_REDIRECT_URI,
        "code_challenge": new_pkce_pair().challenge,
        "code_challenge_method": "S256",
        "state": "state-from-the-client",
        "scope": "boards:read",
        "resource": MCP_RESOURCE,
    }
    params.update(overrides)
    return {key: value for key, value in params.items() if value is not None}


async def refused_on_this_instance(oauth_http, **overrides) -> str:
    """The request must be refused without sending the browser to anything the
    request itself named. Returns the error code shown on the instance."""
    response = await oauth_http.get(
        "/api/mcp/oauth/authorize", params=authorization_params(**overrides)
    )
    assert response.status_code == 302
    location = response.headers["location"]
    assert location.startswith(f"{PUBLIC_ORIGIN}/-/connect?error="), location
    return query_of(location)["error"]


PREREGISTERED_CLIENT_ID = "operator-registered-agent"
PREREGISTERED_REDIRECT_URI = "https://agent.internal.example/callback"


async def register_operator_client(db_session) -> None:
    db_session.add(
        McpOAuthClient(
            client_id=PREREGISTERED_CLIENT_ID,
            registration=REGISTRATION_PREREGISTERED,
            client_name="Operator Registered Agent",
            redirect_uris=[PREREGISTERED_REDIRECT_URI],
            grant_types=["authorization_code", "refresh_token"],
        )
    )
    await db_session.flush()


@pytest.mark.parametrize(
    "client_id",
    [
        "https://unknown.example/oauth/client.json",
        "http://agent.example/oauth/client.json",
        "https://agent.example/",
        "https://agent.example/oauth/../client.json",
        "https://user:pw@agent.example/oauth/client.json",
        "https://agent.example/oauth/client.json#fragment",
        "not-registered-here",
        None,
    ],
)
async def test_authorize_unknown_client_stays_on_this_instance(oauth_http, client_id):
    error = await refused_on_this_instance(oauth_http, client_id=client_id)

    assert error == "invalid_client"


@pytest.mark.parametrize(
    "redirect_uri",
    [
        "https://attacker.example/callback",
        "http://127.0.0.1:49152/other-path",
        "http://127.0.0.1.attacker.example/callback",
        "http://attacker.example@127.0.0.1/callback",
        "http://localhost.attacker.example/callback",
        "https://127.0.0.1/callback",
        "http://[::1]:49152/callback",
        None,
    ],
)
async def test_authorize_unregistered_redirect_is_never_followed(
    oauth_http, redirect_uri
):
    error = await refused_on_this_instance(oauth_http, redirect_uri=redirect_uri)

    assert error == "invalid_request"


@pytest.mark.parametrize(
    "redirect_uri",
    [
        "http://127.0.0.1/callback",
        "http://127.0.0.1:1/callback",
        "http://127.0.0.1:65535/callback",
        "http://localhost:49152/callback",
    ],
)
async def test_authorize_loopback_redirect_matches_on_any_port(oauth_http, redirect_uri):
    started = await start_authorization(oauth_http, redirect_uri=redirect_uri)

    assert started.consent_request


async def test_authorize_hosted_redirect_must_match_exactly(oauth_http):
    await start_authorization(
        oauth_http, client_id=HOSTED_CLIENT_ID, redirect_uri=HOSTED_REDIRECT_URI
    )

    response = await oauth_http.get(
        "/api/mcp/oauth/authorize",
        params=authorization_params(
            client_id=HOSTED_CLIENT_ID, redirect_uri=HOSTED_REDIRECT_URI + "/"
        ),
    )

    assert response.headers["location"].startswith(f"{PUBLIC_ORIGIN}/-/connect?error=")


@pytest.mark.parametrize(
    ("overrides", "error"),
    [
        ({"code_challenge": None, "code_challenge_method": None}, "invalid_request"),
        ({"code_challenge_method": None}, "invalid_request"),
        ({"code_challenge_method": "plain"}, "invalid_request"),
        ({"code_challenge": "too-short"}, "invalid_request"),
        ({"resource": "https://other.example/mcp"}, "invalid_target"),
        ({"resource": PUBLIC_ORIGIN}, "invalid_target"),
        ({"resource": MCP_RESOURCE + "/"}, "invalid_target"),
        ({"response_type": "token"}, "unsupported_response_type"),
    ],
)
async def test_authorize_protocol_error_of_a_metadata_document_client_stays_on_this_instance(
    oauth_http, overrides, error
):
    """A document anyone can publish proves no redirect target worth sending a
    browser to before a person has decided anything (RFC 9700 §4.11.2)."""
    assert await refused_on_this_instance(oauth_http, **overrides) == error


async def test_authorize_attacker_published_document_cannot_bounce_the_browser(
    oauth_http, metadata_fetcher
):
    attacker_client = "https://evil.example/c.json"
    attacker_redirect = "https://evil.example/x"
    metadata_fetcher.documents[attacker_client] = {
        "client_id": attacker_client,
        "redirect_uris": [attacker_redirect],
    }

    response = await oauth_http.get(
        "/api/mcp/oauth/authorize",
        params={
            "client_id": attacker_client,
            "redirect_uri": attacker_redirect,
            "response_type": "code",
        },
    )

    assert response.status_code == 302
    location = response.headers["location"]
    assert location == f"{PUBLIC_ORIGIN}/-/connect?error=invalid_request"
    assert "evil.example" not in location


@pytest.mark.parametrize(
    ("overrides", "error"),
    [
        ({"code_challenge": None, "code_challenge_method": None}, "invalid_request"),
        ({"resource": "https://other.example/mcp"}, "invalid_target"),
        ({"response_type": "token"}, "unsupported_response_type"),
    ],
)
async def test_authorize_protocol_error_returns_to_an_operator_registered_client(
    oauth_http, db_session, overrides, error
):
    await register_operator_client(db_session)

    response = await oauth_http.get(
        "/api/mcp/oauth/authorize",
        params=authorization_params(
            client_id=PREREGISTERED_CLIENT_ID,
            redirect_uri=PREREGISTERED_REDIRECT_URI,
            **overrides,
        ),
    )

    location = response.headers["location"]
    assert location.startswith(f"{PREREGISTERED_REDIRECT_URI}?"), location
    callback = query_of(location)
    assert callback["error"] == error
    assert callback["state"] == "state-from-the-client"
    assert callback["iss"] == PUBLIC_ORIGIN
    assert "code" not in callback


async def test_authorize_response_is_never_cached(oauth_http):
    response = await oauth_http.get(
        "/api/mcp/oauth/authorize", params=authorization_params()
    )

    assert response.headers["cache-control"] == "no-store"


async def test_authorize_resource_may_be_omitted(oauth_http, test_user):
    started = await start_authorization(oauth_http, resource=None)

    assert started.consent_request


async def test_authorize_unknown_scopes_are_dropped_and_reading_is_always_asked(
    oauth_http, test_user
):
    started = await start_authorization(oauth_http, scope="notes:write openid admin")

    screen = (
        await oauth_http.get(
            "/api/mcp/oauth/consent",
            params={"request": started.consent_request},
            headers=signed_in(test_user),
        )
    ).json()

    assert screen["requested_scopes"] == ["boards:read", "notes:write", "offline_access"]


async def test_authorize_no_scope_asks_for_reading_and_staying_connected(
    oauth_http, test_user
):
    started = await start_authorization(oauth_http, scope=None)

    screen = (
        await oauth_http.get(
            "/api/mcp/oauth/consent",
            params={"request": started.consent_request},
            headers=signed_in(test_user),
        )
    ).json()

    assert screen["requested_scopes"] == ["boards:read", "offline_access"]


async def test_authorize_client_without_refresh_grant_is_not_offered_offline_access(
    oauth_http, metadata_fetcher, test_user
):
    one_shot_client = "https://oneshot.example/client.json"
    metadata_fetcher.documents[one_shot_client] = {
        "client_id": one_shot_client,
        "client_name": "One Shot",
        "redirect_uris": ["http://127.0.0.1/callback"],
    }

    started = await start_authorization(
        oauth_http, client_id=one_shot_client, scope="boards:read offline_access"
    )
    screen = (
        await oauth_http.get(
            "/api/mcp/oauth/consent",
            params={"request": started.consent_request},
            headers=signed_in(test_user),
        )
    ).json()

    assert screen["requested_scopes"] == ["boards:read"]


async def test_authorize_client_metadata_is_fetched_once_while_fresh(
    oauth_http, metadata_fetcher
):
    await start_authorization(oauth_http)
    await start_authorization(oauth_http)

    assert metadata_fetcher.fetched_urls == [CLI_CLIENT_ID]


async def test_authorize_failed_metadata_fetch_is_remembered_briefly(
    oauth_http, metadata_fetcher, monkeypatch
):
    """Repeats of a client URL that just failed fail fast, without resolving
    its host again; once the failure is old, the next request tries again."""
    late_client = "https://late.example/client.json"
    assert await refused_on_this_instance(oauth_http, client_id=late_client)
    metadata_fetcher.documents[late_client] = {
        "client_id": late_client,
        "redirect_uris": ["http://127.0.0.1/callback"],
    }

    repeated = await refused_on_this_instance(oauth_http, client_id=late_client)
    fetched_while_remembered = list(metadata_fetcher.fetched_urls)
    later = time.monotonic() + FAILED_FETCH_CACHE_SECONDS + 1
    monkeypatch.setattr(client_metadata_cache, "_clock", lambda: later)
    started = await start_authorization(oauth_http, client_id=late_client)

    assert repeated == "invalid_client"
    assert fetched_while_remembered == [late_client]
    assert started.consent_request
    assert metadata_fetcher.fetched_urls == [late_client, late_client]


async def test_authorize_anonymous_request_writes_nothing(oauth_http, db_session):
    from sqlalchemy import func, select

    await start_authorization(oauth_http)

    stored_clients = await db_session.scalar(select(func.count(McpOAuthClient.id)))
    assert stored_clients == 0


async def test_authorize_preregistered_client_needs_no_metadata_document(
    oauth_http, db_session, metadata_fetcher
):
    await register_operator_client(db_session)

    started = await start_authorization(
        oauth_http,
        client_id=PREREGISTERED_CLIENT_ID,
        redirect_uri=PREREGISTERED_REDIRECT_URI,
    )

    assert started.consent_request
    assert metadata_fetcher.fetched_urls == []


async def test_consent_request_tampered_is_refused(oauth_http, test_user):
    started = await start_authorization(oauth_http)
    tampered = started.consent_request[:-4] + "AAAA"

    response = await oauth_http.get(
        "/api/mcp/oauth/consent",
        params={"request": tampered},
        headers=signed_in(test_user),
    )

    assert response.status_code == 400
    assert response.json()["error_code"] == "mcp_consent_request_invalid"


async def test_consent_request_signed_for_another_purpose_is_refused(
    oauth_http, test_user
):
    # Same key, different salt: a session cookie or OIDC state must not be
    # replayable as a consent request.
    foreign = URLSafeTimedSerializer(
        settings.OAUTH_STATE_SIGNING_KEY, salt="oidc-session"
    ).dumps([["client_id", CLI_CLIENT_ID]])

    response = await oauth_http.get(
        "/api/mcp/oauth/consent",
        params={"request": foreign},
        headers=signed_in(test_user),
    )

    assert response.status_code == 400
    assert response.json()["error_code"] == "mcp_consent_request_invalid"


async def test_consent_request_expired_is_refused(oauth_http, test_user, monkeypatch):
    started = await start_authorization(oauth_http)
    later = time.time() + CONSENT_REQUEST_MAX_AGE_SECONDS + 5
    monkeypatch.setattr(time, "time", lambda: later)

    response = await oauth_http.get(
        "/api/mcp/oauth/consent",
        params={"request": started.consent_request},
        headers=signed_in(test_user),
    )

    assert response.status_code == 400
    assert response.json()["error_code"] == "mcp_consent_request_expired"
    assert CONSENT_REQUEST_SALT
