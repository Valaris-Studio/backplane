# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later
# ruff: noqa: F811 — scope_client is an imported pytest fixture.

from contextlib import closing

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, func, select

from app.config import settings
from app.database import get_db
from app.main import create_app
from app.models.notes.note import Note
from app.models.shared_question import DecisionDelivery
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from tests.http_app_pool import HttpAppPool
from tests.routers.test_decision_center_participants import (
    assert_decision_response_contract,
)
from tests.routers.test_personal_briefing import personal_key, scope_client  # noqa: F401

CENTER = "/api/me/resolution-center"


@pytest.fixture
async def participants(db_session, test_workspace, test_user, second_user):
    third = User(email="colleague@example.test", name="Colleague")
    db_session.add(third)
    await db_session.flush()
    for person in (second_user, third):
        db_session.add(
            WorkspaceMember(
                workspace_id=test_workspace.id, user_id=person.id, role="member"
            )
        )
    await db_session.flush()
    return test_user, second_user, third


async def test_confirmed_question_on_saved_workspace_note_follows_both_people(
    scope_client, db_session, test_workspace, participants
):
    sender, recipient, third = participants
    owner = {"x-user-email": sender.email}
    responder = {"x-user-email": recipient.email}
    outsider = {"x-user-email": third.email}
    root = f"/api/workspaces/{test_workspace.slug}"
    note = await scope_client.post(
        root + "/notes",
        headers=owner,
        json={"title": "Deployment decision", "content": "Which option?"},
    )
    assert note.status_code == 201, note.text
    note_id = note.json()["id"]
    assert note.json()["board_id"] is None and note.json()["card_id"] is None
    path = root + "/decision-requests"
    ask = {
        "source_type": "note",
        "source_id": note_id,
        "question": "Which option?",
        "selection": "Which option?",
        "responder_id": str(recipient.id),
    }
    review = await scope_client.post(path + "/previews", headers=owner, json=ask)
    assert review.status_code == 201, review.text
    preview = review.json()
    assert (
        preview["board_id"] is None and preview["source_title"] == "Deployment decision"
    )
    confirm = f"{path}/previews/{preview['id']}/confirm"
    sent = await scope_client.post(confirm, headers=owner)
    assert sent.status_code == 201, sent.text
    row = sent.json()
    assert row["board_id"] is None and not row["board_frozen"]
    assert row["source_scope"] == "workspace"
    assert (
        row["source_type"] == "note"
        and row["source_id"] == note_id
        and row["can_resolve"]
    )
    assert (await scope_client.post(confirm, headers=owner)).json() == row
    openapi = (await scope_client.get("/api/openapi.json")).json()
    route = "/api/workspaces/{slug}/decision-requests/{question_id}"
    for headers, section in ((owner, "sent_questions"), (responder, "questions")):
        detail = await scope_client.get(f"{path}/{row['id']}", headers=headers)
        assert detail.status_code == 200 and detail.json()["id"] == row["id"]
        assert (await scope_client.get(path, headers=headers)).json()["items"] == [
            detail.json()
        ]
        view = await scope_client.get(
            CENTER, headers=headers, params={"section": section}
        )
        assert_decision_response_contract(
            openapi, route, detail.json(), view.json(), section
        )
        (listed,) = view.json()[section]["items"]
        assert (listed["id"], listed["source_scope"]) == (row["id"], "workspace")
    assert (
        await scope_client.get(f"{path}/{row['id']}", headers=outsider)
    ).status_code == 404
    assert (await scope_client.get(path, headers=outsider)).json()["items"] == []
    assert (
        await scope_client.get(CENTER + "/question-count", headers=responder)
    ).json() == {"count": 1}
    notices = (await scope_client.get("/api/notifications", headers=responder)).json()
    assert len(notices) == 1
    assert notices[0]["link"] == {
        "kind": "decision",
        "workspace_slug": test_workspace.slug,
        "source_scope": "workspace",
        "question_id": row["id"],
    }
    assert (await scope_client.get("/api/notifications", headers=outsider)).json() == []

    closed = await scope_client.post(
        f"{path}/{row['id']}/resolve", headers=owner, json={"note": "Chose B."}
    )
    assert closed.status_code == 200 and closed.json()["outcome"] == "resolved"
    for headers in (owner, responder):
        history = (
            await scope_client.get(
                CENTER, headers=headers, params={"section": "question_history"}
            )
        ).json()
        detail = await scope_client.get(f"{path}/{row['id']}", headers=headers)
        assert_decision_response_contract(
            openapi, route, detail.json(), history, "question_history"
        )
        (ended,) = history["question_history"]["items"]
        assert (ended["sender_id"], ended["resolution_note"]) == (
            str(sender.id),
            "Chose B.",
        )
    assert (
        await scope_client.get(CENTER + "/question-count", headers=responder)
    ).json() == {"count": 0}


