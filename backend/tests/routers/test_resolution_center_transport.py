# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Use RESOLUTION_TEST_MCP_PYTHON for the clean wheel's Python. Set
RESOLUTION_TEST_BROWSER=1 to exercise the same identities through Chromium."""

import asyncio
import json
import os
import socket
from contextlib import asynccontextmanager
from datetime import datetime
from pathlib import Path
from uuid import uuid4

import httpx
import pytest
import uvicorn
from sqlalchemy import select
from sqlalchemy.ext.asyncio import async_sessionmaker

from app import database
from app.main import create_app
from app.models.approvals.approval import ApprovalRequest
from app.models.mcp_invocation import MCPInvocation
from app.models.workspace import WorkspaceMember
from tests.routers.test_personal_briefing import personal_key
from tests.routers.test_personal_briefing_transport import db_engine  # noqa: F401
from tests.services.test_personal_briefing import delivered_mention

ROOT = Path(__file__).resolve().parents[3]
CENTER = "get_my_resolution_center"
MCP_ASK = "Choose one VM version for each firewall."
WEB_ASK = "Verify withdrawals on both firewalls."


@asynccontextmanager
async def serve(app):
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        server = uvicorn.Server(uvicorn.Config(app, lifespan="off", log_level="error"))
        task = asyncio.create_task(server.serve(sockets=[sock]))
        try:
            async with asyncio.timeout(8):
                while not server.started:
                    await asyncio.sleep(0.01)
            yield f"http://127.0.0.1:{sock.getsockname()[1]}"
        finally:
            server.should_exit = True
            await task


async def probe(python, url, key, *calls):
    process = await asyncio.create_subprocess_exec(
        str(python),
        "-I",
        str(ROOT / "mcp-server/tests/fixtures/resolution_probe.py"),
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.PIPE,
    )
    try:
        payload = json.dumps({"url": url, "key": key, "calls": calls}).encode()
        stdout, stderr = await asyncio.wait_for(process.communicate(payload), 30)
    finally:
        if process.returncode is None:
            process.kill()
            await process.wait()
    assert process.returncode == 0, stderr.decode()[-1800:]
    return json.loads(stdout)


async def browser_flow(tmp_path, backend_url, fixture, *, spec="resolution-center.live.spec.ts"):
    frontend = ROOT / "frontend"
    fixture_path = tmp_path / "users.json"
    fixture_path.touch(mode=0o600)
    fixture_path.write_text(json.dumps(fixture))
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        port = str(sock.getsockname()[1])
    base = f"http://127.0.0.1:{port}"
    vite = await asyncio.create_subprocess_exec(
        str(frontend / "node_modules/.bin/vite"),
        "--host",
        "127.0.0.1",
        "--port",
        port,
        "--strictPort",
        cwd=frontend,
        env={**os.environ, "API_URL": backend_url},
        stdout=asyncio.subprocess.DEVNULL,
        stderr=asyncio.subprocess.DEVNULL,
    )
    try:
        async with httpx.AsyncClient() as http, asyncio.timeout(15):
            while True:
                try:
                    if (await http.get(base)).status_code == 200:
                        break
                except httpx.ConnectError:
                    pass
                await asyncio.sleep(0.1)
        playwright = await asyncio.create_subprocess_exec(
            str(frontend / "node_modules/.bin/playwright"),
            "test",
            spec,
            "--project",
            "chromium",
            "--trace",
            "off",
            "--output",
            str(tmp_path / "browser-results"),
            cwd=frontend,
            env={
                **os.environ,
                "BACKPLANE_E2E_BASE_URL": base,
                "BACKPLANE_E2E_RESOLUTION_FIXTURE": str(fixture_path),
            },
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        try:
            output, _ = await asyncio.wait_for(playwright.communicate(), 100)
        finally:
            if playwright.returncode is None:
                playwright.kill()
                await playwright.wait()
        assert playwright.returncode == 0, output.decode()[-3500:]
    finally:
        if vite.returncode is None:
            vite.terminate()
        await vite.wait()
        fixture_path.unlink()


@pytest.mark.slow
@pytest.mark.timeout(240)
async def test_packaged_personal_sessions_share_only_their_owners_watches(
    db_engine,  # noqa: F811 — imported shared-file database fixture
    db_session,
    test_user,
    second_user,
    test_note,
    test_card,
    test_workspace,
    test_agent,
    monkeypatch,
    tmp_path,
):
    python = Path(
        os.environ.get(
            "RESOLUTION_TEST_MCP_PYTHON", ROOT / "mcp-server/.venv/bin/python"
        )
    )
    if not python.exists():
        pytest.skip("requires an installed backplane-mcp client")
    test_note.card_id = test_card.id
    test_note.content = f"{MCP_ASK} {WEB_ASK}"
    mine, theirs = (
        delivered_mention(user, test_note) for user in (test_user, second_user)
    )
    db_session.add_all(
        [
            mine,
            theirs,
            WorkspaceMember(
                workspace_id=test_workspace.id, user_id=second_user.id, role="viewer"
            ),
        ]
    )
    approvals = [
        ApprovalRequest(
            workspace_id=test_workspace.id,
            board_id=test_card.board_id,
            agent_id=test_agent.id,
            category=category,
            status=status,
            action_description=f"Fixture {category} {status}",
            expires_at=datetime(2027, 1, 1),
            action_payload={"card_id": str(test_card.id)},
        )
        for category, status in (
            ("deployment", "pending"),
            ("skill_publication", "pending"),
            ("deployment", "approved"),
        )
    ]
    db_session.add_all(approvals)
    auth = [
        await personal_key(db_session, user)
        for user in (test_user, test_user, second_user, test_user)
    ]
    test_agent.api_key_id = auth[-1][0].id
    await db_session.commit()
    owner, device, peer, runner = [
        headers["Authorization"].removeprefix("Bearer ") for _, headers in auth
    ]
    monkeypatch.setattr(
        database, "async_session", async_sessionmaker(db_engine, expire_on_commit=False)
    )

    async with serve(create_app()) as url:
        window = {"start": "2026-12-07T00:00:00Z", "end": "2026-12-08T00:00:00Z"}
        initial, briefing, source = await probe(
            python,
            url,
            owner,
            (CENTER, {}),
            ("get_my_briefing", window),
            (CENTER, {"notification_id": str(mine.id)}),
        )
        assert (
            initial["watches"]["total"] == 0
            and initial["questions"]["status"] == "complete"
        )
        assert [m["source"]["entity_id"] for m in briefing["mentions"]["items"]] == [
            str(test_note.id)
        ]
        assert source["text"] == test_note.content
        create = {
            "notification_id": str(mine.id),
            "source_revision": source["source_revision"],
            "selection": MCP_ASK,
            "label": "Track the versions privately",
            "client_request_id": str(uuid4()),
        }
        watch, overview, limited = await probe(
            python,
            url,
            owner,
            ("create_personal_watch", create),
            (CENTER, {}),
            (CENTER, {"section": "approvals", "limit": 1}),
        )
        assert limited["approvals"]["status"] == "truncated"
        assert [w["id"] for w in overview["watches"]["items"]] == [watch["id"]]
        assert {a["approval_id"] for a in overview["approvals"]["items"]} == {
            str(a.id) for a in approvals[:2]
        }
        assert {a["audience"] for a in overview["approvals"]["items"]} == {"shared"}
        assert overview["questions"] == {"status": "complete", "items": [], "total": 0}

        peer_center, peer_brief, other_cursor = await probe(
            python,
            url,
            peer,
            (CENTER, {}),
            ("get_my_briefing", window),
            (
                CENTER,
                {
                    "section": "approvals",
                    "cursor": limited["approvals"]["next_cursor"],
                    "limit": 1,
                },
            ),
        )
        assert other_cursor["status"] == 422
        assert peer_center["watches"]["total"] == 0
        assert [a["approval_id"] for a in peer_center["approvals"]["items"]] == [
            str(approvals[0].id)
        ]
        assert [m["notification_id"] for m in peer_brief["mentions"]["items"]] == [
            str(theirs.id)
        ]
        (denied,) = await probe(python, url, runner, (CENTER, {}))
        assert denied["status"] == 403

        browser_enabled = os.environ.get("RESOLUTION_TEST_BROWSER") == "1"
        web_label = "Track withdrawals privately"
        if browser_enabled:
            await browser_flow(
                tmp_path,
                url,
                {
                    "ownerKey": owner,
                    "peerKey": peer,
                    "ownerMentionId": str(mine.id),
                    "peerMentionId": str(theirs.id),
                    "selection": WEB_ASK,
                    "webLabel": web_label,
                    "mcpLabel": create["label"],
                },
            )

        patch = {
            "watch_id": watch["id"],
            "status": "closed",
            "annotation": "Private follow-up",
        }
        (
            current,
            duplicate,
            closed,
            active,
            archive,
            reopened,
            removed,
            final,
        ) = await probe(
            python,
            url,
            device,
            (CENTER, {}),
            ("create_personal_watch", create),
            ("update_personal_watch", patch),
            (CENTER, {}),
            (CENTER, {"status": "closed"}),
            ("update_personal_watch", {"watch_id": watch["id"], "status": "active"}),
            ("delete_personal_watch", {"watch_id": watch["id"]}),
            (CENTER, {}),
        )
        assert {item["label"] for item in current["watches"]["items"]} == (
            {create["label"], web_label} if browser_enabled else {create["label"]}
        )
        assert duplicate["id"] == reopened["id"] == watch["id"]
        assert (
            closed["annotation"] == "Private follow-up"
            and reopened["status"] == "active"
        )
        assert active["watches"]["total"] == int(browser_enabled)
        assert [i["id"] for i in archive["watches"]["items"]] == [watch["id"]]
        assert removed["deleted"] and final["watches"]["total"] == int(browser_enabled)
        assert final["approvals"] == overview["approvals"]
    await db_session.refresh(mine)
    assert mine.read_at is None
    observed = set(await db_session.scalars(select(MCPInvocation.tool_name)))
    assert "get_my_briefing" in observed
    assert not observed.intersection(
        {
            CENTER,
            "create_personal_watch",
            "update_personal_watch",
            "delete_personal_watch",
        }
    )
