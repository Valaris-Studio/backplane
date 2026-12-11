# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The resolution center over a remote connection: the person's own watches
and the approvals waiting on them, as far as the connection reaches. Whose
items they are, whether their source still stands, the chosen boards and the
approval rules all apply before anything is counted or paged."""

import uuid
from datetime import datetime, timedelta

import pytest
from sqlalchemy import select, update

from app.core.auth import current_authentication_method
from app.exceptions import ForbiddenError
from app.models.approvals.approval import ApprovalRequest
from app.models.kanban.board import Board
from app.models.kanban.card import Card
from app.models.kanban.column import Column
from app.models.notes.note import Note
from app.models.notifications.notification import Notification
from app.models.personal_watch import PersonalWatch
from app.models.workspace import WorkspaceRole
from app.schemas.resolution_center import CenterQuery
from app.services.briefing_cursor import ScopedCursor
from app.services.personal_watches import PersonalWatchService
from app.services.resolution_center import ResolutionCenterService
from tests.mcp_oauth.conftest import (
    CLI_CLIENT_ID,
    CLI_REDIRECT_URI,
    HOSTED_CLIENT_ID,
    HOSTED_REDIRECT_URI,
    connect,
    delegated,
    exchange_code,
    grant_id_of,
    introspect,
    join,
    note_on,
    query_of,
    signed_in,
    start_authorization,
)
from tests.mcp_oauth.workspace_choices import (
    approve_choices,
    change_choices,
    choice,
    every_board_of,
    workspace_where,
)

CENTER = "/api/delegated/me/resolution-center"
HUMAN_CENTER = "/api/me/resolution-center"
OPERATION = "get_my_resolution_center"
ASKING_FOR_THE_CENTER = "boards:read resolution:read offline_access"
CENTER_SCOPES = ["boards:read", "resolution:read"]
ASK = "Choose one VM version for each firewall."
SELECTION = "Choose one VM version"
AT = datetime(2026, 12, 7, 12)


# --- a small world -------------------------------------------------------


async def card_on(db_session, board: Board, author, description: str = ASK) -> Card:
    column = Column(board_id=board.id, name="To Do", position=1024.0)
    db_session.add(column)
    await db_session.flush()
    card = Card(
        board_id=board.id,
        column_id=column.id,
        title=f"Card on {board.name}",
        description=description,
        position=1024.0,
        created_by=author.id,
    )
    db_session.add(card)
    await db_session.flush()
    return card


async def workspace_note(db_session, workspace, author) -> Note:
    """A note of the workspace itself, on no board."""
    note = Note(
        workspace_id=workspace.id,
        board_id=None,
        title="Workspace note",
        content=ASK,
        created_by=author.id,
    )
    db_session.add(note)
    await db_session.flush()
    return note


async def mention(db_session, person, source, *, at: datetime = AT) -> Notification:
    """The mention the producer would have delivered to `person`."""
    is_card = isinstance(source, Card)
    workspace_id = (
        await db_session.scalar(
            select(Board.workspace_id).where(Board.id == source.board_id)
        )
        if is_card
        else source.workspace_id
    )
    delivered = Notification(
        workspace_id=workspace_id,
        board_id=source.board_id,
        recipient_user_id=person.id,
        category="mention",
        entity_type="card" if is_card else "note",
        entity_id=source.id,
        dedupe_key=f"mention:{source.id}:{person.id}",
        created_at=at,
    )
    db_session.add(delivered)
    await db_session.flush()
    return delivered


async def track(
    http, person, delivered: Notification, *, label: str, annotation: str | None = None
) -> str:
    """The person tracks the ask from their mention, through the web app."""
    source = await http.get(
        f"/api/me/watch-sources/{delivered.id}", headers=signed_in(person)
    )
    assert source.status_code == 200, source.text
    created = await http.post(
        "/api/me/watches",
        headers=signed_in(person),
        json={
            "notification_id": str(delivered.id),
            "source_revision": source.json()["source_revision"],
            "selection": SELECTION,
            "label": label,
            "annotation": annotation,
        },
    )
    assert created.status_code == 200, created.text
    return created.json()["id"]


async def tracked(db_session, http, person, source, *, label: str, **extra) -> str:
    return await track(
        http, person, await mention(db_session, person, source), label=label, **extra
    )


async def approval(
    db_session,
    agent,
    workspace,
    *,
    board: Board | None = None,
    category: str = "deployment",
    status: str = "pending",
    at: datetime = AT,
) -> ApprovalRequest:
    request = ApprovalRequest(
        workspace_id=workspace.id,
        board_id=board.id if board is not None else None,
        agent_id=agent.id,
        category=category,
        status=status,
        action_description=f"{category} gate",
        expires_at=at + timedelta(days=1),
        created_at=at,
    )
    db_session.add(request)
    await db_session.flush()
    return request


async def set_watch_times(db_session, watch_ids: list[str]) -> None:
    """Distinct creation times in the given order, oldest first, so paging is
    deterministic."""
    for minute, watch_id in enumerate(watch_ids):
        await db_session.execute(
            update(PersonalWatch)
            .where(PersonalWatch.id == uuid.UUID(watch_id))
            .values(created_at=AT + timedelta(minutes=minute))
        )
    await db_session.flush()


async def connect_center(
    http,
    person,
    *,
    workspaces: list[dict],
    scopes: list[str] = CENTER_SCOPES,
    requested: str = ASKING_FOR_THE_CENTER,
    client_id: str = CLI_CLIENT_ID,
    redirect_uri: str = CLI_REDIRECT_URI,
) -> dict:
    """Authorize, consent, exchange. Returns the token response body."""
    started = await start_authorization(
        http, client_id=client_id, redirect_uri=redirect_uri, scope=requested
    )
    consent = await approve_choices(
        http, started, person, workspaces=workspaces, scopes=scopes
    )
    assert consent.status_code == 200, consent.text
    code = query_of(consent.json()["redirect_to"])["code"]
    tokens = await exchange_code(http, started, code)
    assert tokens.status_code == 200, tokens.text
    return tokens.json()


async def center_reader(http, person, workspaces: list[dict], **options) -> dict:
    """Headers the remote MCP service presents for this person's connection."""
    tokens = await connect_center(http, person, workspaces=workspaces, **options)
    return await delegated(http, tokens["access_token"])