@pytest.fixture
async def workspace_note(db_session, test_workspace, test_user):
    note = Note(
        workspace_id=test_workspace.id,
        title="Operations",
        content="Which date?",
        created_by=test_user.id,
    )
    db_session.add(note)
    await db_session.flush()
    return note


def body(source, recipient, question="Which date?"):
    return {
        "source_type": "note",
        "source_id": str(source.id),
        "responder_id": str(recipient.id),
        "question": question,
    }


async def test_workspace_admission_and_reads_require_exact_source_scope(
    scope_client,
    db_session,
    test_workspace,
    test_note,
    test_card,
    participants,
    workspace_note,
):
    sender, recipient, _ = participants
    owner = {"x-user-email": sender.email}
    workspace_path = f"/api/workspaces/{test_workspace.slug}/decision-requests"
    board_path = f"/api/workspaces/{test_workspace.slug}/boards/{test_card.board_id}/decision-requests"
    other = Workspace(slug="other-space", name="Other", created_by=sender.id)
    db_session.add(other)
    await db_session.flush()
    other_note = Note(
        workspace_id=other.id,
        title="Other",
        content="Which date?",
        created_by=sender.id,
    )
    malformed = Note(
        workspace_id=test_workspace.id,
        board_id=None,
        card_id=test_card.id,
        title="Wrong parent",
        content="Which date?",
        created_by=sender.id,
    )
    db_session.add_all([other_note, malformed])
    db_session.add_all(
        WorkspaceMember(workspace_id=other.id, user_id=person.id, role="member")
        for person in (sender, recipient)
    )
    await db_session.flush()
    for path, data in (
        (workspace_path, body(test_note, recipient)),
        (workspace_path, body(other_note, recipient)),
        (workspace_path, {**body(test_card, recipient), "source_type": "card"}),
        (workspace_path, body(malformed, recipient)),
        (board_path, body(workspace_note, recipient)),
    ):
        refused = await scope_client.post(path + "/previews", headers=owner, json=data)
        assert refused.status_code == 404
        assert "Which date?" not in refused.text

    _, key_headers = await personal_key(db_session, sender)
    assert (
        await scope_client.post(
            workspace_path + "/previews",
            headers=key_headers,
            json=body(workspace_note, recipient),
        )
    ).status_code == 403
    preview = await scope_client.post(
        workspace_path + "/previews",
        headers=owner,
        json=body(workspace_note, recipient),
    )
    pending_id = preview.json()["id"]
    assert (
        await scope_client.post(
            f"{board_path}/previews/{pending_id}/confirm", headers=owner
        )
    ).status_code == 404
    workspace_note.content = "A new edited draft"
    await db_session.flush()
    assert (
        await scope_client.post(
            f"{workspace_path}/previews/{pending_id}/confirm", headers=owner
        )
    ).status_code == 409
    assert (await scope_client.get(workspace_path, headers=owner)).json()["items"] == []

    other_path = f"/api/workspaces/{other.slug}/decision-requests"
    review = await scope_client.post(
        other_path + "/previews", headers=owner, json=body(other_note, recipient)
    )
    other_id = review.json()["id"]
    assert (
        await scope_client.post(
            f"{workspace_path}/previews/{other_id}/confirm", headers=owner
        )
    ).status_code == 404
    assert (
        await scope_client.post(
            f"{other_path}/previews/{other_id}/confirm", headers=owner
        )
    ).status_code == 201
    assert (
        await scope_client.get(f"{workspace_path}/{other_id}", headers=owner)
    ).status_code == 404
    assert (await scope_client.get(workspace_path, headers=owner)).json()["items"] == []


