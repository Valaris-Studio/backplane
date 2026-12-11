# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import hashlib
import json
import uuid
from datetime import datetime, timezone

import pytest
from sqlalchemy import delete, func, select

from app.exceptions import ResourceNotFoundError
from app.models.mcp_invocation import MCPInvocation
from app.models.workspace import WorkspaceMember, WorkspaceRole
from app.schemas.mcp_invocation import MCPInvocationCreate
from app.services.mcp_invocation import MCPInvocationService
from tests.test_mcp_invocations import outcome

ROUTE = "/api/me/mcp-invocations"
SUMMARIES = ("arguments_summary", "result_summary", "error_message")
WEBHOOK_TOOLS = ("create_webhook", "get_webhook", "list_webhooks", "update_webhook", "delete_webhook")


def legacy_body(tool):
    marker = "private-fixture-" + uuid.uuid4().hex
    return outcome(
        tool_name=tool, status="failed",
        arguments_summary=('{"url":"https://receiver.example.test/' + marker + "a" * 200)[:200],
        result_summary=('{"webhooks":[{"url":"https://receiver.example.test/' + marker + "b" * 500)[:500],
        error_message="HTTP error at " + marker,
    )


def assert_private(result, body):
    assert all(result[field] is None for field in SUMMARIES)
    for key in ("id", "tool_name", "status", "duration_seconds"):
        assert result[key] == body[key]
    for key in ("started_at", "completed_at"):
        assert datetime.fromisoformat(result[key]) == datetime.fromisoformat(body[key])


@pytest.mark.parametrize("tool", WEBHOOK_TOOLS)
async def test_old_clients_cannot_store_webhook_receipt_summaries(
    client, db_session, test_workspace, tool,
):
    body = legacy_body(tool)
    response = await client.post(ROUTE, json=body)
    assert response.status_code == 200
    assert_private(response.json(), body)
    row = await db_session.get(MCPInvocation, uuid.UUID(body["id"]))
    assert all(getattr(row, field) is None for field in SUMMARIES)
    assert (await client.post(ROUTE, json=body)).json() == response.json()
    assert (await client.get(f"{ROUTE}/{row.id}")).json() == response.json()
    assert (await client.post(ROUTE, json={**body, "error_message": "another outcome"})).status_code == 409
    assert await db_session.scalar(select(func.count()).select_from(MCPInvocation)) == 1


async def test_historical_receipt_private_on_read_and_retry_across_role_changes(
    client, db_session, test_workspace, test_user, second_user,
):
    body = legacy_body("get_webhook")
    parsed = MCPInvocationCreate.model_validate(body)
    digest = hashlib.sha256(json.dumps(parsed.model_dump(mode="json"), sort_keys=True).encode()).hexdigest()
    row = MCPInvocation(**parsed.model_dump(), owner_id=test_user.id, workspace_id=test_workspace.id,
                        scope_status="authorized", payload_hash=digest, created_at=datetime.now(timezone.utc))
    membership = await db_session.get(WorkspaceMember, (test_workspace.id, test_user.id))
    membership.role = WorkspaceRole.admin
    db_session.add_all([row, WorkspaceMember(workspace_id=test_workspace.id, user_id=second_user.id,
                                             role=WorkspaceRole.owner)])
    await db_session.flush()
    path = f"{ROUTE}/{row.id}"
    for role in (WorkspaceRole.admin, WorkspaceRole.viewer):
        membership.role = role
        await db_session.flush()
        for response in (await client.get(path), await client.post(ROUTE, json=body)):
            assert response.status_code == 200
            assert_private(response.json(), body)
        assert (await client.post(ROUTE, json={**body, "error_message": "another outcome"})).status_code == 409
    with pytest.raises(ResourceNotFoundError):
        await MCPInvocationService(db_session).get(second_user.id, row.id)
    with pytest.raises(ResourceNotFoundError):
        await MCPInvocationService(db_session).record(second_user.id, parsed)
    assert row.payload_hash == digest
    assert await db_session.scalar(select(func.count()).select_from(MCPInvocation)) == 1
    await db_session.execute(delete(WorkspaceMember).where(
        WorkspaceMember.workspace_id == test_workspace.id, WorkspaceMember.user_id == test_user.id,
    ))
    assert (await client.get(path)).status_code == 404
    assert (await client.post(ROUTE, json=body)).status_code == 404


async def test_ordinary_receipts_keep_all_three_summaries(client, test_workspace):
    body = outcome(tool_name="create_note", arguments_summary="title", result_summary="draft",
                   status="failed", error_message="validation failed")
    first = await client.post(ROUTE, json=body)
    assert first.status_code == 200
    for response in (first, await client.post(ROUTE, json=body), await client.get(f"{ROUTE}/{body['id']}")):
        assert all(response.json()[field] == body[field] for field in SUMMARIES)
