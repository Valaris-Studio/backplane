# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""A person sees and ends their own connections, one client at a time."""

import uuid
from datetime import datetime, timedelta, timezone

import pytest

from app.config import settings
from app.services.mcp_oauth import clock
from app.services.mcp_oauth.authorization import AUTHORIZATION_CODE_TTL
from tests.mcp_oauth.conftest import (
    CLI_CLIENT_ID,
    HOSTED_CLIENT_ID,
    HOSTED_REDIRECT_URI,
    approve,
    connect,
    introspect,
    signed_in,
    start_authorization,
)


async def connections_of(oauth_http, user) -> list[dict]:
    response = await oauth_http.get("/api/me/mcp-connections", headers=signed_in(user))
    assert response.status_code == 200, response.text
    return response.json()


async def end_connection(oauth_http, user, connection_id):
    return await oauth_http.delete(
        f"/api/me/mcp-connections/{connection_id}", headers=signed_in(user)
    )


async def test_connections_show_client_boards_and_scope(
    oauth_http, test_user, test_workspace, test_board, unchosen_board
):
    await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "notes:write", "offline_access"],
    )

    [connection] = await connections_of(oauth_http, test_user)

    assert connection["client"] == {
        "client_id": CLI_CLIENT_ID,
        "name": "Example CLI Agent",
        "uri": "https://agent.example",
    }
    assert connection["workspace"] == {
        "id": str(test_workspace.id),
        "slug": "default",
        "name": "Default",
    }
    assert connection["boards"] == [{"id": str(test_board.id), "name": "Test Board"}]
    assert connection["scopes"] == ["boards:read", "notes:write", "offline_access"]
    assert connection["status"] == "connected"
    assert connection["revoked_at"] is None


async def test_connections_are_only_the_callers_own(
    oauth_http,
    test_user,
    test_workspace,
    test_board,
    second_user,
    other_workspace,
    other_board,
):
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    await connect(
        oauth_http, second_user, workspace=other_workspace, boards=[other_board]
    )

    [mine] = await connections_of(oauth_http, test_user)
    [theirs] = await connections_of(oauth_http, second_user)

    assert mine["workspace"]["slug"] == "default"
    assert theirs["workspace"]["slug"] == "other"
    assert (await end_connection(oauth_http, test_user, theirs["id"])).status_code == 404
    [still_theirs] = await connections_of(oauth_http, second_user)
    assert still_theirs["status"] == "connected"


async def test_connection_revoked_stops_the_next_call_and_the_next_refresh(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    [connection] = await connections_of(oauth_http, test_user)
    assert (await introspect(oauth_http, tokens["access_token"]))["active"] is True

    ended = await end_connection(oauth_http, test_user, connection["id"])

    assert ended.status_code == 204
    assert await introspect(oauth_http, tokens["access_token"]) == {"active": False}
    refreshed = await oauth_http.post(
        "/api/mcp/oauth/token",
        data={
            "grant_type": "refresh_token",
            "refresh_token": tokens["refresh_token"],
            "client_id": CLI_CLIENT_ID,
        },
    )
    assert refreshed.status_code == 400
    assert refreshed.json()["error"] == "invalid_grant"
    [after] = await connections_of(oauth_http, test_user)
    assert after["status"] == "revoked"
    assert after["revoked_at"] is not None


async def test_connection_revoked_twice_succeeds_and_keeps_the_first_time(
    oauth_http, test_user, test_workspace, test_board
):
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)

    first = await end_connection(oauth_http, test_user, connection["id"])
    [after_first] = await connections_of(oauth_http, test_user)
    second = await end_connection(oauth_http, test_user, connection["id"])
    [after_second] = await connections_of(oauth_http, test_user)

    assert first.status_code == 204
    assert second.status_code == 204
    assert after_second["revoked_at"] == after_first["revoked_at"]


async def test_connection_unknown_id_is_not_found(oauth_http, test_user):
    response = await end_connection(oauth_http, test_user, uuid.uuid4())

    assert response.status_code == 404