async def read_center(http, headers, **params) -> dict:
    response = await http.get(CENTER, headers=headers, params=params)
    assert response.status_code == 200, response.text
    return response.json()


def watch_ids(center: dict) -> set[str]:
    return {item["id"] for item in center["watches"]["items"]}


def approval_ids(center: dict) -> set[str]:
    return {item["approval_id"] for item in center["approvals"]["items"]}


async def every_page(http, headers, section: str, **params) -> list[dict]:
    pages = [await read_center(http, headers, section=section, **params)]
    while (cursor := pages[-1][section].get("next_cursor")) is not None:
        pages.append(
            await read_center(http, headers, section=section, cursor=cursor, **params)
        )
    return pages


# --- whose items ---------------------------------------------------------


async def test_two_people_mentioned_on_one_source_each_see_only_their_own_watch(
    oauth_http, db_session, test_user, second_user, test_workspace, test_board
):
    await join(db_session, test_workspace, second_user, WorkspaceRole.member)
    note = await note_on(
        db_session, board=test_board, author=test_user, title="Pilot", content=ASK
    )
    card = await card_on(db_session, test_board, test_user)
    mine = {
        await tracked(
            db_session,
            oauth_http,
            test_user,
            note,
            label="My pilot versions",
            annotation="Mine: ask the vendor first",
        ),
        await tracked(db_session, oauth_http, test_user, card, label="My card ask"),
    }
    theirs = {
        await tracked(
            db_session,
            oauth_http,
            second_user,
            note,
            label="Their pilot versions",
            annotation="Theirs: wait for the audit",
        )
    }
    # Mentioned on the card too, without tracking its ask.
    await mention(db_session, second_user, card)

    my_headers = await center_reader(
        oauth_http, test_user, [every_board_of(test_workspace)]
    )
    their_headers = await center_reader(
        oauth_http, second_user, [every_board_of(test_workspace)]
    )
    my_response = await oauth_http.get(CENTER, headers=my_headers)
    their_response = await oauth_http.get(CENTER, headers=their_headers)

    my_center, their_center = my_response.json(), their_response.json()
    assert watch_ids(my_center) == mine
    assert my_center["watches"]["total"] == 2
    assert {item["label"] for item in my_center["watches"]["items"]} == {
        "My pilot versions",
        "My card ask",
    }
    assert "Theirs: wait for the audit" not in my_response.text
    assert "Their pilot versions" not in my_response.text

    assert watch_ids(their_center) == theirs
    assert their_center["watches"]["total"] == 1
    [their_watch] = their_center["watches"]["items"]
    assert their_watch["label"] == "Their pilot versions"
    assert their_watch["annotation"] == "Theirs: wait for the audit"
    assert "Mine: ask the vendor first" not in their_response.text


