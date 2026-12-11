# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later
# ruff: noqa: F811 — scope_client is an imported pytest fixture.

from datetime import datetime
from uuid import UUID

import pytest
from sqlalchemy import delete, update

from app.models.shared_question import SharedQuestion
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from app.schemas.resolution_center import QuestionPage
from app.schemas.shared_question import DecisionRead
from tests.routers.test_personal_briefing import personal_key, scope_client  # noqa: F401


CENTER = "/api/me/resolution-center"


def assert_decision_response_contract(
    openapi, detail_template, detail, center, section
):
    schemas = openapi["components"]["schemas"]

    def response_schema(path):
        ref = openapi["paths"][path]["get"]["responses"]["200"]["content"][
            "application/json"
        ]["schema"]["$ref"]
        return schemas[ref.rsplit("/", 1)[1]]

    detail_required = set(response_schema(detail_template)["required"])
    assert (
        {"board_id", "outcome", "answer", "resolution_note", "responded_at"}
        <= detail_required
        <= detail.keys()
    )
    DecisionRead.model_validate(detail)

    section_types = response_schema(CENTER)["properties"][section]["anyOf"]
    assert {"$ref": "#/components/schemas/QuestionPage"} in section_types
    item_ref = schemas["QuestionPage"]["properties"]["items"]["items"]["$ref"]
    page = center[section]
    (compact,) = page["items"]
    assert set(schemas[item_ref.rsplit("/", 1)[1]]["required"]) <= compact.keys()
    assert compact == {key: value for key, value in detail.items() if value is not None}
    QuestionPage.model_validate(page)


async def read_center(client, person, **params):
    response = await client.get(
        CENTER, headers={"x-user-email": person.email}, params=params
    )
    assert response.status_code == 200, response.text
    return response.json()


async def send_from_note(client, sender, responder, note, workspace, ask):
    requests = (
        f"/api/workspaces/{workspace.slug}/boards/{note.board_id}/decision-requests"
    )
    headers = {"x-user-email": sender.email}
    review = await client.post(
        requests + "/previews",
        headers=headers,
        json={
            "responder_id": str(responder.id),
            "source_type": "note",
            "source_id": str(note.id),
            "question": ask,
        },
    )
    assert review.status_code == 201, review.text
    confirmed = await client.post(
        f"{requests}/previews/{review.json()['id']}/confirm", headers=headers
    )
    assert confirmed.status_code == 201, confirmed.text
    return confirmed.json()["id"]


@pytest.fixture
async def recipient(db_session, test_workspace, second_user):
    db_session.add(
        WorkspaceMember(
            workspace_id=test_workspace.id, user_id=second_user.id, role="member"
        )
    )
    await db_session.flush()
    return second_user


async def test_existing_note_request_is_discoverable_from_each_participants_center(
    scope_client,
    db_session,
    test_workspace,
    test_user,
    recipient,
    test_note,
):
    third = User(email="reader@valaris.dev", name="Another reader")
    db_session.add(third)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(workspace_id=test_workspace.id, user_id=third.id, role="member")
    )
    await db_session.flush()
    question_id = await send_from_note(
        scope_client,
        test_user,
        recipient,
        test_note,
        test_workspace,
        "Ready for review?",
    )

    sender = await read_center(scope_client, test_user)
    responder = await read_center(scope_client, recipient)
    other = await read_center(scope_client, third)
    (sent,) = sender["sent_questions"]["items"]
    (received,) = responder["questions"]["items"]
    assert sent["id"] == received["id"] == question_id
    assert sent["can_resolve"] and not received["can_resolve"]
    assert sent["source_title"] == test_note.title and sent["sent_at"]
    assert sender["questions"]["total"] == responder["sent_questions"]["total"] == 0
    for section in (
        "sent_questions",
        "questions",
        "paused_questions",
        "question_history",
    ):
        assert other[section] == {"status": "complete", "items": [], "total": 0}

    requests = f"/api/workspaces/{test_workspace.slug}/boards/{test_note.board_id}/decision-requests"
    own_detail = await scope_client.get(
        f"{requests}/{question_id}", headers={"x-user-email": test_user.email}
    )
    assert_decision_response_contract(
        (await scope_client.get("/api/openapi.json")).json(),
        "/api/workspaces/{slug}/boards/{board_id}/decision-requests/{question_id}",
        own_detail.json(),
        sender,
        "sent_questions",
    )
    detail = await scope_client.get(
        f"{requests}/{question_id}", headers={"x-user-email": third.email}
    )
    badge = await scope_client.get(
        CENTER + "/question-count", headers={"x-user-email": third.email}
    )
    assert detail.status_code == 404 and badge.json() == {"count": 0}

    _, key = await personal_key(db_session, test_user)
    key_result = await scope_client.get(
        CENTER, headers=key, params={"section": "sent_questions"}
    )
    assert key_result.json()["sent_questions"]["items"][0]["can_resolve"] is False


