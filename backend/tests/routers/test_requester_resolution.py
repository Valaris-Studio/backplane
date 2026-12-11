# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from sqlalchemy import delete

from app.models.workspace import WorkspaceMember
from tests.routers.test_personal_briefing import personal_key, scope_client  # noqa: F401


async def test_requester_can_close_own_question_without_answering_for_the_responder(
    scope_client,  # noqa: F811
    db_session,
    test_workspace,
    test_board,
    test_card,
    test_user,
    second_user,
):
    db_session.add(
        WorkspaceMember(
            workspace_id=test_workspace.id, user_id=second_user.id, role="member"
        )
    )
    await db_session.flush()
    workspace_id = test_workspace.id
    requester_id = test_user.id
    card_id = str(test_card.id)
    requester = {"x-user-email": test_user.email}
    responder = {"x-user-email": second_user.email}
    _, key = await personal_key(db_session, test_user)
    board = f"/api/workspaces/{test_workspace.slug}/boards/{test_board.id}"
    base = board + "/decision-requests"
    preview = await scope_client.post(
        base + "/previews",
        headers=requester,
        json={
            "source_type": "card",
            "source_id": card_id,
            "responder_id": str(second_user.id),
            "question": "Which shipping date should we use?",
        },
    )
    assert preview.status_code == 201, preview.text
    sent = await scope_client.post(
        base + "/previews/" + preview.json()["id"] + "/confirm", headers=requester
    )
    assert sent.status_code == 201, sent.text
    question_id = sent.json()["id"]
    detail = base + "/" + question_id
    resolve = detail + "/resolve"
    note = {"note": "The dates were agreed in the planning call."}
    assert sent.json()["can_resolve"] is True
    assert (await scope_client.get(detail, headers=responder)).json()[
        "can_resolve"
    ] is False
    assert (await scope_client.get(detail, headers=key)).json()["can_resolve"] is False
    assert (
        await scope_client.post(resolve, headers=responder, json=note)
    ).status_code == 404
    assert (await scope_client.post(resolve, headers=key, json=note)).status_code == 403
    assert (
        await scope_client.post(board + "/freeze", headers=requester)
    ).status_code == 200
    assert (
        await scope_client.post(resolve, headers=requester, json=note)
    ).status_code == 409
    assert (
        await scope_client.post(board + "/unfreeze", headers=requester)
    ).status_code == 200
    # Losing the source after seeing the control invalidates that action.
    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id,
            WorkspaceMember.user_id == requester_id,
        )
    )
    assert (
        await scope_client.post(resolve, headers=requester, json=note)
    ).status_code in (403, 404)
    assert (await scope_client.get(detail, headers=responder)).json()["outcome"] is None
    db_session.add(
        WorkspaceMember(workspace_id=workspace_id, user_id=requester_id, role="owner")
    )
    await db_session.flush()

    result = await scope_client.post(resolve, headers=requester, json=note)
    assert result.status_code == 200, result.text
    record = result.json()
    assert record["outcome"] == "resolved" and record["responded_at"]
    assert record["can_resolve"] is False
    assert record["resolution_note"] == note["note"] and record["answer"] is None
    assert record["sender_name"] == sent.json()["sender_name"]
    assert (await scope_client.get(detail, headers=responder)).json() == record
    assert (
        await scope_client.get(
            base,
            headers=requester,
            params={"source_id": card_id, "source_type": "card"},
        )
    ).json()["items"] == [record]
    assert (
        await scope_client.get(
            "/api/me/resolution-center/question-count", headers=responder
        )
    ).json() == {"count": 0}
    assert (
        await scope_client.post(resolve, headers=requester, json=note)
    ).json() == record
    assert (
        await scope_client.post(resolve, headers=requester, json={"note": "changed"})
    ).status_code == 409
    answer = await scope_client.post(
        detail + "/response",
        headers=responder,
        json={"outcome": "answered", "answer": "Tuesday"},
    )
    assert answer.status_code == 409
    listing = await scope_client.get(
        "/api/me/resolution-center", headers=responder, params={"section": "questions"}
    )
    assert listing.json()["questions"] == {
        "items": [],
        "status": "complete",
        "total": 0,
    }
    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == workspace_id,
            WorkspaceMember.user_id == requester_id,
        )
    )
    assert (
        await scope_client.post(resolve, headers=requester, json=note)
    ).status_code in (403, 404)
