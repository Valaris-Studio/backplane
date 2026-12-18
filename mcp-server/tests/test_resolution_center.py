# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import json
from uuid import uuid4

import httpx
import pytest

from valaris_mcp.toolsets import default_hand


@pytest.mark.anyio
async def test_personal_hand_tracks_a_selected_ask_without_a_public_write(mock_client, ctx):
    names = {
        "get_my_resolution_center",
        "create_personal_watch",
        "update_personal_watch",
        "delete_personal_watch",
    }
    assert names <= default_hand()
    from valaris_mcp.tools import resolution_center as tools

    delivery = uuid4()
    mock_client.post.return_value = {"id": str(uuid4())}
    await tools.create_personal_watch(delivery, "a" * 64, "Which version?", "Decide", ctx=ctx)
    mock_client.post.assert_awaited_once_with(
        "/me/watches",
        {
            "notification_id": str(delivery),
            "source_revision": "a" * 64,
            "selection": "Which version?",
            "label": "Decide",
        },
    )


@pytest.mark.anyio
async def test_read_the_delivered_source_by_itself(mock_client, ctx):
    from valaris_mcp.tools.resolution_center import get_my_resolution_center

    notification_id = uuid4()
    mock_client.get.return_value = {"text": "Which VM version?", "source_revision": "1" * 64}
    result = json.loads(await get_my_resolution_center(notification_id=notification_id, ctx=ctx))
    mock_client.get.assert_awaited_once_with(f"/me/watch-sources/{notification_id}")
    assert result["text"] == "Which VM version?"


@pytest.mark.anyio
@pytest.mark.parametrize(
    "filters",
    [
        {"workspace": "a"},
        {"status": "closed"},
        {"section": "approvals"},
        {"cursor": "a"},
        {"limit": 1},
    ],
)
async def test_source_mode_refuses_list_filters(mock_client, ctx, filters):
    from valaris_mcp.tools.resolution_center import get_my_resolution_center

    result = json.loads(
        await get_my_resolution_center(notification_id=uuid4(), ctx=ctx, **filters)
    )
    assert result["error"] and "without list filters" in result["message"]
    mock_client.get.assert_not_awaited()


@pytest.mark.anyio
@pytest.mark.parametrize("section", ["sent_questions", "paused_questions", "question_history"])
async def test_agent_can_continue_each_personal_decision_list(mock_client, ctx, section):
    from valaris_mcp.server import mcp
    from valaris_mcp.tools.resolution_center import get_my_resolution_center

    tool = next(tool for tool in await mcp.list_tools() if tool.name == "get_my_resolution_center")
    variants = tool.inputSchema["properties"]["section"]["anyOf"]
    assert section in next(variant["enum"] for variant in variants if "enum" in variant)

    page = {"total": 2, "items": [{"id": "second-request"}], "status": "complete"}
    mock_client.get.return_value = {section: page}
    result = json.loads(
        await get_my_resolution_center(
            section=section, workspace="studio", cursor="next-page", limit=1, ctx=ctx
        )
    )
    assert result[section] == page
    mock_client.get.assert_awaited_once_with(
        "/me/resolution-center",
        section=section,
        workspace="studio",
        cursor="next-page",
        status="active",
        limit=1,
    )


SENT_AT = "2026-12-11T10:00:00Z"


def decision_receipt(request_id: str, *, delivery: str, board_id: str | None = "pilot-board") -> dict:
    """A receipt as the backend serializes it."""
    return {
        "id": request_id,
        "sender_id": "user-ana",
        "sender_name": "Ana",
        "responder_id": "user-sebastian",
        "responder_name": "Sebastián Rojas",
        "workspace": "studio",
        "board_id": board_id,
        "board_frozen": False,
        "source_type": "card",
        "source_id": "card-1",
        "source_title": "Vendor proposal",
        "source_scope": "board" if board_id else "workspace",
        "sent_at": SENT_AT,
        "question": "Do we continue with this proposal?",
        "outcome": None,
        "answer": None,
        "resolution_note": None,
        "responded_at": None,
        "can_resolve": False,
        "origin": "agent",
        "requested_via": "Laptop agent",
        "url": f"https://backplane.test/-/resolution-center?workspace=studio&question={request_id}",
        "delivery": delivery,
    }


def backend_refusal(status: int, body: dict) -> httpx.HTTPStatusError:
    request = httpx.Request("POST", "http://test/api/workspaces/studio/decision-requests")
    response = httpx.Response(status, json=body, request=request)
    return httpx.HTTPStatusError(str(status), request=request, response=response)