async def test_closed_history_is_shared_by_participants_in_outcome_order(
    scope_client, test_user, recipient, test_workspace, test_note
):
    ids = [
        await send_from_note(
            scope_client, test_user, recipient, test_note, test_workspace, ask
        )
        for ask in ("First question?", "Second question?", "Third question?")
    ]
    path = f"/api/workspaces/{test_workspace.slug}/boards/{test_note.board_id}/decision-requests"
    for question_id, actor, action, body in (
        (ids[1], recipient, "response", {"outcome": "declined"}),
        (ids[2], test_user, "resolve", {"note": "I chose a date."}),
        (ids[0], recipient, "response", {"outcome": "answered", "answer": "Yes."}),
    ):
        response = await scope_client.post(
            f"{path}/{question_id}/{action}",
            headers={"x-user-email": actor.email},
            json=body,
        )
        assert response.status_code == 200, response.text

    for person in (test_user, recipient):
        center = await read_center(scope_client, person, limit=2)
        assert center["questions"]["total"] == center["sent_questions"]["total"] == 0
        history = center["question_history"]
        assert history["total"] == 3
        answered, resolved = history["items"]
        assert (
            answered["id"],
            answered["outcome"],
            answered["answer"],
            answered["responder_name"],
        ) == (ids[0], "answered", "Yes.", recipient.name)
        assert (
            resolved["id"],
            resolved["outcome"],
            resolved["resolution_note"],
            resolved["sender_name"],
        ) == (ids[2], "resolved", "I chose a date.", test_user.name)
        assert answered["responded_at"] and not resolved["can_resolve"]
        continuation = await read_center(
            scope_client,
            person,
            section="question_history",
            limit=2,
            cursor=history["next_cursor"],
        )
        (declined,) = continuation["question_history"]["items"]
        assert (declined["id"], declined["outcome"], declined["responder_id"]) == (
            ids[1],
            "declined",
            str(recipient.id),
        )
        assert "sent_questions" not in continuation


async def test_sent_cursor_is_scoped_and_rechecks_revocation_and_source_on_each_page(
    scope_client, db_session, test_user, recipient, test_workspace, test_note
):
    ids = [
        await send_from_note(
            scope_client, test_user, recipient, test_note, test_workspace, ask
        )
        for ask in ("When?", "Where?")
    ]
    # Preserve distinct asks even when their timestamps and source match.
    await db_session.execute(
        update(SharedQuestion)
        .where(SharedQuestion.id.in_([UUID(id_) for id_ in ids]))
        .values(sent_at=datetime(2026, 12, 10, 12))
    )
    first = (
        await read_center(scope_client, test_user, section="sent_questions", limit=1)
    )["sent_questions"]
    query = {"section": "sent_questions", "limit": 1, "cursor": first["next_cursor"]}
    last = (await read_center(scope_client, test_user, **query))["sent_questions"]
    assert first["total"] == last["total"] == 2
    assert [first["items"][0]["id"], last["items"][0]["id"]] == sorted(
        ids, reverse=True
    )
    for person, change in (
        (recipient, {}),
        (test_user, {"section": "question_history"}),
        (test_user, {"workspace": test_workspace.slug}),
    ):
        denied = await scope_client.get(
            CENTER, params={**query, **change}, headers={"x-user-email": person.email}
        )
        assert denied.status_code == 422

    other = Workspace(name="Independent", slug="independent", created_by=test_user.id)
    db_session.add(other)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(workspace_id=other.id, user_id=test_user.id, role="owner")
    )
    await db_session.flush()
    scoped = await read_center(
        scope_client, test_user, workspace=other.slug, section="sent_questions"
    )
    assert scoped["sent_questions"]["total"] == 0
    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
    )
    assert (await read_center(scope_client, test_user, **query))["sent_questions"] == {
        "status": "complete",
        "items": [],
        "total": 0,
    }
    db_session.add(
        WorkspaceMember(
            workspace_id=test_workspace.id, user_id=test_user.id, role="owner"
        )
    )
    await db_session.flush()
    await db_session.delete(test_note)
    await db_session.flush()
    assert (await read_center(scope_client, test_user, **query))["sent_questions"][
        "total"
    ] == 0
    assert (await read_center(scope_client, recipient, section="questions"))[
        "questions"
    ]["items"] == []