# --- the chosen boards ---------------------------------------------------


@pytest.fixture
async def spread_over_boards(
    oauth_http,
    db_session,
    test_user,
    test_agent,
    test_workspace,
    test_board,
    unchosen_board,
):
    """In one workspace: a tracked ask and a pending approval on the chosen
    board, on another board, and on no board at all."""
    note = await workspace_note(db_session, test_workspace, test_user)
    return {
        "chosen_watch": await tracked(
            db_session,
            oauth_http,
            test_user,
            await card_on(db_session, test_board, test_user),
            label="On the chosen board",
        ),
        "unchosen_watch": await tracked(
            db_session,
            oauth_http,
            test_user,
            await card_on(db_session, unchosen_board, test_user),
            label="On the unchosen board",
        ),
        "boardless_watch": await tracked(
            db_session, oauth_http, test_user, note, label="On no board"
        ),
        "chosen_approval": str(
            (
                await approval(db_session, test_agent, test_workspace, board=test_board)
            ).id
        ),
        "unchosen_approval": str(
            (
                await approval(
                    db_session, test_agent, test_workspace, board=unchosen_board
                )
            ).id
        ),
        "boardless_approval": str(
            (await approval(db_session, test_agent, test_workspace)).id
        ),
    }


async def test_items_of_an_unchosen_board_or_of_no_board_are_neither_listed_nor_counted(
    oauth_http, test_user, test_workspace, test_board, spread_over_boards
):
    items = spread_over_boards
    headers = await center_reader(
        oauth_http, test_user, [choice(test_workspace, test_board)]
    )

    for params in ({}, {"workspace": test_workspace.slug}):
        center = await read_center(oauth_http, headers, **params)

        assert watch_ids(center) == {items["chosen_watch"]}
        assert center["watches"]["total"] == 1
        assert approval_ids(center) == {items["chosen_approval"]}


async def test_a_connection_to_every_board_reaches_items_of_any_board_and_of_none(
    oauth_http, test_user, test_workspace, spread_over_boards
):
    items = spread_over_boards
    headers = await center_reader(
        oauth_http, test_user, [every_board_of(test_workspace)]
    )

    center = await read_center(oauth_http, headers, workspace=test_workspace.slug)

    assert watch_ids(center) == {
        items["chosen_watch"],
        items["unchosen_watch"],
        items["boardless_watch"],
    }
    assert center["watches"]["total"] == 3
    assert approval_ids(center) == {
        items["chosen_approval"],
        items["unchosen_approval"],
        items["boardless_approval"],
    }


