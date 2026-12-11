# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""A grant over several workspaces. Each workspace is resolved live on every
call with the person's role there; losing one workspace leaves the others
working; and nothing of one workspace is reachable through another, even when
both are granted."""

import uuid
from datetime import datetime

import pytest
from sqlalchemy import delete, select, update

from app.models.kanban.board import Board
from app.models.mcp_oauth import McpGrantWorkspace
from app.models.workspace import WorkspaceMember, WorkspaceRole
from app.repositories.mcp_oauth import McpOAuthRepository, WorkspaceAccess
from app.services.mcp_oauth import scopes
from tests.mcp_oauth.conftest import (
    assert_grant_invariants,
    connect,
    delegated,
    every_board,
    explicit,
    grant_id_of,
    grant_shape,
    introspect,
    join,
    note_on,
    reshape_grant,
    service_channel,
    signed_in,
)

READ_OPERATIONS = [
    "whoami",
    "list_workspaces",
    "list_boards",
    "get_board",
    "search_cards",
    "get_card",
    "list_notes",
    "get_note",
]
WRITE_OPERATIONS = [
    "create_note",
    "create_card",
    "update_card",
    "move_card",
    "add_card_participant",
]
READ_ONLY = ["boards:read", "offline_access"]
EVERY_SCOPE = ["boards:read", "notes:write", "cards:write", "offline_access"]


def boards_url(workspace) -> str:
    return f"/api/delegated/workspaces/{workspace.slug}/boards"


def board_url(workspace, board) -> str:
    return f"{boards_url(workspace)}/{board.id}"


def notes_url(workspace, board) -> str:
    return f"{board_url(workspace, board)}/notes"


def note_body(card, request_id: str | None = None) -> dict:
    return {
        "title": "Left from the road",
        "content": "Called the vendor.",
        "card_id": str(card.id),
        "client_request_id": request_id or str(uuid.uuid4()),
    }


async def listed_board_ids(oauth_http, headers, workspace) -> list[str]:
    response = await oauth_http.get(boards_url(workspace), headers=headers)
    assert response.status_code == 200, response.text
    return [board["id"] for board in response.json()]


async def set_role(db_session, workspace, user, role: WorkspaceRole) -> None:
    await db_session.execute(
        update(WorkspaceMember)
        .where(
            WorkspaceMember.workspace_id == workspace.id,
            WorkspaceMember.user_id == user.id,
        )
        .values(role=role)
    )


async def remove_member(oauth_http, *, by, workspace, member):
    return await oauth_http.delete(
        f"/api/workspaces/{workspace.slug}/members/{member.id}", headers=signed_in(by)
    )


async def add_member(oauth_http, *, by, workspace, member, role="member"):
    return await oauth_http.post(
        f"/api/workspaces/{workspace.slug}/members",
        headers=signed_in(by),
        json={"email": member.email, "role": role},
    )


async def refresh(oauth_http, refresh_token: str):
    from tests.mcp_oauth.conftest import CLI_CLIENT_ID, MCP_RESOURCE

    return await oauth_http.post(
        "/api/mcp/oauth/token",
        data={
            "grant_type": "refresh_token",
            "refresh_token": refresh_token,
            "client_id": CLI_CLIENT_ID,
            "resource": MCP_RESOURCE,
        },
    )


@pytest.fixture
async def two_workspaces(
    oauth_http, db_session, test_user, test_workspace, test_board, beta_workspace
):
    """A connection to test_board in Default (its primary) and to every board
    of Beta, allowed to read, leave notes and change cards."""
    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "notes:write", "offline_access"],
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await reshape_grant(
        db_session,
        grant_id,
        explicit(test_workspace, test_board),
        every_board(beta_workspace),
        scopes=EVERY_SCOPE,
    )
    return tokens, grant_id, await delegated(oauth_http, tokens["access_token"])


# --- scopes --------------------------------------------------------------


def test_changing_cards_is_a_scope_a_person_can_consent_to():
    assert scopes.CARDS_WRITE == "cards:write"
    assert scopes.RESOURCE_SCOPES == (
        "boards:read",
        "resolution:read",
        "decisions:request",
        "notes:write",
        "cards:write",
    )
    assert scopes.ISSUER_SCOPES == (*scopes.RESOURCE_SCOPES, "offline_access")
    assert scopes.WRITE_SCOPES == frozenset({"notes:write", "cards:write"})
    assert scopes.NOTE_WRITING_ROLES == scopes.WRITING_ROLES


@pytest.mark.parametrize(
    ("role", "effective"),
    [
        (WorkspaceRole.owner, EVERY_SCOPE),
        (WorkspaceRole.admin, EVERY_SCOPE),
        (WorkspaceRole.member, EVERY_SCOPE),
        (WorkspaceRole.viewer, READ_ONLY),
    ],
)
def test_effective_scopes_follow_the_role_for_every_write(role, effective):
    assert scopes.effective_for_role(EVERY_SCOPE, role) == effective


# --- introspection v2 ----------------------------------------------------


async def test_introspection_describes_each_workspace_with_its_own_role(
    oauth_http,
    db_session,
    two_workspaces,
    test_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    tokens, _, _ = two_workspaces
    await set_role(db_session, beta_workspace, test_user, WorkspaceRole.viewer)

    described = await introspect(oauth_http, tokens["access_token"])

    assert described["active"] is True
    # Name order: Beta before Default.
    assert described["workspaces"] == [
        {
            "id": str(beta_workspace.id),
            "slug": "beta",
            "role": "viewer",
            "scope": "boards:read offline_access",
            "operations": READ_OPERATIONS,
            "all_boards": True,
        },
        {
            "id": str(test_workspace.id),
            "slug": "default",
            "role": "owner",
            "scope": "boards:read notes:write cards:write offline_access",
            "operations": [*READ_OPERATIONS, *WRITE_OPERATIONS],
            "all_boards": False,
        },
    ]
    # What the person may do somewhere, for offering tools.
    assert described["scope"] == "boards:read notes:write cards:write offline_access"
    assert described["operations"] == [*READ_OPERATIONS, *WRITE_OPERATIONS]
    # Kept for remote services that predate several workspaces: the primary,
    # and the boards of every workspace together.
    assert described["workspace"] == {"id": str(test_workspace.id), "slug": "default"}
    assert described["role"] == "owner"
    assert described["board_ids"] == sorted([str(test_board.id), str(beta_board.id)])


async def test_list_workspaces_shows_where_the_connection_may_write(
    oauth_http, db_session, two_workspaces, test_user, test_workspace, beta_workspace
):
    _, _, headers = two_workspaces
    await set_role(db_session, beta_workspace, test_user, WorkspaceRole.viewer)

    response = await oauth_http.get("/api/delegated/workspaces", headers=headers)

    assert response.status_code == 200
    assert response.json() == [
        {
            "id": str(beta_workspace.id),
            "slug": "beta",
            "name": "Beta",
            "permissions": ["boards:read"],
        },
        {
            "id": str(test_workspace.id),
            "slug": "default",
            "name": "Default",
            "permissions": ["boards:read", "notes:write", "cards:write"],
        },
    ]


# --- reads across workspaces (matrix 8, 9, 10) --------------------------


async def test_all_boards_workspace_gains_a_new_board_on_the_next_call(
    oauth_http,
    db_session,
    two_workspaces,
    test_user,
    second_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    _, _, headers = two_workspaces
    assert await listed_board_ids(oauth_http, headers, beta_workspace) == [
        str(beta_board.id)
    ]

    later_in_beta = Board(
        workspace_id=beta_workspace.id,
        name="Beta Later",
        slug="beta-later",
        created_by=second_user.id,
    )
    later_in_default = Board(
        workspace_id=test_workspace.id,
        name="Default Later",
        slug="default-later",
        created_by=test_user.id,
    )
    db_session.add_all([later_in_beta, later_in_default])
    await db_session.flush()

    assert await listed_board_ids(oauth_http, headers, beta_workspace) == [
        str(beta_board.id),
        str(later_in_beta.id),
    ]
    assert (
        await oauth_http.get(board_url(beta_workspace, later_in_beta), headers=headers)
    ).status_code == 200
    # The explicit workspace of the same grant gains nothing.
    assert await listed_board_ids(oauth_http, headers, test_workspace) == [
        str(test_board.id)
    ]
    assert (
        await oauth_http.get(
            board_url(test_workspace, later_in_default), headers=headers
        )
    ).status_code == 404


async def test_unchosen_board_of_an_explicit_workspace_is_not_found(
    oauth_http, two_workspaces, test_workspace, unchosen_board
):
    _, _, headers = two_workspaces
    nonexistent = await oauth_http.get(
        f"{boards_url(test_workspace)}/{uuid.uuid4()}", headers=headers
    )
    attempts = [
        board_url(test_workspace, unchosen_board),
        f"{boards_url(test_workspace)}/{unchosen_board.slug}",
        f"{board_url(test_workspace, unchosen_board)}/cards/search",
        notes_url(test_workspace, unchosen_board),
    ]

    for path in attempts:
        response = await oauth_http.get(path, headers=headers)
        assert response.status_code == 404, path
        assert response.json() == nonexistent.json()
    assert str(unchosen_board.id) not in str(
        await listed_board_ids(oauth_http, headers, test_workspace)
    )


async def test_board_of_one_granted_workspace_is_not_found_under_another(
    oauth_http,
    db_session,
    two_workspaces,
    test_user,
    test_workspace,
    test_board,
    test_card,
    beta_workspace,
    beta_board,
    beta_card,
):
    _, _, headers = two_workspaces
    note = await note_on(
        db_session,
        board=test_board,
        author=test_user,
        card=test_card,
        title="Default note",
    )
    nonexistent = await oauth_http.get(
        f"{boards_url(beta_workspace)}/{uuid.uuid4()}", headers=headers
    )
    crossed = [
        board_url(beta_workspace, test_board),
        f"{boards_url(beta_workspace)}/{test_board.slug}",
        board_url(test_workspace, beta_board),
        f"{boards_url(test_workspace)}/{beta_board.slug}",
        f"{board_url(beta_workspace, test_board)}/cards/{test_card.id}",
        f"{board_url(beta_workspace, test_board)}/cards/search",
        f"{board_url(beta_workspace, test_board)}/notes/{note.id}",
        # A card or note of Default through a granted board of Beta.
        f"{board_url(beta_workspace, beta_board)}/cards/{test_card.id}",
        f"{board_url(beta_workspace, beta_board)}/notes/{note.id}",
        f"{board_url(test_workspace, test_board)}/cards/{beta_card.id}",
    ]

    for path in crossed:
        response = await oauth_http.get(path, headers=headers)
        assert response.status_code == 404, path
        assert response.json() == nonexistent.json(), path
    # Each board answers under its own workspace.
    for workspace, board in (
        (test_workspace, test_board),
        (beta_workspace, beta_board),
    ):
        assert (
            await oauth_http.get(board_url(workspace, board), headers=headers)
        ).status_code == 200


async def test_other_tenant_stays_unreachable_from_a_grant_of_several_workspaces(
    oauth_http,
    db_session,
    two_workspaces,
    second_user,
    test_workspace,
    beta_workspace,
    beta_board,
    other_workspace,
    other_board,
    other_card,
):
    _, _, headers = two_workspaces
    other_note = await note_on(
        db_session,
        board=other_board,
        author=second_user,
        card=other_card,
        title="Theirs",
    )
    nonexistent = await oauth_http.get(
        f"{boards_url(beta_workspace)}/{uuid.uuid4()}", headers=headers
    )
    attempts = [
        boards_url(other_workspace),
        board_url(other_workspace, other_board),
        "/api/delegated/workspaces/no-such-workspace/boards",
        board_url(test_workspace, other_board),
        board_url(beta_workspace, other_board),
        f"{board_url(beta_workspace, beta_board)}/cards/{other_card.id}",
        f"{board_url(beta_workspace, beta_board)}/cards/search?column_id={other_card.column_id}",
        f"{board_url(beta_workspace, beta_board)}/notes/{other_note.id}",
        f"{board_url(beta_workspace, beta_board)}/notes?card_id={other_card.id}",
    ]

    for path in attempts:
        response = await oauth_http.get(path, headers=headers)
        if response.status_code == 200:
            # A column filter of another board finds nothing on this one.
            assert response.json() == [], path
            continue
        assert response.status_code == 404, path
        assert response.json() == nonexistent.json(), path


# --- the order of the checks on each call --------------------------------


async def test_unconsented_scope_is_refused_alike_for_every_slug(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    test_card,
    beta_workspace,
    other_workspace,
    other_board,
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    await reshape_grant(
        db_session,
        await grant_id_of(oauth_http, tokens["access_token"]),
        explicit(test_workspace, test_board),
        every_board(beta_workspace),
        scopes=READ_ONLY,
    )
    headers = await delegated(oauth_http, tokens["access_token"])
    paths = [
        notes_url(test_workspace, test_board),
        f"{boards_url(beta_workspace)}/{uuid.uuid4()}/notes",
        notes_url(other_workspace, other_board),
        f"/api/delegated/workspaces/no-such-workspace/boards/{uuid.uuid4()}/notes",
    ]

    answers = [
        await oauth_http.post(path, json=note_body(test_card), headers=headers)
        for path in paths
    ]

    assert [answer.status_code for answer in answers] == [403] * len(paths)
    assert all(answer.json() == answers[0].json() for answer in answers)
    assert answers[0].json()["error_code"] == "insufficient_scope"
    assert answers[0].json()["error_params"] == {"scope": "notes:write"}


async def test_write_where_the_role_forbids_it_names_the_role(
    oauth_http,
    db_session,
    two_workspaces,
    test_user,
    test_workspace,
    test_board,
    test_card,
    beta_workspace,
    beta_board,
    beta_card,
):
    _, _, headers = two_workspaces
    await set_role(db_session, beta_workspace, test_user, WorkspaceRole.viewer)

    refused = await oauth_http.post(
        notes_url(beta_workspace, beta_board),
        json=note_body(beta_card),
        headers=headers,
    )
    reads = await oauth_http.get(board_url(beta_workspace, beta_board), headers=headers)
    allowed = await oauth_http.post(
        notes_url(test_workspace, test_board),
        json=note_body(test_card),
        headers=headers,
    )

    assert refused.status_code == 403
    assert refused.json()["error_code"] == "insufficient_scope"
    assert refused.json()["error_params"] == {"scope": "notes:write", "reason": "role"}
    assert reads.status_code == 200
    assert allowed.status_code == 201, allowed.text


async def test_slug_outside_the_grant_is_not_found_before_any_role_is_told(
    oauth_http,
    db_session,
    two_workspaces,
    test_user,
    test_card,
    other_workspace,
    other_board,
):
    """The person is a viewer in a workspace this connection was never given:
    the answer must not reveal that role, only that nothing is there."""
    _, _, headers = two_workspaces
    await join(db_session, other_workspace, test_user, WorkspaceRole.viewer)

    outside = await oauth_http.post(
        notes_url(other_workspace, other_board),
        json=note_body(test_card),
        headers=headers,
    )
    nowhere = await oauth_http.post(
        f"/api/delegated/workspaces/no-such-workspace/boards/{uuid.uuid4()}/notes",
        json=note_body(test_card),
        headers=headers,
    )

    assert outside.status_code == 404
    assert outside.json() == nowhere.json()


async def test_demoted_in_one_workspace_and_promoted_back_pauses_writing_there_only(
    oauth_http,
    db_session,
    two_workspaces,
    test_user,
    test_workspace,
    test_board,
    test_card,
    beta_workspace,
    beta_board,
    beta_card,
):
    _, _, headers = two_workspaces

    async def leave_note(workspace, board, card):
        return await oauth_http.post(
            notes_url(workspace, board), json=note_body(card), headers=headers
        )

    assert (await leave_note(beta_workspace, beta_board, beta_card)).status_code == 201

    await set_role(db_session, beta_workspace, test_user, WorkspaceRole.viewer)
    assert (await leave_note(beta_workspace, beta_board, beta_card)).status_code == 403
    assert (await leave_note(test_workspace, test_board, test_card)).status_code == 201

    await set_role(db_session, beta_workspace, test_user, WorkspaceRole.member)
    assert (await leave_note(beta_workspace, beta_board, beta_card)).status_code == 201


# --- membership loss and workspace deletion (matrix 5a, 5b, 5d) ----------


async def test_removed_from_one_workspace_keeps_the_connection_to_the_others(
    oauth_http,
    db_session,
    test_user,
    second_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await reshape_grant(
        db_session,
        grant_id,
        explicit(test_workspace, test_board),
        explicit(beta_workspace, beta_board),
        scopes=READ_ONLY,
    )
    headers = await delegated(oauth_http, tokens["access_token"])

    removed = await remove_member(
        oauth_http, by=second_user, workspace=beta_workspace, member=test_user
    )

    assert removed.status_code == 204
    shape = await grant_shape(db_session, grant_id)
    assert shape.revoked_reason is None
    assert shape.workspaces == {test_workspace.id: False}
    assert shape.board_ids == {test_board.id}
    await assert_grant_invariants(db_session, grant_id)
    assert (
        await oauth_http.get(boards_url(beta_workspace), headers=headers)
    ).status_code == 404
    assert await listed_board_ids(oauth_http, headers, test_workspace) == [
        str(test_board.id)
    ]

    added_back = await add_member(
        oauth_http, by=second_user, workspace=beta_workspace, member=test_user
    )

    # Being let back in is not consenting again.
    assert added_back.status_code == 201
    assert (
        await oauth_http.get(boards_url(beta_workspace), headers=headers)
    ).status_code == 404
    described = await introspect(oauth_http, tokens["access_token"])
    assert [workspace["slug"] for workspace in described["workspaces"]] == ["default"]


async def test_removed_from_the_primary_and_added_back_stays_out(
    oauth_http,
    db_session,
    test_user,
    second_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    """The primary is re-pointed, never kept as a fallback that a later
    membership could bring back to life."""
    await join(db_session, test_workspace, second_user, WorkspaceRole.owner)
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await reshape_grant(
        db_session,
        grant_id,
        explicit(test_workspace, test_board),
        every_board(beta_workspace),
        scopes=READ_ONLY,
    )
    headers = await delegated(oauth_http, tokens["access_token"])

    removed = await remove_member(
        oauth_http, by=second_user, workspace=test_workspace, member=test_user
    )

    assert removed.status_code == 204
    shape = await grant_shape(db_session, grant_id)
    assert shape.revoked_reason is None
    assert shape.primary == beta_workspace.id
    assert shape.workspaces == {beta_workspace.id: True}
    assert shape.board_ids == set()
    await assert_grant_invariants(db_session, grant_id)

    added_back = await add_member(
        oauth_http, by=second_user, workspace=test_workspace, member=test_user
    )

    assert added_back.status_code == 201
    assert (
        await oauth_http.get(boards_url(test_workspace), headers=headers)
    ).status_code == 404
    assert (
        await oauth_http.get(board_url(test_workspace, test_board), headers=headers)
    ).status_code == 404
    assert await listed_board_ids(oauth_http, headers, beta_workspace) == [
        str(beta_board.id)
    ]
    described = await introspect(oauth_http, tokens["access_token"])
    assert described["workspace"] == {"id": str(beta_workspace.id), "slug": "beta"}
    assert [workspace["slug"] for workspace in described["workspaces"]] == ["beta"]


async def test_primary_moves_to_the_longest_held_remaining_workspace(
    oauth_http,
    db_session,
    test_user,
    second_user,
    test_workspace,
    test_board,
    beta_workspace,
    other_workspace,
):
    await join(db_session, test_workspace, second_user, WorkspaceRole.owner)
    await join(db_session, other_workspace, test_user, WorkspaceRole.member)
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await reshape_grant(
        db_session,
        grant_id,
        explicit(test_workspace, test_board),
        every_board(beta_workspace),
        every_board(other_workspace),
        scopes=READ_ONLY,
    )
    for workspace, granted_at in (
        (beta_workspace, datetime(2026, 3, 1)),
        (other_workspace, datetime(2026, 2, 1)),
    ):
        await db_session.execute(
            update(McpGrantWorkspace)
            .where(
                McpGrantWorkspace.grant_id == grant_id,
                McpGrantWorkspace.workspace_id == workspace.id,
            )
            .values(created_at=granted_at)
        )

    await remove_member(
        oauth_http, by=second_user, workspace=test_workspace, member=test_user
    )

    assert (await grant_shape(db_session, grant_id)).primary == other_workspace.id
    await assert_grant_invariants(db_session, grant_id)


async def test_removed_from_every_granted_workspace_ends_the_connection(
    oauth_http,
    db_session,
    test_user,
    second_user,
    test_workspace,
    test_board,
    beta_workspace,
):
    await join(db_session, test_workspace, second_user, WorkspaceRole.owner)
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await reshape_grant(
        db_session,
        grant_id,
        explicit(test_workspace, test_board),
        every_board(beta_workspace),
        scopes=READ_ONLY,
    )
    headers = await delegated(oauth_http, tokens["access_token"])

    await remove_member(
        oauth_http, by=second_user, workspace=beta_workspace, member=test_user
    )
    assert (await grant_shape(db_session, grant_id)).revoked_reason is None
    await remove_member(
        oauth_http, by=second_user, workspace=test_workspace, member=test_user
    )

    assert (
        await grant_shape(db_session, grant_id)
    ).revoked_reason == "membership_ended"
    assert (await introspect(oauth_http, tokens["access_token"]))["active"] is False
    for workspace in (test_workspace, beta_workspace):
        assert (
            await oauth_http.get(boards_url(workspace), headers=headers)
        ).status_code == 401
    refused = await refresh(oauth_http, tokens["refresh_token"])
    assert refused.status_code == 400
    assert refused.json()["error"] == "invalid_grant"


async def test_deleting_the_primary_workspace_keeps_the_connection_to_the_others(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await reshape_grant(
        db_session,
        grant_id,
        explicit(test_workspace, test_board),
        explicit(beta_workspace, beta_board),
        scopes=READ_ONLY,
    )
    headers = await delegated(oauth_http, tokens["access_token"])

    deleted = await oauth_http.delete(
        f"/api/workspaces/{test_workspace.slug}", headers=signed_in(test_user)
    )

    assert deleted.status_code == 204
    shape = await grant_shape(db_session, grant_id)
    assert shape.revoked_reason is None
    assert shape.primary == beta_workspace.id
    assert shape.workspaces == {beta_workspace.id: False}
    assert shape.board_ids == {beta_board.id}
    await assert_grant_invariants(db_session, grant_id)
    assert await listed_board_ids(oauth_http, headers, beta_workspace) == [
        str(beta_board.id)
    ]
    described = await introspect(oauth_http, tokens["access_token"])
    assert described["active"] is True
    assert described["workspace"] == {"id": str(beta_workspace.id), "slug": "beta"}


async def test_deleting_another_granted_workspace_leaves_the_primary_alone(
    oauth_http,
    db_session,
    test_user,
    second_user,
    test_workspace,
    test_board,
    beta_workspace,
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await reshape_grant(
        db_session,
        grant_id,
        explicit(test_workspace, test_board),
        every_board(beta_workspace),
        scopes=READ_ONLY,
    )

    deleted = await oauth_http.delete(
        f"/api/workspaces/{beta_workspace.slug}", headers=signed_in(second_user)
    )

    assert deleted.status_code == 204
    shape = await grant_shape(db_session, grant_id)
    assert shape.revoked_reason is None
    assert shape.primary == test_workspace.id
    assert shape.workspaces == {test_workspace.id: False}
    await assert_grant_invariants(db_session, grant_id)


# --- revoked connections (matrix 6) --------------------------------------


async def test_revoked_connection_is_refused_in_every_workspace_and_on_replay(
    oauth_http,
    db_session,
    two_workspaces,
    test_user,
    test_workspace,
    test_board,
    test_card,
    beta_workspace,
    beta_board,
    beta_card,
):
    tokens, grant_id, headers = two_workspaces
    saved = note_body(beta_card)
    assert (
        await oauth_http.post(
            notes_url(beta_workspace, beta_board), json=saved, headers=headers
        )
    ).status_code == 201

    ended = await oauth_http.delete(
        f"/api/me/mcp-connections/{grant_id}", headers=signed_in(test_user)
    )

    assert ended.status_code == 204
    attempts = [
        ("GET", "/api/delegated/me", None),
        ("GET", "/api/delegated/workspaces", None),
        ("GET", boards_url(test_workspace), None),
        ("GET", boards_url(beta_workspace), None),
        ("GET", board_url(test_workspace, test_board), None),
        ("GET", f"{board_url(beta_workspace, beta_board)}/cards/{beta_card.id}", None),
        ("POST", notes_url(test_workspace, test_board), note_body(test_card)),
        # The same request again must never hand back what it saved.
        ("POST", notes_url(beta_workspace, beta_board), saved),
    ]
    for method, path, body in attempts:
        response = await oauth_http.request(method, path, json=body, headers=headers)
        assert response.status_code == 401, (method, path)
        assert "Left from the road" not in response.text


async def test_anonymous_caller_gets_nothing_in_any_granted_workspace(
    oauth_http, two_workspaces, beta_workspace, beta_board
):
    _, _, headers = two_workspaces
    path = board_url(beta_workspace, beta_board)

    assert (await oauth_http.get(path)).status_code == 401
    assert (await oauth_http.get(path, headers=service_channel())).status_code == 401
    assert (await oauth_http.get(path, headers=headers)).status_code == 200


# --- grants written by older code and the v1 shapes (matrix 19) ----------


async def test_consent_writes_one_explicit_workspace(
    oauth_http, db_session, test_user, test_workspace, test_board, unchosen_board
):
    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board, unchosen_board],
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])

    shape = await grant_shape(db_session, grant_id)

    assert shape.primary == test_workspace.id
    assert shape.workspaces == {test_workspace.id: False}
    assert shape.board_ids == {test_board.id, unchosen_board.id}
    await assert_grant_invariants(db_session, grant_id)


async def test_grant_without_workspace_rows_reads_its_primary_boards(
    oauth_http, db_session, test_user, test_workspace, test_board, unchosen_board
):
    """A grant an older backend created during the rollout has no workspace
    rows: it still reads exactly its primary workspace's chosen boards."""
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await db_session.execute(
        delete(McpGrantWorkspace).where(McpGrantWorkspace.grant_id == grant_id)
    )
    headers = await delegated(oauth_http, tokens["access_token"])

    described = await introspect(oauth_http, tokens["access_token"])

    assert described["active"] is True
    assert described["workspace"] == {"id": str(test_workspace.id), "slug": "default"}
    assert described["role"] == "owner"
    assert described["board_ids"] == [str(test_board.id)]
    assert [
        (workspace["slug"], workspace["all_boards"])
        for workspace in described["workspaces"]
    ] == [("default", False)]
    assert await listed_board_ids(oauth_http, headers, test_workspace) == [
        str(test_board.id)
    ]
    assert (
        await oauth_http.get(board_url(test_workspace, unchosen_board), headers=headers)
    ).status_code == 404


