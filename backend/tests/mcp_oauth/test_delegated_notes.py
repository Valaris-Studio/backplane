# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The one thing a remote MCP grant can write: an ordinary note on a card of a
granted board, as the person, exactly once per intention."""

import uuid

import pytest
from sqlalchemy import delete, func, select, update

from app.models.activity import Activity
from app.models.notes.note import Note
from app.models.workspace import WorkspaceMember, WorkspaceRole
from tests.mcp_oauth.conftest import (
    HOSTED_CLIENT_ID,
    HOSTED_REDIRECT_URI,
    connect,
    delegated,
    signed_in,
)

WRITE_SCOPES = ["boards:read", "notes:write", "offline_access"]


def notes_url(workspace, board) -> str:
    return f"/api/delegated/workspaces/{workspace.slug}/boards/{board.id}/notes"


def note_body(card, **overrides) -> dict:
    body = {
        "title": "Left from my phone",
        "content": "The vendor called back. **Unblocked.**",
        "card_id": str(card.id),
        "client_request_id": str(uuid.uuid4()),
    }
    body.update(overrides)
    return {key: value for key, value in body.items() if value is not None}


async def note_count(db_session) -> int:
    return await db_session.scalar(select(func.count(Note.id)))


@pytest.fixture
async def writer(oauth_http, test_user, test_workspace, test_board):
    tokens = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=WRITE_SCOPES,
    )
    return await delegated(oauth_http, tokens["access_token"])


@pytest.fixture
async def reader(oauth_http, test_user, test_workspace, test_board):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    return await delegated(oauth_http, tokens["access_token"])


async def test_create_note_is_an_ordinary_note_by_the_person_on_the_card(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_card
):
    response = await oauth_http.post(
        notes_url(test_workspace, test_board), json=note_body(test_card), headers=writer
    )

    assert response.status_code == 201, response.text
    created = response.json()
    assert created["title"] == "Left from my phone"
    assert created["board_id"] == str(test_board.id)
    assert created["card_id"] == str(test_card.id)
    assert created["kind"] == "user_note"
    stored = await db_session.get(Note, uuid.UUID(created["id"]))
    assert stored.created_by == test_user.id
    assert stored.author_principal_kind == "user"
    assert stored.author_agent_id is None
    assert stored.pinned is False
    assert stored.kind == "user_note"
    # The person sees it where they see every other note on that card.
    in_the_app = await oauth_http.get(
        f"/api/workspaces/{test_workspace.slug}/boards/{test_board.id}/notes/{created['id']}",
        headers=signed_in(test_user),
    )
    assert in_the_app.status_code == 200
    assert in_the_app.json()["card_id"] == str(test_card.id)


async def test_create_note_activity_names_the_person_and_the_client(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_card
):
    response = await oauth_http.post(
        notes_url(test_workspace, test_board), json=note_body(test_card), headers=writer
    )
    note_id = uuid.UUID(response.json()["id"])

    recorded = (
        await db_session.execute(select(Activity).where(Activity.entity_id == note_id))
    ).scalar_one()

    assert recorded.actor_id == test_user.id
    assert recorded.agent_id is None
    assert recorded.via_api_key == "Example CLI Agent (remote MCP)"
    assert recorded.board_id == test_board.id


async def test_create_note_needs_the_note_scope(
    oauth_http, db_session, reader, test_workspace, test_board, test_card
):
    response = await oauth_http.post(
        notes_url(test_workspace, test_board), json=note_body(test_card), headers=reader
    )

    assert response.status_code == 403
    assert response.json()["error_code"] == "insufficient_scope"
    assert response.json()["error_params"] == {"scope": "notes:write"}
    assert await note_count(db_session) == 0


async def test_create_note_follows_the_persons_current_role(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_card
):
    await db_session.execute(
        update(WorkspaceMember)
        .where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
        .values(role=WorkspaceRole.viewer)
    )

    response = await oauth_http.post(
        notes_url(test_workspace, test_board), json=note_body(test_card), headers=writer
    )

    assert response.status_code == 403
    assert response.json()["error_code"] == "insufficient_scope"
    assert await note_count(db_session) == 0


@pytest.mark.parametrize(
    ("overrides", "error_code"),
    [
        ({"client_request_id": None}, "mcp_note_request_id_required"),
        ({"client_request_id": "not-a-uuid"}, "mcp_note_request_id_required"),
        ({"card_id": None}, "mcp_note_card_required"),
    ],
)
async def test_create_note_refuses_before_writing_when_the_intention_is_incomplete(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, overrides, error_code
):
    response = await oauth_http.post(
        notes_url(test_workspace, test_board),
        json=note_body(test_card, **overrides),
        headers=writer,
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == error_code
    # The refusal says what to send, so an agent can correct itself.
    assert "client_request_id" in response.json()["detail"] or "card_id" in response.json()["detail"]
    assert await note_count(db_session) == 0


@pytest.mark.parametrize(
    "smuggled",
    [
        {"pinned": True},
        {"kind": "plan"},
        {"kind": "review_verdict"},
        {"excerpt_source": {"workspace_id": str(uuid.uuid4()), "session_id": str(uuid.uuid4()), "items": []}},
        {"source_execution_id": str(uuid.uuid4())},
        {"board_id": str(uuid.uuid4())},
        {"findings": []},
    ],
)
async def test_create_note_accepts_nothing_beyond_an_ordinary_note(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, smuggled
):
    response = await oauth_http.post(
        notes_url(test_workspace, test_board),
        json=note_body(test_card, **smuggled),
        headers=writer,
    )

    assert response.status_code == 422
    assert await note_count(db_session) == 0


async def test_create_note_destination_must_be_a_card_of_a_granted_board(
    oauth_http,
    db_session,
    writer,
    test_workspace,
    test_board,
    test_card,
    unchosen_board,
    unchosen_card,
    other_board,
    other_card,
):
    nonexistent_card = await oauth_http.post(
        notes_url(test_workspace, test_board),
        json=note_body(test_card, card_id=str(uuid.uuid4())),
        headers=writer,
    )
    attempts = [
        # A card of another board named under a granted board.
        await oauth_http.post(
            notes_url(test_workspace, test_board),
            json=note_body(unchosen_card),
            headers=writer,
        ),
        await oauth_http.post(
            notes_url(test_workspace, test_board), json=note_body(other_card), headers=writer
        ),
        # The other board itself.
        await oauth_http.post(
            notes_url(test_workspace, unchosen_board),
            json=note_body(unchosen_card),
            headers=writer,
        ),
        await oauth_http.post(
            notes_url(test_workspace, other_board), json=note_body(other_card), headers=writer
        ),
    ]

    assert nonexistent_card.status_code == 404
    for response in attempts:
        assert response.status_code == 404
        assert response.json()["error_code"] == nonexistent_card.json()["error_code"]
        assert "unchosen" not in response.text.lower()
    assert await note_count(db_session) == 0


async def test_create_note_retried_with_the_same_key_is_the_same_note(
    oauth_http, db_session, writer, test_workspace, test_board, test_card
):
    body = note_body(test_card)

    first = await oauth_http.post(notes_url(test_workspace, test_board), json=body, headers=writer)
    retry = await oauth_http.post(notes_url(test_workspace, test_board), json=body, headers=writer)

    assert first.status_code == 201
    assert retry.status_code == 200
    assert retry.json()["id"] == first.json()["id"]
    assert await note_count(db_session) == 1


async def test_create_note_same_key_with_a_different_intention_is_a_conflict(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, blocked_card
):
    body = note_body(test_card)
    await oauth_http.post(notes_url(test_workspace, test_board), json=body, headers=writer)

    other_content = await oauth_http.post(
        notes_url(test_workspace, test_board),
        json={**body, "content": "Something else entirely"},
        headers=writer,
    )
    other_title = await oauth_http.post(
        notes_url(test_workspace, test_board),
        json={**body, "title": "Another title"},
        headers=writer,
    )
    other_card = await oauth_http.post(
        notes_url(test_workspace, test_board),
        json={**body, "card_id": str(blocked_card.id)},
        headers=writer,
    )

    for response in (other_content, other_title, other_card):
        assert response.status_code == 409
        assert response.json()["error_code"] == "client_request_conflict"
    assert await note_count(db_session) == 1


async def test_create_note_different_keys_allow_identical_notes(
    oauth_http, db_session, writer, test_workspace, test_board, test_card
):
    first = await oauth_http.post(
        notes_url(test_workspace, test_board), json=note_body(test_card), headers=writer
    )
    second = await oauth_http.post(
        notes_url(test_workspace, test_board), json=note_body(test_card), headers=writer
    )

    assert first.status_code == 201
    assert second.status_code == 201
    assert first.json()["id"] != second.json()["id"]
    assert await note_count(db_session) == 2


async def test_create_note_key_belongs_to_one_connection(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_card
):
    """Another connection of the same person reusing a key by coincidence is
    its own intention, never a replay of this one's note."""
    other_connection = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=WRITE_SCOPES,
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    other_writer = await delegated(oauth_http, other_connection["access_token"])
    body = note_body(test_card)

    mine = await oauth_http.post(notes_url(test_workspace, test_board), json=body, headers=writer)
    theirs = await oauth_http.post(
        notes_url(test_workspace, test_board), json=body, headers=other_writer
    )

    assert mine.status_code == 201
    assert theirs.status_code == 201
    assert mine.json()["id"] != theirs.json()["id"]


