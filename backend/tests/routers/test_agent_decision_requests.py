# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later
# ruff: noqa: F811 — scope_client is an imported pytest fixture.

"""Decision requests sent by a person's agent through their personal API key.

The agent sends in one call, with no review to confirm in the app. The request
stays the person's, records that an agent sent it and through which key, and
lands where a confirmed human request lands. Answering stays with the named
responder's own sign-in."""

import hashlib
import secrets
import uuid

import pytest
from sqlalchemy import func, select

from app.config import settings
from app.models.api_key import ApiKey
from app.models.notes.note import Note
from app.models.notifications.notification import Notification
from app.models.shared_question import DecisionDelivery, SharedQuestion
from app.models.user import User
from app.models.workspace import WorkspaceMember
from tests.routers.test_personal_briefing import scope_client  # noqa: F401

CENTER = "/api/me/resolution-center"
ASK = "Should we ship the proposal as written?"
KEY_NAME = "Claude Code on my laptop"


async def named_key(db, user, name=KEY_NAME):
    raw = "vlr_" + secrets.token_urlsafe(32)
    key = ApiKey(
        user_id=user.id,
        name=name,
        key_hash=hashlib.sha256(raw.encode()).hexdigest(),
        key_prefix=raw[:8],
    )
    db.add(key)
    await db.flush()
    return key, {"Authorization": f"Bearer {raw}"}


def signed_in(user):
    return {"x-user-email": user.email}


async def join(db, workspace, user, role="member"):
    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=role))
    await db.flush()


async def delivered_to(db, user):
    return await db.scalar(
        select(func.count())
        .select_from(Notification)
        .where(
            Notification.recipient_user_id == user.id,
            Notification.category == "decision_requested",
        )
    )


@pytest.fixture
async def world(db_session, test_workspace, test_board, test_card, test_user, second_user):
    """The owner's agent holds a personal key; a colleague is a member."""
    await join(db_session, test_workspace, second_user)
    key, agent = await named_key(db_session, test_user)
    board = f"/api/workspaces/{test_workspace.slug}/boards/{test_board.id}"
    return {
        "owner": test_user,
        "colleague": second_user,
        "key": key,
        "agent": agent,
        "board": board,
        "requests": board + "/decision-requests",
        "card": str(test_card.id),
    }


def ask(world, **changes):
    return {
        "source_type": "card",
        "source_id": world["card"],
        "responder": str(world["colleague"].id),
        "question": ASK,
        **changes,
    }


async def test_agent_sends_a_decision_request_the_responder_answers_and_the_agent_reads(
    scope_client, db_session, test_workspace, test_board, world
):
    sent = await scope_client.post(world["requests"], headers=world["agent"], json=ask(world))

    assert sent.status_code == 201, sent.text
    receipt = sent.json()
    assert receipt["delivery"] == "sent"
    assert receipt["question"] == ASK and receipt["outcome"] is None
    # Who asked, through what, and who answers.
    assert receipt["sender_id"] == str(world["owner"].id)
    assert receipt["sender_name"] == world["owner"].name
    assert receipt["responder_id"] == str(world["colleague"].id)
    assert receipt["origin"] == "agent"
    assert receipt["requested_via"] == KEY_NAME
    assert receipt["url"] == (
        f"{settings.FRONTEND_URL.rstrip('/')}/-/resolution-center"
        f"?workspace={test_workspace.slug}&board={test_board.id}"
        f"&question={receipt['id']}&scope={test_workspace.slug}"
    )
    assert await delivered_to(db_session, world["colleague"]) == 1

    # Delivered where a confirmed human request lands.
    inbox = await scope_client.get(
        CENTER, headers=signed_in(world["colleague"]), params={"section": "questions"}
    )
    (waiting,) = inbox.json()["questions"]["items"]
    assert waiting["id"] == receipt["id"]
    assert waiting["origin"] == "agent" and waiting["requested_via"] == KEY_NAME

    detail = world["requests"] + "/" + receipt["id"]
    answered = await scope_client.post(
        detail + "/response",
        headers=signed_in(world["colleague"]),
        json={"outcome": "answered", "answer": "Yes, ship it."},
    )
    assert answered.status_code == 200, answered.text

    read = await scope_client.get(detail, headers=world["agent"])
    assert read.status_code == 200, read.text
    assert read.json()["outcome"] == "answered"
    assert read.json()["answer"] == "Yes, ship it."
    history = await scope_client.get(
        CENTER, headers=world["agent"], params={"section": "question_history"}
    )
    assert [item["id"] for item in history.json()["question_history"]["items"]] == [
        receipt["id"]
    ]