async def test_badge_can_be_scoped_without_reading_private_question_content(
    scope_client, db_session, test_user, recipient, test_workspace, test_note
):
    other = Workspace(name="Elsewhere", slug="elsewhere", created_by=test_user.id)
    db_session.add(other)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(workspace_id=other.id, user_id=recipient.id, role="viewer")
    )
    await db_session.flush()
    await send_from_note(
        scope_client, test_user, recipient, test_note, test_workspace, "Which date?"
    )
    path = CENTER + "/question-count"
    headers = {"x-user-email": recipient.email}
    for params, count in (
        ({}, 1),
        ({"workspace": test_workspace.slug}, 1),
        ({"workspace": other.slug}, 0),
    ):
        badge = await scope_client.get(path, params=params, headers=headers)
        assert badge.status_code == 200 and badge.json() == {"count": count, **params}

    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == recipient.id,
        )
    )
    for slug in (test_workspace.slug, "missing"):
        denied = await scope_client.get(
            path, params={"workspace": slug}, headers=headers
        )
        assert denied.status_code == 404
        assert "Which date?" not in denied.text


async def test_source_pages_recheck_participant_and_workspace_access(
    scope_client, db_session, test_workspace, test_user, recipient, test_note, test_card
):
    path = f"/api/workspaces/{test_workspace.slug}/boards/{test_note.board_id}/decision-requests"
    query = {"source_id": str(test_note.id), "source_type": "note", "limit": 1}

    async def page(actor, **filters):
        return await scope_client.get(
            path, headers={"x-user-email": actor.email}, params={**query, **filters}
        )

    visible = [
        await send_from_note(
            scope_client, test_user, recipient, test_note, test_workspace, ask
        )
        for ask in ("First request?", "Second request?")
    ]
    # An equally recent receipt on the same note belongs to two other participants.
    third = User(email="another-sender@example.test", name="Another sender")
    db_session.add(third)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(workspace_id=test_workspace.id, user_id=third.id, role="member")
    )
    await db_session.flush()
    await send_from_note(
        scope_client, third, recipient, test_note, test_workspace, "Other request?"
    )
    await db_session.execute(
        update(SharedQuestion).values(sent_at=datetime(2026, 1, 5))
    )
    await db_session.flush()

    first = (await page(test_user)).json()
    assert len(first["items"]) == 1 and first.get("next_cursor")
    token = first["next_cursor"]
    second = (await page(test_user, cursor=token)).json()
    assert [first["items"][0]["id"], second["items"][0]["id"]] == sorted(
        visible, reverse=True
    )
    assert not second.get("next_cursor")
    assert (await page(recipient, cursor=token)).status_code == 422
    assert (
        await page(
            test_user, cursor=token, source_id=str(test_card.id), source_type="card"
        )
    ).status_code == 422

    recipient_token = (await page(recipient)).json()["next_cursor"]
    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == recipient.id,
        )
    )
    await db_session.flush()
    assert (await page(recipient, cursor=recipient_token)).status_code in {403, 404}
