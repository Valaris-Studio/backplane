# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agents.agent import Agent, AgentType
from app.models.agents.execution import AgentExecution, ExecutionStatus
from app.models.kanban.board import Board
from app.models.user import User
from app.models.workspace import Workspace

IN_FLIGHT_ROWS = 120


async def test_inflight_list_returns_every_running_execution_past_the_default_page(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_user: User,
):
    """The console and the workspace panel count `status=inflight` rows to say how many executions
    are in progress. That figure is only exact if the list is not cut at the default 50-row page,
    and the X-Total-Count header must agree with it."""
    agent = Agent(name="coder", agent_type=AgentType.coding, created_by_id=test_user.id)
    db_session.add(agent)
    await db_session.flush()
    db_session.add_all([
        AgentExecution(
            agent_id=agent.id, workspace_id=test_workspace.id, board_id=test_board.id,
            action=f"stage-{i}",
            status=ExecutionStatus.running if i % 2 else ExecutionStatus.started,
            input_summary="x",
        )
        for i in range(IN_FLIGHT_ROWS)
    ])
    await db_session.flush()

    response = await client.get("/api/workspaces/default/executions?status=inflight&summary=true")

    assert response.status_code == 200
    assert len(response.json()) == IN_FLIGHT_ROWS
    assert response.headers["X-Total-Count"] == str(IN_FLIGHT_ROWS)