async def test_later_pages_never_surface_an_unchosen_board_and_keep_the_first_total(
    oauth_http,
    db_session,
    test_user,
    test_agent,
    test_workspace,
    test_board,
    unchosen_board,
):
    chosen, interleaved = [], []
    for turn in range(3):
        on_chosen = await tracked(
            db_session,
            oauth_http,
            test_user,
            await card_on(db_session, test_board, test_user),
            label=f"Chosen {turn}",
        )
        on_unchosen = await tracked(
            db_session,
            oauth_http,
            test_user,
            await card_on(db_session, unchosen_board, test_user),
            label=f"Unchosen {turn}",
        )
        chosen.append(on_chosen)
        interleaved += [on_chosen, on_unchosen]
    await set_watch_times(db_session, interleaved)
    chosen_approvals = []
    for minute in range(6):
        board = test_board if minute % 2 else unchosen_board
        request = await approval(
            db_session,
            test_agent,
            test_workspace,
            board=board,
            at=AT + timedelta(minutes=minute),
        )
        if board is test_board:
            chosen_approvals.append(str(request.id))
    headers = await center_reader(
        oauth_http, test_user, [choice(test_workspace, test_board)]
    )

    for params in ({}, {"workspace": test_workspace.slug}):
        watch_pages = await every_page(
            oauth_http, headers, "watches", limit=2, **params
        )
        approval_pages = await every_page(
            oauth_http, headers, "approvals", limit=1, **params
        )

        assert [len(page["watches"]["items"]) for page in watch_pages] == [2, 1]
        assert [page["watches"]["total"] for page in watch_pages] == [3, 3]
        assert [
            item["id"] for page in watch_pages for item in page["watches"]["items"]
        ] == (chosen[::-1])
        assert all("approvals" not in page for page in watch_pages)
        assert [
            item["approval_id"]
            for page in approval_pages
            for item in page["approvals"]["items"]
        ] == chosen_approvals[::-1]
        assert all("watches" not in page for page in approval_pages)


async def test_a_note_moved_off_the_chosen_board_leaves_the_list_and_the_count(
    oauth_http, db_session, test_user, test_workspace, test_board, unchosen_board
):
    note = await note_on(
        db_session, board=test_board, author=test_user, title="Pilot", content=ASK
    )
    await tracked(db_session, oauth_http, test_user, note, label="Moves away")
    headers = await center_reader(
        oauth_http, test_user, [choice(test_workspace, test_board)]
    )
    assert (await read_center(oauth_http, headers))["watches"]["total"] == 1

    note.board_id = unchosen_board.id
    await db_session.flush()

    center = await read_center(oauth_http, headers)
    assert center["watches"]["items"] == []
    assert center["watches"]["total"] == 0


# --- the approval rules --------------------------------------------------


async def test_skill_publications_wait_only_on_people_who_may_publish_skills(
    oauth_http,
    db_session,
    test_user,
    test_agent,
    test_workspace,
    beta_workspace,
):
    # Owner of Default; a plain member of Beta, whose skills policy is not
    # the trusted team's.
    owned = await approval(
        db_session, test_agent, test_workspace, category="skill_publication"
    )
    await approval(db_session, test_agent, beta_workspace, category="skill_publication")
    deployment = await approval(db_session, test_agent, beta_workspace)
    headers = await center_reader(
        oauth_http,
        test_user,
        [every_board_of(test_workspace), every_board_of(beta_workspace)],
    )

    center = await read_center(oauth_http, headers, section="approvals")

    assert approval_ids(center) == {str(owned.id), str(deployment.id)}


async def test_decided_approvals_are_not_waiting_on_anyone(
    oauth_http, db_session, test_user, test_agent, test_workspace, test_board
):
    pending = await approval(db_session, test_agent, test_workspace, board=test_board)
    for status in ("approved", "rejected", "expired", "auto_approved"):
        await approval(
            db_session, test_agent, test_workspace, board=test_board, status=status
        )
    headers = await center_reader(
        oauth_http, test_user, [choice(test_workspace, test_board)]
    )

    center = await read_center(oauth_http, headers)

    assert approval_ids(center) == {str(pending.id)}


# --- the workspace filter ------------------------------------------------


async def test_a_workspace_outside_the_connection_reads_exactly_like_one_that_does_not_exist(
    oauth_http, test_user, test_workspace, test_board, beta_workspace, other_workspace
):
    headers = await center_reader(
        oauth_http, test_user, [choice(test_workspace, test_board)]
    )

    refusals = [
        await oauth_http.get(CENTER, headers=headers, params={"workspace": slug})
        for slug in (beta_workspace.slug, other_workspace.slug, "no-such-workspace")
    ]

    assert [response.status_code for response in refusals] == [404, 404, 404]
    assert len({response.content for response in refusals}) == 1
    granted = await oauth_http.get(
        CENTER, headers=headers, params={"workspace": test_workspace.slug}
    )
    assert granted.status_code == 200


