# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from __future__ import annotations

import json
from typing import Literal
from uuid import UUID

from mcp.server.fastmcp import Context

from valaris_mcp.errors import handle_api_errors
from valaris_mcp.server import mcp


@mcp.tool()
@handle_api_errors
async def get_my_resolution_center(
    workspace: str | None = None,
    status: Literal["active", "closed"] = "active",
    section: Literal[
        "watches",
        "approvals",
        "questions",
        "paused_questions",
        "sent_questions",
        "question_history",
    ]
    | None = None,
    cursor: str | None = None,
    limit: int = 20,
    notification_id: UUID | None = None,
    ctx: Context = None,
) -> str:
    """Read my received and sent decisions, decision history, private watches and eligible approvals.

    Args:
        workspace: Filter by workspace slug.
        status: Watch lifecycle filter.
        section: Use questions for actionable requests, paused_questions for frozen boards,
            sent_questions for open requests I sent, or question_history for closed decisions.
        cursor: Continue with the original filters.
        limit: Page size, 1–100.
        notification_id: Source mode. Pass only the delivered mention UUID.
    """
    if notification_id is not None:
        if (
            any(value is not None for value in (workspace, section, cursor))
            or status != "active"
            or limit != 20
        ):
            return json.dumps(
                {"error": True, "message": "Read a mention source without list filters."}
            )
        result = await ctx.request_context.lifespan_context.client.get(
            f"/me/watch-sources/{notification_id}"
        )
        result["_hint"] = (
            "Use the exact selected ask. Ask privately if the selection is ambiguous."
        )
        return json.dumps(result, default=str)
    params = {"status": status, "limit": limit}
    for key, value in (("workspace", workspace), ("section", section), ("cursor", cursor)):
        if value is not None:
            params[key] = value
    result = await ctx.request_context.lifespan_context.client.get(
        "/me/resolution-center", **params
    )
    result["_hint"] = (
        "Continue each section using its cursor and original filters. Watches are private."
    )
    return json.dumps(result, default=str)


@mcp.tool()
@handle_api_errors
async def create_personal_watch(
    notification_id: UUID,
    source_revision: str,
    selection: str,
    label: str,
    occurrence: int | None = None,
    annotation: str | None = None,
    client_request_id: UUID | None = None,
    ctx: Context = None,
) -> str:
    """Privately track the ask the owner selected.

    Args:
        notification_id: Delivered mention UUID.
        source_revision: Revision from the center source read.
        selection: Exact ask text.
        label: Private label.
        occurrence: Zero-based match when text repeats.
        annotation: Optional private context.
        client_request_id: Retry UUID for this payload.
    """
    body = {
        "notification_id": str(notification_id),
        "source_revision": source_revision,
        "selection": selection,
        "label": label,
    }
    if occurrence is not None:
        body["occurrence"] = occurrence
    if annotation is not None:
        body["annotation"] = annotation
    if client_request_id is not None:
        body["client_request_id"] = str(client_request_id)
    result = await ctx.request_context.lifespan_context.client.post("/me/watches", body)
    return json.dumps(result, default=str)


@mcp.tool()
@handle_api_errors
async def update_personal_watch(
    watch_id: UUID,
    label: str | None = None,
    annotation: str | None = None,
    status: Literal["active", "closed"] | None = None,
    ctx: Context = None,
) -> str:
    """Edit, close or reopen my watch.

    Args:
        watch_id: My watch UUID.
        label: Replacement private label.
        annotation: Empty string clears it.
        status: Close or reopen.
    """
    fields = {
        k: v
        for k, v in (("label", label), ("annotation", annotation), ("status", status))
        if v is not None
    }
    if annotation == "":
        fields["annotation"] = None
    result = await ctx.request_context.lifespan_context.client.patch(
        f"/me/watches/{watch_id}", fields
    )
    return json.dumps(result, default=str)


@mcp.tool()
@handle_api_errors
async def delete_personal_watch(watch_id: UUID, ctx: Context = None) -> str:
    """Permanently delete my private watch and annotation.

    Args:
        watch_id: My watch UUID.
    """
    await ctx.request_context.lifespan_context.client.delete(f"/me/watches/{watch_id}")
    return json.dumps({"deleted": True})
