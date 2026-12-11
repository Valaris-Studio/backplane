# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Codes are used once, tokens are bound to their grant and audience, a
refresh rotates without widening anything, and every use re-reads the grant."""

from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import delete, select, update

from app.config import settings
from app.models.kanban.board import Board
from app.models.mcp_oauth import McpGrant, McpOAuthToken
from app.models.workspace import WorkspaceMember, WorkspaceRole
from app.services.mcp_oauth import clock
from app.services.mcp_oauth.authorization import AUTHORIZATION_CODE_TTL
from app.services.mcp_oauth.tokens import REFRESH_REUSE_LEEWAY
from tests.mcp_oauth.conftest import (
    CLI_CLIENT_ID,
    HOSTED_CLIENT_ID,
    HOSTED_REDIRECT_URI,
    MCP_RESOURCE,
    approve,
    connect,
    every_board,
    exchange_code,
    explicit,
    grant_id_of,
    introspect,
    query_of,
    reshape_grant,
    service_channel,
    signed_in,
    start_authorization,
)


def move_clock(monkeypatch, by: timedelta) -> None:
    moved = datetime.now(timezone.utc) + by
    monkeypatch.setattr(clock, "now", lambda: moved)


async def approved_code(oauth_http, user, workspace, boards, scopes=None, **start):
    started = await start_authorization(oauth_http, **start)
    consent = await approve(
        oauth_http,
        started,
        user,
        workspace=workspace,
        boards=boards,
        scopes=scopes or ["boards:read", "offline_access"],
    )
    assert consent.status_code == 200, consent.text
    return started, query_of(consent.json()["redirect_to"])["code"]


async def refresh(oauth_http, refresh_token: str, **overrides):
    form = {
        "grant_type": "refresh_token",
        "refresh_token": refresh_token,
        "client_id": CLI_CLIENT_ID,
        "resource": MCP_RESOURCE,
    }
    form.update(overrides)
    return await oauth_http.post("/api/mcp/oauth/token", data=form)


async def is_active(oauth_http, access_token: str) -> bool:
    return (await introspect(oauth_http, access_token))["active"]


async def grant_revocation(db_session) -> tuple[bool, str | None]:
    grant = (
        await db_session.execute(
            select(McpGrant).execution_options(populate_existing=True)
        )
    ).scalar_one()
    return grant.revoked_at is not None, grant.revoked_reason


async def test_code_second_use_is_refused_and_withdraws_the_first_tokens(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    started, code = await approved_code(oauth_http, test_user, test_workspace, [test_board])
    first = await exchange_code(oauth_http, started, code)
    assert first.status_code == 200

    replay = await exchange_code(oauth_http, started, code)

    assert replay.status_code == 400
    assert replay.json()["error"] == "invalid_grant"
    assert not await is_active(oauth_http, first.json()["access_token"])
    assert await grant_revocation(db_session) == (True, "authorization_code_replayed")
    assert (await refresh(oauth_http, first.json()["refresh_token"])).status_code == 400


@pytest.mark.parametrize(
    ("overrides", "error"),
    [
        ({"code_verifier": "v" * 64}, "invalid_grant"),
        ({"code_verifier": ""}, "invalid_request"),
        ({"redirect_uri": "http://127.0.0.1:1/callback"}, "invalid_grant"),
        ({"client_id": HOSTED_CLIENT_ID}, "invalid_client"),
        ({"resource": "https://other.example/mcp"}, "invalid_target"),
        ({"code": "not-a-code-this-server-issued"}, "invalid_grant"),
    ],
)
async def test_code_exchange_with_a_wrong_proof_issues_nothing(
    oauth_http, db_session, test_user, test_workspace, test_board, overrides, error
):
    started, code = await approved_code(oauth_http, test_user, test_workspace, [test_board])
    form_overrides = dict(overrides)
    presented_code = form_overrides.pop("code", code)

    response = await exchange_code(oauth_http, started, presented_code, **form_overrides)

    assert response.status_code == 400
    assert response.json()["error"] == error
    assert "access_token" not in response.json()
    issued = (await db_session.execute(select(McpOAuthToken))).scalars().all()
    assert issued == []


async def test_code_wrong_proof_does_not_burn_the_code_for_its_owner(
    oauth_http, test_user, test_workspace, test_board
):
    """Someone who saw the code but not the verifier must not be able to
    spend it, nor to make the real client's exchange fail."""
    started, code = await approved_code(oauth_http, test_user, test_workspace, [test_board])
    assert (
        await exchange_code(oauth_http, started, code, code_verifier="v" * 64)
    ).status_code == 400

    real = await exchange_code(oauth_http, started, code)

    assert real.status_code == 200


