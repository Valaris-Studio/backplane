# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""What the delegated router answers is a person's board content, or about
it: no cache along the way may keep it, whatever the route and however the
call ends."""

from fastapi.routing import APIRoute

from app.routers.mcp_delegated import router
from tests.mcp_oauth.conftest import connect, delegated, service_channel
from tests.mcp_oauth.test_delegated_notes import note_body, notes_url

PRIVATE_NO_STORE = "private, no-store"


def test_every_delegated_route_is_never_cached():
    routes = [route for route in router.routes if isinstance(route, APIRoute)]

    uncached = [
        (sorted(route.methods), route.path)
        for route in routes
        if getattr(route, "cache_control", None) != PRIVATE_NO_STORE
    ]

    assert routes
    assert uncached == []


async def test_reads_writes_and_refusals_answer_private_no_store(
    oauth_http, test_user, test_workspace, test_board, test_card, other_workspace
):
    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "notes:write"],
    )
    headers = await delegated(oauth_http, tokens["access_token"])
    boards = f"/api/delegated/workspaces/{test_workspace.slug}/boards"

    read = await oauth_http.get(boards, headers=headers)
    write = await oauth_http.post(
        notes_url(test_workspace, test_board),
        json=note_body(test_card),
        headers=headers,
    )
    not_found = await oauth_http.get(
        f"/api/delegated/workspaces/{other_workspace.slug}/boards", headers=headers
    )
    unauthenticated = await oauth_http.get(boards, headers=service_channel())

    assert [
        response.status_code for response in (read, write, not_found, unauthenticated)
    ] == [200, 201, 404, 401]
    for response in (read, write, not_found, unauthenticated):
        assert response.headers["cache-control"] == PRIVATE_NO_STORE
