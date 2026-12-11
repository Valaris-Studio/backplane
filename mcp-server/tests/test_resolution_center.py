# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import json
from uuid import uuid4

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
