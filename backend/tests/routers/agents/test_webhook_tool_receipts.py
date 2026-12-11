# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

from app.models.agents.tool_invocation import ToolInvocation
from tests.routers.agents.test_tool_invocations import _create_agent, _create_execution


async def test_execution_receipts_hide_webhook_content_for_new_and_historical_rows(
    client, db_session, test_user, test_workspace,
):
    agent = await _create_agent(client)
    execution = await _create_execution(client, agent["id"])
    collection = f"/api/agents/{agent['id']}/executions"
    workspace = "/api/workspaces/default/executions"
    marker = uuid.uuid4().hex
    names = ["list_webhooks", "mcp__valaris__get_webhook", "mcp__backplane__update_webhook", "mcp__other__get_webhook"]
    bodies = [{"tool_name": name, "arguments_summary": marker, "result_summary": marker,
               "error_message": marker, "status": "failed", "position": i}
              for i, name in enumerate(names)]
    added = await client.post(f"{collection}/{execution['id']}/tool-invocations", json=bodies)
    assert added.status_code == 201

    def check(rows):
        assert len(rows) == len(names)
        for row in rows:
            sensitive = row["tool_name"] in names[:3]
            assert row["status"] == "failed"
            summaries = (row["arguments_summary"], row["result_summary"], row["error_message"])
            assert summaries == (("", None, None) if sensitive else (marker, marker, marker))

    check(added.json())
    for row in added.json():
        stored = await db_session.get(ToolInvocation, uuid.UUID(row["id"]))
        if row["tool_name"] in names[:3]:
            assert stored.arguments_summary == ""
            assert stored.result_summary is None and stored.error_message is None
            stored.arguments_summary = stored.result_summary = stored.error_message = marker
    await db_session.flush()
    for url in (collection, workspace):
        response = await client.get(url, params={"summary": False})
        assert response.status_code == 200
        check(next(row for row in response.json() if row["id"] == execution["id"])["tool_invocations"])
    detail = await client.get(f"{workspace}/{execution['id']}")
    assert detail.status_code == 200
    check(detail.json()["tool_invocations"])
