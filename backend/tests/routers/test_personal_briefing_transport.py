# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import asyncio
import json
import socket
from datetime import UTC, datetime
from pathlib import Path

import pytest
import uvicorn
from sqlalchemy import event
from sqlalchemy.exc import OperationalError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app import database
from app.main import create_app
from app.models.activity import Activity
from app.models.approvals.approval import ApprovalRequest
from app.models.base import Base
from app.models.notifications.notification import Notification
from app.models.workspace import Workspace, WorkspaceMember
from tests.routers.test_personal_briefing import personal_key


@pytest.fixture
async def db_engine(tmp_path):
    # The MCP reports invocations concurrently with reads. Separate connections
    # need a shared file and independent transactions, as on production PostgreSQL.
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path / 'briefing.sqlite'}")
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    try:
        yield engine
    finally:
        await engine.dispose()


@pytest.mark.slow
@pytest.mark.timeout(90)
async def test_fresh_mcp_briefing_preserves_three_sources_and_human_read_state(
    db_engine,
    db_session,
    test_user,
    test_workspace,
    test_agent,
    test_card,
    test_note,
    monkeypatch,
):
    mcp_dir = Path(__file__).resolve().parents[3] / "mcp-server"
    python = mcp_dir / ".venv/bin/python"
    if not python.exists():
        pytest.skip("requires the local MCP environment")

    test_note.card_id = test_card.id
    test_note.content = "Current wording after the mention."
    at = datetime(2026, 12, 7, 12)
    earlier = datetime(2026, 11, 1)
    mention = Notification(
        workspace_id=test_workspace.id,
        board_id=test_card.board_id,
        recipient_user_id=test_user.id,
        category="mention",
        entity_type="note",
        entity_id=test_note.id,
        dedupe_key="mention",
        read_at=at,
        created_at=at,
    )
    pending, decided = [
        ApprovalRequest(
            workspace_id=test_workspace.id,
            board_id=test_card.board_id,
            agent_id=test_agent.id,
            category="deployment",
            status=status,
            action_description="Synthetic deployment",
            action_payload={"card_id": str(test_card.id)},
            created_at=earlier,
            expires_at=earlier,
        )
        for status in ("pending", "approved")
    ]
    quiet = Workspace(name="Quiet", slug="quiet", created_by=test_user.id)
    db_session.add_all([mention, pending, decided, quiet])
    await db_session.flush()
    unread = Notification(
        workspace_id=test_workspace.id,
        board_id=test_card.board_id,
        recipient_user_id=test_user.id,
        category="approval_requested",
        entity_type="approval",
        entity_id=decided.id,
        dedupe_key="decided",
        created_at=at,
    )
    changes = [
        Activity(
            workspace_id=test_workspace.id,
            board_id=test_card.board_id,
            entity_type="card",
            entity_id=test_card.id,
            action="updated",
            summary="Synthetic change",
            actor_id=test_user.id,
            created_at=at,
        )
        for _ in range(2)
    ]
    db_session.add_all(
        [
            unread,
            *changes,
            WorkspaceMember(workspace_id=quiet.id, user_id=test_user.id, role="member"),
            Activity(
                workspace_id=quiet.id,
                entity_type="workspace",
                entity_id=quiet.id,
                action="updated",
                summary="Quiet change",
                actor_id=test_user.id,
                created_at=at,
            ),
        ]
    )
    keys = [await personal_key(db_session, test_user) for _ in range(3)]
    test_agent.api_key_id = keys[2][0].id
    await db_session.commit()

    app = create_app()
    sessions = async_sessionmaker(db_engine, expire_on_commit=False)
    monkeypatch.setattr(database, "async_session", sessions)

    async def probe(port, key, drill=False):
        process = await asyncio.create_subprocess_exec(
            str(python),
            str(mcp_dir / "tests/fixtures/briefing_probe.py"),
            stdin=asyncio.subprocess.PIPE,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        payload = {
            "url": f"http://127.0.0.1:{port}",
            "key": key[1]["Authorization"].removeprefix("Bearer "),
            "drill": drill,
            "note": {
                "workspace_slug": "default",
                "board_id": str(test_card.board_id),
                "note_id": str(test_note.id),
            },
        }
        try:
            stdout, stderr = await asyncio.wait_for(
                process.communicate(json.dumps(payload).encode()), 25
            )
        finally:
            if process.returncode is None:
                process.kill()
                await process.wait()
        assert process.returncode == 0, stderr.decode()[-2000:]
        return json.loads(stdout)

    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = sock.getsockname()[1]
        server = uvicorn.Server(uvicorn.Config(app, lifespan="off", log_level="error"))
        serving = asyncio.create_task(server.serve(sockets=[sock]))
        try:
            async with asyncio.timeout(5):
                while not server.started:
                    await asyncio.sleep(0.01)
            first = await probe(port, keys[0], True)
            briefing = first["briefing"]
            assert [
                item["notification_id"] for item in briefing["mentions"]["items"]
            ] == [str(mention.id)]
            assert (
                briefing["mentions"]["items"][0]["current_excerpt"] == test_note.content
            )
            assert (
                first["note"]["id"]
                == briefing["mentions"]["items"][0]["source"]["entity_id"]
                == str(test_note.id)
            )
            assert [item["approval_id"] for item in briefing["approvals"]["items"]] == [
                str(pending.id)
            ]
            assert briefing["approvals"]["items"][0]["audience"] == "shared"
            assert datetime.fromisoformat(
                briefing["approvals"]["items"][0]["created_at"]
            ) == earlier.replace(tzinfo=UTC)
            assert datetime.fromisoformat(
                briefing["mentions"]["items"][0]["occurred_at"]
            ) == at.replace(tzinfo=UTC)
            assert {
                group["workspace"]: group["count"]
                for group in briefing["changes"]["items"]
            } == {"default": 2, "quiet": 1}
            assert (
                first["first"]["status"] == "truncated"
                and first["second"]["status"] == "complete"
            )
            items = first["first"]["items"] + first["second"]["items"]
            assert {item["activity_id"] for item in items} == {
                str(change.id) for change in changes
            }
            assert all(
                item["source"]["entity_id"] == str(test_card.id) for item in items
            )
            assert first["empty"] == {"status": "complete", "items": []}
            other = (await probe(port, keys[1]))["briefing"]
            for section in ("mentions", "approvals", "changes"):
                assert briefing[section] == other[section]
            assert (await probe(port, keys[2]))["briefing"]["status"] == 403

            def interrupt_activity(
                conn, cursor, statement, parameters, context, executemany
            ):
                if "ranked_activity" in statement:
                    raise OperationalError(
                        None, None, RuntimeError("synthetic source interruption")
                    )

            event.listen(
                db_engine.sync_engine, "before_cursor_execute", interrupt_activity
            )
            try:
                partial = (await probe(port, keys[0]))["briefing"]
            finally:
                event.remove(
                    db_engine.sync_engine, "before_cursor_execute", interrupt_activity
                )
            assert partial["changes"] == {"status": "unavailable"}
            assert partial["mentions"] == briefing["mentions"]
            assert partial["approvals"] == briefing["approvals"]
            await db_session.refresh(mention)
            await db_session.refresh(unread)
            assert mention.read_at == at and unread.read_at is None
        finally:
            server.should_exit = True
            await serving
