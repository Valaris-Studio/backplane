# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The first vertical cut of the remote MCP: a client that holds nothing finds
out how to authorize, a person authorizes only the board they pick, and a
second person's connection stays their own."""

from tests.mcp_oauth.conftest import (
    CLI_CLIENT_ID,
    MCP_RESOURCE,
    PUBLIC_ORIGIN,
    approve,
    connect,
    exchange_code,
    introspect,
    query_of,
    signed_in,
    start_authorization,
)


async def test_discovery_new_client_without_credential(oauth_http):
    resource_metadata = await oauth_http.get("/.well-known/oauth-protected-resource/mcp")

    assert resource_metadata.status_code == 200
    resource_document = resource_metadata.json()
    assert resource_document["resource"] == MCP_RESOURCE
    assert resource_document["authorization_servers"] == [PUBLIC_ORIGIN]
    assert resource_document["bearer_methods_supported"] == ["header"]
    # MCP: a resource does not advertise offline_access; the issuer does.
    assert resource_document["scopes_supported"] == [
        "boards:read",
        "resolution:read",
        "decisions:request",
        "notes:write",
        "cards:write",
    ]

    issuer_metadata = await oauth_http.get("/.well-known/oauth-authorization-server")

    assert issuer_metadata.status_code == 200
    issuer_document = issuer_metadata.json()
    assert issuer_document["issuer"] == PUBLIC_ORIGIN
    assert (
        issuer_document["authorization_endpoint"]
        == f"{PUBLIC_ORIGIN}/api/mcp/oauth/authorize"
    )
    assert issuer_document["token_endpoint"] == f"{PUBLIC_ORIGIN}/api/mcp/oauth/token"
    assert (
        issuer_document["revocation_endpoint"] == f"{PUBLIC_ORIGIN}/api/mcp/oauth/revoke"
    )
    assert issuer_document["response_types_supported"] == ["code"]
    assert issuer_document["grant_types_supported"] == [
        "authorization_code",
        "refresh_token",
    ]
    assert issuer_document["code_challenge_methods_supported"] == ["S256"]
    assert issuer_document["token_endpoint_auth_methods_supported"] == ["none"]
    assert issuer_document["client_id_metadata_document_supported"] is True
    assert issuer_document["authorization_response_iss_parameter_supported"] is True
    assert issuer_document["scopes_supported"] == [
        "boards:read",
        "resolution:read",
        "decisions:request",
        "notes:write",
        "cards:write",
        "offline_access",
    ]
    assert "registration_endpoint" not in issuer_document


async def test_authorize_person_grants_only_their_chosen_board(
    oauth_http, test_user, test_workspace, test_board, unchosen_board
):
    started = await start_authorization(oauth_http)

    consent_screen = await oauth_http.get(
        "/api/mcp/oauth/consent",
        params={"request": started.consent_request},
        headers=signed_in(test_user),
    )

    assert consent_screen.status_code == 200, consent_screen.text
    screen = consent_screen.json()
    assert screen["client"]["name"] == "Example CLI Agent"
    assert screen["client"]["client_id"] == CLI_CLIENT_ID
    assert screen["client"]["redirect_host"] == "127.0.0.1"
    assert screen["account"] == {
        "id": str(test_user.id),
        "email": test_user.email,
        "name": test_user.name,
    }
    assert screen["requested_scopes"] == ["boards:read", "notes:write", "offline_access"]
    assert [workspace["slug"] for workspace in screen["workspaces"]] == ["default"]
    assert {board["id"] for board in screen["workspaces"][0]["boards"]} == {
        str(test_board.id),
        str(unchosen_board.id),
    }

    consent = await approve(
        oauth_http,
        started,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "offline_access"],
    )

    assert consent.status_code == 200, consent.text
    redirect_to = consent.json()["redirect_to"]
    assert redirect_to.startswith("http://127.0.0.1:49152/callback?")
    callback = query_of(redirect_to)
    assert callback["state"] == started.state
    assert callback["iss"] == PUBLIC_ORIGIN

    token_response = await exchange_code(oauth_http, started, callback["code"])

    assert token_response.status_code == 200, token_response.text
    assert token_response.headers["cache-control"] == "no-store"
    tokens = token_response.json()
    assert tokens["token_type"] == "Bearer"
    assert tokens["expires_in"] == 900
    assert tokens["scope"] == "boards:read offline_access"
    assert tokens["access_token"].startswith("bpm_at_")
    assert tokens["refresh_token"].startswith("bpm_rt_")

    delegation = await introspect(oauth_http, tokens["access_token"])

    assert delegation["active"] is True
    assert delegation["sub"] == str(test_user.id)
    assert delegation["client_id"] == CLI_CLIENT_ID
    assert delegation["aud"] == MCP_RESOURCE
    assert delegation["scope"] == "boards:read offline_access"
    assert delegation["workspace"] == {
        "id": str(test_workspace.id),
        "slug": test_workspace.slug,
    }
    assert delegation["board_ids"] == [str(test_board.id)]