async def test_connections_of_two_clients_are_ended_independently(
    oauth_http, test_user, test_workspace, test_board
):
    cli_tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    hosted_tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    connections = await connections_of(oauth_http, test_user)
    hosted = next(c for c in connections if c["client"]["client_id"] == HOSTED_CLIENT_ID)

    await end_connection(oauth_http, test_user, hosted["id"])

    assert await introspect(oauth_http, hosted_tokens["access_token"]) == {"active": False}
    cli_delegation = await introspect(oauth_http, cli_tokens["access_token"])
    assert cli_delegation["active"] is True
    assert cli_delegation["client_id"] == CLI_CLIENT_ID
    statuses = {
        c["client"]["client_id"]: c["status"]
        for c in await connections_of(oauth_http, test_user)
    }
    assert statuses == {CLI_CLIENT_ID: "connected", HOSTED_CLIENT_ID: "revoked"}


async def test_connections_same_client_on_two_devices_are_separate(
    oauth_http, test_user, test_workspace, test_board
):
    """Two installs of one agent share a client_id; each consent is its own
    connection and ending one leaves the other working."""
    laptop = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    desktop = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    connections = await connections_of(oauth_http, test_user)
    assert len(connections) == 2
    laptop_grant = (await introspect(oauth_http, laptop["access_token"]))["grant_id"]

    await end_connection(oauth_http, test_user, laptop_grant)

    assert await introspect(oauth_http, laptop["access_token"]) == {"active": False}
    assert (await introspect(oauth_http, desktop["access_token"]))["active"] is True


async def test_connection_status_tells_consented_from_connected_from_lapsed(
    oauth_http, monkeypatch, test_user, test_workspace, test_board
):
    started = await start_authorization(oauth_http)
    await approve(
        oauth_http,
        started,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "offline_access"],
    )
    [consented] = await connections_of(oauth_http, test_user)
    assert consented["status"] == "authorized"
    assert consented["last_used_at"] is None

    # The client never came back for its tokens: nothing left to manage.
    later = datetime.now(timezone.utc) + AUTHORIZATION_CODE_TTL + timedelta(seconds=1)
    monkeypatch.setattr(clock, "now", lambda: later)
    assert await connections_of(oauth_http, test_user) == []
    monkeypatch.setattr(clock, "now", lambda: datetime.now(timezone.utc))

    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    await introspect(oauth_http, tokens["access_token"])
    connected = next(
        c for c in await connections_of(oauth_http, test_user) if c["status"] == "connected"
    )
    assert connected["last_used_at"] is not None

    lapsed_at = datetime.now(timezone.utc) + timedelta(
        seconds=settings.REMOTE_MCP_REFRESH_TOKEN_TTL_SECONDS + 1
    )
    monkeypatch.setattr(clock, "now", lambda: lapsed_at)
    statuses = [c["status"] for c in await connections_of(oauth_http, test_user)]
    assert statuses == ["expired"]


async def test_connections_cannot_be_managed_through_a_delegated_token(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    delegated = {"Authorization": f"Bearer {tokens['access_token']}"}
    [connection] = await connections_of(oauth_http, test_user)

    listed = await oauth_http.get("/api/me/mcp-connections", headers=delegated)
    ended = await oauth_http.delete(
        f"/api/me/mcp-connections/{connection['id']}", headers=delegated
    )

    assert listed.status_code == 403
    assert ended.status_code == 403
    assert (await introspect(oauth_http, tokens["access_token"]))["active"] is True


async def change_connection(oauth_http, user, connection_id, **body):
    return await oauth_http.patch(
        f"/api/me/mcp-connections/{connection_id}", headers=signed_in(user), json=body
    )


async def test_connection_can_be_widened_to_notes_and_more_boards_by_its_person(
    oauth_http, test_user, test_workspace, test_board, unchosen_board
):
    tokens = await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)
    assert connection["can_write_notes"] is True

    response = await change_connection(
        oauth_http,
        test_user,
        connection["id"],
        board_ids=[str(test_board.id), str(unchosen_board.id)],
        scopes=["boards:read", "notes:write"],
    )

    assert response.status_code == 200, response.text
    changed = response.json()
    assert {board["id"] for board in changed["boards"]} == {
        str(test_board.id),
        str(unchosen_board.id),
    }
    # Staying connected is kept as it was; it is not part of the edit.
    assert changed["scopes"] == ["boards:read", "notes:write", "offline_access"]
    # The agent's very next request sees it, with the same token.
    delegation = await introspect(oauth_http, tokens["access_token"])
    assert set(delegation["board_ids"]) == {str(test_board.id), str(unchosen_board.id)}
    assert "create_note" in delegation["operations"]