async def test_signed_in_person_still_reviews_and_confirms(scope_client, db_session, world):
    human = signed_in(world["owner"])

    direct = await scope_client.post(world["requests"], headers=human, json=ask(world))

    assert direct.status_code == 403, direct.text
    assert direct.json()["error_code"] == "decision_review_required"
    assert await delivered_to(db_session, world["colleague"]) == 0
    review = {
        "source_type": "card",
        "source_id": world["card"],
        "responder_id": str(world["colleague"].id),
        "question": ASK,
    }
    preview = await scope_client.post(
        world["requests"] + "/previews", headers=human, json=review
    )
    assert preview.status_code == 201, preview.text
    assert await delivered_to(db_session, world["colleague"]) == 0
    confirmed = await scope_client.post(
        world["requests"] + "/previews/" + preview.json()["id"] + "/confirm", headers=human
    )
    assert confirmed.status_code == 201, confirmed.text
    assert confirmed.json()["origin"] == "person"
    assert confirmed.json()["requested_via"] is None
    # A key cannot claim the review a person confirms.
    refused = await scope_client.post(
        world["requests"] + "/previews", headers=world["agent"], json=review
    )
    assert refused.status_code == 403


async def test_personal_agent_asks_its_own_person(scope_client, db_session, world):
    owner = world["owner"]
    human = signed_in(owner)

    sent = await scope_client.post(
        world["requests"], headers=world["agent"], json=ask(world, responder=owner.email)
    )

    assert sent.status_code == 201, sent.text
    receipt = sent.json()
    assert receipt["sender_id"] == receipt["responder_id"] == str(owner.id)
    assert receipt["origin"] == "agent" and receipt["requested_via"] == KEY_NAME
    assert await delivered_to(db_session, owner) == 1
    inbox = await scope_client.get(CENTER, headers=human, params={"section": "questions"})
    assert [item["id"] for item in inbox.json()["questions"]["items"]] == [receipt["id"]]
    count = await scope_client.get(CENTER + "/question-count", headers=human)
    assert count.json() == {"count": 1}

    answered = await scope_client.post(
        world["requests"] + "/" + receipt["id"] + "/response",
        headers=human,
        json={"outcome": "answered", "answer": "Go ahead."},
    )
    assert answered.status_code == 200, answered.text
    assert answered.json()["answer"] == "Go ahead."

    # Between people, asking yourself is still refused.
    own_review = await scope_client.post(
        world["requests"] + "/previews",
        headers=human,
        json={
            "source_type": "card",
            "source_id": world["card"],
            "responder_id": str(owner.id),
            "question": "Another one for me?",
        },
    )
    assert own_review.status_code == 403


async def test_retry_returns_the_same_request_and_notifies_once(scope_client, db_session, world):
    first = await scope_client.post(world["requests"], headers=world["agent"], json=ask(world))
    again = await scope_client.post(world["requests"], headers=world["agent"], json=ask(world))

    assert first.status_code == 201 and again.status_code == 200, again.text
    assert again.json()["id"] == first.json()["id"]
    assert again.json()["delivery"] == "already_sent"
    assert await delivered_to(db_session, world["colleague"]) == 1
    assert await db_session.scalar(select(func.count()).select_from(DecisionDelivery)) == 1


async def test_request_id_recovers_the_request_even_after_it_was_answered(
    scope_client, db_session, world
):
    request_id = str(uuid.uuid4())
    body = ask(world, client_request_id=request_id)
    first = await scope_client.post(world["requests"], headers=world["agent"], json=body)
    assert first.status_code == 201, first.text
    answered = await scope_client.post(
        world["requests"] + "/" + first.json()["id"] + "/response",
        headers=signed_in(world["colleague"]),
        json={"outcome": "declined"},
    )
    assert answered.status_code == 200, answered.text

    again = await scope_client.post(world["requests"], headers=world["agent"], json=body)
    other = await scope_client.post(
        world["requests"],
        headers=world["agent"],
        json=ask(world, client_request_id=request_id, question="Something else entirely?"),
    )

    assert again.status_code == 200, again.text
    assert again.json()["id"] == first.json()["id"]
    assert again.json()["outcome"] == "declined"
    assert other.status_code == 409, other.text
    assert other.json()["error_code"] == "client_request_conflict"
    assert await delivered_to(db_session, world["colleague"]) == 1