# --- consent -------------------------------------------------------------


async def test_a_connection_without_resolution_consent_is_refused_and_not_offered_the_center(
    oauth_http, test_user, test_workspace, test_board
):
    # Made the way every connection was made before the center existed.
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    headers = await delegated(oauth_http, tokens["access_token"])

    response = await oauth_http.get(CENTER, headers=headers)

    assert response.status_code == 403
    assert response.json()["error_code"] == "insufficient_scope"
    assert response.json()["error_params"]["scope"] == "resolution:read"
    assert "items" not in response.text
    described = await introspect(oauth_http, tokens["access_token"])
    assert OPERATION not in described["operations"]
    assert all(OPERATION not in here["operations"] for here in described["workspaces"])


async def test_resolution_consent_requested_and_chosen_is_granted(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect_center(
        oauth_http, test_user, workspaces=[choice(test_workspace, test_board)]
    )

    described = await introspect(oauth_http, tokens["access_token"])

    assert tokens["scope"] == "boards:read resolution:read"
    assert OPERATION in described["operations"]
    [here] = described["workspaces"]
    assert OPERATION in here["operations"]
    headers = await delegated(oauth_http, tokens["access_token"])
    assert (await oauth_http.get(CENTER, headers=headers)).status_code == 200


async def test_resolution_consent_requested_but_left_off_is_not_granted(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect_center(
        oauth_http,
        test_user,
        workspaces=[choice(test_workspace, test_board)],
        scopes=["boards:read"],
    )

    described = await introspect(oauth_http, tokens["access_token"])

    assert "resolution:read" not in described["scope"].split()
    assert OPERATION not in described["operations"]
    headers = await delegated(oauth_http, tokens["access_token"])
    assert (await oauth_http.get(CENTER, headers=headers)).status_code == 403


async def test_resolution_consent_the_client_did_not_ask_for_cannot_be_given(
    oauth_http, test_user, test_workspace, test_board
):
    started = await start_authorization(oauth_http, scope="boards:read offline_access")

    response = await approve_choices(
        oauth_http,
        started,
        test_user,
        workspaces=[choice(test_workspace, test_board)],
        scopes=CENTER_SCOPES,
    )

    assert response.status_code == 422
    assert response.json()["error_code"] == "mcp_scope_not_requested"


async def test_a_viewer_may_hold_resolution_consent(
    oauth_http, db_session, test_user, second_user
):
    viewed, viewed_board = await workspace_where(
        db_session,
        test_user,
        WorkspaceRole.viewer,
        owner=second_user,
        name="Archive",
        board_name="Old Plans",
    )
    tokens = await connect_center(
        oauth_http, test_user, workspaces=[choice(viewed, viewed_board)]
    )

    described = await introspect(oauth_http, tokens["access_token"])

    [here] = described["workspaces"]
    assert here["role"] == "viewer"
    assert "resolution:read" in here["scope"].split()
    assert OPERATION in here["operations"]
    headers = await delegated(oauth_http, tokens["access_token"])
    assert (await oauth_http.get(CENTER, headers=headers)).status_code == 200


async def test_the_connection_editor_adds_and_removes_resolution_consent(
    oauth_http, test_user, test_workspace, test_board
):
    tokens = await connect(
        oauth_http, test_user, workspace=test_workspace, boards=[test_board]
    )
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])
    headers = await delegated(oauth_http, tokens["access_token"])

    added = await change_choices(
        oauth_http,
        test_user,
        grant_id,
        workspaces=[choice(test_workspace, test_board)],
        scopes=CENTER_SCOPES,
    )
    assert added.status_code == 200, added.text
    assert added.json()["scopes"] == [
        "boards:read",
        "resolution:read",
        "offline_access",
    ]
    assert (await oauth_http.get(CENTER, headers=headers)).status_code == 200

    removed = await change_choices(
        oauth_http,
        test_user,
        grant_id,
        workspaces=[choice(test_workspace, test_board)],
        scopes=["boards:read"],
    )
    assert removed.status_code == 200, removed.text
    assert (await oauth_http.get(CENTER, headers=headers)).status_code == 403