async def test_connection_can_be_narrowed_and_the_agent_loses_access_at_once(
    oauth_http, test_user, test_workspace, test_board, unchosen_board
):
    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board, unchosen_board],
        scopes=["boards:read", "notes:write", "offline_access"],
    )
    [connection] = await connections_of(oauth_http, test_user)

    response = await change_connection(
        oauth_http,
        test_user,
        connection["id"],
        board_ids=[str(test_board.id)],
        scopes=["boards:read"],
    )

    assert response.status_code == 200
    delegation = await introspect(oauth_http, tokens["access_token"])
    assert delegation["board_ids"] == [str(test_board.id)]
    assert "create_note" not in delegation["operations"]
    assert delegation["scope"] == "boards:read offline_access"


async def test_connection_without_offline_access_does_not_gain_it(
    oauth_http, test_user, test_workspace, test_board
):
    await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board], scopes=["boards:read"]
    )
    [connection] = await connections_of(oauth_http, test_user)

    response = await change_connection(
        oauth_http,
        test_user,
        connection["id"],
        board_ids=[str(test_board.id)],
        scopes=["boards:read", "notes:write", "offline_access"],
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "mcp_scope_not_editable"


@pytest.mark.parametrize(
    ("scopes", "error_code"),
    [(["notes:write"], "mcp_scope_baseline_required"), (["boards:read", "admin"], "mcp_scope_not_editable")],
)
async def test_connection_change_with_scopes_it_cannot_hold_is_refused(
    oauth_http, test_user, test_workspace, test_board, scopes, error_code
):
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)

    response = await change_connection(
        oauth_http, test_user, connection["id"], board_ids=[str(test_board.id)], scopes=scopes
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == error_code


async def test_connection_change_needs_a_board_of_its_own_workspace(
    oauth_http, test_user, test_workspace, test_board, other_board
):
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)

    no_board = await change_connection(
        oauth_http, test_user, connection["id"], board_ids=[], scopes=["boards:read"]
    )
    foreign_board = await change_connection(
        oauth_http,
        test_user,
        connection["id"],
        board_ids=[str(test_board.id), str(other_board.id)],
        scopes=["boards:read"],
    )

    assert no_board.status_code == 422
    assert no_board.json()["error_code"] == "mcp_selection_required"
    assert foreign_board.status_code == 403
    assert foreign_board.json()["error_code"] == "mcp_selection_not_allowed"
    assert other_board.name not in foreign_board.text
    [unchanged] = await connections_of(oauth_http, test_user)
    assert [board["id"] for board in unchanged["boards"]] == [str(test_board.id)]