async def test_move_or_membership_loss_removes_workspace_note_request_metadata(
    scope_client, db_session, test_workspace, test_board, workspace_note, participants
):
    sender, recipient, _ = participants
    owner = {"x-user-email": sender.email}
    receiver = {"x-user-email": recipient.email}
    path = f"/api/workspaces/{test_workspace.slug}/decision-requests"
    preview = (
        await scope_client.post(
            path + "/previews", headers=owner, json=body(workspace_note, recipient)
        )
    ).json()
    confirm = path + "/previews/" + preview["id"] + "/confirm"
    row = (await scope_client.post(confirm, headers=owner)).json()
    detail = path + "/" + row["id"]
    board = f"/api/workspaces/{test_workspace.slug}/boards/{test_board.id}/decision-requests/"
    for wrong in (board + row["id"], board + "previews/" + preview["id"] + "/confirm"):
        method = "GET" if "confirm" not in wrong else "POST"
        assert (
            await scope_client.request(method, wrong, headers=owner)
        ).status_code == 404
    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == recipient.id,
        )
    )
    assert (await scope_client.get(detail, headers=receiver)).status_code in (403, 404)
    assert (await scope_client.post(confirm, headers=owner)).status_code == 404
    assert (
        await scope_client.get(CENTER + "/question-count", headers=receiver)
    ).json() == {"count": 0}
    assert (await scope_client.get("/api/notifications", headers=receiver)).json() == []
    db_session.add(
        WorkspaceMember(
            workspace_id=test_workspace.id, user_id=recipient.id, role="member"
        )
    )
    workspace_note.board_id = test_board.id
    await db_session.flush()
    for headers, section in ((owner, "sent_questions"), (receiver, "questions")):
        assert (await scope_client.get(detail, headers=headers)).status_code == 404
        assert (await scope_client.get(path, headers=headers)).json()["items"] == []
        center = (
            await scope_client.get(CENTER, params={"section": section}, headers=headers)
        ).json()
        assert center[section]["total"] == 0
    assert (
        await scope_client.post(
            detail + "/response", headers=receiver, json={"outcome": "declined"}
        )
    ).status_code == 404
    assert (await scope_client.get("/api/notifications", headers=receiver)).json() == []


async def test_request_budget_and_deduplication_span_board_and_workspace_notes(
    scope_client,
    db_session,
    monkeypatch,
    test_workspace,
    test_note,
    workspace_note,
    participants,
):
    monkeypatch.setattr(settings, "DECISION_PAIR_LIMIT", 1)
    sender, recipient, _ = participants
    owner = {"x-user-email": sender.email}
    root = f"/api/workspaces/{test_workspace.slug}"
    ws = root + "/decision-requests"
    board = f"{root}/boards/{test_note.board_id}/decision-requests"
    for path, note, status in (
        (ws, workspace_note, 201),
        (ws, workspace_note, 201),
        (board, test_note, 429),
    ):
        prepared = await scope_client.post(
            path + "/previews", headers=owner, json=body(note, recipient)
        )
        assert prepared.status_code == 201
        result = await scope_client.post(
            path + "/previews/" + prepared.json()["id"] + "/confirm", headers=owner
        )
        assert result.status_code == status, result.text
    assert (
        await db_session.scalar(select(func.count()).select_from(DecisionDelivery)) == 1
    )
    assert len((await scope_client.get(ws, headers=owner)).json()["items"]) == 1
    assert (
        len(
            (
                await scope_client.get(
                    "/api/notifications", headers={"x-user-email": recipient.email}
                )
            ).json()
        )
        == 1
    )


@pytest.mark.parametrize(
    "initially_enabled", [True, False], ids=["writer-first", "recovery-first"]
)
async def test_pooled_apps_advertise_and_honor_workspace_decision_admission(
    initially_enabled,
    monkeypatch,
    db_session,
    scope_client,
    test_workspace,
    workspace_note,
    participants,
):
    sender, recipient, _ = participants
    owner = {"x-user-email": sender.email}
    previews = f"/api/workspaces/{test_workspace.slug}/decision-requests/previews"
    decision = body(workspace_note, recipient)
    pending = await scope_client.post(previews, headers=owner, json=decision)
    assert pending.status_code == 201, pending.text
    confirm = f"{previews}/{pending.json()['id']}/confirm"

    async def database():
        yield db_session

    pool = HttpAppPool()
    for enabled in (initially_enabled, not initially_enabled):
        monkeypatch.setattr(
            settings, "WORKSPACE_NOTE_DECISION_REQUESTS_ENABLED", enabled
        )
        with closing(pool.new_test()) as factory:
            app = factory()
            app.dependency_overrides[get_db] = database
            async with AsyncClient(
                transport=ASGITransport(app), base_url="http://test", headers=owner
            ) as client:
                profile = await client.get("/api/me")
                preview = await client.post(previews, json=decision)
                confirmed = await client.post(confirm)
        assert profile.status_code == 200
        assert (
            profile.json()["workspace_note_decision_requests_available"],
            preview.status_code,
            confirmed.status_code,
        ) == ((True, 201, 201) if enabled else (False, 405, 404))


