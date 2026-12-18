# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from __future__ import annotations

import json
from typing import Literal
from uuid import UUID

import httpx
from mcp.server.fastmcp import Context

from valaris_mcp.errors import api_error_payload, handle_api_errors
from valaris_mcp.server import mcp

# Refusals that name the responder: the person has to say who they meant.
RESPONDER_REFUSAL_HINTS = {
    "decision_responder_ambiguous": (
        "Nothing was sent. Several members match: ask the person which one they mean, "
        "then call again with that candidate's user_id or email as responder."
    ),
    "decision_responder_not_found": (
        "Nothing was sent. No member of this workspace matches responder: ask the person "
        "who they mean, then call again with their user id, email or name."
    ),
}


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
        section: One section; paused_questions are on frozen boards.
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


# The backend's limit on a responder reference; checked here, not in the
# schema, so the listing pays no bytes for it.
RESPONDER_MAX_LENGTH = 320


def _invalid_argument(argument: str, expected: str) -> str:
    return json.dumps(
        {
            "error": True,
            "error_code": "invalid_argument",
            "argument": argument,
            "message": f"{argument} must be {expected}. Nothing was sent.",
        },
        indent=2,
    )


def _decision_requests(client, workspace_slug: str, board_id: str | None) -> str:
    where = client.board(workspace_slug, board_id) if board_id else client.ws(workspace_slug)
    return f"{where}/decision-requests"


def _sent_hint(receipt: dict, board_id: str | None) -> str:
    responder = receipt.get("responder_name") or "the responder"
    # get_my_resolution_center is in the default hand; get_decision_request is not.
    read_later = (
        "Read the outcome later with get_my_resolution_center: section sent_questions "
        "while it is open, question_history once it is closed. get_decision_request "
        f"(activity toolset) reads it by id: request_id {receipt['id']}"
        + (f", board_id {board_id}." if board_id else ".")
    )
    if receipt.get("delivery") == "already_sent":
        return (
            f"This request was already sent to {responder}: nothing new was sent and they "
            f"were not notified again. {read_later}"
        )
    return (
        f"Sent to {responder}. Only they can answer, signed in to Backplane; url opens "
        f"the request. {read_later}"
    )


@mcp.tool()
@handle_api_errors
async def request_decision(
    workspace_slug: str,
    source_type: Literal["card", "note"],
    source_id: UUID,
    responder: str,
    question: str,
    board_id: str | None = None,
    client_request_id: str | None = None,
    ctx: Context = None,
) -> str:
    """Ask a member to decide on a card or note, sent as me at once. Only they answer, in Backplane. To approve an agent's action, use request_approval.

    Args:
        source_type: What source_id is.
        source_id: Card or note UUID.
        responder: Member user id, email or name.
        question: Up to 4000 characters.
        board_id: Omit only for a workspace note.
        client_request_id: Retry UUID.
    """
    if len(responder) > RESPONDER_MAX_LENGTH:
        return _invalid_argument("responder", f"at most {RESPONDER_MAX_LENGTH} characters")
    body = {
        "source_type": source_type,
        "source_id": str(source_id),
        "responder": responder,
        "question": question,
    }
    if client_request_id is not None:
        # The backend's private route would refuse it only as "Invalid request".
        try:
            body["client_request_id"] = str(UUID(client_request_id))
        except ValueError:
            return _invalid_argument("client_request_id", "a UUID you generate once per request")
    client = ctx.request_context.lifespan_context.client
    try:
        receipt = await client.post(_decision_requests(client, workspace_slug, board_id), body)
    except httpx.HTTPStatusError as error:
        refusal = api_error_payload(error)
        hint = RESPONDER_REFUSAL_HINTS.get(refusal.get("error_code"))
        if (
            error.response.status_code == 429
            and refusal.get("error_code") == "decision_limit_reached"
        ):
            hint = (
                "Nothing was sent or queued. A temporary delivery limit is shared across projects. "
                "Keep the draft privately if your client supports it. Do not automatically retry "
                "or switch channels. Only retry later with explicit user approval. For the same "
                "request, reuse the original client_request_id and identical content."
            )
        if hint is None:
            raise
        refusal["_hint"] = hint
        return json.dumps(refusal, indent=2, default=str)
    receipt["_hint"] = _sent_hint(receipt, board_id)
    return json.dumps(receipt, indent=2, default=str)


@mcp.tool()
@handle_api_errors
async def get_decision_request(
    workspace_slug: str,
    request_id: UUID,
    board_id: str | None = None,
    ctx: Context = None,
) -> str:
    """Read a decision request I sent or received, with its outcome once answered.

    Args:
        request_id: Request UUID.
        board_id: Omit only for a workspace note.
    """
    client = ctx.request_context.lifespan_context.client
    decision = await client.get(
        f"{_decision_requests(client, workspace_slug, board_id)}/{request_id}"
    )
    if decision.get("outcome") is None:
        decision["_hint"] = "Not answered yet. Only the responder answers, in Backplane."
    return json.dumps(decision, indent=2, default=str)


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
