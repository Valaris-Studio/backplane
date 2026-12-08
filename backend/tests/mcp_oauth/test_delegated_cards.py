# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Card writes through a remote MCP grant: create, update, move and taking
part, on the granted boards only, as the person, and safe to retry."""

import hashlib
import json
import uuid
from collections import Counter
from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import delete, func, select, update

from app.core.auth import caller_is_agent, current_agent_id, current_mcp_grant_id
from app.models.activity import Activity, ActivityAction
from app.models.kanban.card import Card, CardParticipant
from app.models.kanban.column import Column, ColumnType
from app.models.workspace import WorkspaceMember, WorkspaceRole
from app.repositories.kanban.card import CardRepository
from app.services.mcp_oauth.delegated import note_fingerprint
from tests.mcp_oauth.conftest import (
    CLI_CLIENT_ID,
    CLI_REDIRECT_URI,
    HOSTED_CLIENT_ID,
    HOSTED_REDIRECT_URI,
    approve,
    connect,
    delegated,
    exchange_code,
    explicit,
    grant_id_of,
    query_of,
    reshape_grant,
    signed_in,
    start_authorization,
)

CARD_SCOPES = ["boards:read", "cards:write", "offline_access"]
CHANNEL = "Example CLI Agent (remote MCP)"
HUMAN_LANDING = {
    "version": 1,
    "landing_actor": "human",
    "landing_methods": ["external"],
}


async def connect_card_writer(
    http,
    user,
    *,
    workspace,
    boards,
    client_id: str = CLI_CLIENT_ID,
    redirect_uri: str = CLI_REDIRECT_URI,
) -> dict:
    started = await start_authorization(
        http,
        client_id=client_id,
        redirect_uri=redirect_uri,
        scope="boards:read notes:write cards:write offline_access",
    )
    consent = await approve(
        http, started, user, workspace=workspace, boards=boards, scopes=CARD_SCOPES
    )
    assert consent.status_code == 200, consent.text
    exchanged = await exchange_code(
        http, started, query_of(consent.json()["redirect_to"])["code"]
    )
    assert exchanged.status_code == 200, exchanged.text
    return exchanged.json()


def board_url(workspace, board) -> str:
    board_ref = board if isinstance(board, str) else str(board.id)
    return f"/api/delegated/workspaces/{workspace.slug}/boards/{board_ref}"


def cards_url(workspace, board) -> str:
    return f"{board_url(workspace, board)}/cards"


def card_url(workspace, board, card_id) -> str:
    return f"{cards_url(workspace, board)}/{card_id}"


def move_url(workspace, board, card_id) -> str:
    return f"{card_url(workspace, board, card_id)}/move"


def participation_url(workspace, board, card_id) -> str:
    return f"{card_url(workspace, board, card_id)}/participants/me"


def new_card(column_id, **overrides) -> dict:
    body = {
        "title": "Call the vendor back",
        "column_id": str(column_id),
        "description": "They asked for the **signed** quote.",
        "priority": "high",
        "client_request_id": str(uuid.uuid4()),
    }
    body.update(overrides)
    return {key: value for key, value in body.items() if value is not None}


async def cards_on(db_session, board) -> int:
    return await db_session.scalar(
        select(func.count(Card.id)).where(Card.board_id == board.id)
    )


async def actions_on(db_session, card_id) -> Counter:
    recorded = await db_session.scalars(
        select(Activity.action).where(Activity.entity_id == uuid.UUID(str(card_id)))
    )
    return Counter(action.value for action in recorded.all())


async def participants_of(db_session, card) -> list[CardParticipant]:
    rows = await db_session.scalars(
        select(CardParticipant)
        .where(CardParticipant.card_id == card.id)
        .execution_options(populate_existing=True)
    )
    return list(rows.all())


async def stored(db_session, card) -> Card:
    return await db_session.scalar(
        select(Card).where(Card.id == card.id).execution_options(populate_existing=True)
    )


async def set_role(db_session, workspace, user, role: WorkspaceRole) -> None:
    await db_session.execute(
        update(WorkspaceMember)
        .where(
            WorkspaceMember.workspace_id == workspace.id,
            WorkspaceMember.user_id == user.id,
        )
        .values(role=role)
    )


def every_card_write(workspace, board, card_id, column_id) -> list[tuple]:
    return [
        ("POST", cards_url(workspace, board), new_card(column_id)),
        ("PATCH", card_url(workspace, board, card_id), {"title": "Renamed"}),
        (
            "PATCH",
            move_url(workspace, board, card_id),
            {"column_id": str(column_id), "position": 9000.0},
        ),
        ("PUT", participation_url(workspace, board, card_id), {"role": "hero"}),
    ]


@pytest.fixture
async def writer(oauth_http, test_user, test_workspace, test_board):
    tokens = await connect_card_writer(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    return await delegated(oauth_http, tokens["access_token"])


@pytest.fixture
async def done_column(db_session, test_board) -> Column:
    column = Column(
        board_id=test_board.id,
        name="Done",
        position=4096.0,
        column_type=ColumnType.done,
    )
    db_session.add(column)
    await db_session.flush()
    return column


@pytest.fixture
async def two_workspaces(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    """One connection reaching the person's own workspace and Beta, where
    they are a plain member."""
    tokens = await connect_card_writer(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    await reshape_grant(
        db_session,
        await grant_id_of(oauth_http, tokens["access_token"]),
        explicit(test_workspace, test_board),
        explicit(beta_workspace, beta_board),
        scopes=CARD_SCOPES,
    )
    return await delegated(oauth_http, tokens["access_token"])


# --- scope and role ---------------------------------------------------------


async def test_card_writes_need_the_card_scope_whatever_the_path_names(
    oauth_http,
    db_session,
    test_user,
    test_workspace,
    test_board,
    test_column,
    test_card,
    other_workspace,
    other_board,
    other_card,
):
    read_only = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    notes_only = await connect(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        scopes=["boards:read", "notes:write", "offline_access"],
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    attempts = [
        *every_card_write(test_workspace, test_board, test_card.id, test_column.id),
        *every_card_write(
            other_workspace, other_board, other_card.id, other_card.column_id
        ),
    ]

    for tokens in (read_only, notes_only):
        headers = await delegated(oauth_http, tokens["access_token"])
        for method, path, body in attempts:
            response = await oauth_http.request(
                method, path, json=body, headers=headers
            )
            assert response.status_code == 403, (method, path, response.text)
            assert response.json()["error_code"] == "insufficient_scope"
            assert response.json()["error_params"] == {"scope": "cards:write"}

    assert await cards_on(db_session, test_board) == 1
    assert (await stored(db_session, test_card)).title == "Test Card"
    assert await participants_of(db_session, test_card) == []


async def test_card_writes_follow_the_persons_role_in_each_workspace(
    oauth_http,
    db_session,
    two_workspaces,
    test_user,
    test_workspace,
    test_board,
    test_column,
    beta_workspace,
    beta_board,
    beta_card,
):
    await set_role(db_session, beta_workspace, test_user, WorkspaceRole.viewer)

    in_beta = [
        await oauth_http.request(method, path, json=body, headers=two_workspaces)
        for method, path, body in every_card_write(
            beta_workspace, beta_board, beta_card.id, beta_card.column_id
        )
    ]
    beta_read = await oauth_http.get(
        board_url(beta_workspace, beta_board), headers=two_workspaces
    )
    in_default = await oauth_http.post(
        cards_url(test_workspace, test_board),
        json=new_card(test_column.id),
        headers=two_workspaces,
    )
    workspaces = (
        await oauth_http.get("/api/delegated/workspaces", headers=two_workspaces)
    ).json()

    for response in in_beta:
        assert response.status_code == 403, response.text
        assert response.json()["error_code"] == "insufficient_scope"
        assert response.json()["error_params"] == {
            "scope": "cards:write",
            "reason": "role",
        }
    assert beta_read.status_code == 200
    assert in_default.status_code == 201, in_default.text
    assert {here["slug"]: here["permissions"] for here in workspaces} == {
        "beta": ["boards:read"],
        "default": ["boards:read", "cards:write"],
    }
    assert await cards_on(db_session, beta_board) == 1


def test_a_remote_connection_counts_as_an_agent_for_the_done_gates():
    assert not caller_is_agent()

    grant_marker = current_mcp_grant_id.set(uuid.uuid4())
    try:
        assert caller_is_agent()
    finally:
        current_mcp_grant_id.reset(grant_marker)
    agent_marker = current_agent_id.set(uuid.uuid4())
    try:
        assert caller_is_agent()
    finally:
        current_agent_id.reset(agent_marker)

    assert not caller_is_agent()


# --- what a write is, and who it is by -------------------------------------


async def test_create_card_is_an_ordinary_card_by_the_person(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_column
):
    response = await oauth_http.post(
        cards_url(test_workspace, test_board),
        json=new_card(
            test_column.id,
            status="Waiting",
            labels=["vendor"],
            due_date="2026-12-24",
            card_type="bug",
        ),
        headers=writer,
    )

    assert response.status_code == 201, response.text
    created = response.json()
    assert created["title"] == "Call the vendor back"
    assert created["board_id"] == str(test_board.id)
    assert created["column_id"] == str(test_column.id)
    assert created["column_name"] == "To Do"
    assert created["status"] == "Waiting"
    card = await db_session.get(Card, uuid.UUID(created["id"]))
    assert card.created_by == test_user.id
    assert card.priority.value == "high"
    assert card.card_type.value == "bug"
    assert card.labels == ["vendor"]
    assert card.due_date.isoformat() == "2026-12-24"
    assert card.completion_mode == "source"
    assert card.git_repo_slug is None
    assert card.pr_url is None
    # Stored the way every other card description is.
    assert json.loads(card.description)["type"] == "doc"
    in_the_app = await oauth_http.get(
        f"/api/workspaces/{test_workspace.slug}/boards/{test_board.id}/cards/{created['id']}",
        headers=signed_in(test_user),
    )
    assert in_the_app.status_code == 200


async def test_card_writes_on_a_board_named_by_slug_answer_with_its_id(
    oauth_http, db_session, writer, test_workspace, test_board, test_column, test_card
):
    by_slug = test_board.slug

    created = await oauth_http.post(
        cards_url(test_workspace, by_slug),
        json=new_card(test_column.id),
        headers=writer,
    )
    updated = await oauth_http.patch(
        card_url(test_workspace, by_slug, test_card.id),
        json={"title": "Renamed"},
        headers=writer,
    )
    moved = await oauth_http.patch(
        move_url(test_workspace, by_slug, test_card.id),
        json={"column_id": str(test_column.id), "position": 9000.0},
        headers=writer,
    )
    joined = await oauth_http.put(
        participation_url(test_workspace, by_slug, test_card.id),
        json={"role": "hero"},
        headers=writer,
    )

    assert created.status_code == 201, created.text
    assert created.json()["board_id"] == str(test_board.id)
    assert updated.json()["card"]["board_id"] == str(test_board.id)
    assert moved.json()["card"]["board_id"] == str(test_board.id)
    assert joined.json()["board_id"] == str(test_board.id)


async def test_card_writes_are_recorded_as_the_person_through_the_client(
    oauth_http,
    db_session,
    writer,
    test_user,
    test_workspace,
    test_board,
    test_column,
    done_column,
):
    created = await oauth_http.post(
        cards_url(test_workspace, test_board),
        json=new_card(test_column.id),
        headers=writer,
    )
    card_id = created.json()["id"]

    updated = await oauth_http.patch(
        card_url(test_workspace, test_board, card_id),
        json={"title": "Vendor called back"},
        headers=writer,
    )
    moved = await oauth_http.patch(
        move_url(test_workspace, test_board, card_id),
        json={"column_id": str(done_column.id)},
        headers=writer,
    )
    joined = await oauth_http.put(
        participation_url(test_workspace, test_board, card_id),
        json={"role": "hero"},
        headers=writer,
    )

    assert [updated.status_code, moved.status_code, joined.status_code] == [
        200,
        200,
        201,
    ]
    recorded = (
        await db_session.scalars(
            select(Activity).where(Activity.entity_id == uuid.UUID(card_id))
        )
    ).all()
    assert Counter(activity.action for activity in recorded) == {
        ActivityAction.created: 1,
        ActivityAction.updated: 2,
        ActivityAction.moved: 1,
    }
    for activity in recorded:
        assert activity.actor_id == test_user.id
        assert activity.agent_id is None
        assert activity.via_api_key == CHANNEL
        assert activity.board_id == test_board.id
        assert activity.workspace_id == test_workspace.id


@pytest.mark.parametrize(
    "smuggled",
    [
        {"pr_url": "https://github.com/example/repo/pull/1"},
        {"branch_name": "feat/vendor"},
        {"git_repo_slug": "test-repo"},
        {"completion_mode": "evidence_only"},
        {"user_id": "00000000-0000-4000-8000-000000000001"},
        {"agent_id": "00000000-0000-4000-8000-000000000002"},
        {"pipeline_role": "implementer"},
        {"board_id": "00000000-0000-4000-8000-000000000003"},
    ],
)
async def test_card_writes_accept_nothing_beyond_their_own_fields(
    oauth_http,
    db_session,
    writer,
    test_workspace,
    test_board,
    test_column,
    test_card,
    smuggled,
):
    attempts = [
        await oauth_http.request(
            method, path, json={**body, **smuggled}, headers=writer
        )
        for method, path, body in every_card_write(
            test_workspace, test_board, test_card.id, test_column.id
        )
    ]

    for response in attempts:
        assert response.status_code == 422, response.text
    assert await cards_on(db_session, test_board) == 1
    card = await stored(db_session, test_card)
    assert (card.title, card.position, card.pr_url, card.branch_name) == (
        "Test Card",
        1024.0,
        None,
        None,
    )
    assert await participants_of(db_session, test_card) == []


# --- isolation --------------------------------------------------------------


async def test_card_writes_outside_the_granted_boards_are_not_found(
    oauth_http,
    db_session,
    writer,
    test_workspace,
    test_board,
    test_column,
    test_card,
    unchosen_board,
    unchosen_card,
    other_workspace,
    other_board,
    other_card,
):
    nowhere = await oauth_http.patch(
        card_url(test_workspace, test_board, uuid.uuid4()),
        json={"title": "Renamed"},
        headers=writer,
    )
    granted = (test_workspace, test_board)
    attempts = {
        "random board": every_card_write(
            test_workspace, str(uuid.uuid4()), test_card.id, test_column.id
        ),
        "unchosen board": every_card_write(
            test_workspace, unchosen_board, unchosen_card.id, unchosen_card.column_id
        ),
        "unchosen card under a granted board": every_card_write(
            *granted, unchosen_card.id, test_column.id
        )[1:],
        "unchosen column under a granted board": every_card_write(
            *granted, test_card.id, unchosen_card.column_id
        )[:3:2],
        "another tenant": every_card_write(
            other_workspace, other_board, other_card.id, other_card.column_id
        ),
        "another tenant's board under a granted slug": every_card_write(
            test_workspace, other_board, other_card.id, other_card.column_id
        ),
        "another tenant's card under a granted board": every_card_write(
            *granted, other_card.id, test_column.id
        )[1:],
        "another tenant's column under a granted board": every_card_write(
            *granted, test_card.id, other_card.column_id
        )[:3:2],
        "random column": every_card_write(*granted, test_card.id, uuid.uuid4())[:3:2],
    }

    assert nowhere.status_code == 404
    for label, writes in attempts.items():
        for method, path, body in writes:
            response = await oauth_http.request(method, path, json=body, headers=writer)
            assert response.status_code == 404, (label, method, response.text)
            assert response.json() == nowhere.json(), (label, method)
    for board, count in ((test_board, 1), (unchosen_board, 1), (other_board, 1)):
        assert await cards_on(db_session, board) == count
    for card, column_id in (
        (test_card, test_column.id),
        (unchosen_card, unchosen_card.column_id),
        (other_card, other_card.column_id),
    ):
        current = await stored(db_session, card)
        assert (current.column_id, current.position) == (column_id, 1024.0)
        assert current.title != "Renamed"
        assert await participants_of(db_session, card) == []


async def test_a_granted_board_is_written_only_under_its_own_workspace(
    oauth_http,
    db_session,
    two_workspaces,
    test_workspace,
    test_board,
    test_column,
    test_card,
    beta_workspace,
    beta_board,
    beta_card,
):
    nowhere = await oauth_http.post(
        cards_url(beta_workspace, str(uuid.uuid4())),
        json=new_card(beta_card.column_id),
        headers=two_workspaces,
    )
    attempts = [
        *every_card_write(beta_workspace, test_board, test_card.id, test_column.id),
        *every_card_write(
            test_workspace, beta_board, beta_card.id, beta_card.column_id
        ),
        # Both boards are granted, yet neither reaches into the other.
        *every_card_write(test_workspace, test_board, beta_card.id, test_column.id)[1:],
        *every_card_write(
            test_workspace, test_board, test_card.id, beta_card.column_id
        )[:3:2],
        *every_card_write(beta_workspace, beta_board, beta_card.id, test_column.id)[
            :3:2
        ],
    ]

    assert nowhere.status_code == 404
    for method, path, body in attempts:
        response = await oauth_http.request(
            method, path, json=body, headers=two_workspaces
        )
        assert response.status_code == 404, (method, path, response.text)
        assert response.json() == nowhere.json()
    assert await cards_on(db_session, test_board) == 1
    assert await cards_on(db_session, beta_board) == 1
    assert (await stored(db_session, test_card)).column_id == test_column.id
    assert (await stored(db_session, beta_card)).column_id == beta_card.column_id


async def test_one_request_id_names_one_card_across_the_workspaces_of_a_grant(
    oauth_http,
    db_session,
    two_workspaces,
    test_workspace,
    test_board,
    test_column,
    beta_workspace,
    beta_board,
    beta_card,
):
    key = str(uuid.uuid4())

    in_default = await oauth_http.post(
        cards_url(test_workspace, test_board),
        json=new_card(test_column.id, client_request_id=key),
        headers=two_workspaces,
    )
    in_beta = await oauth_http.post(
        cards_url(beta_workspace, beta_board),
        json=new_card(beta_card.column_id, client_request_id=key),
        headers=two_workspaces,
    )

    assert in_default.status_code == 201
    assert in_beta.status_code == 409
    assert in_beta.json()["error_code"] == "client_request_conflict"
    assert in_default.json()["id"] not in in_beta.text
    assert await cards_on(db_session, beta_board) == 1


# --- create_card: exactly once ----------------------------------------------


async def test_create_card_retried_with_the_same_key_is_the_same_card(
    oauth_http, db_session, writer, test_workspace, test_board, test_column
):
    body = new_card(test_column.id)

    first = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )
    retry = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )

    assert first.status_code == 201
    assert retry.status_code == 200
    assert retry.json()["id"] == first.json()["id"]
    assert await cards_on(db_session, test_board) == 1
    assert await actions_on(db_session, first.json()["id"]) == {"created": 1}


async def test_create_card_retry_answers_with_the_card_as_it_is_now(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_column
):
    body = new_card(test_column.id)
    first = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )
    renamed = await oauth_http.patch(
        f"/api/workspaces/{test_workspace.slug}/boards/{test_board.id}/cards/{first.json()['id']}",
        json={"title": "Renamed by the person", "status": "Waiting"},
        headers=signed_in(test_user),
    )
    assert renamed.status_code == 200, renamed.text

    retry = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )

    assert retry.status_code == 200
    assert retry.json()["title"] == "Renamed by the person"
    assert retry.json()["status"] == "Waiting"


async def test_create_card_same_key_with_a_different_intention_is_a_conflict(
    oauth_http, db_session, writer, test_workspace, test_board, test_column, done_column
):
    body = new_card(test_column.id)
    await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )
    different = [
        {"title": "Another title"},
        {"description": "Something else entirely"},
        {"priority": "low"},
        {"card_type": "bug"},
        {"status": "Waiting"},
        {"labels": ["vendor"]},
        {"due_date": "2027-01-04"},
        {"column_id": str(done_column.id)},
    ]

    for changed in different:
        response = await oauth_http.post(
            cards_url(test_workspace, test_board),
            json={**body, **changed},
            headers=writer,
        )
        assert response.status_code == 409, changed
        assert response.json()["error_code"] == "client_request_conflict"
    assert await cards_on(db_session, test_board) == 1


async def test_create_card_different_keys_allow_identical_cards(
    oauth_http, db_session, writer, test_workspace, test_board, test_column
):
    first = await oauth_http.post(
        cards_url(test_workspace, test_board),
        json=new_card(test_column.id),
        headers=writer,
    )
    second = await oauth_http.post(
        cards_url(test_workspace, test_board),
        json=new_card(test_column.id),
        headers=writer,
    )

    assert [first.status_code, second.status_code] == [201, 201]
    assert first.json()["id"] != second.json()["id"]


async def test_create_card_key_belongs_to_one_connection(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_column
):
    other_connection = await connect_card_writer(
        oauth_http,
        test_user,
        workspace=test_workspace,
        boards=[test_board],
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )
    other_writer = await delegated(oauth_http, other_connection["access_token"])
    body = new_card(test_column.id)

    mine = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )
    theirs = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=other_writer
    )

    assert [mine.status_code, theirs.status_code] == [201, 201]
    assert mine.json()["id"] != theirs.json()["id"]


@pytest.mark.parametrize("request_id", [None, "", "not-a-uuid"])
async def test_create_card_without_a_usable_request_id_writes_nothing(
    oauth_http, db_session, writer, test_workspace, test_board, test_column, request_id
):
    response = await oauth_http.post(
        cards_url(test_workspace, test_board),
        json=new_card(test_column.id, client_request_id=request_id),
        headers=writer,
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "mcp_card_request_id_required"
    # The refusal says what to send, so an agent can correct itself.
    assert "client_request_id" in response.json()["detail"]
    assert await cards_on(db_session, test_board) == 0


async def test_create_card_retry_after_the_card_was_deleted_does_not_write_again(
    oauth_http, db_session, writer, test_workspace, test_board, test_column
):
    body = new_card(test_column.id)
    first = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )
    await db_session.execute(
        delete(Card).where(Card.id == uuid.UUID(first.json()["id"]))
    )

    retry = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )

    assert retry.status_code == 410
    assert await cards_on(db_session, test_board) == 0


async def test_create_card_retry_after_losing_access_reveals_nothing(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_column
):
    body = new_card(test_column.id)
    first = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )
    assert first.status_code == 201

    await set_role(db_session, test_workspace, test_user, WorkspaceRole.viewer)
    as_viewer = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )
    await set_role(db_session, test_workspace, test_user, WorkspaceRole.owner)
    [connection] = (
        await oauth_http.get("/api/me/mcp-connections", headers=signed_in(test_user))
    ).json()
    await oauth_http.delete(
        f"/api/me/mcp-connections/{connection['id']}", headers=signed_in(test_user)
    )
    after_revocation = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )

    assert as_viewer.status_code == 403
    assert first.json()["id"] not in as_viewer.text
    assert after_revocation.status_code == 401
    assert first.json()["id"] not in after_revocation.text


async def test_create_card_on_a_frozen_board_keeps_the_key_usable(
    oauth_http, db_session, writer, test_workspace, test_board, test_column
):
    body = new_card(test_column.id)
    test_board.is_frozen = True
    await db_session.flush()

    while_frozen = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )
    test_board.is_frozen = False
    await db_session.flush()
    retried = await oauth_http.post(
        cards_url(test_workspace, test_board), json=body, headers=writer
    )

    assert while_frozen.status_code == 409
    assert while_frozen.json()["error_code"] == "board_frozen"
    assert retried.status_code == 201, retried.text
    assert await cards_on(db_session, test_board) == 1


def test_note_receipts_keep_their_fingerprints_beside_card_receipts():
    """Receipts stored before card writes existed must still match a retry of
    the same note: the generalised fingerprint keeps the note bytes."""
    board_id, card_id = uuid.UUID(int=1), uuid.UUID(int=2)
    stored_before = (
        f'{{"board_id":"{board_id}","card_id":"{card_id}",'
        '"content":"Unblocked.","title":"Left from my phone"}'
    )

    assert (
        note_fingerprint(board_id, card_id, "Left from my phone", "Unblocked.")
        == hashlib.sha256(stored_before.encode()).hexdigest()
    )


# --- update_card: only what differs ------------------------------------------


async def test_update_card_writes_only_the_fields_that_differ(
    oauth_http, db_session, writer, test_workspace, test_board, test_card
):
    response = await oauth_http.patch(
        card_url(test_workspace, test_board, test_card.id),
        json={"title": "Test Card", "priority": "urgent", "status": "Waiting"},
        headers=writer,
    )

    assert response.status_code == 200, response.text
    answer = response.json()
    assert sorted(answer["changed"]) == ["priority", "status"]
    assert answer["card"]["id"] == str(test_card.id)
    assert answer["card"]["title"] == "Test Card"
    assert answer["card"]["status"] == "Waiting"
    assert answer["card"]["column_name"] == "To Do"
    [recorded] = (
        await db_session.scalars(
            select(Activity).where(
                Activity.entity_id == test_card.id,
                Activity.action == ActivityAction.updated,
            )
        )
    ).all()
    assert sorted(recorded.changes["fields"]) == ["priority", "status"]


async def test_update_card_replayed_writes_nothing_more(
    oauth_http, db_session, writer, test_workspace, test_board, test_card
):
    body = {
        "title": "Vendor called back",
        "description": "They sent the **signed** quote.",
        "labels": ["vendor", "quote"],
        "due_date": "2026-12-24",
        "card_type": "feature",
    }

    first = await oauth_http.patch(
        card_url(test_workspace, test_board, test_card.id), json=body, headers=writer
    )
    replay = await oauth_http.patch(
        card_url(test_workspace, test_board, test_card.id), json=body, headers=writer
    )

    assert first.status_code == 200, first.text
    assert sorted(first.json()["changed"]) == sorted(body)
    assert replay.status_code == 200
    assert replay.json()["changed"] == []
    assert replay.json()["card"]["title"] == "Vendor called back"
    assert await actions_on(db_session, test_card.id) == {"updated": 1}


async def test_update_card_clear_empties_status_labels_and_due_date(
    oauth_http, db_session, writer, test_workspace, test_board, test_card
):
    url = card_url(test_workspace, test_board, test_card.id)
    await oauth_http.patch(
        url,
        json={"status": "Waiting", "labels": ["vendor"], "due_date": "2026-12-24"},
        headers=writer,
    )

    cleared = await oauth_http.patch(
        url, json={"clear": ["status", "labels", "due_date"]}, headers=writer
    )
    again = await oauth_http.patch(
        url, json={"clear": ["status", "labels", "due_date"]}, headers=writer
    )

    assert cleared.status_code == 200, cleared.text
    assert sorted(cleared.json()["changed"]) == ["due_date", "labels", "status"]
    card = await stored(db_session, test_card)
    assert (card.status, card.labels or [], card.due_date) == (None, [], None)
    assert again.json()["changed"] == []
    assert await actions_on(db_session, test_card.id) == {"updated": 2}


@pytest.mark.parametrize(
    "body",
    [
        {},
        {"clear": []},
        {"status": "Waiting", "clear": ["status"]},
        {"labels": ["vendor"], "clear": ["labels"]},
        {"due_date": "2026-12-24", "clear": ["due_date"]},
        {"clear": ["title"]},
        {"title": None},
        {"description": None},
        {"status": None},
        {"priority": None},
    ],
)
async def test_update_card_refuses_an_unclear_change_before_writing(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, body
):
    response = await oauth_http.patch(
        card_url(test_workspace, test_board, test_card.id), json=body, headers=writer
    )

    assert response.status_code == 422, response.text
    assert (await stored(db_session, test_card)).title == "Test Card"
    assert await actions_on(db_session, test_card.id) == {}


# --- move_card: no-ops are no-ops --------------------------------------------


async def test_move_card_appends_and_a_replay_changes_nothing(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, done_column
):
    url = move_url(test_workspace, test_board, test_card.id)

    first = await oauth_http.patch(
        url, json={"column_id": str(done_column.id)}, headers=writer
    )
    replay = await oauth_http.patch(
        url, json={"column_id": str(done_column.id)}, headers=writer
    )

    assert first.status_code == 200, first.text
    assert first.json()["moved"] is True
    assert first.json()["card"]["column_id"] == str(done_column.id)
    assert first.json()["card"]["column_name"] == "Done"
    assert replay.status_code == 200
    assert replay.json()["moved"] is False
    assert replay.json()["card"] == first.json()["card"]
    assert await actions_on(db_session, test_card.id) == {"moved": 1}


async def test_move_card_to_the_same_position_again_changes_nothing(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, done_column
):
    url = move_url(test_workspace, test_board, test_card.id)
    body = {"column_id": str(done_column.id), "position": 5000.0}

    first = await oauth_http.patch(url, json=body, headers=writer)
    replay = await oauth_http.patch(url, json=body, headers=writer)

    assert [first.json()["moved"], replay.json()["moved"]] == [True, False]
    assert (await stored(db_session, test_card)).position == 5000.0
    assert await actions_on(db_session, test_card.id) == {"moved": 1}


async def test_move_card_to_its_own_column_without_a_position_changes_nothing(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, test_column
):
    response = await oauth_http.patch(
        move_url(test_workspace, test_board, test_card.id),
        json={"column_id": str(test_column.id)},
        headers=writer,
    )

    assert response.status_code == 200
    assert response.json()["moved"] is False
    assert (await stored(db_session, test_card)).position == 1024.0
    assert await actions_on(db_session, test_card.id) == {}


async def test_move_card_within_its_column_to_a_new_position_moves_it(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, test_column
):
    response = await oauth_http.patch(
        move_url(test_workspace, test_board, test_card.id),
        json={"column_id": str(test_column.id), "position": 9000.0},
        headers=writer,
    )

    assert response.json()["moved"] is True
    assert (await stored(db_session, test_card)).position == 9000.0


@pytest.mark.parametrize("position", ["NaN", "Infinity", "-Infinity", "1e400"])
async def test_move_card_position_must_be_a_finite_number(
    oauth_http,
    db_session,
    writer,
    test_workspace,
    test_board,
    test_card,
    done_column,
    position,
):
    response = await oauth_http.patch(
        move_url(test_workspace, test_board, test_card.id),
        content=f'{{"column_id": "{done_column.id}", "position": {position}}}',
        headers={**writer, "Content-Type": "application/json"},
    )

    assert response.status_code == 422, response.text
    assert response.json()["error_code"] == "mcp_card_position_not_finite"
    assert (await stored(db_session, test_card)).column_id == test_card.column_id


# --- add_card_participant: the person only ----------------------------------


async def test_add_card_participant_adds_the_person_and_no_one_else(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_card
):
    response = await oauth_http.put(
        participation_url(test_workspace, test_board, test_card.id),
        json={"role": "hero"},
        headers=writer,
    )

    assert response.status_code == 201, response.text
    assert response.json() == {
        "card_id": str(test_card.id),
        "board_id": str(test_board.id),
        "role": "hero",
        "added": True,
    }
    [participant] = await participants_of(db_session, test_card)
    assert (participant.user_id, participant.role) == (test_user.id, "hero")
    assert (participant.agent_id, participant.pipeline_role) == (None, None)


async def test_add_card_participant_again_keeps_the_role_already_held(
    oauth_http, db_session, writer, test_workspace, test_board, test_card
):
    url = participation_url(test_workspace, test_board, test_card.id)

    first = await oauth_http.put(url, json={"role": "helper"}, headers=writer)
    again = await oauth_http.put(url, json={"role": "hero"}, headers=writer)

    assert first.status_code == 201
    assert again.status_code == 200
    assert again.json() == {
        "card_id": str(test_card.id),
        "board_id": str(test_board.id),
        "role": "helper",
        "added": False,
    }
    [participant] = await participants_of(db_session, test_card)
    assert participant.role == "helper"
    assert await actions_on(db_session, test_card.id) == {"updated": 1}


async def test_add_card_participant_losing_a_concurrent_insert_answers_like_a_replay(
    oauth_http, db_session, writer, test_user, test_workspace, test_board, test_card
):
    """Another call for the same person inserted the row after both of this
    call's existence checks: the insert fails on the key, and the answer is
    the role now held, never a 500."""
    concurrent = CardParticipant(
        card_id=test_card.id, user_id=test_user.id, role="helper"
    )
    db_session.add(concurrent)
    await db_session.flush()
    db_session.expunge(concurrent)
    look_up = CardRepository.get_participant
    lookups = 0

    async def not_yet_visible_to_the_first_two_lookups(repo, card_id, user_id):
        nonlocal lookups
        lookups += 1
        return None if lookups <= 2 else await look_up(repo, card_id, user_id)

    with patch.object(
        CardRepository, "get_participant", not_yet_visible_to_the_first_two_lookups
    ):
        response = await oauth_http.put(
            participation_url(test_workspace, test_board, test_card.id),
            json={"role": "helper"},
            headers=writer,
        )

    assert response.status_code == 200, response.text
    assert response.json()["added"] is False
    assert response.json()["role"] == "helper"
    assert len(await participants_of(db_session, test_card)) == 1
    assert await actions_on(db_session, test_card.id) == {}


async def test_add_card_participant_as_hero_where_someone_else_leads_is_refused(
    oauth_http, db_session, writer, second_user, test_workspace, test_board, test_card
):
    db_session.add(
        CardParticipant(card_id=test_card.id, user_id=second_user.id, role="hero")
    )
    await db_session.flush()
    url = participation_url(test_workspace, test_board, test_card.id)

    as_hero = await oauth_http.put(url, json={"role": "hero"}, headers=writer)
    as_helper = await oauth_http.put(url, json={"role": "helper"}, headers=writer)

    assert as_hero.status_code == 409
    assert as_hero.json()["error_code"] == "already_claimed"
    assert as_helper.status_code == 201
    assert as_helper.json()["role"] == "helper"


async def test_add_card_participant_role_defaults_to_hero_and_is_one_of_the_roles(
    oauth_http, db_session, writer, test_workspace, test_board, test_card
):
    url = participation_url(test_workspace, test_board, test_card.id)

    unknown = await oauth_http.put(url, json={"role": "owner"}, headers=writer)
    default = await oauth_http.put(url, json={}, headers=writer)

    assert unknown.status_code == 422
    assert default.status_code == 201
    assert default.json()["role"] == "hero"


# --- done column ------------------------------------------------------------


async def test_done_on_a_completion_board_needs_accepted_work(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, done_column
):
    test_board.completion_policy = HUMAN_LANDING
    await db_session.flush()

    created = await oauth_http.post(
        cards_url(test_workspace, test_board),
        json=new_card(done_column.id),
        headers=writer,
    )
    moved = await oauth_http.patch(
        move_url(test_workspace, test_board, test_card.id),
        json={"column_id": str(done_column.id)},
        headers=writer,
    )

    for response in (created, moved):
        assert response.status_code == 409, response.text
        assert response.json()["error_code"] == "completion_acceptance_required"
    assert await cards_on(db_session, test_board) == 1
    assert (await stored(db_session, test_card)).column_id == test_card.column_id


async def test_accepted_work_goes_to_done_through_a_person_when_the_policy_says_so(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, done_column
):
    test_board.completion_policy = {**HUMAN_LANDING, "auto_complete": False}
    await db_session.flush()

    with patch(
        "app.services.completion.CompletionService.is_accepted",
        new=AsyncMock(return_value=True),
    ):
        response = await oauth_http.patch(
            move_url(test_workspace, test_board, test_card.id),
            json={"column_id": str(done_column.id)},
            headers=writer,
        )

    assert response.status_code == 403, response.text
    assert response.json()["error_code"] == "completion_human_required"
    assert (await stored(db_session, test_card)).column_id == test_card.column_id


async def test_done_on_a_board_with_a_repository_needs_a_merged_pr(
    oauth_http,
    db_session,
    writer,
    test_workspace,
    test_board,
    test_card,
    test_git_repo,
    done_column,
):
    response = await oauth_http.patch(
        move_url(test_workspace, test_board, test_card.id),
        json={"column_id": str(done_column.id)},
        headers=writer,
    )

    assert response.status_code == 422, response.text
    assert response.json()["error_code"] == "pr_url_missing"
    assert (await stored(db_session, test_card)).column_id == test_card.column_id


async def test_done_on_a_board_without_a_repository_or_policy_is_open(
    oauth_http, db_session, writer, test_workspace, test_board, test_card, done_column
):
    created = await oauth_http.post(
        cards_url(test_workspace, test_board),
        json=new_card(done_column.id),
        headers=writer,
    )
    moved = await oauth_http.patch(
        move_url(test_workspace, test_board, test_card.id),
        json={"column_id": str(done_column.id)},
        headers=writer,
    )

    assert created.status_code == 201, created.text
    assert moved.json()["moved"] is True