async def test_connection_change_follows_the_persons_current_role(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    from sqlalchemy import update

    from app.models.workspace import WorkspaceMember, WorkspaceRole

    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    await db_session.execute(
        update(WorkspaceMember)
        .where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
        .values(role=WorkspaceRole.viewer)
    )
    [connection] = await connections_of(oauth_http, test_user)

    response = await change_connection(
        oauth_http,
        test_user,
        connection["id"],
        board_ids=[str(test_board.id)],
        scopes=["boards:read", "notes:write"],
    )

    assert connection["can_write_notes"] is False
    assert response.status_code == 403
    assert response.json()["error_code"] == "mcp_scope_not_allowed_for_role"


async def test_connection_change_after_revocation_is_refused(
    oauth_http, test_user, test_workspace, test_board
):
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)
    await end_connection(oauth_http, test_user, connection["id"])

    response = await change_connection(
        oauth_http, test_user, connection["id"], board_ids=[str(test_board.id)], scopes=["boards:read"]
    )

    assert response.status_code == 409
    assert response.json()["error_code"] == "mcp_connection_revoked"


async def test_connection_change_of_someone_elses_connection_is_not_found(
    oauth_http, db_session, test_user, test_workspace, test_board, second_user
):
    from app.models.workspace import WorkspaceMember, WorkspaceRole

    db_session.add(
        WorkspaceMember(workspace_id=test_workspace.id, user_id=second_user.id, role=WorkspaceRole.owner)
    )
    await db_session.flush()
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)

    response = await change_connection(
        oauth_http, second_user, connection["id"], board_ids=[str(test_board.id)], scopes=["boards:read"]
    )

    assert response.status_code == 404


async def test_connection_change_needs_the_persons_own_sign_in(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "offline_access"],
    )
    [connection] = await connections_of(oauth_http, test_user)

    response = await oauth_http.patch(
        f"/api/me/mcp-connections/{connection['id']}",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
        json={"board_ids": [str(test_board.id)], "scopes": ["boards:read", "notes:write"]},
    )

    assert response.status_code == 403
    assert "create_note" not in (await introspect(oauth_http, tokens["access_token"]))["operations"]


# --- several workspaces (v2) ---------------------------------------------


async def _connected_to_default_and_beta(
    oauth_http, db_session, user, default, default_board, beta
) -> tuple[dict, str]:
    """A connection to one board of Default (its primary) and to every board
    of Beta, allowed to read and change cards, and to stay connected."""
    from tests.mcp_oauth.workspace_choices import (
        choice,
        connect_choices,
        every_board_of,
    )

    tokens = await connect_choices(
        oauth_http,
        user,
        workspaces=[choice(default, default_board), every_board_of(beta)],
        scopes=["boards:read", "cards:write", "offline_access"],
    )
    [connection] = await connections_of(oauth_http, user)
    return tokens, connection["id"]


async def test_connections_describe_every_workspace_and_keep_the_v1_fields(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
    second_user,
):
    from app.models.workspace import WorkspaceRole
    from tests.mcp_oauth.workspace_choices import (
        choice,
        connect_choices,
        every_board_of,
        workspace_where,
    )

    viewed, viewed_board = await workspace_where(
        db_session,
        test_user,
        WorkspaceRole.viewer,
        owner=second_user,
        name="Archive",
        board_name="Old Plans",
    )
    await connect_choices(
        oauth_http,
        test_user,
        workspaces=[
            choice(test_workspace, test_board),
            every_board_of(beta_workspace),
            choice(viewed, viewed_board),
        ],
        scopes=["boards:read", "cards:write", "offline_access"],
    )

    [connection] = await connections_of(oauth_http, test_user)

    assert connection["workspaces"] == [
        {
            "id": str(viewed.id),
            "slug": "archive",
            "name": "Archive",
            "all_boards": False,
            "boards": [{"id": str(viewed_board.id), "name": "Old Plans"}],
            "can_write": False,
        },
        {
            "id": str(beta_workspace.id),
            "slug": "beta",
            "name": "Beta",
            "all_boards": True,
            "boards": [],
            "can_write": True,
        },
        {
            "id": str(test_workspace.id),
            "slug": "default",
            "name": "Default",
            "all_boards": False,
            "boards": [{"id": str(test_board.id), "name": "Test Board"}],
            "can_write": True,
        },
    ]
    # The primary, for screens that predate several workspaces.
    assert connection["workspace"] == {
        "id": str(test_workspace.id),
        "slug": "default",
        "name": "Default",
    }
    assert connection["boards"] == [{"id": str(test_board.id), "name": "Test Board"}]
    assert connection["can_write_notes"] is True
    # As stored for the whole connection, not what each workspace makes of it.
    assert connection["scopes"] == ["boards:read", "cards:write", "offline_access"]


