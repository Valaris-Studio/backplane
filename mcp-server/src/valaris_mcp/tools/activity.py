# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from __future__ import annotations

import json
from typing import Literal

from mcp.server.fastmcp import Context

from valaris_mcp.errors import handle_api_errors
from valaris_mcp.server import AppContext, mcp


@mcp.tool()
@handle_api_errors
async def list_activity(
    workspace_slug: str,
    board_id: str | None = None,
    limit: int = 50,
    entity_type: str | None = None,
    action: str | None = None,
    search: str | None = None,
    ctx: Context = None,
) -> str:
    """Read workspace or board history, newest first.

    Args:
        board_id: Optional board UUID.
        limit: 1–100.
        entity_type: See ENUMS.
        action: See ENUMS.
        search: Match summary text.
    """
    app: AppContext = ctx.request_context.lifespan_context
    client = app.client

    if board_id:
        path = f"{client.board(workspace_slug, board_id)}/history"
    else:
        path = f"{client.ws(workspace_slug)}/history"

    params = {"limit": limit}
    if entity_type is not None:
        params["entity_type"] = entity_type
    if action is not None:
        params["action"] = action
    if search is not None:
        params["search"] = search

    result = await client.get(path, **params)
    return json.dumps(result, indent=2, default=str)


@mcp.tool()
@handle_api_errors
async def get_my_briefing(
    start: str,
    end: str,
    workspace: str | None = None,
    section: Literal["mentions", "approvals", "changes"] | None = None,
    cursor: str | None = None,
    limit: int = 20,
    ctx: Context = None,
) -> str:
    """Read my mentions, changes and current shared approvals.

    Args:
        start: Inclusive ISO time with offset.
        end: Exclusive ISO time with offset.
        workspace: Drill into this slug.
        section: Omit for all three.
        cursor: Continue this section and window.
        limit: Page size, 1–100.
    """
    app: AppContext = ctx.request_context.lifespan_context
    params = {"start": start, "end": end, "limit": limit}
    for name, value in (("workspace", workspace), ("section", section), ("cursor", cursor)):
        if value is not None:
            params[name] = value
    result = await app.client.get("/me/briefing", **params)
    result["_hint"] = (
        "Follow each truncated section with its next_cursor and the same window and scope. "
        "Report unavailable sections as incomplete. A fresh read checks current access and pending state."
    )
    return json.dumps(result, indent=2, default=str)
