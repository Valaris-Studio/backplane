# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Client ID Metadata Documents: a client names itself with an https URL and
this server reads its registration from there.

The URL comes from an unauthenticated browser hop, so fetching it is a
server-side request primitive. It is fetched from a validated public address
only, without following redirects, within a small size and time budget, and
nothing an anonymous caller triggers is written to the database.
"""

import asyncio
import functools
import ipaddress
import json
import logging
import re
import socket
import time
from collections.abc import Awaitable, Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from urllib.parse import urlsplit, urlunsplit

import httpx

from app.services.mcp_oauth.clients import (
    MAX_URI_LENGTH,
    InvalidClientMetadata,
    OAuthClient,
    client_from_metadata_document,
)
from app.services.webhooks.url_guard import _is_blocked_ip

logger = logging.getLogger(__name__)

# draft-ietf-oauth-client-id-metadata-document §10.11 recommends 5 KB.
MAX_DOCUMENT_BYTES = 5 * 1024
FETCH_TIMEOUT_SECONDS = 5.0

# How long a fetched registration is trusted before it is read again. The
# document's own Cache-Control max-age decides inside these bounds; the floor
# stops a client (or someone naming it) from making every authorization a fetch.
MIN_CACHE_SECONDS = 300
MAX_CACHE_SECONDS = 24 * 60 * 60
MAX_CACHED_CLIENTS = 256
# A URL that just failed fails fast for this long, without resolving its host
# again: an anonymous caller repeating it costs no lookup.
FAILED_FETCH_CACHE_SECONDS = 60
MAX_REMEMBERED_FAILURES = 1024

# getaddrinfo blocks a thread, and a timeout abandons the wait, not the thread.
# Lookups get a few threads of their own, so names behind a DNS server that
# never answers can hold up other client lookups at worst, never the loop's
# default executor that every other blocking call shares.
RESOLVER_THREADS = 4
RESOLVER_THREAD_NAME_PREFIX = "cimd-resolver"
_resolver = ThreadPoolExecutor(
    max_workers=RESOLVER_THREADS, thread_name_prefix=RESOLVER_THREAD_NAME_PREFIX
)

_MAX_AGE_DIRECTIVE = re.compile(r"(?:^|,)\s*max-age\s*=\s*(\d+)", re.IGNORECASE)


class ClientMetadataUnavailable(Exception):
    """The document could not be fetched right now."""


@dataclass(frozen=True)
class FetchedClientMetadata:
    document: object
    max_age_seconds: int | None


def is_client_id_url(client_id: str) -> bool:
    return client_id.startswith("https://")


def client_id_url_is_valid(url: str) -> bool:
    """draft-ietf-oauth-client-id-metadata-document §3."""
    if len(url) > MAX_URI_LENGTH:
        return False
    try:
        parts = urlsplit(url)
        parts.port  # raises on a malformed port
    except ValueError:
        return False
    if parts.scheme != "https" or not parts.hostname:
        return False
    if parts.username is not None or parts.password is not None or parts.fragment:
        return False
    if parts.path in ("", "/"):
        return False
    return not any(segment in (".", "..") for segment in parts.path.split("/"))


def cache_seconds(max_age_seconds: int | None) -> int:
    if max_age_seconds is None:
        return MIN_CACHE_SECONDS
    return max(MIN_CACHE_SECONDS, min(max_age_seconds, MAX_CACHE_SECONDS))


def _max_age(cache_control: str) -> int | None:
    match = _MAX_AGE_DIRECTIVE.search(cache_control)
    return int(match.group(1)) if match else None


def public_address_among(resolved: list) -> str:
    """The address to connect to, out of getaddrinfo's answer. Every record
    must be public: a name that also answers with an internal address is
    refused, not gambled on."""
    addresses = [sockaddr[0] for *_, sockaddr in resolved]
    if not addresses or any(
        _is_blocked_ip(ipaddress.ip_address(address)) for address in addresses
    ):
        raise ClientMetadataUnavailable("host is not a public address")
    return addresses[0]


async def _resolve_public_address(host: str, port: int) -> str:
    # A lookup still queued when the fetch times out is cancelled with the
    # await, so it never takes a resolver thread.
    try:
        resolved = await asyncio.get_running_loop().run_in_executor(
            _resolver,
            functools.partial(socket.getaddrinfo, host, port, type=socket.SOCK_STREAM),
        )
    except socket.gaierror as exc:
        raise ClientMetadataUnavailable("host does not resolve") from exc
    return public_address_among(resolved)


class ClientMetadataFetcher:
    """One GET of a client's document, pinned to the address that was checked."""

    def __init__(
        self,
        transport: httpx.AsyncBaseTransport | None = None,
        resolve: Callable[[str, int], Awaitable[str]] = _resolve_public_address,
    ):
        self._transport = transport
        self._resolve = resolve

    async def fetch(self, url: str) -> FetchedClientMetadata:
        parts = urlsplit(url)
        port = parts.port or 443
        try:
            async with asyncio.timeout(FETCH_TIMEOUT_SECONDS):
                address = await self._resolve(parts.hostname, port)
                return await self._get(parts, address, port)
        except TimeoutError as exc:
            raise ClientMetadataUnavailable("timed out") from exc
        except httpx.HTTPError as exc:
            raise ClientMetadataUnavailable(type(exc).__name__) from exc

    async def _get(self, parts, address: str, port: int) -> FetchedClientMetadata:
        literal = f"[{address}]" if ":" in address else address
        # Connecting to the checked address rather than the name closes the
        # gap where DNS answers differently between the check and the connect.
        # TLS still authenticates the name through SNI.
        pinned_url = urlunsplit(
            ("https", f"{literal}:{port}", parts.path, parts.query, "")
        )
        async with httpx.AsyncClient(
            timeout=FETCH_TIMEOUT_SECONDS,
            follow_redirects=False,
            trust_env=False,
            transport=self._transport,
        ) as http:
            async with http.stream(
                "GET",
                pinned_url,
                headers={"Host": parts.netloc, "Accept": "application/json"},
                extensions={"sni_hostname": parts.hostname},
            ) as response:
                if response.status_code != 200:
                    raise ClientMetadataUnavailable(f"HTTP {response.status_code}")
                body = bytearray()
                async for chunk in response.aiter_bytes():
                    body.extend(chunk)
                    if len(body) > MAX_DOCUMENT_BYTES:
                        raise InvalidClientMetadata("the document is too large")
                max_age = _max_age(response.headers.get("cache-control", ""))
        try:
            document = json.loads(bytes(body))
        except ValueError as exc:
            raise InvalidClientMetadata("the document is not JSON") from exc
        return FetchedClientMetadata(document=document, max_age_seconds=max_age)