async def test_grant_without_workspace_rows_ends_with_its_membership(
    oauth_http, db_session, test_user, second_user, test_workspace, test_board
):
    await join(db_session, test_workspace, second_user, WorkspaceRole.member)
    tokens = await connect(
        oauth_http, second_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await db_session.execute(
        delete(McpGrantWorkspace).where(McpGrantWorkspace.grant_id == grant_id)
    )

    await remove_member(
        oauth_http, by=test_user, workspace=test_workspace, member=second_user
    )

    assert (
        await grant_shape(db_session, grant_id)
    ).revoked_reason == "membership_ended"
    assert (await introspect(oauth_http, tokens["access_token"]))["active"] is False


async def test_editing_boards_the_v1_way_keeps_one_explicit_workspace(
    oauth_http, db_session, test_user, test_workspace, test_board, unchosen_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    # As an older backend left it: no workspace row yet.
    await db_session.execute(
        delete(McpGrantWorkspace).where(McpGrantWorkspace.grant_id == grant_id)
    )

    changed = await oauth_http.patch(
        f"/api/me/mcp-connections/{grant_id}",
        headers=signed_in(test_user),
        json={
            "scopes": ["boards:read", "notes:write"],
            "board_ids": [str(test_board.id), str(unchosen_board.id)],
        },
    )

    assert changed.status_code == 200, changed.text
    shape = await grant_shape(db_session, grant_id)
    assert shape.workspaces == {test_workspace.id: False}
    assert shape.board_ids == {test_board.id, unchosen_board.id}
    await assert_grant_invariants(db_session, grant_id)


# --- the repository's grant writes keep I1-I3 ----------------------------


async def test_reshaping_a_grant_keeps_each_invariant(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    unchosen_board,
    beta_workspace,
    beta_board,
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])

    await reshape_grant(
        db_session,
        grant_id,
        explicit(test_workspace, test_board, unchosen_board),
        every_board(beta_workspace),
        scopes=EVERY_SCOPE,
    )
    shape = await grant_shape(db_session, grant_id)
    assert shape.primary == test_workspace.id
    assert shape.workspaces == {test_workspace.id: False, beta_workspace.id: True}
    assert shape.board_ids == {test_board.id, unchosen_board.id}
    await assert_grant_invariants(db_session, grant_id)

    await reshape_grant(
        db_session,
        grant_id,
        every_board(test_workspace),
        explicit(beta_workspace, beta_board),
        scopes=EVERY_SCOPE,
        primary=beta_workspace,
    )
    shape = await grant_shape(db_session, grant_id)
    assert shape.primary == beta_workspace.id
    assert shape.workspaces == {test_workspace.id: True, beta_workspace.id: False}
    assert shape.board_ids == {beta_board.id}
    await assert_grant_invariants(db_session, grant_id)

    # Without a primary named, the first workspace becomes it.
    await reshape_grant(
        db_session, grant_id, explicit(test_workspace, test_board), scopes=READ_ONLY
    )
    shape = await grant_shape(db_session, grant_id)
    assert shape.primary == test_workspace.id
    assert shape.workspaces == {test_workspace.id: False}
    assert shape.board_ids == {test_board.id}
    await assert_grant_invariants(db_session, grant_id)


async def test_reshaping_keeps_when_a_still_chosen_workspace_was_first_granted(
    oauth_http, db_session, test_user, test_workspace, test_board, beta_workspace
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await reshape_grant(
        db_session,
        grant_id,
        explicit(test_workspace, test_board),
        every_board(beta_workspace),
        scopes=READ_ONLY,
    )
    await db_session.execute(
        update(McpGrantWorkspace)
        .where(McpGrantWorkspace.grant_id == grant_id)
        .values(created_at=datetime(2026, 1, 15))
    )

    await reshape_grant(
        db_session,
        grant_id,
        every_board(test_workspace),
        every_board(beta_workspace),
        scopes=READ_ONLY,
    )

    granted_at = (
        await db_session.scalars(
            select(McpGrantWorkspace.created_at)
            .where(McpGrantWorkspace.grant_id == grant_id)
            .execution_options(populate_existing=True)
        )
    ).all()
    assert [(at.year, at.month, at.day) for at in granted_at] == [(2026, 1, 15)] * 2


async def test_all_boards_workspace_never_keeps_named_boards(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])

    await reshape_grant(
        db_session,
        grant_id,
        WorkspaceAccess(
            workspace_id=test_workspace.id, all_boards=True, board_ids=(test_board.id,)
        ),
        scopes=READ_ONLY,
    )

    shape = await grant_shape(db_session, grant_id)
    assert shape.workspaces == {test_workspace.id: True}
    assert shape.board_ids == set()


async def test_primary_must_be_one_of_the_chosen_workspaces(
    oauth_http, db_session, test_user, test_workspace, test_board, beta_workspace
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])

    with pytest.raises(ValueError):
        await McpOAuthRepository(db_session).change_grant(
            grant_id,
            scopes=READ_ONLY,
            workspaces=[explicit(test_workspace, test_board)],
            primary=beta_workspace.id,
        )


async def test_v1_board_change_on_a_grant_of_several_workspaces_keeps_invariants(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    unchosen_board,
    beta_workspace,
):
    """The v1 shape names boards of the primary only; whatever else the grant
    held is narrowed away rather than left half-described."""
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    await reshape_grant(
        db_session,
        grant_id,
        every_board(test_workspace),
        every_board(beta_workspace),
        scopes=READ_ONLY,
    )

    await McpOAuthRepository(db_session).change_grant(
        grant_id, scopes=READ_ONLY, board_ids=[unchosen_board.id]
    )

    shape = await grant_shape(db_session, grant_id)
    assert shape.primary == test_workspace.id
    assert shape.workspaces == {test_workspace.id: False}
    assert shape.board_ids == {unchosen_board.id}
    await assert_grant_invariants(db_session, grant_id)
