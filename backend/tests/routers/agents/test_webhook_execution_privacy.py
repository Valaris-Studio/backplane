# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from unittest.mock import AsyncMock, patch

import pytest
from sqlalchemy import select

from app.core import events
from app.models.agents.execution import AgentExecution
from app.repositories.agents.execution import ExecutionRepository
from app.schemas.agents.execution import ExecutionCreate
from app.services.agents.execution import ExecutionService


DESTINATION = "https://example.invalid/path/receipt-marker"


async def start(db, workspace, agent, action, summary):
    return await ExecutionService(db).start_execution(
        agent.id,
        ExecutionCreate(workspace_slug=workspace.slug, action=action, input_summary=summary),
    )


@pytest.mark.parametrize(
    "action,summary,tools,protected",
    [
        ("mcp_session", "MCP tool call 'create_webhook' in workspace 'default'", None, True),
        ("mcp_session", "MCP session", ["mcp__backplane__update_webhook"], True),
        ("mcp_session", "MCP session", ["mcp__elsewhere__update_webhook"], False),
        ("mcp_session", "Combined session", ["update_webhook", "create_card"], False),
        ("implement", "MCP tool call 'create_webhook' in workspace 'default'", ["create_webhook"], False),
    ],
)
async def test_finalize_parent_and_retry(
    client, db_session, test_workspace, test_agent, action, summary, tools, protected,
):
    execution = await start(db_session, test_workspace, test_agent, action, summary)
    path = f"/api/agents/{test_agent.id}/executions/{execution.id}"
    changes = {"output_summary": DESTINATION, "error_message": DESTINATION}
    if tools:
        changes["tools_used"] = tools
    expected = None if protected else DESTINATION

    with patch("app.services.agents.execution.event_bus.publish", new_callable=AsyncMock) as publish:
        for status in ("completed", "failed"):
            response = await client.patch(path, json={"status": status, **changes})
            assert response.status_code == 200, response.text
            assert response.json()["status"] == "completed"
            assert response.json()["output_summary"] == response.json()["error_message"] == expected
            persisted = await db_session.execute(
                select(AgentExecution.output_summary, AgentExecution.error_message)
                .where(AgentExecution.id == execution.id)
            )
            assert persisted.one() == (expected, expected)

        publish.assert_awaited_once()
        assert publish.await_args.kwargs["event_type"] == events.EXECUTION_COMPLETED
        payload = publish.await_args.kwargs["payload"]
        assert payload["output_summary"] == payload["error_message"] == expected
        assert payload["execution_id"] == str(execution.id)


async def test_historical_parent_reads_hide_content_without_rewriting(
    client, db_session, test_workspace, test_agent,
):
    execution = await start(
        db_session, test_workspace, test_agent, "mcp_session",
        "MCP tool call 'list_webhooks' in workspace 'default'",
    )
    await ExecutionRepository(db_session).update(
        execution, error_message=DESTINATION, output_summary=DESTINATION,
        tools_used=["list_webhooks"],
    )
    workspace_path = f"/api/workspaces/{test_workspace.slug}/executions"
    for path in [
        f"/api/agents/{test_agent.id}/executions",
        f"/api/agents/{test_agent.id}/executions?summary=true",
        workspace_path, f"{workspace_path}?summary=true", f"{workspace_path}/{execution.id}",
    ]:
        response = await client.get(path)
        assert response.status_code == 200, response.text
        assert DESTINATION not in response.text
        result = response.json()
        parent = result[0] if isinstance(result, list) else result
        assert parent["id"] == str(execution.id)
        assert parent["error_message"] is parent["output_summary"] is None
        assert parent["tools_used"] == ["list_webhooks"]

    persisted = await db_session.execute(
        select(AgentExecution.output_summary, AgentExecution.error_message)
        .where(AgentExecution.id == execution.id)
    )
    assert persisted.one() == (DESTINATION, DESTINATION)