async def test_recovery_app_preserves_workspace_questions_and_disables_only_new_workspace_requests(
    scope_client,
    db_session,
    monkeypatch,
    test_workspace,
    test_note,
    workspace_note,
    participants,
):
    sender, recipient, _ = participants
    owner = {"x-user-email": sender.email}
    receiver = {"x-user-email": recipient.email}
    root = f"/api/workspaces/{test_workspace.slug}"
    path = root + "/decision-requests"
    board = f"{root}/boards/{test_note.board_id}/decision-requests"
    assert (await scope_client.get("/api/me", headers=owner)).json()[
        "workspace_note_decision_requests_available"
    ]

    async def review(client, path, data):
        result = await client.post(path + "/previews", headers=owner, json=data)
        assert result.status_code == 201, result.text
        return path + "/previews/" + result.json()["id"] + "/confirm"

    sent = await scope_client.post(
        await review(scope_client, path, body(workspace_note, recipient)), headers=owner
    )
    outstanding = await review(
        scope_client, path, body(workspace_note, recipient, "A second question?")
    )
    monkeypatch.setattr(settings, "WORKSPACE_NOTE_DECISION_REQUESTS_ENABLED", False)
    recovery = create_app()

    async def database():
        yield db_session

    recovery.dependency_overrides[get_db] = database
    async with AsyncClient(
        transport=ASGITransport(app=recovery), base_url="http://test"
    ) as client:
        assert not (await client.get("/api/me", headers=owner)).json()[
            "workspace_note_decision_requests_available"
        ]
        assert (
            await client.post(
                path + "/previews", headers=owner, json=body(workspace_note, recipient)
            )
        ).status_code in (404, 405)
        assert (await client.post(outstanding, headers=owner)).status_code in (404, 405)
        row = (await client.get(path, headers=receiver)).json()["items"][0]
        assert row["id"] == sent.json()["id"] and row["source_scope"] == "workspace"
        answered = await client.post(
            path + "/" + row["id"] + "/response",
            headers=receiver,
            json={"outcome": "answered", "answer": "Next week"},
        )
        assert answered.status_code == 200 and answered.json()["answer"] == "Next week"
        history = (
            await client.get(
                CENTER, headers=owner, params={"section": "question_history"}
            )
        ).json()
        assert history["question_history"]["items"][0]["id"] == row["id"]
        sent_board = await client.post(
            await review(client, board, body(test_note, recipient)), headers=owner
        )
        assert (
            sent_board.status_code == 201
            and sent_board.json()["source_scope"] == "board"
        )


async def test_workspace_note_source_pages_preserve_scope_and_legacy_detail_fields(
    scope_client, test_workspace, test_board, participants
):
    sender, recipient, outsider = participants
    root = f"/api/workspaces/{test_workspace.slug}"
    path = root + "/decision-requests"
    headers = {"x-user-email": sender.email}
    note = await scope_client.post(
        root + "/notes", headers=headers, json={"title": "Release", "content": "Plan"}
    )
    assert note.status_code == 201
    source = {"source_id": note.json()["id"], "source_type": "note"}
    ids = []
    for question in ("Ready for review?", "Who approves?"):
        preview = await scope_client.post(
            path + "/previews",
            headers=headers,
            json={**source, "question": question, "responder_id": str(recipient.id)},
        )
        assert preview.status_code == 201
        sent = await scope_client.post(
            f"{path}/previews/{preview.json()['id']}/confirm", headers=headers
        )
        assert sent.status_code == 201
        ids.append(sent.json()["id"])

    params = {**source, "limit": 1}
    first = (await scope_client.get(path, headers=headers, params=params)).json()
    continuation = {**params, "cursor": first["next_cursor"]}
    second = (await scope_client.get(path, headers=headers, params=continuation)).json()
    assert [row["id"] for row in first["items"] + second["items"]] == ids[::-1]
    assert set(second) == {"items"}
    for row in first["items"] + second["items"]:
        assert row["board_id"] is None and row["source_scope"] == "workspace"
        assert row["answer"] is None and row["outcome"] is None
    board_path = root + f"/boards/{test_board.id}/decision-requests"
    assert (
        await scope_client.get(board_path, headers=headers, params=continuation)
    ).status_code == 422
    unrelated = await scope_client.get(
        path, headers={"x-user-email": outsider.email}, params=params
    )
    assert unrelated.status_code == 200 and unrelated.json() == {"items": []}