async def test_connections_of_a_v1_grant_describe_its_one_workspace(
    oauth_http, test_user, test_workspace, test_board
):
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])

    [connection] = await connections_of(oauth_http, test_user)

    assert connection["workspaces"] == [
        {
            "id": str(test_workspace.id),
            "slug": "default",
            "name": "Default",
            "all_boards": False,
            "boards": [{"id": str(test_board.id), "name": "Test Board"}],
            "can_write": True,
        }
    ]


async def test_connection_choices_list_every_workspace_the_person_may_grant(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    second_user,
    other_workspace,
    other_board,
):
    from app.models.workspace import WorkspaceRole
    from tests.mcp_oauth.workspace_choices import workspace_where

    viewed, viewed_board = await workspace_where(
        db_session,
        test_user,
        WorkspaceRole.viewer,
        owner=second_user,
        name="Archive",
        board_name="Old Plans",
    )

    response = await oauth_http.get(
        "/api/me/mcp-connections/choices", headers=signed_in(test_user)
    )

    assert response.status_code == 200, response.text
    assert response.json() == [
        {
            "id": str(viewed.id),
            "slug": "archive",
            "name": "Archive",
            "role": "viewer",
            "can_write": False,
            "can_write_notes": False,
            "boards": [
                {"id": str(viewed_board.id), "name": "Old Plans", "slug": "old-plans"}
            ],
        },
        {
            "id": str(test_workspace.id),
            "slug": "default",
            "name": "Default",
            "role": "owner",
            "can_write": True,
            "can_write_notes": True,
            "boards": [
                {"id": str(test_board.id), "name": "Test Board", "slug": "test-board"}
            ],
        },
    ]
    assert other_workspace.name not in response.text
    assert other_board.name not in response.text


async def test_connection_choices_need_the_persons_own_sign_in(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )

    response = await oauth_http.get(
        "/api/me/mcp-connections/choices",
        headers={"Authorization": f"Bearer {tokens['access_token']}"},
    )

    assert response.status_code == 403


async def test_connection_can_gain_a_workspace_with_every_board_and_card_changes(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    from tests.mcp_oauth.conftest import assert_grant_invariants, grant_shape
    from tests.mcp_oauth.workspace_choices import change_choices, choice, every_board_of

    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "offline_access"],
    )
    [connection] = await connections_of(oauth_http, test_user)

    response = await change_choices(
        oauth_http,
        test_user,
        connection["id"],
        workspaces=[choice(test_workspace, test_board), every_board_of(beta_workspace)],
        scopes=["boards:read", "cards:write"],
    )

    assert response.status_code == 200, response.text
    changed = response.json()
    assert [
        (workspace["slug"], workspace["all_boards"])
        for workspace in changed["workspaces"]
    ] == [("beta", True), ("default", False)]
    # Staying connected is kept as it was; the editor never sends it.
    assert changed["scopes"] == ["boards:read", "cards:write", "offline_access"]
    assert changed["workspace"]["slug"] == "default"
    shape = await grant_shape(db_session, uuid.UUID(connection["id"]))
    assert shape.primary == test_workspace.id
    await assert_grant_invariants(db_session, uuid.UUID(connection["id"]))
    described = await introspect(oauth_http, tokens["access_token"])
    assert str(beta_board.id) in described["board_ids"]
    assert described["scope"] == "boards:read cards:write offline_access"