async def test_a_revoked_connection_reads_nothing(
    oauth_http, db_session, test_user, test_agent, test_workspace, test_board
):
    await approval(db_session, test_agent, test_workspace, board=test_board)
    tokens = await connect_center(
        oauth_http, test_user, workspaces=[choice(test_workspace, test_board)]
    )
    headers = await delegated(oauth_http, tokens["access_token"])
    assert (await read_center(oauth_http, headers))["approvals"]["items"]
    grant_id = await grant_id_of(oauth_http, tokens["access_token"])

    ended = await oauth_http.delete(
        f"/api/me/mcp-connections/{grant_id}", headers=signed_in(test_user)
    )
    response = await oauth_http.get(CENTER, headers=headers)

    assert ended.status_code == 204
    assert response.status_code == 401
    assert "approvals" not in response.text and "watches" not in response.text


# --- continuations -------------------------------------------------------


async def test_a_continuation_belongs_to_the_connection_that_was_given_it(
    oauth_http, db_session, test_user, test_agent, test_workspace, test_board
):
    for minute in range(2):
        await approval(
            db_session,
            test_agent,
            test_workspace,
            board=test_board,
            at=AT + timedelta(minutes=minute),
        )
        await tracked(
            db_session,
            oauth_http,
            test_user,
            await card_on(db_session, test_board, test_user),
            label=f"Ask {minute}",
        )
    everything = [every_board_of(test_workspace)]
    cli = await center_reader(oauth_http, test_user, everything)
    hosted = await center_reader(
        oauth_http,
        test_user,
        everything,
        client_id=HOSTED_CLIENT_ID,
        redirect_uri=HOSTED_REDIRECT_URI,
    )

    for section in ("watches", "approvals"):
        first = await read_center(oauth_http, cli, section=section, limit=1)
        cursor = first[section]["next_cursor"]
        human_first = await oauth_http.get(
            HUMAN_CENTER,
            headers=signed_in(test_user),
            params={"section": section, "limit": 1},
        )
        human_cursor = human_first.json()[section]["next_cursor"]
        query = {"section": section, "limit": 1}

        continued = await oauth_http.get(
            CENTER, headers=cli, params={**query, "cursor": cursor}
        )
        on_another_connection = await oauth_http.get(
            CENTER, headers=hosted, params={**query, "cursor": cursor}
        )
        on_the_web = await oauth_http.get(
            HUMAN_CENTER,
            headers=signed_in(test_user),
            params={**query, "cursor": cursor},
        )
        from_the_web = await oauth_http.get(
            CENTER, headers=cli, params={**query, "cursor": human_cursor}
        )

        assert continued.status_code == 200, continued.text
        assert on_another_connection.status_code == 422
        assert on_the_web.status_code == 422
        assert from_the_web.status_code == 422


# --- the same center, and the human route as it was ----------------------


