# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""What a remote MCP grant can read, through the delegated routes the remote
MCP service calls: the granted boards, their cards and the ordinary notes on
those cards. Everything else behaves exactly as if it did not exist."""

import time

import pytest
from itsdangerous import URLSafeTimedSerializer
from sqlalchemy import delete, update

from app.config import settings
from app.models.workspace import WorkspaceMember, WorkspaceRole
from tests.mcp_oauth.conftest import (
    DELEGATION_HEADER,
    HOSTED_CLIENT_ID,
    HOSTED_REDIRECT_URI,
    connect,
    delegated,
    introspect,
    note_on,
    service_channel,
    signed_in,
)

BOARD_FIELDS_NEVER_DELEGATED = {
    "frozen_by_id",
    "enforce_done_merge_gate",
    "loop_configured",
    "created_by",
}
CARD_FIELDS_NEVER_DELEGATED = {
    "participants",
    "budget_usd_override",
    "active_execution_id",
    "active_work",
    "agent_presence",
    "pending_approval_id",
    "has_pending_approval",
    "parent_card_id",
    "context",
    "created_by",
}


def boards_url(workspace) -> str:
    return f"/api/delegated/workspaces/{workspace.slug}/boards"


def board_url(workspace, board) -> str:
    return f"{boards_url(workspace)}/{board.id}"


@pytest.fixture
async def reader(oauth_http, test_user, test_workspace, test_board):
    """Headers of a read-only connection to test_board alone."""
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    return await delegated(oauth_http, tokens["access_token"])


async def test_delegated_door_needs_the_service_and_a_live_delegation(
    oauth_http, reader, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    path = boards_url(test_workspace)
    delegation = reader[DELEGATION_HEADER]
    # The real grant id, signed with the same key for another purpose: only
    # the delegation's own salt may vouch for it.
    grant_id = (await introspect(oauth_http, tokens["access_token"]))["grant_id"]
    signed_for_something_else = URLSafeTimedSerializer(
        settings.OAUTH_STATE_SIGNING_KEY, salt="oidc-session"
    ).dumps(grant_id)

    refused = [
        await oauth_http.get(path),
        await oauth_http.get(path, headers=service_channel()),
        await oauth_http.get(path, headers={DELEGATION_HEADER: delegation}),
        await oauth_http.get(
            path,
            headers={"Authorization": "Bearer wrong", DELEGATION_HEADER: delegation},
        ),
        await oauth_http.get(
            path, headers={**service_channel(), DELEGATION_HEADER: delegation + "x"}
        ),
        await oauth_http.get(
            path,
            headers={**service_channel(), DELEGATION_HEADER: signed_for_something_else},
        ),
        # A caller's public access token is never a delegation.
        await oauth_http.get(
            path,
            headers={**service_channel(), DELEGATION_HEADER: tokens["access_token"]},
        ),
        await oauth_http.get(
            path,
            headers={
                "Authorization": f"Bearer {tokens['access_token']}",
                DELEGATION_HEADER: delegation,
            },
        ),
    ]

    assert [response.status_code for response in refused] == [401] * len(refused)
    assert (await oauth_http.get(path, headers=reader)).status_code == 200


async def test_delegation_is_short_lived(oauth_http, reader, test_workspace, monkeypatch):
    later = time.time() + 120
    monkeypatch.setattr(time, "time", lambda: later)

    response = await oauth_http.get(boards_url(test_workspace), headers=reader)

    assert response.status_code == 401


async def test_delegation_does_not_open_the_general_api(
    oauth_http, reader, test_workspace, monkeypatch
):
    monkeypatch.setattr(settings, "ENV", "production")

    response = await oauth_http.get(
        f"/api/workspaces/{test_workspace.slug}/boards", headers=reader
    )

    assert response.status_code == 403


async def test_delegated_routes_do_not_exist_when_the_switch_is_off(
    oauth_http, reader, test_workspace, monkeypatch
):
    monkeypatch.setattr(settings, "REMOTE_MCP_ENABLED", False)

    for path in ("/api/delegated/me", boards_url(test_workspace)):
        assert (await oauth_http.get(path, headers=reader)).status_code == 404


async def test_delegated_revoked_connection_is_refused_on_the_next_call(
    oauth_http, reader, test_user, test_workspace
):
    [connection] = (
        await oauth_http.get("/api/me/mcp-connections", headers=signed_in(test_user))
    ).json()
    assert (await oauth_http.get(boards_url(test_workspace), headers=reader)).status_code == 200

    await oauth_http.delete(
        f"/api/me/mcp-connections/{connection['id']}", headers=signed_in(test_user)
    )

    # The delegation itself has not expired; the grant behind it is gone.
    assert (await oauth_http.get(boards_url(test_workspace), headers=reader)).status_code == 401


async def test_delegated_removed_member_is_refused_on_the_next_call(
    oauth_http, db_session, reader, test_user, test_workspace
):
    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
    )

    assert (await oauth_http.get(boards_url(test_workspace), headers=reader)).status_code == 401


async def test_whoami_is_the_person_behind_the_connection_and_nothing_more(
    oauth_http, reader, test_user
):
    response = await oauth_http.get("/api/delegated/me", headers=reader)

    assert response.status_code == 200
    assert response.json() == {
        "id": str(test_user.id),
        "email": test_user.email,
        "name": test_user.name,
    }


async def test_list_workspaces_is_only_the_granted_one(
    oauth_http, db_session, reader, test_user, test_workspace, other_workspace
):
    db_session.add(
        WorkspaceMember(
            workspace_id=other_workspace.id, user_id=test_user.id, role=WorkspaceRole.owner
        )
    )
    await db_session.flush()

    response = await oauth_http.get("/api/delegated/workspaces", headers=reader)

    assert response.status_code == 200
    assert response.json() == [
        {
            "id": str(test_workspace.id),
            "slug": "default",
            "name": "Default",
            "permissions": ["boards:read"],
        }
    ]


async def test_list_boards_is_only_the_granted_boards(
    oauth_http, reader, test_workspace, test_board, unchosen_board
):
    response = await oauth_http.get(boards_url(test_workspace), headers=reader)

    assert response.status_code == 200
    boards = response.json()
    assert [board["id"] for board in boards] == [str(test_board.id)]
    assert unchosen_board.name not in response.text
    assert not BOARD_FIELDS_NEVER_DELEGATED & boards[0].keys()
    # No workspace-wide totals ride along either.
    assert "card_count" not in boards[0]


async def test_get_board_by_id_and_by_slug(
    oauth_http, reader, test_workspace, test_board, test_card, blocked_card
):
    by_id = await oauth_http.get(board_url(test_workspace, test_board), headers=reader)
    by_slug = await oauth_http.get(
        f"{boards_url(test_workspace)}/{test_board.slug}", headers=reader
    )

    assert by_id.status_code == 200, by_id.text
    assert by_slug.status_code == 200
    assert by_id.json() == by_slug.json()
    board = by_id.json()
    assert board["name"] == "Test Board"
    columns = {column["name"]: column for column in board["columns"]}
    assert columns["Blocked"]["column_type"] == "blocked"
    assert [card["title"] for card in columns["Blocked"]["cards"]] == [
        "Waiting on the vendor"
    ]
    assert [card["title"] for card in columns["To Do"]["cards"]] == ["Test Card"]
    every_card = [card for column in board["columns"] for card in column["cards"]]
    assert not BOARD_FIELDS_NEVER_DELEGATED & board.keys()
    for card in every_card:
        assert not CARD_FIELDS_NEVER_DELEGATED & card.keys()


async def test_board_outside_the_grant_is_indistinguishable_from_no_board(
    oauth_http,
    reader,
    test_workspace,
    unchosen_board,
    other_workspace,
    other_board,
):
    import uuid

    nonexistent = await oauth_http.get(
        f"{boards_url(test_workspace)}/{uuid.uuid4()}", headers=reader
    )
    unchosen = await oauth_http.get(
        board_url(test_workspace, unchosen_board), headers=reader
    )
    unchosen_by_slug = await oauth_http.get(
        f"{boards_url(test_workspace)}/{unchosen_board.slug}", headers=reader
    )
    other_tenant = await oauth_http.get(
        board_url(test_workspace, other_board), headers=reader
    )
    other_tenant_workspace = await oauth_http.get(
        board_url(other_workspace, other_board), headers=reader
    )
    other_tenant_listing = await oauth_http.get(
        boards_url(other_workspace), headers=reader
    )

    assert nonexistent.status_code == 404
    for response in (
        unchosen,
        unchosen_by_slug,
        other_tenant,
        other_tenant_workspace,
        other_tenant_listing,
    ):
        assert response.status_code == 404
        assert response.json() == nonexistent.json()


async def test_search_cards_finds_blocked_cards_on_the_granted_board(
    oauth_http, reader, test_workspace, test_board, test_card, blocked_card
):
    base = f"{board_url(test_workspace, test_board)}/cards/search"

    blocked = await oauth_http.get(base, params={"column_type": "blocked"}, headers=reader)
    by_text = await oauth_http.get(base, params={"q": "vendor"}, headers=reader)
    everything = await oauth_http.get(base, headers=reader)

    assert blocked.status_code == 200, blocked.text
    assert [card["id"] for card in blocked.json()] == [str(blocked_card.id)]
    assert blocked.json()[0]["column_type"] == "blocked"
    assert [card["id"] for card in by_text.json()] == [str(blocked_card.id)]
    assert {card["id"] for card in everything.json()} == {
        str(test_card.id),
        str(blocked_card.id),
    }
    for card in everything.json():
        assert not CARD_FIELDS_NEVER_DELEGATED & card.keys()


async def test_search_cards_summary_leaves_out_descriptions(
    oauth_http, reader, test_workspace, test_board, test_card
):
    base = f"{board_url(test_workspace, test_board)}/cards/search"

    full = await oauth_http.get(base, headers=reader)
    summary = await oauth_http.get(base, params={"summary_only": "true"}, headers=reader)

    assert full.json()[0]["description"]
    assert "description" not in summary.json()[0]
    assert summary.json()[0]["title"] == "Test Card"
    assert summary.json()[0]["column_name"] == "To Do"


async def test_search_cards_never_reaches_another_board(
    oauth_http, reader, test_workspace, test_board, unchosen_board, unchosen_card, other_board
):
    on_unchosen = await oauth_http.get(
        f"{board_url(test_workspace, unchosen_board)}/cards/search", headers=reader
    )
    on_other_tenant = await oauth_http.get(
        f"{board_url(test_workspace, other_board)}/cards/search", headers=reader
    )
    text_from_elsewhere = await oauth_http.get(
        f"{board_url(test_workspace, test_board)}/cards/search",
        params={"q": "unchosen"},
        headers=reader,
    )

    assert on_unchosen.status_code == 404
    assert on_other_tenant.status_code == 404
    assert text_from_elsewhere.json() == []


async def test_get_card_reads_the_chosen_card(
    oauth_http, reader, test_workspace, test_board, test_card
):
    base = f"{board_url(test_workspace, test_board)}/cards"

    by_id = await oauth_http.get(f"{base}/{test_card.id}", headers=reader)
    as_markdown = await oauth_http.get(
        f"{base}/{test_card.id}", params={"format": "markdown"}, headers=reader
    )
    by_prefix = await oauth_http.get(
        f"{base}/resolve", params={"prefix": str(test_card.id)[:8]}, headers=reader
    )

    assert by_id.status_code == 200, by_id.text
    card = by_id.json()
    assert card["id"] == str(test_card.id)
    assert card["title"] == "Test Card"
    assert card["board_id"] == str(test_board.id)
    assert card["column_name"] == "To Do"
    assert not CARD_FIELDS_NEVER_DELEGATED & card.keys()
    assert as_markdown.json()["description"] == "A test card"
    assert by_prefix.json()["id"] == str(test_card.id)


async def test_get_card_of_another_board_through_a_granted_board_is_not_found(
    oauth_http, reader, test_workspace, test_board, unchosen_board, unchosen_card, other_card
):
    import uuid

    base = f"{board_url(test_workspace, test_board)}/cards"
    nonexistent = await oauth_http.get(f"{base}/{uuid.uuid4()}", headers=reader)

    through_granted = await oauth_http.get(f"{base}/{unchosen_card.id}", headers=reader)
    other_tenant = await oauth_http.get(f"{base}/{other_card.id}", headers=reader)
    by_prefix = await oauth_http.get(
        f"{base}/resolve", params={"prefix": str(unchosen_card.id)[:12]}, headers=reader
    )
    on_its_own_board = await oauth_http.get(
        f"{board_url(test_workspace, unchosen_board)}/cards/{unchosen_card.id}",
        headers=reader,
    )

    assert nonexistent.status_code == 404
    for response in (through_granted, other_tenant, on_its_own_board):
        assert response.status_code == 404
        assert response.json() == nonexistent.json()
    assert by_prefix.status_code == 404
    assert str(unchosen_card.id) not in by_prefix.text


async def test_get_card_context_expansion_is_refused(
    oauth_http, reader, test_workspace, test_board, test_card
):
    base = f"{board_url(test_workspace, test_board)}/cards"

    by_id = await oauth_http.get(
        f"{base}/{test_card.id}", params={"include_context": "true"}, headers=reader
    )
    by_prefix = await oauth_http.get(
        f"{base}/resolve",
        params={"prefix": str(test_card.id)[:8], "include_context": "true"},
        headers=reader,
    )

    for response in (by_id, by_prefix):
        assert response.status_code == 403
        assert response.json()["error_code"] == "mcp_context_expansion_unavailable"


async def test_list_notes_is_the_ordinary_notes_on_cards_of_the_board(
    oauth_http,
    db_session,
    reader,
    test_user,
    test_workspace,
    test_board,
    test_card,
    blocked_card,
    unchosen_board,
    unchosen_card,
):
    first = await note_on(db_session, board=test_board, author=test_user, card=test_card, title="First visit")
    second = await note_on(db_session, board=test_board, author=test_user, card=blocked_card, title="Vendor call")
    await note_on(db_session, board=test_board, author=test_user, title="Board-level note")
    await note_on(db_session, board=test_board, author=test_user, card=test_card, title="Runner plan", kind="plan")
    await note_on(db_session, board=test_board, author=test_user, card=test_card, title="Verdict", kind="review_verdict")
    await note_on(db_session, board=unchosen_board, author=test_user, card=unchosen_card, title="Elsewhere")
    base = f"{board_url(test_workspace, test_board)}/notes"

    listed = await oauth_http.get(base, params={"limit": 25}, headers=reader)
    for_one_card = await oauth_http.get(
        base, params={"limit": 25, "card_id": str(blocked_card.id)}, headers=reader
    )
    first_page = await oauth_http.get(base, params={"limit": 1, "offset": 0}, headers=reader)
    structural = await oauth_http.get(
        base, params={"limit": 25, "kinds": ["plan", "review_verdict"]}, headers=reader
    )
    full_bodies = await oauth_http.get(
        base, params={"limit": 25, "summary_only": "false"}, headers=reader
    )

    assert listed.status_code == 200, listed.text
    assert {note["id"] for note in listed.json()} == {str(first.id), str(second.id)}
    # The total counts what this grant can list, never what the board holds.
    assert listed.headers["x-total-count"] == "2"
    assert [note["id"] for note in for_one_card.json()] == [str(second.id)]
    assert for_one_card.headers["x-total-count"] == "1"
    assert len(first_page.json()) == 1
    assert first_page.headers["x-total-count"] == "2"
    assert structural.json() == []
    assert structural.headers["x-total-count"] == "0"
    assert {note["content"] for note in full_bodies.json()} == {
        "Body of First visit",
        "Body of Vendor call",
    }
    for text in ("Board-level note", "Runner plan", "Verdict", "Elsewhere"):
        assert text not in listed.text


async def test_list_notes_of_another_boards_card_is_not_found(
    oauth_http, db_session, reader, test_user, test_workspace, test_board, unchosen_board, unchosen_card
):
    await note_on(db_session, board=unchosen_board, author=test_user, card=unchosen_card, title="Elsewhere")

    through_granted = await oauth_http.get(
        f"{board_url(test_workspace, test_board)}/notes",
        params={"limit": 25, "card_id": str(unchosen_card.id)},
        headers=reader,
    )
    on_its_own_board = await oauth_http.get(
        f"{board_url(test_workspace, unchosen_board)}/notes",
        params={"limit": 25},
        headers=reader,
    )

    assert through_granted.status_code == 404
    assert on_its_own_board.status_code == 404
    assert "Elsewhere" not in through_granted.text + on_its_own_board.text


async def test_get_note_reads_an_ordinary_card_note_only(
    oauth_http,
    db_session,
    reader,
    test_user,
    test_workspace,
    test_board,
    test_card,
    unchosen_board,
    unchosen_card,
):
    import uuid

    readable = await note_on(db_session, board=test_board, author=test_user, card=test_card, title="First visit")
    board_level = await note_on(db_session, board=test_board, author=test_user, title="Board-level note")
    plan = await note_on(db_session, board=test_board, author=test_user, card=test_card, title="Runner plan", kind="plan")
    elsewhere = await note_on(db_session, board=unchosen_board, author=test_user, card=unchosen_card, title="Elsewhere")
    base = f"{board_url(test_workspace, test_board)}/notes"
    nonexistent = await oauth_http.get(f"{base}/{uuid.uuid4()}", headers=reader)

    found = await oauth_http.get(f"{base}/{readable.id}", headers=reader)
    as_markdown = await oauth_http.get(
        f"{base}/{readable.id}", params={"format": "markdown"}, headers=reader
    )
    by_prefix = await oauth_http.get(
        f"{base}/resolve", params={"prefix": str(readable.id)[:8]}, headers=reader
    )

    assert found.status_code == 200, found.text
    note = found.json()
    assert note["id"] == str(readable.id)
    assert note["card_id"] == str(test_card.id)
    assert note["kind"] == "user_note"
    assert "Body of First visit" in as_markdown.json()["content"]
    assert by_prefix.json()["id"] == str(readable.id)
    assert nonexistent.status_code == 404
    for hidden in (board_level, plan, elsewhere):
        by_id = await oauth_http.get(f"{base}/{hidden.id}", headers=reader)
        by_hidden_prefix = await oauth_http.get(
            f"{base}/resolve", params={"prefix": str(hidden.id)[:12]}, headers=reader
        )
        assert by_id.status_code == 404
        assert by_id.json() == nonexistent.json()
        assert by_hidden_prefix.status_code == 404
        assert hidden.title not in by_id.text + by_hidden_prefix.text


async def test_delegated_owner_has_no_operation_they_did_not_consent_to(
    oauth_http, reader, test_workspace, test_board, test_card
):
    """The person owns the workspace. Their read-only connection can still do
    nothing but the declared reads: no other route exists for it."""
    board = board_url(test_workspace, test_board)
    attempts = [
        ("POST", boards_url(test_workspace), {"name": "New board"}),
        ("PATCH", board, {"name": "Renamed"}),
        ("DELETE", board, None),
        # Creating and updating cards are declared writes, refused for want of
        # cards:write: test_delegated_cards.py.
        ("DELETE", f"{board}/cards/{test_card.id}", None),
        ("POST", f"{board}/cards/{test_card.id}/move", {"column_id": str(test_card.column_id)}),
        ("GET", f"/api/delegated/workspaces/{test_workspace.slug}", None),
        ("GET", f"/api/delegated/workspaces/{test_workspace.slug}/members", None),
        ("GET", "/api/delegated/me/api-keys", None),
        ("POST", "/api/delegated/me/api-keys", {"name": "minted"}),
        ("GET", "/api/delegated/me/mcp-connections", None),
        ("GET", f"{board}/definition", None),
        ("GET", f"/api/delegated/workspaces/{test_workspace.slug}/activity", None),
    ]

    for method, path, body in attempts:
        response = await oauth_http.request(method, path, json=body, headers=reader)
        assert response.status_code in (404, 405), (method, path, response.status_code)


async def test_two_connections_of_one_person_each_see_their_own_boards(
    oauth_http, test_user, test_workspace, test_board, unchosen_board
):
    first = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    second = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[unchosen_board],
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    first_headers = await delegated(oauth_http, first["access_token"])
    second_headers = await delegated(oauth_http, second["access_token"])

    first_boards = await oauth_http.get(boards_url(test_workspace), headers=first_headers)
    second_boards = await oauth_http.get(boards_url(test_workspace), headers=second_headers)

    assert [board["id"] for board in first_boards.json()] == [str(test_board.id)]
    assert [board["id"] for board in second_boards.json()] == [str(unchosen_board.id)]


async def test_introspection_names_the_operations_the_grant_may_call(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    read_only = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    with_notes = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "notes:write", "offline_access"],
    )
    reads = [
        "whoami",
        "list_workspaces",
        "list_boards",
        "get_board",
        "search_cards",
        "get_card",
        "list_notes",
        "get_note",
    ]

    assert (await introspect(oauth_http, read_only["access_token"]))["operations"] == reads
    assert (await introspect(oauth_http, with_notes["access_token"]))["operations"] == [
        *reads,
        "create_note",
    ]

    await db_session.execute(
        update(WorkspaceMember)
        .where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
        .values(role=WorkspaceRole.viewer)
    )
    assert (await introspect(oauth_http, with_notes["access_token"]))["operations"] == reads


async def first_board_read(oauth_http, user) -> str | None:
    [connection] = (
        await oauth_http.get("/api/me/mcp-connections", headers=signed_in(user))
    ).json()
    return connection["first_board_read_at"]


async def test_first_board_read_marks_the_connection_as_doing_useful_work(
    oauth_http, reader, test_user, test_workspace, test_board, unchosen_board, test_card
):
    """Consenting and holding tokens is not yet working: the connection is
    verified by its first successful read of a board it was granted."""
    assert await first_board_read(oauth_http, test_user) is None

    # Identity and listings say nothing about a board being readable.
    await oauth_http.get("/api/delegated/me", headers=reader)
    await oauth_http.get("/api/delegated/workspaces", headers=reader)
    await oauth_http.get(boards_url(test_workspace), headers=reader)
    # A refused read is not a read.
    await oauth_http.get(board_url(test_workspace, unchosen_board), headers=reader)
    assert await first_board_read(oauth_http, test_user) is None

    await oauth_http.get(board_url(test_workspace, test_board), headers=reader)
    first = await first_board_read(oauth_http, test_user)
    assert first is not None

    await oauth_http.get(
        f"{board_url(test_workspace, test_board)}/cards/{test_card.id}", headers=reader
    )
    assert await first_board_read(oauth_http, test_user) == first


@pytest.mark.parametrize(
    "path",
    ["", "/cards/search", "/cards/{card}", "/notes?limit=5"],
)
async def test_any_board_scoped_read_counts_as_the_first_read(
    oauth_http, reader, test_user, test_workspace, test_board, test_card, path
):
    url = board_url(test_workspace, test_board) + path.format(card=test_card.id)

    assert (await oauth_http.get(url, headers=reader)).status_code == 200

    assert await first_board_read(oauth_http, test_user) is not None


async def test_delegated_calls_leave_a_technical_record_without_content(
    oauth_http, db_session, reader, test_user, test_workspace, test_board, test_card, caplog
):
    import logging

    await note_on(
        db_session, board=test_board, author=test_user, card=test_card,
        title="Salary review", content="Confidential body text",
    )
    with caplog.at_level(logging.INFO, logger="app"):
        found = await oauth_http.get(
            f"{board_url(test_workspace, test_board)}/notes",
            params={"limit": 5, "summary_only": "false", "q": "Salary"},
            headers=reader,
        )
        missing = await oauth_http.get(
            f"{boards_url(test_workspace)}/no-such-board", headers=reader
        )
    [connection] = (
        await oauth_http.get("/api/me/mcp-connections", headers=signed_in(test_user))
    ).json()
    grant_id = connection["id"]

    assert found.status_code == 200 and missing.status_code == 404
    # The backend's own records; this test's HTTP client logs its requests too.
    records = [
        record.getMessage() for record in caplog.records if record.name.startswith("app.")
    ]
    listed = next(line for line in records if "operation=list_notes" in line)
    refused = next(line for line in records if "operation=get_board" in line)
    for line in (listed, refused):
        assert f"grant={grant_id}" in line
        assert f"user={test_user.id}" in line
        assert "client=agent.example" in line
    assert "status=200" in listed
    assert "status=404" in refused
    everything = "\n".join(records)
    for private in ("Salary", "Confidential", "no-such-board", reader[DELEGATION_HEADER]):
        assert private not in everything
