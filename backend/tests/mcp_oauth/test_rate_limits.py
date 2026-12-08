# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The remote MCP service calls the backend from one address for every person
it serves. Its calls are budgeted per connection, not as one anonymous IP, so
one busy connection cannot starve the others."""

import secrets
import uuid

import pytest

from app.core import rate_limit
from app.core.remote_mcp import mint_delegation
from tests.mcp_oauth.conftest import (
    DELEGATION_HEADER,
    HOSTED_CLIENT_ID,
    HOSTED_REDIRECT_URI,
    MCP_RESOURCE,
    connect,
    delegated,
    introspect,
    service_channel,
)

ANONYMOUS_BUDGET = 3
CONNECTION_BUDGET = 5
MISS_BUDGET = 4


def made_up_access_token() -> str:
    return "bpm_at_" + secrets.token_urlsafe(32)


async def introspection(http, token: str, headers: dict | None = None):
    return await http.post(
        "/api/internal/mcp/introspect",
        json={"token": token, "resource": MCP_RESOURCE},
        headers=service_channel() if headers is None else headers,
    )


@pytest.fixture
def tight_budgets(monkeypatch):
    """Call it once the connections under test exist: connecting spends the
    anonymous budget too, and those requests are not what a test measures."""

    def tighten(http) -> None:
        monkeypatch.setattr(rate_limit, "UNAUTHENTICATED_LIMIT", ANONYMOUS_BUDGET)
        monkeypatch.setattr(rate_limit, "MCP_GRANT_LIMIT", CONNECTION_BUDGET)
        layer = http._transport.app.middleware_stack
        while layer is not None:
            if isinstance(layer, rate_limit.RateLimitMiddleware):
                layer._requests.clear()
            layer = getattr(layer, "app", None)

    return tighten


async def statuses(http, path: str, headers: dict, count: int) -> list[int]:
    return [(await http.get(path, headers=headers)).status_code for _ in range(count)]


async def test_each_connection_spends_its_own_budget(
    oauth_http, tight_budgets, test_user, test_workspace, test_board
):
    first = await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    second = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    first_headers = await delegated(oauth_http, first["access_token"])
    second_headers = await delegated(oauth_http, second["access_token"])
    tight_budgets(oauth_http)

    busy = await statuses(oauth_http, "/api/delegated/me", first_headers, CONNECTION_BUDGET + 2)
    quiet = await statuses(oauth_http, "/api/delegated/me", second_headers, 2)

    assert busy == [200] * CONNECTION_BUDGET + [429, 429]
    assert quiet == [200, 200]


async def test_a_fresh_delegation_does_not_reset_a_connections_budget(
    oauth_http, tight_budgets, test_user, test_workspace, test_board
):
    tokens = await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    grant_id = uuid.UUID((await introspect(oauth_http, tokens["access_token"]))["grant_id"])
    tight_budgets(oauth_http)

    answers = []
    for _ in range(CONNECTION_BUDGET + 2):
        # Minted directly: introspecting for each one would spend the budget too.
        headers = {**service_channel(), DELEGATION_HEADER: mint_delegation(grant_id)}
        answers.append((await oauth_http.get("/api/delegated/me", headers=headers)).status_code)

    assert answers == [200] * CONNECTION_BUDGET + [429, 429]


async def test_service_calls_do_not_share_the_anonymous_budget_of_its_address(
    oauth_http, tight_budgets, test_user, test_workspace, test_board
):
    tokens = await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    tight_budgets(oauth_http)

    introspections = [
        (await introspection(oauth_http, tokens["access_token"])).status_code
        for _ in range(CONNECTION_BUDGET)
    ]
    anonymous = await statuses(oauth_http, "/api/health", {}, ANONYMOUS_BUDGET + 1)

    assert CONNECTION_BUDGET > ANONYMOUS_BUDGET
    assert introspections == [200] * CONNECTION_BUDGET
    # The same address with no credential still has only the anonymous budget.
    assert anonymous == [200] * ANONYMOUS_BUDGET + [429]


async def test_wrong_service_secret_spends_the_anonymous_budget(
    oauth_http, tight_budgets, test_user, test_workspace, test_board
):
    tokens = await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    delegation = (await delegated(oauth_http, tokens["access_token"]))[DELEGATION_HEADER]
    forged = {"Authorization": "Bearer not-the-service-secret", DELEGATION_HEADER: delegation}
    tight_budgets(oauth_http)

    answers = await statuses(oauth_http, "/api/delegated/me", forged, ANONYMOUS_BUDGET + 2)

    assert answers == [401] * ANONYMOUS_BUDGET + [429, 429]


async def test_introspection_misses_exhausted_leave_live_tokens_working(
    oauth_http, tight_budgets, monkeypatch, test_user, test_workspace, test_board
):
    """Anyone can make the service introspect a made-up token. Those misses
    must not drain a budget that live tokens need too."""
    tokens = await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    monkeypatch.setattr(rate_limit, "MCP_INTROSPECTION_MISS_LIMIT", MISS_BUDGET)
    # Small enough that misses alone would empty it if they still spent it.
    monkeypatch.setattr(rate_limit, "MCP_SERVICE_LIMIT", MISS_BUDGET)
    tight_budgets(oauth_http)

    misses = [
        await introspection(oauth_http, made_up_access_token())
        for _ in range(MISS_BUDGET + 2)
    ]
    live = await introspection(oauth_http, tokens["access_token"])
    delegated_call = await oauth_http.get(
        "/api/delegated/me",
        headers={**service_channel(), DELEGATION_HEADER: live.json().get("delegation", "")},
    )

    assert [miss.status_code for miss in misses] == [200] * MISS_BUDGET + [429, 429]
    assert misses[0].json() == {"active": False}
    assert misses[-1].headers["retry-after"] == str(rate_limit.WINDOW_SECONDS)
    assert live.status_code == 200
    assert live.json()["active"] is True
    assert delegated_call.status_code == 200


async def test_introspection_of_a_live_token_spends_its_connections_budget(
    oauth_http, tight_budgets, test_user, test_workspace, test_board
):
    busy_tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    quiet_tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    tight_budgets(oauth_http)

    busy = [
        (await introspection(oauth_http, busy_tokens["access_token"])).status_code
        for _ in range(CONNECTION_BUDGET + 1)
    ]
    quiet = await introspection(oauth_http, quiet_tokens["access_token"])
    miss = await introspection(oauth_http, made_up_access_token())

    assert busy == [200] * CONNECTION_BUDGET + [429]
    assert quiet.status_code == 200
    assert quiet.json()["active"] is True
    assert miss.status_code == 200


async def test_wrong_service_secret_on_introspection_spends_the_anonymous_budget(
    oauth_http, tight_budgets, test_user, test_workspace, test_board
):
    tokens = await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    forged = {"Authorization": "Bearer not-the-service-secret"}
    tight_budgets(oauth_http)

    answers = [
        (await introspection(oauth_http, tokens["access_token"], headers=forged)).status_code
        for _ in range(ANONYMOUS_BUDGET + 1)
    ]

    assert answers == [401] * ANONYMOUS_BUDGET + [429]


async def test_forged_delegation_cannot_open_a_budget_per_guess(
    oauth_http, tight_budgets, monkeypatch
):
    """With the real secret but made-up delegations, every attempt lands in
    the one service budget instead of minting a fresh bucket each time."""
    monkeypatch.setattr(rate_limit, "MCP_SERVICE_LIMIT", 4)
    await oauth_http.get("/api/health")
    tight_budgets(oauth_http)

    answers = [
        (
            await oauth_http.get(
                "/api/delegated/me",
                headers={**service_channel(), DELEGATION_HEADER: f"guess-{attempt}"},
            )
        ).status_code
        for attempt in range(6)
    ]

    assert answers == [401] * 4 + [429, 429]