async def test_a_connection_to_every_board_matches_the_web_for_its_consented_sections(
    oauth_http,
    db_session,
    test_user,
    second_user,
    test_agent,
    test_workspace,
    test_board,
    beta_workspace,
    beta_board,
):
    await tracked(
        db_session,
        oauth_http,
        test_user,
        await card_on(db_session, test_board, test_user),
        label="Default ask",
        annotation="A note to self",
    )
    await tracked(
        db_session,
        oauth_http,
        test_user,
        await card_on(db_session, beta_board, test_user),
        label="Beta ask",
    )
    await approval(db_session, test_agent, test_workspace, board=test_board)
    await approval(db_session, test_agent, beta_workspace)
    from app.models.workspace import WorkspaceMember
    db_session.add(WorkspaceMember(workspace_id=test_workspace.id,user_id=second_user.id,role="member"))
    ask_card = await card_on(db_session,test_board,second_user)
    base=f"/api/workspaces/{test_workspace.slug}/boards/{test_board.id}/decision-requests"
    preview=await oauth_http.post(base+"/previews",headers=signed_in(second_user),json={
        "source_type":"card","source_id":str(ask_card.id),"responder_id":str(test_user.id),"question":"Human-only question?"})
    assert preview.status_code == 201, preview.text
    sent=await oauth_http.post(base+"/previews/"+preview.json()["id"]+"/confirm",headers=signed_in(second_user))
    assert sent.status_code == 201, sent.text

    headers = await center_reader(
        oauth_http,
        test_user,
        [every_board_of(test_workspace), every_board_of(beta_workspace)],
    )

    for params in ({}, {"workspace": beta_workspace.slug}, {"status": "closed"}):
        remote = await read_center(oauth_http, headers, **params)
        web = await oauth_http.get(
            HUMAN_CENTER, headers=signed_in(test_user), params=params
        )

        assert web.status_code == 200
        remote.pop("checked_at")
        expected = web.json()
        expected.pop("checked_at")
        assert remote.pop("questions") == {"status": "unsupported"}
        own_questions = expected.pop("questions")
        assert [q["id"] for q in own_questions["items"]] == ([] if "workspace" in params else [sent.json()["id"]])
        for section in ("sent_questions", "paused_questions", "question_history"):
            assert section not in remote
            assert expected.pop(section)["total"] == 0
        assert remote == expected

    # Reading the center was consented to as watches and approvals: asked for
    # a decision section, this connection learns only that it has none.
    for section in ("sent_questions", "paused_questions", "question_history"):
        withheld = await oauth_http.get(CENTER, headers=headers, params={"section": section})
        assert withheld.status_code == 200, withheld.text
        answer = withheld.json()
        answer.pop("checked_at")
        assert answer == {"questions": {"status": "unsupported"}}
        assert sent.json()["question"] not in withheld.text


async def test_the_web_center_keeps_its_continuations(
    oauth_http, db_session, test_user, test_agent, test_workspace, test_board
):
    approvals = [
        await approval(
            db_session,
            test_agent,
            test_workspace,
            board=test_board,
            at=AT + timedelta(minutes=minute),
        )
        for minute in range(2)
    ]
    watches = [
        await tracked(
            db_session,
            oauth_http,
            test_user,
            await card_on(db_session, test_board, test_user),
            label=f"Ask {turn}",
        )
        for turn in range(2)
    ]
    await set_watch_times(db_session, watches)

    page = await oauth_http.get(
        HUMAN_CENTER, headers=signed_in(test_user), params={"limit": 1}
    )

    newest_approval, newest_watch = approvals[1], watches[1]
    assert page.json()["approvals"]["next_cursor"] == ScopedCursor(
        ["center-approvals-v1", str(test_user.id), None, "active"]
    ).encode(AT + timedelta(minutes=1), newest_approval.id)
    assert page.json()["watches"]["next_cursor"] == ScopedCursor(
        ["private-watches-v1", str(test_user.id), None, "active"]
    ).encode(AT + timedelta(minutes=1), uuid.UUID(newest_watch))


async def test_the_web_center_still_refuses_a_remote_connection(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    headers = await center_reader(
        oauth_http, test_user, [choice(test_workspace, test_board)]
    )

    through_the_web = await oauth_http.get(HUMAN_CENTER, headers=headers)

    assert through_the_web.status_code == 403
    token = current_authentication_method.set("mcp_grant")
    try:
        with pytest.raises(ForbiddenError):
            await ResolutionCenterService(db_session).read(test_user, CenterQuery())
        with pytest.raises(ForbiddenError):
            await PersonalWatchService(db_session).list(test_user)
    finally:
        current_authentication_method.reset(token)


# --- transport -----------------------------------------------------------


async def test_answers_and_refusals_are_never_cached_and_do_not_echo_the_request(
    oauth_http, test_user, test_workspace, test_board
):
    headers = await center_reader(
        oauth_http, test_user, [choice(test_workspace, test_board)]
    )
    marker = "confidential-marker-in-the-query"

    answered = await oauth_http.get(CENTER, headers=headers)
    malformed = await oauth_http.get(
        CENTER, headers=headers, params={"section": marker}
    )
    missing = await oauth_http.get(
        CENTER, headers=headers, params={"workspace": "no-such-workspace"}
    )

    assert [answered.status_code, malformed.status_code, missing.status_code] == [
        200,
        422,
        404,
    ]
    for response in (answered, malformed, missing):
        assert response.headers["cache-control"] == "private, no-store"
    assert marker not in malformed.text