async def test_request_id_binds_to_a_request_that_was_already_open(
    scope_client, db_session, world
):
    """The agent's first send lands on a request its person already confirmed
    in the app. Its retry key must still find that request once it is closed."""
    human = signed_in(world["owner"])
    preview = await scope_client.post(
        world["requests"] + "/previews",
        headers=human,
        json={
            "source_type": "card",
            "source_id": world["card"],
            "responder_id": str(world["colleague"].id),
            "question": ASK,
        },
    )
    confirmed = await scope_client.post(
        world["requests"] + "/previews/" + preview.json()["id"] + "/confirm", headers=human
    )
    assert confirmed.status_code == 201, confirmed.text
    body = ask(world, client_request_id=str(uuid.uuid4()))

    joined = await scope_client.post(world["requests"], headers=world["agent"], json=body)
    answered = await scope_client.post(
        world["requests"] + "/" + confirmed.json()["id"] + "/response",
        headers=signed_in(world["colleague"]),
        json={"outcome": "answered", "answer": "Yes."},
    )
    retried = await scope_client.post(world["requests"], headers=world["agent"], json=body)

    assert joined.status_code == 200, joined.text
    assert joined.json()["id"] == confirmed.json()["id"]
    assert joined.json()["origin"] == "person"
    assert answered.status_code == 200, answered.text
    assert retried.status_code == 200, retried.text
    assert retried.json()["id"] == confirmed.json()["id"]
    assert retried.json()["answer"] == "Yes."
    assert await db_session.scalar(select(func.count()).select_from(SharedQuestion)) == 1
    assert await delivered_to(db_session, world["colleague"]) == 1


async def test_agent_question_never_rides_on_another_open_question(
    scope_client, db_session, world
):
    """A person asked about a selected passage. The agent then asks that very
    passage as its own question: it must not be handed the person's request
    as if its question had been sent."""
    human = signed_in(world["owner"])
    preview = await scope_client.post(
        world["requests"] + "/previews",
        headers=human,
        json={
            "source_type": "card",
            "source_id": world["card"],
            "responder_id": str(world["colleague"].id),
            "question": "Is this card still worth doing?",
            "selection": "A test card",
        },
    )
    assert preview.status_code == 201, preview.text
    confirmed = await scope_client.post(
        world["requests"] + "/previews/" + preview.json()["id"] + "/confirm", headers=human
    )
    assert confirmed.status_code == 201, confirmed.text

    refused = await scope_client.post(
        world["requests"],
        headers=world["agent"],
        json=ask(world, question="A test card", client_request_id=str(uuid.uuid4())),
    )

    assert refused.status_code == 409, refused.text
    assert refused.json()["detail"] == "An open question already covers this selection"
    assert await db_session.scalar(select(func.count()).select_from(SharedQuestion)) == 1
    assert await delivered_to(db_session, world["colleague"]) == 1


async def test_retry_key_returns_its_request_after_the_name_became_ambiguous(
    scope_client, db_session, test_workspace, world
):
    only = User(email="sebastian.r@example.test", name="Sebastián Rojas")
    db_session.add(only)
    await db_session.flush()
    await join(db_session, test_workspace, only)
    body = ask(world, responder="Sebastián", client_request_id=str(uuid.uuid4()))
    first = await scope_client.post(world["requests"], headers=world["agent"], json=body)
    namesake = User(email="sebastian.m@example.test", name="Sebastian Mena")
    db_session.add(namesake)
    await db_session.flush()
    await join(db_session, test_workspace, namesake)

    retried = await scope_client.post(world["requests"], headers=world["agent"], json=body)
    fresh = await scope_client.post(
        world["requests"], headers=world["agent"], json=ask(world, responder="Sebastián")
    )

    assert first.status_code == 201, first.text
    assert retried.status_code == 200, retried.text
    assert retried.json()["id"] == first.json()["id"]
    assert fresh.status_code == 409, fresh.text
    assert await delivered_to(db_session, only) == 1


