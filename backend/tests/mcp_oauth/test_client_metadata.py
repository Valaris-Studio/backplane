# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Client ID Metadata Documents: which URLs name a client, which documents
register one, and how the document is fetched without turning the server into
a request proxy."""

import asyncio
import socket
import threading

import httpx
import pytest

from app.services.mcp_oauth import client_metadata
from app.services.mcp_oauth.client_metadata import (
    FAILED_FETCH_CACHE_SECONDS,
    MAX_CACHE_SECONDS,
    MAX_CACHED_CLIENTS,
    MAX_DOCUMENT_BYTES,
    MAX_REMEMBERED_FAILURES,
    MIN_CACHE_SECONDS,
    RESOLVER_THREAD_NAME_PREFIX,
    RESOLVER_THREADS,
    ClientMetadataCache,
    ClientMetadataFetcher,
    ClientMetadataUnavailable,
    cache_seconds,
    client_id_url_is_valid,
)
from app.services.mcp_oauth.clients import (
    InvalidClientMetadata,
    client_from_metadata_document,
    redirect_uri_matches,
)

CLIENT_URL = "https://agent.example/oauth/client.json"
PUBLIC_ADDRESS = "93.184.216.34"


def document(**overrides) -> dict:
    published = {
        "client_id": CLIENT_URL,
        "client_name": "Example Agent",
        "client_uri": "https://agent.example",
        "redirect_uris": ["http://127.0.0.1/callback"],
        "grant_types": ["authorization_code", "refresh_token"],
        "response_types": ["code"],
        "token_endpoint_auth_method": "none",
    }
    published.update(overrides)
    return {key: value for key, value in published.items() if value is not None}


@pytest.mark.parametrize(
    "url",
    [
        "https://agent.example/oauth/client.json",
        "https://agent.example:8443/client",
        "https://agent.example/client?version=2",
    ],
)
def test_client_id_url_valid(url):
    assert client_id_url_is_valid(url)


@pytest.mark.parametrize(
    "url",
    [
        "http://agent.example/client.json",
        "https://agent.example",
        "https://agent.example/",
        "https://user@agent.example/client.json",
        "https://user:pw@agent.example/client.json",
        "https://agent.example/client.json#frag",
        "https://agent.example/a/./client.json",
        "https://agent.example/a/../client.json",
        "https://agent.example:notaport/client.json",
        "https:///client.json",
        "https://agent.example/" + "a" * 1100,
    ],
)
def test_client_id_url_invalid(url):
    assert not client_id_url_is_valid(url)


def test_document_registers_a_public_client():
    client = client_from_metadata_document(CLIENT_URL, document())

    assert client.client_id == CLIENT_URL
    assert client.client_name == "Example Agent"
    assert client.grant_types == ("authorization_code", "refresh_token")
    assert client.check_endpoint_auth_method("none", "token")
    assert not client.check_endpoint_auth_method("client_secret_basic", "token")
    assert not client.check_client_secret("anything")


def test_document_defaults_are_the_public_client_ones():
    client = client_from_metadata_document(
        CLIENT_URL,
        document(grant_types=None, response_types=None, token_endpoint_auth_method=None),
    )

    assert client.grant_types == ("authorization_code",)
    assert not client.may_refresh


# The shape ChatGPT publishes at https://chatgpt.com/oauth/client.json
# (fetched 2026-12-08): the singular field prefers private_key_jwt, the plural
# one also offers none, and the authorization server's metadata picks.
CHATGPT_STYLE = {
    "token_endpoint_auth_method": "private_key_jwt",
    "token_endpoint_auth_methods_supported": ["none", "private_key_jwt"],
    "token_endpoint_auth_signing_alg": "RS256",
    "jwks_uri": "https://agent.example/oauth/jwks.json",
    "grant_types": [
        "authorization_code",
        "refresh_token",
        "urn:ietf:params:oauth:grant-type:jwt-bearer",
    ],
}


def test_document_offering_none_among_its_methods_registers_a_public_client():
    client = client_from_metadata_document(CLIENT_URL, document(**CHATGPT_STYLE))

    assert client.check_endpoint_auth_method("none", "token")
    assert not client.check_endpoint_auth_method("private_key_jwt", "token")
    assert client.grant_types == ("authorization_code", "refresh_token")


@pytest.mark.parametrize(
    "overrides",
    [
        {"client_id": "https://other.example/oauth/client.json"},
        {"client_id": CLIENT_URL + "/"},
        {"client_secret": "s3cret"},
        {"client_secret_expires_at": 0},
        {"token_endpoint_auth_method": "client_secret_basic"},
        {"token_endpoint_auth_method": "client_secret_post"},
        {"token_endpoint_auth_method": "private_key_jwt"},
        {"token_endpoint_auth_methods_supported": ["private_key_jwt"]},
        {
            "token_endpoint_auth_method": "private_key_jwt",
            "token_endpoint_auth_methods_supported": ["private_key_jwt"],
        },
        {"token_endpoint_auth_methods_supported": "none"},
        {"token_endpoint_auth_methods_supported": []},
        {"redirect_uris": []},
        {"redirect_uris": None},
        {"redirect_uris": "http://127.0.0.1/callback"},
        {"redirect_uris": ["http://attacker.example/callback"]},
        {"redirect_uris": ["https://agent.example/cb#fragment"]},
        {"redirect_uris": ["javascript:alert(1)"]},
        {"redirect_uris": ["com.example.app:/oauth"]},
        {"redirect_uris": ["https://user@agent.example/cb"]},
        {"redirect_uris": [42]},
        {"redirect_uris": ["http://127.0.0.1/callback"] * 21},
        {"grant_types": ["client_credentials"]},
        {"grant_types": "authorization_code"},
        {"response_types": ["token"]},
    ],
)
def test_document_that_cannot_register_a_public_client_is_refused(overrides):
    with pytest.raises(InvalidClientMetadata):
        client_from_metadata_document(CLIENT_URL, document(**overrides))


@pytest.mark.parametrize("not_an_object", [[], "text", 7, None])
def test_document_must_be_an_object(not_an_object):
    with pytest.raises(InvalidClientMetadata):
        client_from_metadata_document(CLIENT_URL, not_an_object)


def test_document_display_fields_are_untrusted_text():
    client = client_from_metadata_document(
        CLIENT_URL,
        document(
            client_name="Backplane‮ Support\x00\n" + "x" * 400,
            client_uri="javascript:alert(1)",
            logo_uri="http://agent.example/logo.png",
        ),
    )

    assert "\x00" not in client.client_name
    assert "\n" not in client.client_name
    assert "‮" not in client.client_name
    assert len(client.client_name) <= 255
    assert client.client_uri is None
    assert client.logo_uri is None


@pytest.mark.parametrize(
    ("registered", "requested", "matches"),
    [
        ("https://hosted.example/cb", "https://hosted.example/cb", True),
        ("https://hosted.example/cb", "https://hosted.example/cb/", False),
        ("https://hosted.example/cb", "https://hosted.example/cb?x=1", False),
        ("https://hosted.example/cb", "https://hosted.example:8443/cb", False),
        ("https://hosted.example/cb", "http://hosted.example/cb", False),
        ("http://127.0.0.1/callback", "http://127.0.0.1:51234/callback", True),
        ("http://localhost/callback", "http://localhost:51234/callback", True),
        ("http://127.0.0.1/callback", "http://localhost:51234/callback", False),
        ("http://127.0.0.1/callback", "http://127.0.0.1:51234/other", False),
        ("http://127.0.0.1/callback", "http://127.0.0.1:51234/callback?x=1", False),
        ("http://127.0.0.1/callback", "http://127.0.0.1:51234/callback#f", False),
        ("http://127.0.0.1/callback", "http://x@127.0.0.1:51234/callback", False),
        ("http://127.0.0.1/callback", "http://127.0.0.1.evil.example/callback", False),
        ("http://127.0.0.1/callback", "https://127.0.0.1:51234/callback", False),
        ("http://[::1]/callback", "http://[::1]:51234/callback", True),
        ("http://127.0.0.1/callback", "http://[bad", False),
    ],
)
def test_redirect_uri_matching(registered, requested, matches):
    assert redirect_uri_matches(registered, requested) is matches


def fetcher_serving(handler, addresses=(PUBLIC_ADDRESS,), seen=None):
    async def resolve(host, port):
        if seen is not None:
            seen.append(("resolve", host, port))
        return client_metadata.public_address_among(
            [(socket.AF_INET, socket.SOCK_STREAM, 6, "", (address, port)) for address in addresses]
        )

    return ClientMetadataFetcher(transport=httpx.MockTransport(handler), resolve=resolve)


async def test_fetch_connects_to_the_checked_address_and_authenticates_the_name():
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(
            200, json=document(), headers={"Cache-Control": "public, max-age=900"}
        )

    fetched = await fetcher_serving(handler).fetch(CLIENT_URL)

    [request] = requests
    assert request.url.host == PUBLIC_ADDRESS
    assert request.url.path == "/oauth/client.json"
    assert request.headers["host"] == "agent.example"
    assert request.headers["accept"] == "application/json"
    assert request.extensions["sni_hostname"] == "agent.example"
    assert fetched.document["client_id"] == CLIENT_URL
    assert fetched.max_age_seconds == 900


@pytest.mark.parametrize(
    "addresses",
    [
        ("127.0.0.1",),
        ("10.0.0.5",),
        ("192.168.1.10",),
        ("169.254.169.254",),
        ("::1",),
        ("fd00::1",),
        ("::ffff:10.0.0.5",),
        ("0.0.0.0",),
        (PUBLIC_ADDRESS, "10.0.0.5"),
    ],
)
async def test_fetch_refuses_a_name_that_resolves_to_an_internal_address(addresses):
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(200, json=document())

    with pytest.raises(ClientMetadataUnavailable):
        await fetcher_serving(handler, addresses=addresses).fetch(CLIENT_URL)

    assert requests == []


async def test_fetch_does_not_follow_redirects():
    requests: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(request)
        return httpx.Response(
            302, headers={"Location": "http://169.254.169.254/latest/meta-data"}
        )

    with pytest.raises(ClientMetadataUnavailable):
        await fetcher_serving(handler).fetch(CLIENT_URL)

    assert len(requests) == 1


@pytest.mark.parametrize("status_code", [204, 301, 401, 404, 500, 503])
async def test_fetch_only_accepts_200(status_code):
    with pytest.raises(ClientMetadataUnavailable):
        await fetcher_serving(lambda request: httpx.Response(status_code)).fetch(CLIENT_URL)


async def test_fetch_refuses_an_oversized_document():
    def handler(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=b" " * (MAX_DOCUMENT_BYTES + 1))

    with pytest.raises(InvalidClientMetadata):
        await fetcher_serving(handler).fetch(CLIENT_URL)


async def test_fetch_refuses_a_document_that_is_not_json():
    with pytest.raises(InvalidClientMetadata):
        await fetcher_serving(
            lambda request: httpx.Response(200, content=b"<html>hello</html>")
        ).fetch(CLIENT_URL)


async def test_fetch_network_failure_is_unavailable():
    def handler(request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("refused")

    with pytest.raises(ClientMetadataUnavailable):
        await fetcher_serving(handler).fetch(CLIENT_URL)


async def test_fetch_unresolvable_host_is_unavailable(monkeypatch):
    def no_such_host(*args, **kwargs):
        raise socket.gaierror("no such host")

    monkeypatch.setattr(socket, "getaddrinfo", no_such_host)

    with pytest.raises(ClientMetadataUnavailable):
        await ClientMetadataFetcher(
            transport=httpx.MockTransport(lambda request: httpx.Response(200))
        ).fetch(CLIENT_URL)


async def test_fetch_behind_a_silent_dns_server_holds_only_the_resolver_threads(
    monkeypatch,
):
    """A timeout abandons the wait, not the thread blocked in getaddrinfo. Those
    threads must be a few of their own, never the loop's shared executor, and a
    lookup still queued when its request gives up must never start."""
    answer = threading.Event()
    lookups_started: list[str] = []

    def silent_dns(*args, **kwargs):
        lookups_started.append(threading.current_thread().name)
        answer.wait(timeout=10)
        raise socket.gaierror("no answer")

    monkeypatch.setattr(socket, "getaddrinfo", silent_dns)
    monkeypatch.setattr(client_metadata, "FETCH_TIMEOUT_SECONDS", 0.2)
    fetcher = ClientMetadataFetcher(
        transport=httpx.MockTransport(lambda request: httpx.Response(200))
    )
    try:
        outcomes = await asyncio.gather(
            *(
                fetcher.fetch(f"https://silent{index}.example/client.json")
                for index in range(RESOLVER_THREADS + 2)
            ),
            return_exceptions=True,
        )
    finally:
        answer.set()

    assert all(isinstance(outcome, ClientMetadataUnavailable) for outcome in outcomes)
    assert len(lookups_started) == RESOLVER_THREADS
    assert all(
        name.startswith(RESOLVER_THREAD_NAME_PREFIX) for name in lookups_started
    ), lookups_started


def test_failed_fetches_are_remembered_briefly_and_stay_bounded():
    now = [1000.0]
    cache = ClientMetadataCache(clock=lambda: now[0])

    cache.remember_failure(CLIENT_URL)
    assert cache.failed_recently(CLIENT_URL)
    now[0] += FAILED_FETCH_CACHE_SECONDS
    assert not cache.failed_recently(CLIENT_URL)

    for index in range(MAX_REMEMBERED_FAILURES + 50):
        cache.remember_failure(f"https://agent{index}.example/client.json")

    assert len(cache._failures) == MAX_REMEMBERED_FAILURES
    assert not cache.failed_recently("https://agent0.example/client.json")
    assert cache.failed_recently(
        f"https://agent{MAX_REMEMBERED_FAILURES + 49}.example/client.json"
    )
    cache.clear()
    assert not cache._failures


@pytest.mark.parametrize(
    ("published_max_age", "kept_for"),
    [
        (None, MIN_CACHE_SECONDS),
        (0, MIN_CACHE_SECONDS),
        (60, MIN_CACHE_SECONDS),
        (900, 900),
        (10**9, MAX_CACHE_SECONDS),
    ],
)
def test_cache_lifetime_follows_the_publisher_within_bounds(published_max_age, kept_for):
    assert cache_seconds(published_max_age) == kept_for


def test_cache_expires_and_stays_bounded():
    now = [1000.0]
    cache = ClientMetadataCache(clock=lambda: now[0])

    def client_at(index: int):
        url = f"https://agent{index}.example/client.json"
        return client_from_metadata_document(url, document(client_id=url))

    cache.set(client_at(0), seconds=300)
    assert cache.get(client_at(0).client_id) is not None
    now[0] += 301
    assert cache.get(client_at(0).client_id) is None

    for index in range(MAX_CACHED_CLIENTS + 50):
        cache.set(client_at(index), seconds=300 + index)

    assert len(cache._entries) == MAX_CACHED_CLIENTS
    # The entries closest to expiring made room for the newest ones.
    assert cache.get(client_at(0).client_id) is None
    assert cache.get(client_at(MAX_CACHED_CLIENTS + 49).client_id) is not None
