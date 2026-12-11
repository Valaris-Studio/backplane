# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Decision requests over a remote connection.

A connection the person allowed to request decisions sends in one call, as
the person, on the boards it reaches. The request names the connection it came
through. Without that permission, after revocation, with a viewer's role or
outside the granted boards it sends nothing. No connection answers."""

import uuid

import pytest
from sqlalchemy import func, select

from app.models.mcp_oauth import McpGrant
from app.models.notes.note import Note
from app.models.notifications.notification import Notification
from app.models.shared_question import SharedQuestion
from app.models.user import User
from app.models.workspace import WorkspaceRole
from tests.mcp_oauth.conftest import (
    MCP_RESOURCE,
    PUBLIC_ORIGIN,
    delegated,
    grant_id_of,
    introspect,
    join,
    note_on,
    signed_in,
)
from tests.mcp_oauth.test_delegated_resolution_center import card_on, connect_center
from tests.mcp_oauth.workspace_choices import (
    change_choices,
    choice,
    every_board_of,
    workspace_where,
)

ASKING_TO_REQUEST = "boards:read resolution:read decisions:request offline_access"
REQUESTING = ["boards:read", "decisions:request"]
READING_THE_CENTER = ["boards:read", "resolution:read"]
ASK = "Should we ship the proposal as written?"
CONNECTION = "Example CLI Agent (remote MCP)"
CENTER = "/api/delegated/me/resolution-center"


def requests_of(workspace, board) -> str:
    return f"/api/delegated/workspaces/{workspace.slug}/boards/{board.id}/decision-requests"


async def connection(http, person, workspaces, scopes=REQUESTING) -> tuple[dict, str]:
    tokens = await connect_center(
        http, person, workspaces=workspaces, scopes=scopes, requested=ASKING_TO_REQUEST
    )
    return await delegated(http, tokens["access_token"]), tokens["access_token"]


async def delivered_to(db_session, person) -> int:
    return await db_session.scalar(
        select(func.count())
        .select_from(Notification)
        .where(
            Notification.recipient_user_id == person.id,
            Notification.category == "decision_requested",
        )
    )


async def questions_stored(db_session) -> int:
    return await db_session.scalar(select(func.count()).select_from(SharedQuestion))


@pytest.fixture
async def world(db_session, oauth_http, test_workspace, test_board, test_user, second_user):
    await join(db_session, test_workspace, second_user, WorkspaceRole.member)
    card = await card_on(db_session, test_board, test_user)
    return {
        "owner": test_user,
        "colleague": second_user,
        "workspace": test_workspace,
        "board": test_board,
        "card": card,
        "requests": requests_of(test_workspace, test_board),
        "reach": [choice(test_workspace, test_board)],
    }


def ask(world, **changes) -> dict:
    return {
        "source_type": "card",
        "source_id": str(world["card"].id),
        "responder": str(world["colleague"].id),
        "question": ASK,
        "client_request_id": str(uuid.uuid4()),
        **changes,
    }


async def test_connection_sends_the_responder_answers_and_the_connection_reads(
    oauth_http, db_session, world
):
    agent, access_token = await connection(oauth_http, world["owner"], world["reach"])

    sent = await oauth_http.post(world["requests"], headers=agent, json=ask(world))

    assert sent.status_code == 201, sent.text
    receipt = sent.json()
    assert receipt["delivery"] == "sent"
    assert receipt["question"] == ASK and receipt["outcome"] is None
    assert receipt["sender_id"] == str(world["owner"].id)
    assert receipt["responder_id"] == str(world["colleague"].id)
    assert receipt["responder_name"] == world["colleague"].name
    assert receipt["origin"] == "agent"
    assert receipt["requested_via"] == CONNECTION
    assert receipt["url"] == (
        f"{PUBLIC_ORIGIN}/-/resolution-center?workspace={world['workspace'].slug}"
        f"&board={world['board'].id}&question={receipt['id']}"
        f"&scope={world['workspace'].slug}"
    )
    assert sent.headers["cache-control"] == "private, no-store"
    assert await delivered_to(db_session, world["colleague"]) == 1
    stored = await db_session.scalar(
        select(SharedQuestion).where(SharedQuestion.id == uuid.UUID(receipt["id"]))
    )
    assert stored.via_mcp_grant_id == await grant_id_of(oauth_http, access_token)
    assert stored.via_api_key_id is None

    human_requests = (
        f"/api/workspaces/{world['workspace'].slug}/boards/{world['board'].id}"
        f"/decision-requests/{receipt['id']}"
    )
    seen = await oauth_http.get(human_requests, headers=signed_in(world["colleague"]))
    assert seen.status_code == 200, seen.text
    assert seen.json()["origin"] == "agent" and seen.json()["requested_via"] == CONNECTION
    answered = await oauth_http.post(
        human_requests + "/response",
        headers=signed_in(world["colleague"]),
        json={"outcome": "answered", "answer": "Yes, ship it."},
    )
    assert answered.status_code == 200, answered.text

    read = await oauth_http.get(world["requests"] + "/" + receipt["id"], headers=agent)
    assert read.status_code == 200, read.text
    assert read.json()["outcome"] == "answered"
    assert read.json()["answer"] == "Yes, ship it."
    assert read.json()["url"] == receipt["url"]


async def test_connection_is_offered_the_tools_only_with_the_permission(
    oauth_http, world
):
    _, with_permission = await connection(oauth_http, world["owner"], world["reach"])
    _, without = await connection(
        oauth_http, world["owner"], world["reach"], scopes=READING_THE_CENTER
    )

    allowed = await introspect(oauth_http, with_permission)
    reading = await introspect(oauth_http, without)

    assert {"request_decision", "get_decision_request"} <= set(allowed["operations"])
    assert "decisions:request" in allowed["scope"].split()
    assert not {"request_decision", "get_decision_request"} & set(reading["operations"])
    metadata = await oauth_http.get("/.well-known/oauth-protected-resource/mcp")
    assert "decisions:request" in metadata.json()["scopes_supported"]


async def test_connection_without_the_permission_sends_nothing(oauth_http, db_session, world):
    reader, _ = await connection(
        oauth_http, world["owner"], world["reach"], scopes=READING_THE_CENTER
    )

    refused = await oauth_http.post(world["requests"], headers=reader, json=ask(world))
    unread = await oauth_http.get(world["requests"] + "/" + str(uuid.uuid4()), headers=reader)

    assert refused.status_code == 403, refused.text
    assert refused.json()["error_code"] == "insufficient_scope"
    assert refused.json()["error_params"] == {"scope": "decisions:request"}
    assert unread.status_code == 403, unread.text
    assert await questions_stored(db_session) == 0
    assert await delivered_to(db_session, world["colleague"]) == 0


async def test_existing_connection_gains_the_permission_when_the_person_allows_it(
    oauth_http, db_session, world
):
    agent, access_token = await connection(
        oauth_http, world["owner"], world["reach"], scopes=READING_THE_CENTER
    )
    before = await oauth_http.post(world["requests"], headers=agent, json=ask(world))

    changed = await change_choices(
        oauth_http,
        world["owner"],
        await grant_id_of(oauth_http, access_token),
        workspaces=world["reach"],
        scopes=["boards:read", "resolution:read", "decisions:request"],
    )
    after = await oauth_http.post(
        world["requests"], headers=await delegated(oauth_http, access_token), json=ask(world)
    )

    assert before.status_code == 403
    assert changed.status_code == 200, changed.text
    assert "decisions:request" in changed.json()["scopes"]
    assert after.status_code == 201, after.text


async def test_revoked_connection_sends_nothing(oauth_http, db_session, world):
    agent, access_token = await connection(oauth_http, world["owner"], world["reach"])
    grant_id = await grant_id_of(oauth_http, access_token)

    revoked = await oauth_http.delete(
        f"/api/me/mcp-connections/{grant_id}", headers=signed_in(world["owner"])
    )
    refused = await oauth_http.post(world["requests"], headers=agent, json=ask(world))

    assert revoked.status_code == 204, revoked.text
    assert refused.status_code == 401, refused.text
    assert await questions_stored(db_session) == 0


async def test_viewer_role_cannot_send_through_a_connection(
    oauth_http, db_session, test_user, second_user
):
    workspace, board = await workspace_where(
        db_session,
        test_user,
        WorkspaceRole.viewer,
        owner=second_user,
        name="Watching",
        board_name="Roadmap",
    )
    card = await card_on(db_session, board, second_user)
    agent, _ = await connection(oauth_http, test_user, [choice(workspace, board)])

    refused = await oauth_http.post(
        requests_of(workspace, board),
        headers=agent,
        json={
            "source_type": "card",
            "source_id": str(card.id),
            "responder": str(second_user.id),
            "question": ASK,
            "client_request_id": str(uuid.uuid4()),
        },
    )

    assert refused.status_code == 403, refused.text
    assert refused.json()["error_code"] == "insufficient_scope"
    assert refused.json()["error_params"] == {
        "scope": "decisions:request",
        "reason": "role",
    }
    assert await questions_stored(db_session) == 0


async def test_source_outside_the_connection_reads_as_not_found(
    oauth_http, db_session, world, unchosen_board, unchosen_card, other_board, other_card
):
    agent, _ = await connection(oauth_http, world["owner"], world["reach"])
    loose_note = await note_on(
        db_session, board=world["board"], author=world["owner"], title="Not on a card"
    )

    attempts = [
        # A board of the same workspace the person did not choose.
        (requests_of(world["workspace"], unchosen_board), ask(world, source_id=str(unchosen_card.id))),
        # A card of that board, asked for under the granted one.
        (world["requests"], ask(world, source_id=str(unchosen_card.id))),
        # Another tenant's board.
        (
            f"/api/delegated/workspaces/{world['workspace'].slug}/boards/{other_board.id}/decision-requests",
            ask(world, source_id=str(other_card.id)),
        ),
        # A board note the connection cannot read: it is on no card.
        (world["requests"], ask(world, source_type="note", source_id=str(loose_note.id))),
    ]
    for path, body in attempts:
        refused = await oauth_http.post(path, headers=agent, json=body)
        assert refused.status_code == 404, (path, refused.text)
        assert refused.json()["detail"] == "Resource not found"
    assert await questions_stored(db_session) == 0
    assert await delivered_to(db_session, world["colleague"]) == 0


async def test_connection_sends_on_a_note_of_a_granted_card(oauth_http, db_session, world):
    agent, _ = await connection(oauth_http, world["owner"], world["reach"])
    note = await note_on(
        db_session,
        board=world["board"],
        author=world["owner"],
        title="Proposal",
        card=world["card"],
    )

    sent = await oauth_http.post(
        world["requests"],
        headers=agent,
        json=ask(world, source_type="note", source_id=str(note.id)),
    )

    assert sent.status_code == 201, sent.text
    assert sent.json()["source_type"] == "note"
    assert sent.json()["source_title"] == "Proposal"


async def test_personal_connection_asks_its_own_person(oauth_http, db_session, world):
    owner = world["owner"]
    agent, _ = await connection(oauth_http, owner, world["reach"])

    sent = await oauth_http.post(
        world["requests"], headers=agent, json=ask(world, responder=owner.email)
    )

    assert sent.status_code == 201, sent.text
    receipt = sent.json()
    assert receipt["sender_id"] == receipt["responder_id"] == str(owner.id)
    assert receipt["origin"] == "agent" and receipt["requested_via"] == CONNECTION
    assert await delivered_to(db_session, owner) == 1
    inbox = await oauth_http.get(
        "/api/me/resolution-center", headers=signed_in(owner), params={"section": "questions"}
    )
    assert [item["id"] for item in inbox.json()["questions"]["items"]] == [receipt["id"]]


async def test_retry_over_the_connection_returns_the_same_request(
    oauth_http, db_session, world
):
    agent, _ = await connection(oauth_http, world["owner"], world["reach"])
    body = ask(world, client_request_id=str(uuid.uuid4()))

    first = await oauth_http.post(world["requests"], headers=agent, json=body)
    again = await oauth_http.post(world["requests"], headers=agent, json=body)
    another_key = await oauth_http.post(world["requests"], headers=agent, json=ask(world))

    assert first.status_code == 201, first.text
    assert again.status_code == 200 and another_key.status_code == 200, again.text
    assert again.json()["id"] == another_key.json()["id"] == first.json()["id"]
    assert again.json()["delivery"] == "already_sent"
    assert await questions_stored(db_session) == 1
    assert await delivered_to(db_session, world["colleague"]) == 1


async def test_connection_must_send_a_retry_key(oauth_http, db_session, world):
    """A remote client may repeat a call it never saw answered: only a key
    keeps that from asking twice once the request was answered."""
    agent, _ = await connection(oauth_http, world["owner"], world["reach"])
    keyless = {key: value for key, value in ask(world).items() if key != "client_request_id"}

    refused = await oauth_http.post(world["requests"], headers=agent, json=keyless)

    assert refused.status_code == 422, refused.text
    assert refused.json()["error_code"] == "mcp_decision_request_id_required"
    assert await questions_stored(db_session) == 0


async def test_ambiguous_responder_is_refused_before_anything_is_sent(
    oauth_http, db_session, world
):
    namesakes = [
        User(email="sebastian.r@example.test", name="Sebastián Rojas"),
        User(email="sebastian.m@example.test", name="Sebastian Mena"),
    ]
    db_session.add_all(namesakes)
    await db_session.flush()
    for person in namesakes:
        await join(db_session, world["workspace"], person, WorkspaceRole.member)
    agent, _ = await connection(oauth_http, world["owner"], world["reach"])

    unclear = await oauth_http.post(
        world["requests"], headers=agent, json=ask(world, responder="Sebastian")
    )
    unknown = await oauth_http.post(
        world["requests"], headers=agent, json=ask(world, responder="nobody@example.test")
    )

    assert unclear.status_code == 409, unclear.text
    assert unclear.json()["error_code"] == "decision_responder_ambiguous"
    # Their names tell them apart: a connection is told nothing more.
    assert sorted(
        unclear.json()["error_params"]["candidates"], key=lambda person: person["name"]
    ) == [
        {"user_id": str(person.id), "name": person.name}
        for person in sorted(namesakes, key=lambda person: person.name)
    ]
    assert unknown.status_code == 422, unknown.text
    assert unknown.json()["error_code"] == "decision_responder_not_found"
    assert await questions_stored(db_session) == 0


async def test_members_with_one_name_are_told_apart_by_email(oauth_http, db_session, world):
    twins = [
        User(email="ana.r@example.test", name="Ana Rojas"),
        User(email="ana.rojas@example.test", name="ana  rojas"),
    ]
    db_session.add_all(twins)
    await db_session.flush()
    for person in twins:
        await join(db_session, world["workspace"], person, WorkspaceRole.member)
    agent, _ = await connection(oauth_http, world["owner"], world["reach"])

    unclear = await oauth_http.post(
        world["requests"], headers=agent, json=ask(world, responder="Ana Rojas")
    )
    chosen = await oauth_http.post(
        world["requests"], headers=agent, json=ask(world, responder=twins[1].email)
    )

    assert unclear.status_code == 409, unclear.text
    assert {person["email"] for person in unclear.json()["error_params"]["candidates"]} == {
        person.email for person in twins
    }
    assert chosen.status_code == 201, chosen.text
    assert chosen.json()["responder_id"] == str(twins[1].id)


async def test_responder_finds_a_persons_request_from_their_connection(
    oauth_http, db_session, world
):
    """The reverse journey: a person asks in the app; the responder's own
    connection lists it only once they allowed decision requests for it."""
    human = signed_in(world["owner"])
    base = (
        f"/api/workspaces/{world['workspace'].slug}/boards/{world['board'].id}"
        "/decision-requests"
    )
    preview = await oauth_http.post(
        base + "/previews",
        headers=human,
        json={
            "source_type": "card",
            "source_id": str(world["card"].id),
            "responder_id": str(world["colleague"].id),
            "question": ASK,
        },
    )
    assert preview.status_code == 201, preview.text
    confirmed = await oauth_http.post(
        base + "/previews/" + preview.json()["id"] + "/confirm", headers=human
    )
    assert confirmed.status_code == 201, confirmed.text
    allowed, _ = await connection(
        oauth_http,
        world["colleague"],
        world["reach"],
        scopes=["boards:read", "resolution:read", "decisions:request"],
    )
    reading_only, _ = await connection(
        oauth_http, world["colleague"], world["reach"], scopes=READING_THE_CENTER
    )

    found = await oauth_http.get(CENTER, headers=allowed, params={"section": "questions"})
    withheld = await oauth_http.get(CENTER, headers=reading_only)

    assert found.status_code == 200, found.text
    (waiting,) = found.json()["questions"]["items"]
    assert waiting["id"] == confirmed.json()["id"]
    assert waiting["question"] == ASK and waiting["origin"] == "person"
    assert waiting["sender_name"] == world["owner"].name
    assert withheld.json()["questions"] == {"status": "unsupported"}
    assert "sent_questions" not in withheld.json()


async def test_center_questions_stay_inside_the_connection(
    oauth_http, db_session, world, unchosen_board
):
    """A request on a board the connection does not reach is not listed, even
    though the person is part of it."""
    owner_agent, _ = await connection(
        oauth_http, world["owner"], [choice(world["workspace"], unchosen_board)]
    )
    reaching, _ = await connection(oauth_http, world["owner"], world["reach"])
    sent = await oauth_http.post(world["requests"], headers=reaching, json=ask(world))
    assert sent.status_code == 201, sent.text
    colleague_elsewhere, _ = await connection(
        oauth_http,
        world["colleague"],
        [choice(world["workspace"], unchosen_board)],
        scopes=["boards:read", "resolution:read", "decisions:request"],
    )
    colleague_here, _ = await connection(
        oauth_http,
        world["colleague"],
        world["reach"],
        scopes=["boards:read", "resolution:read", "decisions:request"],
    )

    elsewhere = await oauth_http.get(
        CENTER, headers=colleague_elsewhere, params={"section": "questions"}
    )
    here = await oauth_http.get(
        CENTER, headers=colleague_here, params={"section": "questions"}
    )
    unreachable = await oauth_http.get(
        world["requests"] + "/" + sent.json()["id"], headers=owner_agent
    )

    assert elsewhere.json()["questions"]["items"] == []
    assert elsewhere.json()["questions"]["total"] == 0
    assert [item["id"] for item in here.json()["questions"]["items"]] == [sent.json()["id"]]
    assert unreachable.status_code == 404, unreachable.text


async def test_connection_reads_no_request_on_a_source_it_cannot_open(
    oauth_http, db_session, world
):
    """People asked in the app about a board note on no card and about a
    workspace note. A connection cannot open either note, so it is shown
    neither request, even with every board of the workspace."""
    human = signed_in(world["owner"])
    loose_note = await note_on(
        db_session, board=world["board"], author=world["owner"], title="Not on a card"
    )
    workspace_note = Note(
        workspace_id=world["workspace"].id,
        board_id=None,
        title="Hiring plan",
        content="Two engineers or three?",
        created_by=world["owner"].id,
    )
    db_session.add(workspace_note)
    await db_session.flush()
    root = f"/api/workspaces/{world['workspace'].slug}"
    sent = []
    for base, note in (
        (f"{root}/boards/{world['board'].id}/decision-requests", loose_note),
        (f"{root}/decision-requests", workspace_note),
    ):
        preview = await oauth_http.post(
            base + "/previews",
            headers=human,
            json={
                "source_type": "note",
                "source_id": str(note.id),
                "responder_id": str(world["colleague"].id),
                "question": ASK,
            },
        )
        assert preview.status_code == 201, preview.text
        confirmed = await oauth_http.post(
            base + "/previews/" + preview.json()["id"] + "/confirm", headers=human
        )
        assert confirmed.status_code == 201, confirmed.text
        sent.append(confirmed.json()["id"])
    responder, _ = await connection(
        oauth_http,
        world["colleague"],
        [every_board_of(world["workspace"])],
        scopes=["boards:read", "resolution:read", "decisions:request"],
    )

    listed = await oauth_http.get(CENTER, headers=responder, params={"section": "questions"})
    by_id = await oauth_http.get(world["requests"] + "/" + sent[0], headers=responder)
    in_the_app = await oauth_http.get(
        "/api/me/resolution-center",
        headers=signed_in(world["colleague"]),
        params={"section": "questions"},
    )

    assert listed.json()["questions"] == {"status": "complete", "total": 0, "items": []}
    assert by_id.status_code == 404, by_id.text
    assert sorted(item["id"] for item in in_the_app.json()["questions"]["items"]) == sorted(sent)


async def test_no_connection_answers_or_closes_a_request(oauth_http, db_session, world):
    sender, _ = await connection(oauth_http, world["owner"], world["reach"])
    responder, _ = await connection(oauth_http, world["colleague"], world["reach"])
    sent = await oauth_http.post(world["requests"], headers=sender, json=ask(world))
    detail = world["requests"] + "/" + sent.json()["id"]
    human_detail = (
        f"/api/workspaces/{world['workspace'].slug}/boards/{world['board'].id}"
        f"/decision-requests/{sent.json()['id']}"
    )
    answer = {"outcome": "answered", "answer": "Approved by a connection"}

    for credential in (sender, responder):
        for path in (detail + "/response", detail + "/resolve"):
            assert (
                await oauth_http.post(path, headers=credential, json=answer)
            ).status_code in (404, 405)
        # The delegation is not a credential for the person's own routes either.
        assert (
            await oauth_http.post(human_detail + "/response", headers=credential, json=answer)
        ).status_code in (401, 403)

    pending = await oauth_http.get(detail, headers=responder)
    assert pending.status_code == 200, pending.text
    assert pending.json()["outcome"] is None


async def test_only_the_service_channel_and_this_resource_reach_decision_requests(
    oauth_http, db_session, world
):
    agent, access_token = await connection(oauth_http, world["owner"], world["reach"])

    bare = await oauth_http.post(
        world["requests"],
        headers={"Authorization": f"Bearer {access_token}"},
        json=ask(world),
    )
    grant = await db_session.get(McpGrant, await grant_id_of(oauth_http, access_token))
    assert grant.resource == MCP_RESOURCE
    grant.resource = "https://elsewhere.test/mcp"
    await db_session.flush()
    other_resource = await oauth_http.post(world["requests"], headers=agent, json=ask(world))

    assert bare.status_code in (401, 403), bare.text
    assert other_resource.status_code == 401, other_resource.text
    assert await questions_stored(db_session) == 0
