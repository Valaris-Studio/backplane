# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The one step a person takes: who may decide, what they may approve, and
what happens when they say no or are no longer who the screen showed."""

import hashlib
import secrets

import pytest
from sqlalchemy import func, select

from app.models.api_key import ApiKey
from app.models.mcp_oauth import McpGrant, McpOAuthCode
from app.models.workspace import WorkspaceMember, WorkspaceRole
from tests.mcp_oauth.conftest import (
    PUBLIC_ORIGIN,
    approve,
    connect,
    query_of,
    signed_in,
    start_authorization,
)


async def grant_count(db_session) -> int:
    return await db_session.scalar(select(func.count(McpGrant.id)))


async def make_member(db_session, workspace, user, role: WorkspaceRole) -> None:
    db_session.add(
        WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=role)
    )
    await db_session.flush()


async def test_consent_cancelled_returns_access_denied_and_grants_nothing(
    oauth_http, db_session, test_user
):
    started = await start_authorization(oauth_http)

    response = await oauth_http.post(
        "/api/mcp/oauth/consent",
        headers=signed_in(test_user),
        json={
            "request": started.consent_request,
            "decision": "deny",
            "account_id": str(test_user.id),
        },
    )

    assert response.status_code == 200, response.text
    callback = query_of(response.json()["redirect_to"])
    assert callback["error"] == "access_denied"
    assert callback["state"] == started.state
    assert callback["iss"] == PUBLIC_ORIGIN
    assert "code" not in callback
    assert await grant_count(db_session) == 0


async def test_consent_wrong_session_grants_nothing(
    oauth_http, db_session, test_user, test_workspace, test_board, second_user
):
    """The screen showed one account; by the time Allow is pressed the browser
    is signed in as another, who can also see the board."""
    await make_member(db_session, test_workspace, second_user, WorkspaceRole.member)
    started = await start_authorization(oauth_http)

    response = await oauth_http.post(
        "/api/mcp/oauth/consent",
        headers=signed_in(second_user),
        json={
            "request": started.consent_request,
            "decision": "approve",
            "account_id": str(test_user.id),
            "workspace_id": str(test_workspace.id),
            "board_ids": [str(test_board.id)],
            "scopes": ["boards:read"],
        },
    )

    assert response.status_code == 409
    assert response.json()["error_code"] == "mcp_consent_account_changed"
    assert await grant_count(db_session) == 0


async def test_consent_wrong_session_cannot_even_deny_for_someone_else(
    oauth_http, test_user, second_user
):
    started = await start_authorization(oauth_http)

    response = await oauth_http.post(
        "/api/mcp/oauth/consent",
        headers=signed_in(second_user),
        json={
            "request": started.consent_request,
            "decision": "deny",
            "account_id": str(test_user.id),
        },
    )

    assert response.status_code == 409


async def test_consent_two_people_in_two_tabs_do_not_cross(
    oauth_http,
    test_user,
    test_workspace,
    test_board,
    second_user,
    other_workspace,
    other_board,
):
    first_tab = await start_authorization(oauth_http)
    second_tab = await start_authorization(oauth_http)

    second_decision = await approve(
        oauth_http,
        second_tab,
        second_user,
        workspace=other_workspace,
        boards=[other_board],
        scopes=["boards:read"],
    )
    first_decision = await approve(
        oauth_http,
        first_tab,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read"],
    )

    first_callback = query_of(first_decision.json()["redirect_to"])
    second_callback = query_of(second_decision.json()["redirect_to"])
    assert first_callback["state"] == first_tab.state
    assert second_callback["state"] == second_tab.state
    assert first_callback["code"] != second_callback["code"]


async def test_consent_screen_lists_only_the_persons_own_workspaces(
    oauth_http, test_user, test_workspace, test_board, other_workspace, other_board
):
    started = await start_authorization(oauth_http)

    screen = await oauth_http.get(
        "/api/mcp/oauth/consent",
        params={"request": started.consent_request},
        headers=signed_in(test_user),
    )

    assert str(other_workspace.id) not in screen.text
    assert str(other_board.id) not in screen.text
    assert other_board.name not in screen.text


async def test_consent_viewer_is_shown_and_held_to_read_only(
    oauth_http, db_session, test_workspace, test_board, second_user
):
    await make_member(db_session, test_workspace, second_user, WorkspaceRole.viewer)
    started = await start_authorization(oauth_http)

    screen = (
        await oauth_http.get(
            "/api/mcp/oauth/consent",
            params={"request": started.consent_request},
            headers=signed_in(second_user),
        )
    ).json()
    with_notes = await approve(
        oauth_http,
        started,
        second_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "notes:write"],
    )
    read_only = await approve(
        oauth_http,
        started,
        second_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read"],
    )

    assert screen["workspaces"][0]["role"] == "viewer"
    assert screen["workspaces"][0]["can_write_notes"] is False
    assert with_notes.status_code == 403
    assert with_notes.json()["error_code"] == "mcp_scope_not_allowed_for_role"
    assert read_only.status_code == 200


@pytest.mark.parametrize(
    ("scopes", "status_code", "error_code"),
    [
        (["notes:write"], 422, "mcp_scope_baseline_required"),
        ([], 422, "mcp_scope_baseline_required"),
        (["boards:read", "admin"], 422, "mcp_scope_not_requested"),
    ],
)
async def test_consent_scope_selection_outside_the_request_is_refused(
    oauth_http, db_session, test_user, test_workspace, test_board, scopes, status_code, error_code
):
    started = await start_authorization(oauth_http)

    response = await approve(
        oauth_http,
        started,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=scopes,
    )

    assert response.status_code == status_code
    assert response.json()["error_code"] == error_code
    assert await grant_count(db_session) == 0


async def test_consent_cannot_grant_a_scope_the_client_did_not_ask_for(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    started = await start_authorization(oauth_http, scope="boards:read")

    response = await approve(
        oauth_http,
        started,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "notes:write"],
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "mcp_scope_not_requested"


async def test_consent_without_a_board_is_refused(
    oauth_http, db_session, test_user, test_workspace
):
    started = await start_authorization(oauth_http)

    response = await approve(
        oauth_http,
        started,
        test_user,
        workspace=test_workspace,
        boards=[],
        scopes=["boards:read"],
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "mcp_selection_required"
    assert await grant_count(db_session) == 0


async def test_consent_board_created_later_is_not_part_of_the_grant(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    from app.models.kanban.board import Board
    from tests.mcp_oauth.conftest import introspect

    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    db_session.add(
        Board(
            workspace_id=test_workspace.id,
            name="Tomorrow",
            slug="tomorrow",
            created_by=test_user.id,
        )
    )
    await db_session.flush()

    delegation = await introspect(oauth_http, tokens["access_token"])

    assert delegation["board_ids"] == [str(test_board.id)]


async def test_consent_approval_stores_only_digests(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    started = await start_authorization(oauth_http)
    consent = await approve(
        oauth_http,
        started,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read"],
    )
    code = query_of(consent.json()["redirect_to"])["code"]

    stored = (await db_session.execute(select(McpOAuthCode))).scalar_one()

    assert stored.code_hash == hashlib.sha256(code.encode()).hexdigest()
    assert code not in str(stored.__dict__)


async def test_consent_requires_a_persons_own_sign_in(
    oauth_http, db_session, test_user, test_workspace, test_board, test_agent
):
    """An agent key resolves to the person who created the agent. It must not
    be able to approve a connection in that person's name."""
    raw_key = "vlr_" + secrets.token_urlsafe(32)
    key = ApiKey(
        user_id=test_user.id,
        name="runner",
        key_hash=hashlib.sha256(raw_key.encode()).hexdigest(),
        key_prefix=raw_key[:8],
    )
    db_session.add(key)
    await db_session.flush()
    test_agent.api_key_id = key.id
    await db_session.flush()
    started = await start_authorization(oauth_http)
    agent_key = {"Authorization": f"Bearer {raw_key}"}

    screen = await oauth_http.get(
        "/api/mcp/oauth/consent",
        params={"request": started.consent_request},
        headers=agent_key,
    )
    decision = await oauth_http.post(
        "/api/mcp/oauth/consent",
        headers=agent_key,
        json={
            "request": started.consent_request,
            "decision": "approve",
            "account_id": str(test_user.id),
            "workspace_id": str(test_workspace.id),
            "board_ids": [str(test_board.id)],
            "scopes": ["boards:read"],
        },
    )

    assert screen.status_code == 403
    assert decision.status_code == 403
    assert await grant_count(db_session) == 0


