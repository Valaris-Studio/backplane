# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from app.models.workspace import WorkspaceMember
from tests.routers.test_personal_briefing import scope_client  # noqa: F401


async def test_freezing_pauses_an_open_request_until_its_board_is_unfrozen(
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
    owner = {"x-user-email": test_user.email}
    responder = {"x-user-email": second_user.email}
    board_path = f"/api/workspaces/{test_workspace.slug}/boards/{test_board.id}"
    decisions = f"{board_path}/decision-requests"
    card_id = str(test_card.id)
    center = "/api/me/resolution-center"
    preview = await scope_client.post(
        decisions + "/previews",
        headers=owner,
        json={
            "source_type": "card",
            "source_id": card_id,
            "responder_id": str(second_user.id),
            "question": "Should we ship?",
        },
    )
    assert preview.status_code == 201, preview.text
    send = await scope_client.post(
        f"{decisions}/previews/{preview.json()['id']}/confirm", headers=owner
    )
    assert send.status_code == 201, send.text
    question_id = send.json()["id"]
    detail = f"{decisions}/{question_id}"

    async def check_actionable(expected_ids):
        section = await scope_client.get(
            center, headers=responder, params={"section": "questions"}
        )
        assert section.status_code == 200
        questions = section.json()["questions"]
        assert [item["id"] for item in questions["items"]] == expected_ids
        assert questions["total"] == len(expected_ids)
        badge = await scope_client.get(center + "/question-count", headers=responder)
        assert badge.json() == {"count": len(expected_ids)}

    await check_actionable([question_id])
    frozen = await scope_client.post(board_path + "/freeze", headers=owner)
    assert frozen.status_code == 200, frozen.text
    await check_actionable([])
    for headers, section in (
        (owner, "sent_questions"),
        (responder, "paused_questions"),
    ):
        listing = await scope_client.get(
            center, headers=headers, params={"section": section}
        )
        page = listing.json()[section]
        assert page["total"] == 1
        (paused,) = page["items"]
        assert (
            paused["id"] == question_id
            and paused["board_frozen"]
            and not paused["can_resolve"]
        )
    for headers in (owner, responder):
        history = await scope_client.get(
            decisions,
            headers=headers,
            params={"source_id": card_id, "source_type": "card"},
        )
        read = await scope_client.get(detail, headers=headers)
        assert read.status_code == 200 and read.json()["board_frozen"] is True
        assert read.json()["outcome"] is None
        assert history.json()["items"] == [read.json()]
    for response in ({"outcome": "declined"}, {"outcome": "answered", "answer": "Yes"}):
        denied = await scope_client.post(
            detail + "/response", headers=responder, json=response
        )
        assert denied.status_code == 409, denied.text

    unfrozen = await scope_client.post(board_path + "/unfreeze", headers=owner)
    assert unfrozen.status_code == 200, unfrozen.text
    await check_actionable([question_id])
    paused = await scope_client.get(
        center, headers=responder, params={"section": "paused_questions"}
    )
    assert paused.json()["paused_questions"]["total"] == 0
    assert (await scope_client.get(detail, headers=responder)).json()[
        "board_frozen"
    ] is False
    reply = await scope_client.post(
        detail + "/response",
        headers=responder,
        json={"outcome": "answered", "answer": "Yes"},
    )
    assert reply.status_code == 200, reply.text
    assert (await scope_client.get(detail, headers=owner)).json()["answer"] == "Yes"
    await check_actionable([])