async def test_authorize_second_person_keeps_their_own_identity(
    oauth_http,
    test_user,
    test_workspace,
    test_board,
    second_user,
    other_workspace,
    other_board,
):
    first_tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    second_tokens = await connect(
        oauth_http, second_user, workspace=other_workspace, boards=[other_board]
    )

    first_delegation = await introspect(oauth_http, first_tokens["access_token"])
    second_delegation = await introspect(oauth_http, second_tokens["access_token"])

    assert first_delegation["sub"] == str(test_user.id)
    assert first_delegation["board_ids"] == [str(test_board.id)]
    assert second_delegation["sub"] == str(second_user.id)
    assert second_delegation["board_ids"] == [str(other_board.id)]
    assert first_delegation["grant_id"] != second_delegation["grant_id"]


async def test_authorize_board_outside_own_reach_is_refused(
    oauth_http, test_user, test_workspace, test_board, second_user, other_workspace, other_board
):
    started = await start_authorization(oauth_http)

    foreign_workspace = await approve(
        oauth_http,
        started,
        test_user,
        workspace=other_workspace,
        boards=[other_board],
        scopes=["boards:read"],
    )
    foreign_board_in_own_workspace = await approve(
        oauth_http,
        started,
        test_user,
        workspace=test_workspace,
        boards=[test_board, other_board],
        scopes=["boards:read"],
    )

    assert foreign_workspace.status_code == 403
    assert foreign_board_in_own_workspace.status_code == 403
    # The refusal names nothing about the board the person cannot see.
    assert str(other_board.id) not in foreign_board_in_own_workspace.text
    assert other_board.name not in foreign_board_in_own_workspace.text


async def test_authorize_person_grants_several_workspaces_one_with_every_board(
    oauth_http,
    test_user,
    test_workspace,
    test_board,
    unchosen_board,
    beta_workspace,
    beta_board,
):
    from tests.mcp_oauth.workspace_choices import (
        EVERY_SCOPE_REQUEST,
        approve_choices,
        choice,
        every_board_of,
    )

    started = await start_authorization(oauth_http, scope=EVERY_SCOPE_REQUEST)
    screen = (
        await oauth_http.get(
            "/api/mcp/oauth/consent",
            params={"request": started.consent_request},
            headers=signed_in(test_user),
        )
    ).json()
    assert screen["requested_scopes"] == [
        "boards:read",
        "notes:write",
        "cards:write",
        "offline_access",
    ]
    assert [
        (workspace["slug"], workspace["can_write"])
        for workspace in screen["workspaces"]
    ] == [("beta", True), ("default", True)]

    consent = await approve_choices(
        oauth_http,
        started,
        test_user,
        workspaces=[every_board_of(test_workspace), choice(beta_workspace, beta_board)],
        scopes=["boards:read", "cards:write", "offline_access"],
    )
    assert consent.status_code == 200, consent.text
    callback = query_of(consent.json()["redirect_to"])
    assert callback["state"] == started.state
    tokens = (await exchange_code(oauth_http, started, callback["code"])).json()

    delegation = await introspect(oauth_http, tokens["access_token"])

    assert tokens["scope"] == "boards:read cards:write offline_access"
    assert delegation["workspace"] == {"id": str(test_workspace.id), "slug": "default"}
    assert [
        (workspace["slug"], workspace["all_boards"])
        for workspace in delegation["workspaces"]
    ] == [("beta", False), ("default", True)]
    assert set(delegation["board_ids"]) == {
        str(test_board.id),
        str(unchosen_board.id),
        str(beta_board.id),
    }