async def test_connection_change_keeps_the_primary_while_it_stays_chosen(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    from tests.mcp_oauth.conftest import grant_shape
    from tests.mcp_oauth.workspace_choices import change_choices, choice

    _, connection_id = await _connected_to_default_and_beta(
        oauth_http, db_session, test_user, test_workspace, test_board, beta_workspace
    )

    response = await change_choices(
        oauth_http,
        test_user,
        connection_id,
        workspaces=[
            choice(beta_workspace, beta_board),
            choice(test_workspace, test_board),
        ],
        scopes=["boards:read"],
    )

    assert response.status_code == 200, response.text
    assert response.json()["workspace"]["slug"] == "default"
    assert (await grant_shape(db_session, uuid.UUID(connection_id))).primary == (
        test_workspace.id
    )


async def test_connection_change_dropping_the_primary_makes_the_first_choice_primary(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    from tests.mcp_oauth.conftest import assert_grant_invariants, grant_shape
    from tests.mcp_oauth.workspace_choices import change_choices, choice

    tokens, connection_id = await _connected_to_default_and_beta(
        oauth_http, db_session, test_user, test_workspace, test_board, beta_workspace
    )

    response = await change_choices(
        oauth_http,
        test_user,
        connection_id,
        workspaces=[choice(beta_workspace, beta_board)],
        scopes=["boards:read"],
    )

    assert response.status_code == 200, response.text
    changed = response.json()
    assert changed["workspace"]["slug"] == "beta"
    assert [workspace["slug"] for workspace in changed["workspaces"]] == ["beta"]
    shape = await grant_shape(db_session, uuid.UUID(connection_id))
    assert shape.primary == beta_workspace.id
    assert shape.workspaces == {beta_workspace.id: False}
    await assert_grant_invariants(db_session, uuid.UUID(connection_id))
    described = await introspect(oauth_http, tokens["access_token"])
    assert described["board_ids"] == [str(beta_board.id)]


async def test_connection_change_turning_all_boards_off_keeps_the_ticked_boards(
    oauth_http, db_session, test_user, test_workspace, test_board, unchosen_board
):
    from tests.mcp_oauth.conftest import assert_grant_invariants, grant_shape
    from tests.mcp_oauth.workspace_choices import (
        change_choices,
        choice,
        connect_choices,
        every_board_of,
    )

    tokens = await connect_choices(
        oauth_http,
        test_user,
        workspaces=[every_board_of(test_workspace)],
        scopes=["boards:read"],
    )
    [connection] = await connections_of(oauth_http, test_user)

    response = await change_choices(
        oauth_http,
        test_user,
        connection["id"],
        workspaces=[choice(test_workspace, test_board)],
        scopes=["boards:read"],
    )

    assert response.status_code == 200, response.text
    shape = await grant_shape(db_session, uuid.UUID(connection["id"]))
    assert shape.workspaces == {test_workspace.id: False}
    assert shape.board_ids == {test_board.id}
    await assert_grant_invariants(db_session, uuid.UUID(connection["id"]))
    described = await introspect(oauth_http, tokens["access_token"])
    assert described["board_ids"] == [str(test_board.id)]


@pytest.mark.parametrize("wider", ["several workspaces", "every board of one"])
async def test_connection_change_the_v1_way_on_a_wider_grant_is_outdated(
    oauth_http, db_session, test_user, test_workspace, test_board, beta_workspace, wider
):
    from tests.mcp_oauth.conftest import grant_shape
    from tests.mcp_oauth.workspace_choices import (
        choice,
        connect_choices,
        every_board_of,
    )

    workspaces = (
        [choice(test_workspace, test_board), every_board_of(beta_workspace)]
        if wider == "several workspaces"
        else [every_board_of(test_workspace)]
    )
    await connect_choices(
        oauth_http, test_user, workspaces=workspaces, scopes=["boards:read"]
    )
    [connection] = await connections_of(oauth_http, test_user)
    before = await grant_shape(db_session, uuid.UUID(connection["id"]))

    response = await change_connection(
        oauth_http,
        test_user,
        connection["id"],
        board_ids=[str(test_board.id)],
        scopes=["boards:read"],
    )

    assert response.status_code == 409
    assert response.json()["error_code"] == "mcp_connection_editor_outdated"
    assert await grant_shape(db_session, uuid.UUID(connection["id"])) == before


async def test_connection_change_with_both_shapes_at_once_is_ambiguous(
    oauth_http, test_user, test_workspace, test_board
):
    from tests.mcp_oauth.workspace_choices import choice

    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)

    response = await change_connection(
        oauth_http,
        test_user,
        connection["id"],
        workspaces=[choice(test_workspace, test_board)],
        board_ids=[str(test_board.id)],
        scopes=["boards:read"],
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "mcp_selection_ambiguous"


@pytest.mark.parametrize(
    "case",
    [
        "no workspace",
        "neither shape",
        "the same workspace twice",
        "all boards and named boards",
        "a workspace without boards",
    ],
)
async def test_connection_change_incomplete_selection_is_refused(
    oauth_http, db_session, test_user, test_workspace, test_board, case
):
    from tests.mcp_oauth.conftest import grant_shape
    from tests.mcp_oauth.workspace_choices import choice, every_board_of

    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)
    before = await grant_shape(db_session, uuid.UUID(connection["id"]))
    selection = {
        "no workspace": {"workspaces": []},
        "neither shape": {},
        "the same workspace twice": {
            "workspaces": [
                choice(test_workspace, test_board),
                every_board_of(test_workspace),
            ]
        },
        "all boards and named boards": {
            "workspaces": [
                {**every_board_of(test_workspace), "board_ids": [str(test_board.id)]}
            ]
        },
        "a workspace without boards": {"workspaces": [choice(test_workspace)]},
    }[case]

    response = await change_connection(
        oauth_http, test_user, connection["id"], scopes=["boards:read"], **selection
    )

    assert response.status_code == 422, response.text
    assert response.json()["error_code"] == "mcp_selection_required"
    assert await grant_shape(db_session, uuid.UUID(connection["id"])) == before


async def test_connection_change_out_of_reach_is_refused_alike(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
    other_workspace,
    other_board,
):
    from tests.mcp_oauth.conftest import grant_shape
    from tests.mcp_oauth.workspace_choices import change_choices, choice, every_board_of

    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)
    before = await grant_shape(db_session, uuid.UUID(connection["id"]))
    selections = [
        [choice(test_workspace, test_board), every_board_of(other_workspace)],
        [choice(test_workspace, test_board, other_board)],
        [
            choice(test_workspace, test_board, beta_board),
            every_board_of(beta_workspace),
        ],
    ]

    responses = [
        await change_choices(
            oauth_http,
            test_user,
            connection["id"],
            workspaces=workspaces,
            scopes=["boards:read"],
        )
        for workspaces in selections
    ]

    assert {response.status_code for response in responses} == {403}
    assert {response.text for response in responses} == {responses[0].text}
    assert responses[0].json()["error_code"] == "mcp_selection_not_allowed"
    assert other_workspace.name not in responses[0].text
    assert await grant_shape(db_session, uuid.UUID(connection["id"])) == before


