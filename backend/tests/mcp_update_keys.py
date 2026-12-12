# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The three kinds of API key an MCP server can report through, and the
request shapes it sends, for the MCP update notice tests."""

import hashlib
import secrets
import uuid
from contextlib import contextmanager

from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agents.agent import Agent, AgentType
from app.models.api_key import ApiKey
from app.models.companion import CompanionInstallation
from app.models.user import User

MCP_VERSION_HEADER = "X-Backplane-MCP-Version"
INVOCATION_HEADER = "X-Backplane-Invocation-ID"


async def add_personal_key(db: AsyncSession, user: User, name: str = "personal"):
    raw_key = "vlr_" + secrets.token_urlsafe(32)
    key = ApiKey(
        user_id=user.id,
        name=name,
        key_hash=hashlib.sha256(raw_key.encode()).hexdigest(),
        key_prefix=raw_key[:8],
    )
    db.add(key)
    await db.flush()
    return key, raw_key


async def add_runner_key(db: AsyncSession, user: User):
    key, raw_key = await add_personal_key(db, user, "agent:runner")
    db.add(
        Agent(
            name="runner",
            agent_type=AgentType.coding,
            created_by_id=user.id,
            is_active=True,
            api_key_id=key.id,
        )
    )
    await db.flush()
    return key, raw_key


async def add_companion_key(db: AsyncSession, user: User):
    installation = CompanionInstallation(
        owner_id=user.id,
        name="Laptop",
        platform="darwin",
        token_hash=hashlib.sha256(secrets.token_bytes(16)).hexdigest(),
        token_prefix="bpc_test",
    )
    db.add(installation)
    await db.flush()
    key, raw_key = await add_personal_key(db, user, "Companion agents")
    key.installation_id = installation.id
    await db.flush()
    return key, raw_key


def key_headers(raw_key: str, *, version: str | None = None, invocation: bool = False):
    headers = {"Authorization": f"Bearer {raw_key}"}
    if version is not None:
        headers[MCP_VERSION_HEADER] = version
    if invocation:
        headers[INVOCATION_HEADER] = str(uuid.uuid4())
    return headers


def invocation_outcome(**values):
    return {
        "id": str(uuid.uuid4()),
        "tool_name": "list_boards",
        "workspace_slug": "default",
        "arguments_summary": "{}",
        "result_summary": "ok",
        "status": "completed",
        "error_message": None,
        "started_at": "2026-12-11T10:00:00Z",
        "completed_at": "2026-12-11T10:00:01Z",
        "duration_seconds": 1.0,
        **values,
    }


async def stored_mcp_report(db: AsyncSession, key_id: uuid.UUID):
    """Re-read the stamp past the identity map: it is a bulk UPDATE."""
    row = (
        await db.execute(
            select(ApiKey.mcp_server_version, ApiKey.mcp_server_seen_at).where(
                ApiKey.id == key_id
            )
        )
    ).one()
    return row.mcp_server_version, row.mcp_server_seen_at


@contextmanager
def captured_writes(db: AsyncSession):
    statements: list[str] = []

    def record(_conn, _cursor, statement, *_args):
        if statement.lstrip().split(None, 1)[0].upper() in {
            "INSERT",
            "UPDATE",
            "DELETE",
        }:
            statements.append(statement)

    engine = db.bind.sync_engine
    event.listen(engine, "before_cursor_execute", record)
    try:
        yield statements
    finally:
        event.remove(engine, "before_cursor_execute", record)