async def test_code_issued_to_one_client_is_useless_to_another(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    # The hosted client is a stored, known client with its own grant.
    await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    started, code = await approved_code(oauth_http, test_user, test_workspace, [test_board])

    response = await exchange_code(
        oauth_http,
        started,
        code,
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=started.redirect_uri,
    )

    assert response.status_code == 400
    assert response.json()["error"] == "invalid_grant"


async def test_code_expired_is_refused(
    oauth_http, monkeypatch, test_user, test_workspace, test_board
):
    started, code = await approved_code(oauth_http, test_user, test_workspace, [test_board])
    move_clock(monkeypatch, AUTHORIZATION_CODE_TTL + timedelta(seconds=1))

    response = await exchange_code(oauth_http, started, code)

    assert response.status_code == 400
    assert response.json()["error"] == "invalid_grant"


async def test_token_request_must_be_a_form(oauth_http):
    as_json = await oauth_http.post(
        "/api/mcp/oauth/token", json={"grant_type": "authorization_code"}
    )
    oversized = await oauth_http.post(
        "/api/mcp/oauth/token", data={"grant_type": "refresh_token", "x": "y" * 20_000}
    )
    unknown_grant = await oauth_http.post(
        "/api/mcp/oauth/token",
        data={"grant_type": "client_credentials", "client_id": CLI_CLIENT_ID},
    )

    assert as_json.status_code == 400
    assert as_json.json()["error"] == "invalid_request"
    assert oversized.status_code == 400
    assert oversized.json()["error"] == "invalid_request"
    assert unknown_grant.status_code == 400
    assert unknown_grant.json()["error"] == "unsupported_grant_type"


async def test_token_without_offline_access_gets_no_refresh_token(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read"],
    )

    assert tokens["scope"] == "boards:read"
    assert "refresh_token" not in tokens


async def test_access_token_expired_is_inactive(
    oauth_http, monkeypatch, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    assert await is_active(oauth_http, tokens["access_token"])

    move_clock(
        monkeypatch,
        timedelta(seconds=settings.REMOTE_MCP_ACCESS_TOKEN_TTL_SECONDS + 1),
    )

    assert not await is_active(oauth_http, tokens["access_token"])


async def test_access_token_is_only_valid_for_the_mcp_resource(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    elsewhere = await introspect(
        oauth_http, tokens["access_token"], resource="https://other.example/mcp"
    )

    assert elsewhere == {"active": False}


async def test_refresh_token_is_not_an_access_token(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    assert await introspect(oauth_http, tokens["refresh_token"]) == {"active": False}
    as_refresh = await refresh(oauth_http, tokens["access_token"])
    assert as_refresh.status_code == 400
    assert as_refresh.json()["error"] == "invalid_grant"


async def test_rest_api_refuses_tokens_meant_for_the_mcp_resource(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    for credential in (tokens["access_token"], tokens["refresh_token"]):
        bearer = {"Authorization": f"Bearer {credential}"}
        assert (await oauth_http.get("/api/me", headers=bearer)).status_code == 403
        assert (
            await oauth_http.get(f"/api/workspaces/{test_workspace.slug}", headers=bearer)
        ).status_code == 403


async def test_refresh_rotates_and_keeps_scope_and_boards(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "notes:write", "offline_access"],
    )

    rotated = await refresh(oauth_http, tokens["refresh_token"])

    assert rotated.status_code == 200, rotated.text
    assert rotated.headers["cache-control"] == "no-store"
    renewed = rotated.json()
    assert renewed["refresh_token"] != tokens["refresh_token"]
    assert renewed["access_token"] != tokens["access_token"]
    assert renewed["scope"] == "boards:read notes:write offline_access"
    delegation = await introspect(oauth_http, renewed["access_token"])
    assert delegation["board_ids"] == [str(test_board.id)]
    assert delegation["sub"] == str(test_user.id)


async def test_refresh_never_widens_what_was_consented(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    wider = await refresh(
        oauth_http,
        tokens["refresh_token"],
        scope="boards:read notes:write offline_access",
    )

    assert wider.status_code == 400
    assert wider.json()["error"] == "invalid_scope"
    # The refusal did not spend the refresh token.
    assert (await refresh(oauth_http, tokens["refresh_token"])).status_code == 200


async def test_refresh_never_yields_card_writing_the_person_did_not_consent_to(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    asked_for_cards = await refresh(
        oauth_http, tokens["refresh_token"], scope="boards:read cards:write"
    )
    plain = await refresh(oauth_http, tokens["refresh_token"])

    assert asked_for_cards.status_code == 400
    assert asked_for_cards.json()["error"] == "invalid_scope"
    assert "access_token" not in asked_for_cards.json()
    assert plain.status_code == 200
    assert plain.json()["scope"] == "boards:read offline_access"
    described = await introspect(oauth_http, plain.json()["access_token"])
    assert "cards:write" not in described["scope"]


async def test_refresh_holds_while_any_granted_workspace_keeps_the_person(
    oauth_http, db_session, test_user, test_workspace, test_board, beta_workspace
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    await reshape_grant(
        db_session,
        await grant_id_of(oauth_http, tokens["access_token"]),
        explicit(test_workspace, test_board),
        every_board(beta_workspace),
        scopes=["boards:read", "offline_access"],
    )
    # Memberships gone without the removal hook: the live check alone decides.
    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
    )

    still_in_beta = await refresh(oauth_http, tokens["refresh_token"])

    assert still_in_beta.status_code == 200, still_in_beta.text
    described = await introspect(oauth_http, still_in_beta.json()["access_token"])
    assert [workspace["slug"] for workspace in described["workspaces"]] == ["beta"]

    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == beta_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
    )
    in_neither = await refresh(oauth_http, still_in_beta.json()["refresh_token"])

    assert in_neither.status_code == 400
    assert in_neither.json()["error"] == "invalid_grant"


async def test_refresh_retry_inside_the_leeway_is_answered(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    """The response to a refresh was lost, or two processes of one client
    refreshed at once: the just-rotated token is answered again."""
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    first = await refresh(oauth_http, tokens["refresh_token"])
    retry = await refresh(oauth_http, tokens["refresh_token"])

    assert first.status_code == 200
    assert retry.status_code == 200
    assert await is_active(oauth_http, first.json()["access_token"])
    assert await is_active(oauth_http, retry.json()["access_token"])
    assert await grant_revocation(db_session) == (False, None)


async def test_refresh_second_replay_inside_the_leeway_ends_the_connection(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    """One lost response is not theft; a rotated token answered again and
    again would let each presentation start a chain of its own."""
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    first = (await refresh(oauth_http, tokens["refresh_token"])).json()
    replay = (await refresh(oauth_http, tokens["refresh_token"])).json()

    second_replay = await refresh(oauth_http, tokens["refresh_token"])

    assert second_replay.status_code == 400
    assert second_replay.json()["error"] == "invalid_grant"
    assert "access_token" not in second_replay.json()
    assert await grant_revocation(db_session) == (True, "refresh_token_reused")
    for issued in (first, replay):
        assert not await is_active(oauth_http, issued["access_token"])
        assert (await refresh(oauth_http, issued["refresh_token"])).status_code == 400


async def test_refresh_reuse_after_the_leeway_ends_the_connection(
    oauth_http, db_session, monkeypatch, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    rotated = (await refresh(oauth_http, tokens["refresh_token"])).json()
    move_clock(monkeypatch, REFRESH_REUSE_LEEWAY + timedelta(seconds=1))

    reuse = await refresh(oauth_http, tokens["refresh_token"])

    assert reuse.status_code == 400
    assert reuse.json()["error"] == "invalid_grant"
    assert await grant_revocation(db_session) == (True, "refresh_token_reused")
    # The whole family is gone, including what the legitimate rotation issued.
    assert not await is_active(oauth_http, rotated["access_token"])
    assert (await refresh(oauth_http, rotated["refresh_token"])).status_code == 400


async def test_refresh_token_unused_past_its_lifetime_is_refused(
    oauth_http, db_session, monkeypatch, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    move_clock(
        monkeypatch,
        timedelta(seconds=settings.REMOTE_MCP_REFRESH_TOKEN_TTL_SECONDS + 1),
    )

    response = await refresh(oauth_http, tokens["refresh_token"])

    assert response.status_code == 400
    assert response.json()["error"] == "invalid_grant"
    # Lapsing is not theft: the grant is not marked revoked.
    assert await grant_revocation(db_session) == (False, None)


async def test_refresh_by_another_client_is_refused(
    oauth_http, test_user, test_workspace, test_board
):
    await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    response = await refresh(
        oauth_http, tokens["refresh_token"], client_id=HOSTED_CLIENT_ID
    )

    assert response.status_code == 400
    assert response.json()["error"] == "invalid_grant"


async def test_revocation_by_the_client_ends_the_connection(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    response = await oauth_http.post(
        "/api/mcp/oauth/revoke",
        data={"token": tokens["refresh_token"], "client_id": CLI_CLIENT_ID},
    )
    again = await oauth_http.post(
        "/api/mcp/oauth/revoke",
        data={"token": tokens["refresh_token"], "client_id": CLI_CLIENT_ID},
    )

    assert response.status_code == 200
    assert again.status_code == 200
    assert not await is_active(oauth_http, tokens["access_token"])
    assert (await refresh(oauth_http, tokens["refresh_token"])).status_code == 400
    assert await grant_revocation(db_session) == (True, "revoked_by_client")


async def test_revocation_of_an_unknown_token_says_nothing(oauth_http, test_user, test_workspace, test_board):
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])

    response = await oauth_http.post(
        "/api/mcp/oauth/revoke",
        data={"token": "bpm_rt_never-issued", "client_id": CLI_CLIENT_ID},
    )

    assert response.status_code == 200
    assert response.json() == {}


async def test_revocation_by_another_client_is_refused(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    response = await oauth_http.post(
        "/api/mcp/oauth/revoke",
        data={"token": tokens["refresh_token"], "client_id": HOSTED_CLIENT_ID},
    )

    assert response.status_code == 400
    assert await is_active(oauth_http, tokens["access_token"])


async def test_introspection_member_removed_from_workspace_loses_access_at_once(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
    )

    assert not await is_active(oauth_http, tokens["access_token"])
    refused = await refresh(oauth_http, tokens["refresh_token"])
    assert refused.status_code == 400
    assert refused.json()["error"] == "invalid_grant"


async def test_member_removed_and_added_back_does_not_revive_the_connection(
    oauth_http,
    db_session,
    test_user,
    second_user,
    test_workspace,
    test_board,
    other_workspace,
    other_board,
):
    """Being let back in is not consenting again: the connection made before
    the removal stays ended, and only connections in that workspace end."""
    db_session.add(
        WorkspaceMember(
            workspace_id=test_workspace.id,
            user_id=second_user.id,
            role=WorkspaceRole.member,
        )
    )
    await db_session.flush()
    here = await connect(
        oauth_http, second_user, workspace=test_workspace, boards=[test_board]
    )
    elsewhere = await connect(
        oauth_http, second_user, workspace=other_workspace, boards=[other_board]
    )
    members = f"/api/workspaces/{test_workspace.slug}/members"

    removed = await oauth_http.delete(
        f"{members}/{second_user.id}", headers=signed_in(test_user)
    )
    added_back = await oauth_http.post(
        members,
        headers=signed_in(test_user),
        json={"email": second_user.email, "role": "member"},
    )

    assert removed.status_code == 204
    assert added_back.status_code == 201
    assert not await is_active(oauth_http, here["access_token"])
    refused = await refresh(oauth_http, here["refresh_token"])
    assert refused.status_code == 400
    assert refused.json()["error"] == "invalid_grant"
    revoked = (
        await db_session.execute(
            select(McpGrant)
            .where(McpGrant.workspace_id == test_workspace.id)
            .execution_options(populate_existing=True)
        )
    ).scalar_one()
    assert revoked.revoked_reason == "membership_ended"
    assert await is_active(oauth_http, elsewhere["access_token"])
    assert (await refresh(oauth_http, elsewhere["refresh_token"])).status_code == 200


async def test_introspection_demotion_to_viewer_withdraws_note_writing(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "notes:write", "offline_access"],
    )
    await db_session.execute(
        update(WorkspaceMember)
        .where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
        .values(role=WorkspaceRole.viewer)
    )

    delegation = await introspect(oauth_http, tokens["access_token"])

    assert delegation["active"] is True
    assert delegation["role"] == "viewer"
    assert delegation["scope"] == "boards:read offline_access"


async def test_introspection_owner_is_still_held_to_the_granted_boards(
    oauth_http, test_user, test_workspace, test_board, unchosen_board
):
    """The person owns the workspace; their delegated connection does not."""
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    delegation = await introspect(oauth_http, tokens["access_token"])

    assert delegation["role"] == "owner"
    assert delegation["board_ids"] == [str(test_board.id)]
    assert delegation["scope"] == "boards:read offline_access"


async def test_introspection_deleted_board_drops_out_of_the_grant(
    oauth_http, db_session, test_user, test_workspace, test_board, unchosen_board
):
    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board, unchosen_board],
    )
    await db_session.execute(delete(Board).where(Board.id == unchosen_board.id))

    delegation = await introspect(oauth_http, tokens["access_token"])

    assert delegation["board_ids"] == [str(test_board.id)]


async def test_introspection_requires_the_service_channel(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    body = {"token": tokens["access_token"], "resource": MCP_RESOURCE}

    anonymous = await oauth_http.post("/api/internal/mcp/introspect", json=body)
    wrong_secret = await oauth_http.post(
        "/api/internal/mcp/introspect",
        json=body,
        headers={"Authorization": "Bearer not-the-service-secret"},
    )
    token_as_secret = await oauth_http.post(
        "/api/internal/mcp/introspect",
        json=body,
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )

    assert anonymous.status_code == 401
    assert wrong_secret.status_code == 401
    assert token_as_secret.status_code == 401


async def test_introspection_service_channel_alone_has_no_user_authority(
    oauth_http, monkeypatch, test_user, test_workspace
):
    """The service secret proves the MCP service, not a person: presented to
    the REST API it authenticates nobody, and without a valid access token the
    introspection answers nothing."""
    without_token = await oauth_http.post(
        "/api/internal/mcp/introspect",
        headers=service_channel(),
        json={"token": "", "resource": MCP_RESOURCE},
    )
    # Outside the development tier, where an unrecognized caller is nobody.
    monkeypatch.setattr(settings, "ENV", "production")
    as_api_credential = await oauth_http.get(
        f"/api/workspaces/{test_workspace.slug}/boards", headers=service_channel()
    )

    assert without_token.json() == {"active": False}
    assert as_api_credential.status_code == 403