async def test_connection_change_write_needs_a_chosen_workspace_that_allows_it(
    oauth_http, db_session, test_user, test_workspace, test_board, second_user
):
    from app.models.workspace import WorkspaceRole
    from tests.mcp_oauth.workspace_choices import (
        change_choices,
        choice,
        workspace_where,
    )

    viewed, viewed_board = await workspace_where(
        db_session,
        test_user,
        WorkspaceRole.viewer,
        owner=second_user,
        name="Archive",
        board_name="Old Plans",
    )
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)

    viewer_only = await change_choices(
        oauth_http,
        test_user,
        connection["id"],
        workspaces=[choice(viewed, viewed_board)],
        scopes=["boards:read", "cards:write"],
    )
    with_a_writable_one = await change_choices(
        oauth_http,
        test_user,
        connection["id"],
        workspaces=[choice(test_workspace, test_board), choice(viewed, viewed_board)],
        scopes=["boards:read", "cards:write"],
    )

    assert viewer_only.status_code == 403
    assert viewer_only.json()["error_code"] == "mcp_scope_not_allowed_for_role"
    assert viewer_only.json()["error_params"] == {"scope": "cards:write"}
    assert with_a_writable_one.status_code == 200, with_a_writable_one.text
    assert {
        workspace["slug"]: workspace["can_write"]
        for workspace in with_a_writable_one.json()["workspaces"]
    } == {"archive": False, "default": True}