async def test_responder_named_ambiguously_is_refused_with_the_candidates(
    scope_client, db_session, test_workspace, world
):
    first = User(email="sebastian.r@example.test", name="Sebastián Rojas")
    second = User(email="sebastian.m@example.test", name="Sebastian Mena")
    db_session.add_all([first, second])
    await db_session.flush()
    for person in (first, second):
        await join(db_session, test_workspace, person)

    unclear = await scope_client.post(
        world["requests"], headers=world["agent"], json=ask(world, responder="sebastian")
    )

    assert unclear.status_code == 409, unclear.text
    refusal = unclear.json()
    assert refusal["error_code"] == "decision_responder_ambiguous"
    assert sorted(
        (person["name"], person["email"], person["user_id"])
        for person in refusal["error_params"]["candidates"]
    ) == sorted(
        (person.name, person.email, str(person.id)) for person in (first, second)
    )
    assert await delivered_to(db_session, first) == await delivered_to(db_session, second) == 0

    by_name = await scope_client.post(
        world["requests"], headers=world["agent"], json=ask(world, responder="Sebastián Rojas")
    )
    by_email = await scope_client.post(
        world["requests"],
        headers=world["agent"],
        json=ask(world, responder="Sebastian.M@example.test", question="And you?"),
    )
    unknown = await scope_client.post(
        world["requests"], headers=world["agent"], json=ask(world, responder="Nobody Here")
    )

    assert by_name.status_code == 201, by_name.text
    assert by_name.json()["responder_id"] == str(first.id)
    assert by_email.status_code == 201, by_email.text
    assert by_email.json()["responder_id"] == str(second.id)
    assert unknown.status_code == 422, unknown.text
    assert unknown.json()["error_code"] == "decision_responder_not_found"


async def test_person_outside_the_workspace_is_not_a_responder(
    scope_client, db_session, world
):
    outsider = User(email="outsider@example.test", name="Outsider")
    db_session.add(outsider)
    await db_session.flush()

    for reference in (str(outsider.id), outsider.email, outsider.name):
        refused = await scope_client.post(
            world["requests"], headers=world["agent"], json=ask(world, responder=reference)
        )
        assert refused.status_code == 422, refused.text
        assert refused.json()["error_code"] == "decision_responder_not_found"
        assert "candidates" not in refused.json().get("error_params", {})
    assert await delivered_to(db_session, outsider) == 0


async def test_viewer_key_and_runner_key_cannot_send(
    scope_client, db_session, test_workspace, test_agent, world
):
    viewer = User(email="viewer@example.test", name="Viewer")
    db_session.add(viewer)
    await db_session.flush()
    await join(db_session, test_workspace, viewer, role="viewer")
    _, viewer_agent = await named_key(db_session, viewer)

    as_viewer = await scope_client.post(world["requests"], headers=viewer_agent, json=ask(world))
    test_agent.api_key_id = world["key"].id
    await db_session.flush()
    as_runner = await scope_client.post(world["requests"], headers=world["agent"], json=ask(world))

    assert as_viewer.status_code == 403, as_viewer.text
    assert as_runner.status_code == 403, as_runner.text
    assert as_runner.json()["detail"] == "Personal briefing requires a personal connection"
    assert await db_session.scalar(select(func.count()).select_from(SharedQuestion)) == 0
    assert await delivered_to(db_session, world["colleague"]) == 0


async def test_companion_installation_key_sends_as_its_person(
    installation_key_client, db_session, test_workspace, test_board, test_card, second_user
):
    """The key a companion hands the agents it launches is the person's own
    agent too."""
    await join(db_session, test_workspace, second_user)

    sent = await installation_key_client.post(
        f"/api/workspaces/{test_workspace.slug}/boards/{test_board.id}/decision-requests",
        json={
            "source_type": "card",
            "source_id": str(test_card.id),
            "responder": second_user.email,
            "question": ASK,
        },
    )

    assert sent.status_code == 201, sent.text
    assert sent.json()["origin"] == "agent"
    assert sent.json()["requested_via"] == "Companion · Laptop · agents"


async def test_source_the_person_cannot_reach_reads_as_not_found(
    scope_client, db_session, world
):
    stranger = User(email="stranger@example.test", name="Stranger")
    db_session.add(stranger)
    await db_session.flush()
    _, stranger_agent = await named_key(db_session, stranger)

    outside = await scope_client.post(world["requests"], headers=stranger_agent, json=ask(world))
    missing = await scope_client.post(
        world["requests"], headers=world["agent"], json=ask(world, source_id=str(uuid.uuid4()))
    )

    assert outside.status_code == 403, outside.text
    assert outside.json()["detail"] == "Not a member of this workspace"
    assert missing.status_code == 404, missing.text
    assert await delivered_to(db_session, world["colleague"]) == 0