def test_decision_requests_are_sent_from_the_default_hand_and_read_by_id_from_its_toolset():
    from valaris_mcp.catalog import TOOL_META, tool_annotations
    from valaris_mcp.toolsets import tools_in_toolset

    assert "request_decision" in default_hand()
    # The center's sent_questions and question_history already carry the outcome.
    assert "get_decision_request" not in default_hand()
    assert "get_decision_request" in tools_in_toolset("activity")
    sent = tool_annotations("request_decision", TOOL_META["request_decision"])
    assert (sent.readOnlyHint, sent.destructiveHint, sent.idempotentHint) == (False, False, True)
    read = tool_annotations("get_decision_request", TOOL_META["get_decision_request"])
    assert read.readOnlyHint is True
    for name in ("request_decision", "get_decision_request"):
        assert TOOL_META[name].category == "activity"
        # The question and the answer are between the two people only.
        assert TOOL_META[name].private is True


@pytest.mark.anyio
async def test_request_decision_on_a_card_sends_once_through_the_board(mock_client, ctx):
    from valaris_mcp.tools.resolution_center import request_decision

    source_id, retry_key, request_id = uuid4(), uuid4(), str(uuid4())
    mock_client.post.return_value = decision_receipt(request_id, delivery="sent")

    receipt = json.loads(
        await request_decision(
            "studio",
            "card",
            source_id,
            "Sebastián",
            "Do we continue with this proposal?",
            board_id="pilot-board",
            client_request_id=str(retry_key),
            ctx=ctx,
        )
    )

    mock_client.post.assert_awaited_once_with(
        "/workspaces/studio/boards/pilot-board/decision-requests",
        {
            "source_type": "card",
            "source_id": str(source_id),
            "responder": "Sebastián",
            "question": "Do we continue with this proposal?",
            "client_request_id": str(retry_key),
        },
    )
    assert receipt["id"] == request_id
    assert receipt["delivery"] == "sent"
    assert receipt["url"].endswith(f"question={request_id}")
    hint = receipt["_hint"]
    assert "Sebastián Rojas" in hint and "Backplane" in hint
    # The default hand reads the outcome through the center.
    assert "get_my_resolution_center" in hint
    assert "sent_questions" in hint and "question_history" in hint
    assert request_id in hint and "pilot-board" in hint


@pytest.mark.anyio
async def test_request_decision_on_a_workspace_note_sends_through_the_workspace(mock_client, ctx):
    from valaris_mcp.tools.resolution_center import request_decision

    note_id, request_id = uuid4(), str(uuid4())
    mock_client.post.return_value = decision_receipt(request_id, delivery="sent", board_id=None)

    receipt = json.loads(
        await request_decision("studio", "note", note_id, "seb@example.test", "Two or three?", ctx=ctx)
    )

    mock_client.post.assert_awaited_once_with(
        "/workspaces/studio/decision-requests",
        {
            "source_type": "note",
            "source_id": str(note_id),
            "responder": "seb@example.test",
            "question": "Two or three?",
        },
    )
    assert "get_my_resolution_center" in receipt["_hint"]
    assert "board_id" not in receipt["_hint"]


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("argument", "value"),
    [("client_request_id", "retry-1"), ("responder", "x" * 321)],
)
async def test_request_decision_refuses_an_argument_the_backend_would_reject(
    mock_client, ctx, argument, value
):
    from valaris_mcp.tools.resolution_center import request_decision

    arguments = {"responder": "Sebastián", "client_request_id": str(uuid4()), argument: value}
    refusal = json.loads(
        await request_decision("studio", "card", uuid4(), question="Continue?", ctx=ctx, **arguments)
    )

    assert refusal["error"] is True
    assert refusal["error_code"] == "invalid_argument"
    assert refusal["argument"] == argument
    assert argument in refusal["message"]
    mock_client.post.assert_not_awaited()


@pytest.mark.anyio
async def test_request_decision_retried_says_nothing_new_was_sent(mock_client, ctx):
    from valaris_mcp.tools.resolution_center import request_decision

    request_id = str(uuid4())
    mock_client.post.return_value = decision_receipt(request_id, delivery="already_sent")

    receipt = json.loads(
        await request_decision(
            "studio", "card", uuid4(), "Sebastián", "Continue?", board_id="pilot-board", ctx=ctx
        )
    )

    assert receipt["delivery"] == "already_sent"
    assert receipt["id"] == request_id
    assert "nothing new was sent" in receipt["_hint"]
    assert "get_my_resolution_center" in receipt["_hint"]