async def test_connection_change_cannot_give_staying_connected(
    oauth_http, test_user, test_workspace, test_board
):
    from tests.mcp_oauth.workspace_choices import change_choices, choice

    await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read"],
    )
    [connection] = await connections_of(oauth_http, test_user)

    response = await change_choices(
        oauth_http,
        test_user,
        connection["id"],
        workspaces=[choice(test_workspace, test_board)],
        scopes=["boards:read", "offline_access"],
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "mcp_scope_not_editable"


async def test_connection_change_over_the_workspace_limit_is_refused(
    oauth_http, test_user, test_workspace, test_board
):
    from app.schemas.mcp_oauth import MAX_WORKSPACES_PER_GRANT
    from tests.mcp_oauth.workspace_choices import change_choices

    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)

    response = await change_choices(
        oauth_http,
        test_user,
        connection["id"],
        workspaces=[
            {"workspace_id": str(uuid.uuid4()), "all_boards": True, "board_ids": []}
            for _ in range(MAX_WORKSPACES_PER_GRANT + 1)
        ],
        scopes=["boards:read"],
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "request_validation_error"


async def test_connection_change_leaves_the_persons_other_connection_alone(
    oauth_http, test_user, test_workspace, test_board, beta_workspace, beta_board
):
    from tests.mcp_oauth.workspace_choices import change_choices, choice, every_board_of

    cli_tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    hosted_tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    hosted_before = await introspect(oauth_http, hosted_tokens["access_token"])
    cli_grant = (await introspect(oauth_http, cli_tokens["access_token"]))["grant_id"]

    response = await change_choices(
        oauth_http,
        test_user,
        cli_grant,
        workspaces=[choice(test_workspace, test_board), every_board_of(beta_workspace)],
        scopes=["boards:read", "cards:write"],
    )

    assert response.status_code == 200, response.text
    assert (
        str(beta_board.id)
        in (await introspect(oauth_http, cli_tokens["access_token"]))["board_ids"]
    )
    hosted_after = await introspect(oauth_http, hosted_tokens["access_token"])
    for claim in ("scope", "workspaces", "board_ids", "operations"):
        assert hosted_after[claim] == hosted_before[claim]


async def test_connection_change_log_counts_what_was_granted_and_names_nothing(
    oauth_http,
    caplog,
    test_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    import logging

    from tests.mcp_oauth.workspace_choices import change_choices, choice, every_board_of

    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    [connection] = await connections_of(oauth_http, test_user)

    with caplog.at_level(logging.INFO, logger="app.services.mcp_oauth.connections"):
        response = await change_choices(
            oauth_http,
            test_user,
            connection["id"],
            workspaces=[
                choice(test_workspace, test_board),
                every_board_of(beta_workspace),
            ],
            scopes=["boards:read"],
        )

    assert response.status_code == 200, response.text
    [changed] = [
        record.getMessage()
        for record in caplog.records
        if record.getMessage().startswith("mcp grant changed")
    ]
    assert " workspaces=2 " in changed
    assert " all_boards=1 " in changed
    assert " boards=1 " in changed
    for named in (
        test_workspace.name,
        test_workspace.slug,
        beta_workspace.name,
        beta_workspace.slug,
        test_board.name,
        beta_board.name,
    ):
        assert named not in changed