async def test_consent_delegated_token_cannot_approve_another_connection(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    started = await start_authorization(oauth_http)
    delegated = {"Authorization": f"Bearer {tokens['access_token']}"}

    decision = await oauth_http.post(
        "/api/mcp/oauth/consent",
        headers=delegated,
        json={
            "request": started.consent_request,
            "decision": "approve",
            "account_id": str(test_user.id),
            "workspace_id": str(test_workspace.id),
            "board_ids": [str(test_board.id)],
            "scopes": ["boards:read"],
        },
    )

    assert decision.status_code == 403
    assert await grant_count(db_session) == 1


async def test_consent_form_post_is_not_accepted(oauth_http, test_user):
    """A cross-site HTML form cannot send JSON; the decision endpoint takes
    nothing else."""
    started = await start_authorization(oauth_http)

    response = await oauth_http.post(
        "/api/mcp/oauth/consent",
        headers=signed_in(test_user),
        data={
            "request": started.consent_request,
            "decision": "approve",
            "account_id": str(test_user.id),
        },
    )

    assert response.status_code == 422


# --- several workspaces (v2) ---------------------------------------------


async def test_consent_screen_says_where_the_person_can_write(
    oauth_http, db_session, test_user, test_workspace, test_board, second_user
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
    started = await start_authorization(oauth_http)

    screen = await oauth_http.get(
        "/api/mcp/oauth/consent",
        params={"request": started.consent_request},
        headers=signed_in(test_user),
    )

    assert screen.status_code == 200, screen.text
    assert screen.json()["workspaces"] == [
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


async def test_consent_grants_several_workspaces_with_the_first_as_primary(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    unchosen_board,
    beta_workspace,
    beta_board,
):
    from tests.mcp_oauth.conftest import (
        assert_grant_invariants,
        grant_id_of,
        grant_shape,
        introspect,
    )
    from tests.mcp_oauth.workspace_choices import (
        choice,
        connect_choices,
        every_board_of,
    )

    tokens = await connect_choices(
        oauth_http,
        test_user,
        workspaces=[choice(beta_workspace, beta_board), every_board_of(test_workspace)],
        scopes=["boards:read", "cards:write", "offline_access"],
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])

    shape = await grant_shape(db_session, grant_id)
    assert shape.primary == beta_workspace.id
    assert shape.workspaces == {beta_workspace.id: False, test_workspace.id: True}
    assert shape.board_ids == {beta_board.id}
    await assert_grant_invariants(db_session, grant_id)
    assert tokens["scope"] == "boards:read cards:write offline_access"
    described = await introspect(oauth_http, tokens["access_token"])
    assert [
        (workspace["slug"], workspace["all_boards"])
        for workspace in described["workspaces"]
    ] == [("beta", False), ("default", True)]
    assert set(described["board_ids"]) == {
        str(beta_board.id),
        str(test_board.id),
        str(unchosen_board.id),
    }


async def test_consent_all_boards_reaches_a_board_created_later(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    from app.models.kanban.board import Board
    from tests.mcp_oauth.conftest import introspect
    from tests.mcp_oauth.workspace_choices import connect_choices, every_board_of

    tokens = await connect_choices(
        oauth_http,
        test_user,
        workspaces=[every_board_of(test_workspace)],
        scopes=["boards:read"],
    )
    tomorrow = Board(
        workspace_id=test_workspace.id,
        name="Tomorrow",
        slug="tomorrow",
        created_by=test_user.id,
    )
    db_session.add(tomorrow)
    await db_session.flush()

    described = await introspect(oauth_http, tokens["access_token"])

    assert set(described["board_ids"]) == {str(test_board.id), str(tomorrow.id)}


async def test_consent_with_both_shapes_at_once_is_ambiguous(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    from tests.mcp_oauth.workspace_choices import choice

    started = await start_authorization(oauth_http)

    response = await oauth_http.post(
        "/api/mcp/oauth/consent",
        headers=signed_in(test_user),
        json={
            "request": started.consent_request,
            "decision": "approve",
            "account_id": str(test_user.id),
            "workspaces": [choice(test_workspace, test_board)],
            "workspace_id": str(test_workspace.id),
            "board_ids": [str(test_board.id)],
            "scopes": ["boards:read"],
        },
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "mcp_selection_ambiguous"
    assert await grant_count(db_session) == 0


def _incomplete_selections(workspace, board):
    from tests.mcp_oauth.workspace_choices import choice, every_board_of

    every_board_and_one = {**every_board_of(workspace), "board_ids": [str(board.id)]}
    return {
        "no workspace": {"workspaces": []},
        "neither shape": {},
        "the same workspace twice": {
            "workspaces": [choice(workspace, board), every_board_of(workspace)]
        },
        "all boards and named boards": {"workspaces": [every_board_and_one]},
        "a workspace without boards": {"workspaces": [choice(workspace)]},
    }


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
async def test_consent_incomplete_selection_is_refused(
    oauth_http, db_session, test_user, test_workspace, test_board, case
):
    started = await start_authorization(oauth_http)
    selection = _incomplete_selections(test_workspace, test_board)[case]

    response = await oauth_http.post(
        "/api/mcp/oauth/consent",
        headers=signed_in(test_user),
        json={
            "request": started.consent_request,
            "decision": "approve",
            "account_id": str(test_user.id),
            "scopes": ["boards:read"],
            **selection,
        },
    )

    assert response.status_code == 422, response.text
    assert response.json()["error_code"] == "mcp_selection_required"
    assert await grant_count(db_session) == 0


async def test_consent_selection_out_of_reach_is_refused_alike(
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
    """Not a member, a board of another tenant, a board of one chosen
    workspace placed under another, and ids that do not exist: one answer."""
    import uuid

    from tests.mcp_oauth.workspace_choices import (
        approve_choices,
        choice,
        every_board_of,
    )

    started = await start_authorization(oauth_http)
    missing = uuid.uuid4()
    selections = [
        [choice(test_workspace, test_board), every_board_of(other_workspace)],
        [choice(test_workspace, test_board, other_board)],
        [
            choice(test_workspace, test_board, beta_board),
            every_board_of(beta_workspace),
        ],
        [{"workspace_id": str(missing), "all_boards": True, "board_ids": []}],
        [{**choice(test_workspace), "board_ids": [str(missing)]}],
    ]

    responses = [
        await approve_choices(
            oauth_http,
            started,
            test_user,
            workspaces=workspaces,
            scopes=["boards:read"],
        )
        for workspaces in selections
    ]

    assert {response.status_code for response in responses} == {403}
    assert {response.text for response in responses} == {responses[0].text}
    assert responses[0].json()["error_code"] == "mcp_selection_not_allowed"
    assert other_board.name not in responses[1].text
    assert other_workspace.name not in responses[0].text
    assert await grant_count(db_session) == 0


@pytest.mark.parametrize(
    ("chosen_scopes", "refused_scope"),
    [
        (["boards:read", "cards:write"], "cards:write"),
        (["boards:read", "notes:write"], "notes:write"),
        (["boards:read", "notes:write", "cards:write"], "notes:write"),
    ],
)
async def test_consent_write_needs_a_chosen_workspace_that_allows_it(
    oauth_http, db_session, test_user, second_user, chosen_scopes, refused_scope
):
    from app.models.workspace import WorkspaceRole
    from tests.mcp_oauth.workspace_choices import (
        EVERY_SCOPE_REQUEST,
        approve_choices,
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
    started = await start_authorization(oauth_http, scope=EVERY_SCOPE_REQUEST)

    response = await approve_choices(
        oauth_http,
        started,
        test_user,
        workspaces=[choice(viewed, viewed_board)],
        scopes=chosen_scopes,
    )

    assert response.status_code == 403
    assert response.json()["error_code"] == "mcp_scope_not_allowed_for_role"
    assert response.json()["error_params"] == {"scope": refused_scope}
    assert await grant_count(db_session) == 0


async def test_consent_write_is_allowed_when_one_chosen_workspace_allows_it(
    oauth_http, db_session, test_user, test_workspace, test_board, second_user
):
    from app.models.workspace import WorkspaceRole
    from tests.mcp_oauth.conftest import introspect
    from tests.mcp_oauth.workspace_choices import (
        choice,
        connect_choices,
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

    tokens = await connect_choices(
        oauth_http,
        test_user,
        workspaces=[choice(viewed, viewed_board), choice(test_workspace, test_board)],
        scopes=["boards:read", "notes:write", "cards:write"],
    )

    described = await introspect(oauth_http, tokens["access_token"])
    assert tokens["scope"] == "boards:read notes:write cards:write"
    assert {
        workspace["slug"]: workspace["scope"] for workspace in described["workspaces"]
    } == {"archive": "boards:read", "default": "boards:read notes:write cards:write"}


async def test_consent_cannot_grant_card_changes_the_client_did_not_ask_for(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    from tests.mcp_oauth.workspace_choices import approve_choices, choice

    started = await start_authorization(oauth_http)

    response = await approve_choices(
        oauth_http,
        started,
        test_user,
        workspaces=[choice(test_workspace, test_board)],
        scopes=["boards:read", "cards:write"],
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "mcp_scope_not_requested"
    assert await grant_count(db_session) == 0


@pytest.mark.parametrize("over", ["workspaces", "boards in one workspace"])
async def test_consent_selection_over_the_limits_is_refused(
    oauth_http, db_session, test_user, over
):
    import uuid

    from app.schemas.mcp_oauth import MAX_BOARDS_PER_WORKSPACE, MAX_WORKSPACES_PER_GRANT
    from tests.mcp_oauth.workspace_choices import approve_choices

    started = await start_authorization(oauth_http)
    if over == "workspaces":
        workspaces = [
            {"workspace_id": str(uuid.uuid4()), "all_boards": True, "board_ids": []}
            for _ in range(MAX_WORKSPACES_PER_GRANT + 1)
        ]
    else:
        workspaces = [
            {
                "workspace_id": str(uuid.uuid4()),
                "all_boards": False,
                "board_ids": [
                    str(uuid.uuid4()) for _ in range(MAX_BOARDS_PER_WORKSPACE + 1)
                ],
            }
        ]

    response = await approve_choices(
        oauth_http, started, test_user, workspaces=workspaces, scopes=["boards:read"]
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "request_validation_error"
    assert await grant_count(db_session) == 0


async def test_consent_log_counts_what_was_granted_and_names_nothing(
    oauth_http,
    caplog,
    test_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    import logging

    from tests.mcp_oauth.workspace_choices import (
        approve_choices,
        choice,
        every_board_of,
    )

    started = await start_authorization(oauth_http)

    with caplog.at_level(logging.INFO, logger="app.services.mcp_oauth.authorization"):
        response = await approve_choices(
            oauth_http,
            started,
            test_user,
            workspaces=[
                choice(test_workspace, test_board),
                every_board_of(beta_workspace),
            ],
            scopes=["boards:read"],
        )

    assert response.status_code == 200, response.text
    [created] = [
        record.getMessage()
        for record in caplog.records
        if record.getMessage().startswith("mcp grant created")
    ]
    assert " workspaces=2 " in created
    assert " all_boards=1 " in created
    assert " boards=1 " in created
    for named in (
        test_workspace.name,
        test_workspace.slug,
        beta_workspace.name,
        beta_workspace.slug,
        test_board.name,
        beta_board.name,
    ):
        assert named not in created