@pytest.mark.anyio
async def test_request_decision_ambiguous_responder_keeps_the_candidates_to_ask_about(
    mock_client, ctx
):
    from valaris_mcp.tools.resolution_center import request_decision

    candidates = [
        {"user_id": "user-1", "name": "Sebastián Rojas", "email": "sebastian.r@example.test"},
        {"user_id": "user-2", "name": "Sebastian Mena", "email": "sebastian.m@example.test"},
    ]
    mock_client.post.side_effect = backend_refusal(
        409,
        {
            "detail": "More than one member matches this responder.",
            "error_code": "decision_responder_ambiguous",
            "error_params": {"candidates": candidates},
        },
    )

    refusal = json.loads(
        await request_decision(
            "studio", "card", uuid4(), "Sebastian", "Continue?", board_id="pilot-board", ctx=ctx
        )
    )

    assert refusal["error"] is True
    assert refusal["status"] == 409
    assert refusal["error_code"] == "decision_responder_ambiguous"
    assert refusal["error_params"]["candidates"] == candidates
    hint = refusal["_hint"]
    assert "Nothing was sent" in hint
    assert "ask" in hint and "user_id" in hint and "email" in hint


@pytest.mark.anyio
async def test_request_decision_unknown_responder_says_nothing_was_sent(mock_client, ctx):
    from valaris_mcp.tools.resolution_center import request_decision

    mock_client.post.side_effect = backend_refusal(
        422,
        {
            "detail": "No member of this workspace matches this responder.",
            "error_code": "decision_responder_not_found",
        },
    )

    refusal = json.loads(
        await request_decision("studio", "note", uuid4(), "Nobody Here", "Continue?", ctx=ctx)
    )

    assert refusal["status"] == 422
    assert refusal["error_code"] == "decision_responder_not_found"
    assert "Nothing was sent" in refusal["_hint"]


@pytest.mark.anyio
async def test_request_decision_delivery_limit_keeps_error_and_discourages_automatic_retry(
    mock_client, ctx
):
    from valaris_mcp.tools.resolution_center import request_decision

    mock_client.post.side_effect = backend_refusal(
        429, {"detail": "Request was not sent. Try later.", "error_code": "decision_limit_reached"}
    )
    refusal = json.loads(
        await request_decision("studio", "note", uuid4(), "Alex", "Continue?", ctx=ctx)
    )
    mock_client.post.assert_awaited_once()
    assert refusal["status"] == 429
    assert refusal["error_code"] == "decision_limit_reached"
    assert refusal["message"] == "Request was not sent. Try later."
    hint = refusal["_hint"]
    assert "Nothing was sent or queued" in hint
    assert "shared across projects" in hint
    assert "privately" in hint and "Do not automatically retry" in hint
    assert "client_request_id" in hint


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("status", "code"), [(429, "rate_limited"), (503, "decision_limit_reached")]
)
async def test_request_decision_other_refusals_pass_through_unchanged(
    mock_client, ctx, status, code
):
    from valaris_mcp.tools.resolution_center import request_decision

    mock_client.post.side_effect = backend_refusal(
        status, {"detail": "Unavailable", "error_code": code}
    )
    refusal = json.loads(
        await request_decision(
            "studio", "card", uuid4(), "Alex", "Continue?", board_id="pilot-board", ctx=ctx
        )
    )
    mock_client.post.assert_awaited_once()
    assert refusal == {
        "error": True,
        "status": status,
        "message": "Unavailable",
        "error_code": code,
    }


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("board_id", "path"),
    [
        ("pilot-board", "/workspaces/studio/boards/pilot-board/decision-requests/{id}"),
        (None, "/workspaces/studio/decision-requests/{id}"),
    ],
    ids=["board", "workspace-note"],
)
async def test_get_decision_request_reads_the_outcome_where_it_was_sent(
    mock_client, ctx, board_id, path
):
    from valaris_mcp.tools.resolution_center import get_decision_request

    request_id = uuid4()
    answered = {
        **decision_receipt(str(request_id), delivery="sent", board_id=board_id),
        "outcome": "answered",
        "answer": "Yes, continue.",
    }
    del answered["url"], answered["delivery"]
    mock_client.get.return_value = answered

    decision = json.loads(
        await get_decision_request("studio", request_id, board_id=board_id, ctx=ctx)
    )

    mock_client.get.assert_awaited_once_with(path.format(id=request_id))
    assert decision["outcome"] == "answered"
    assert decision["answer"] == "Yes, continue."


@pytest.mark.anyio
async def test_get_decision_request_says_an_open_request_waits_for_the_responder(mock_client, ctx):
    from valaris_mcp.tools.resolution_center import get_decision_request

    request_id = uuid4()
    waiting = decision_receipt(str(request_id), delivery="sent")
    del waiting["url"], waiting["delivery"]
    mock_client.get.return_value = waiting

    decision = json.loads(await get_decision_request("studio", request_id, board_id="pilot-board", ctx=ctx))

    assert decision["outcome"] is None
    assert "Not answered yet" in decision["_hint"]
    assert "Backplane" in decision["_hint"]