async def test_create_note_retry_after_the_note_was_deleted_does_not_write_again(
    oauth_http, db_session, writer, test_workspace, test_board, test_card
):
    body = note_body(test_card)
    first = await oauth_http.post(notes_url(test_workspace, test_board), json=body, headers=writer)
    await db_session.execute(delete(Note).where(Note.id == uuid.UUID(first.json()["id"])))

    retry = await oauth_http.post(notes_url(test_workspace, test_board), json=body, headers=writer)

    assert retry.status_code == 410
    assert await note_count(db_session) == 0


async def test_create_note_retry_after_losing_access_reveals_nothing(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_card
):
    body = note_body(test_card)
    first = await oauth_http.post(notes_url(test_workspace, test_board), json=body, headers=writer)
    assert first.status_code == 201

    await db_session.execute(
        update(WorkspaceMember)
        .where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
        .values(role=WorkspaceRole.viewer)
    )
    as_viewer = await oauth_http.post(notes_url(test_workspace, test_board), json=body, headers=writer)

    [connection] = (
        await oauth_http.get("/api/me/mcp-connections", headers=signed_in(test_user))
    ).json()
    await oauth_http.delete(
        f"/api/me/mcp-connections/{connection['id']}", headers=signed_in(test_user)
    )
    after_revocation = await oauth_http.post(
        notes_url(test_workspace, test_board), json=body, headers=writer
    )

    assert as_viewer.status_code == 403
    assert first.json()["id"] not in as_viewer.text
    assert after_revocation.status_code == 401
    assert first.json()["id"] not in after_revocation.text


async def test_create_note_on_a_frozen_board_keeps_the_boards_rule(
    oauth_http, db_session, writer, test_workspace, test_board, test_card
):
    test_board.is_frozen = True
    await db_session.flush()

    response = await oauth_http.post(
        notes_url(test_workspace, test_board), json=note_body(test_card), headers=writer
    )

    assert response.status_code == 409
    assert response.json()["error_code"] == "board_frozen"
    assert await note_count(db_session) == 0


async def test_excerpt_saves_keep_their_own_receipts(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_card
):
    """A delegated note's key lives beside, not inside, the person's own
    excerpt receipts: the same UUID used for both never collides."""
    from app.models.notes.save_receipt import NoteSaveReceipt

    body = note_body(test_card)
    created = await oauth_http.post(notes_url(test_workspace, test_board), json=body, headers=writer)

    assert created.status_code == 201
    excerpt_receipts = await db_session.scalar(select(func.count(NoteSaveReceipt.id)))
    assert excerpt_receipts == 0