def get_client_metadata_fetcher() -> ClientMetadataFetcher:
    # Tests override this dependency so no test reaches the network.
    return ClientMetadataFetcher()


class ClientMetadataCache:
    """Registrations read from client URLs, per process. They are public
    documents with a publisher-set lifetime, so a replica holding its own copy
    for that lifetime is exactly what the publisher asked for. URLs that just
    failed are remembered too, briefly."""

    def __init__(self, clock: Callable[[], float] = time.monotonic):
        self._clock = clock
        self._entries: dict[str, tuple[float, OAuthClient]] = {}
        # Insertion-ordered, and every entry lives equally long: the first is
        # always the one closest to expiring.
        self._failures: dict[str, float] = {}

    def get(self, client_id: str) -> OAuthClient | None:
        entry = self._entries.get(client_id)
        if entry is None:
            return None
        expires_at, client = entry
        if self._clock() >= expires_at:
            del self._entries[client_id]
            return None
        return client

    def set(self, client: OAuthClient, seconds: int) -> None:
        now = self._clock()
        if len(self._entries) >= MAX_CACHED_CLIENTS:
            for client_id in [
                key for key, (expires_at, _) in self._entries.items() if now >= expires_at
            ]:
                del self._entries[client_id]
        if len(self._entries) >= MAX_CACHED_CLIENTS:
            # Still full of live entries: drop the one closest to expiring.
            del self._entries[min(self._entries, key=lambda key: self._entries[key][0])]
        self._entries[client.client_id] = (now + seconds, client)

    def failed_recently(self, client_id: str) -> bool:
        expires_at = self._failures.get(client_id)
        if expires_at is None:
            return False
        if self._clock() >= expires_at:
            del self._failures[client_id]
            return False
        return True

    def remember_failure(self, client_id: str) -> None:
        self._failures.pop(client_id, None)
        while len(self._failures) >= MAX_REMEMBERED_FAILURES:
            del self._failures[next(iter(self._failures))]
        self._failures[client_id] = self._clock() + FAILED_FETCH_CACHE_SECONDS

    def clear(self) -> None:
        self._entries.clear()
        self._failures.clear()


client_metadata_cache = ClientMetadataCache()


async def resolve_metadata_document_client(
    client_id: str, fetcher: ClientMetadataFetcher
) -> OAuthClient | None:
    """The client a URL registers, or None when that URL registers nobody."""
    if not client_id_url_is_valid(client_id):
        return None
    cached = client_metadata_cache.get(client_id)
    if cached is not None:
        return cached
    if client_metadata_cache.failed_recently(client_id):
        return None
    try:
        fetched = await fetcher.fetch(client_id)
        client = client_from_metadata_document(client_id, fetched.document)
    except (ClientMetadataUnavailable, InvalidClientMetadata) as exc:
        host = urlsplit(client_id).hostname
        logger.warning("mcp oauth client metadata rejected host=%s reason=%s", host, exc)
        client_metadata_cache.remember_failure(client_id)
        return None
    client_metadata_cache.set(client, cache_seconds(fetched.max_age_seconds))
    return client