async def test_agent_sends_on_a_board_note_and_a_workspace_note(
    scope_client, db_session, test_workspace, test_board, world
):
    board_note = Note(
        workspace_id=test_workspace.id,
        board_id=test_board.id,
        title="Proposal",
        content="Option A or option B?",
        created_by=world["owner"].id,
    )
    workspace_note = Note(
        workspace_id=test_workspace.id,
        board_id=None,
        title="Hiring plan",
        content="Two engineers or three?",
        created_by=world["owner"].id,
    )
    db_session.add_all([board_note, workspace_note])
    await db_session.flush()
    workspace_requests = f"/api/workspaces/{test_workspace.slug}/decision-requests"

    on_board = await scope_client.post(
        world["requests"],
        headers=world["agent"],
        json=ask(world, source_type="note", source_id=str(board_note.id)),
    )
    on_workspace = await scope_client.post(
        workspace_requests,
        headers=world["agent"],
        json=ask(world, source_type="note", source_id=str(workspace_note.id), question="Two or three?"),
    )
    card_without_board = await scope_client.post(
        workspace_requests, headers=world["agent"], json=ask(world)
    )

    assert on_board.status_code == 201, on_board.text
    assert on_board.json()["source_title"] == "Proposal"
    assert on_workspace.status_code == 201, on_workspace.text
    assert on_workspace.json()["source_scope"] == "workspace"
    assert on_workspace.json()["url"] == (
        f"{settings.FRONTEND_URL.rstrip('/')}/-/resolution-center"
        f"?workspace={test_workspace.slug}&source_scope=workspace"
        f"&question={on_workspace.json()['id']}&scope={test_workspace.slug}"
    )
    assert card_without_board.status_code == 404, card_without_board.text
    assert await delivered_to(db_session, world["colleague"]) == 2


async def test_sending_grants_no_way_to_answer_through_a_key(scope_client, db_session, world):
    _, colleague_agent = await named_key(db_session, world["colleague"], name="Their agent")
    sent = await scope_client.post(world["requests"], headers=world["agent"], json=ask(world))
    detail = world["requests"] + "/" + sent.json()["id"]
    answer = {"outcome": "answered", "answer": "Approved by a script"}

    for credential in (world["agent"], colleague_agent):
        refused = await scope_client.post(detail + "/response", headers=credential, json=answer)
        assert refused.status_code == 403, refused.text
        closed = await scope_client.post(detail + "/resolve", headers=credential, json={})
        assert closed.status_code == 403, closed.text

    pending = await scope_client.get(detail, headers=colleague_agent)
    assert pending.json()["outcome"] is None
    assert pending.json()["can_resolve"] is False


async def test_agent_sends_count_against_the_delivery_limits(
    scope_client, db_session, world, monkeypatch
):
    monkeypatch.setattr(settings, "DECISION_PAIR_LIMIT", 1)
    first = await scope_client.post(world["requests"], headers=world["agent"], json=ask(world))

    over = await scope_client.post(
        world["requests"], headers=world["agent"], json=ask(world, question="One more?")
    )
    replay = await scope_client.post(world["requests"], headers=world["agent"], json=ask(world))

    assert first.status_code == 201, first.text
    assert over.status_code == 429, over.text
    assert over.json()["error_code"] == "decision_limit_reached"
    # The request already delivered is still recoverable at the limit.
    assert replay.status_code == 200 and replay.json()["id"] == first.json()["id"]
    assert await delivered_to(db_session, world["colleague"]) == 1


async def test_responder_finds_a_persons_request_from_their_own_key(
    scope_client, db_session, world
):
    """The reverse journey: a person asks in the app, the responder's agent
    reads it with the responder's key."""
    human = signed_in(world["owner"])
    preview = await scope_client.post(
        world["requests"] + "/previews",
        headers=human,
        json={
            "source_type": "card",
            "source_id": world["card"],
            "responder_id": str(world["colleague"].id),
            "question": ASK,
        },
    )
    confirmed = await scope_client.post(
        world["requests"] + "/previews/" + preview.json()["id"] + "/confirm", headers=human
    )
    assert confirmed.status_code == 201, confirmed.text
    _, colleague_agent = await named_key(db_session, world["colleague"], name="Their agent")

    inbox = await scope_client.get(
        CENTER, headers=colleague_agent, params={"section": "questions"}
    )

    (waiting,) = inbox.json()["questions"]["items"]
    assert waiting["id"] == confirmed.json()["id"]
    assert waiting["question"] == ASK
    assert waiting["origin"] == "person" and "requested_via" not in waiting
    assert waiting["sender_name"] == world["owner"].name
