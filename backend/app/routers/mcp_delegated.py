# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Delegated routes: what the remote MCP service calls to act as one grant.

The paths mirror the workspace API the MCP tools already speak, under
/api/delegated, but this is a closed list. Each route names the one operation
of the delegated policy it implements; a path or method not declared here does
not exist for a delegated caller, whoever the person behind the grant is.

A caller presents two things: the deployment's service secret, and the short
delegation the backend minted when it resolved the end caller's access token.
Neither works alone, and neither is accepted by the general API.
"""

import logging
import time
import uuid
from collections.abc import Callable
from typing import Annotated
from urllib.parse import urlsplit

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import (
    current_agent_id,
    current_api_key_id,
    current_api_key_installation_id,
    current_api_key_name,
    current_authentication_method,
    current_mcp_channel,
    current_mcp_grant_id,
)
from app.core.private_route import NoStoreRoute, PrivateContentRoute
from app.core.remote_mcp import (
    DELEGATION_HEADER,
    delegated_grant_id,
    mcp_resource,
    require_remote_mcp_enabled,
    require_service_channel,
)
from app.database import get_db
from app.exceptions import ForbiddenError, ResourceNotFoundError, ValarisError
from app.repositories.mcp_oauth import McpOAuthRepository
from app.schemas.kanban.card import CardFormat
from app.schemas.mcp_delegated import (
    DelegatedBoard,
    DelegatedBoardDetail,
    DelegatedCard,
    DelegatedCardChange,
    DelegatedCardCreate,
    DelegatedCardMove,
    DelegatedCardMoved,
    DelegatedCardSummary,
    DelegatedCardUpdate,
    DelegatedDecision,
    DelegatedDecisionReceipt,
    DelegatedIdentity,
    DelegatedNote,
    DelegatedNoteCreate,
    DelegatedNoteSummary,
    DelegatedParticipantAdd,
    DelegatedParticipation,
    DelegatedWorkspace,
)
from app.schemas.notes.note import NoteFormat
from app.schemas.resolution_center import CenterQuery, ResolutionCenter
from app.schemas.shared_question import DecisionSend
from app.services.mcp_oauth import policy
from app.services.mcp_oauth.delegated import DelegatedService
from app.services.mcp_oauth.grants import load_live_grant
from app.services.mcp_oauth.policy import DelegatedOperation

logger = logging.getLogger(__name__)

DELEGATED_STATE = "mcp_live_grant"
AUTHENTICATION_METHOD = "mcp_grant"
BOARD = "/workspaces/{slug}/boards/{board_id}"


class DelegatedRoute(NoStoreRoute):
    """Every "not found" a delegated caller can cause reads the same, whether
    the thing is missing, in another workspace or just outside the grant: the
    services underneath word theirs differently, and the difference would
    tell a caller which of those it hit."""

    # Every answer is a person's board content, or about it: no cache along
    # the way keeps it, shared or not, errors included.
    cache_control = "private, no-store"

    def get_route_handler(self) -> Callable:
        handler = super().get_route_handler()
        operation = next(
            dependency.call.operation.name
            for dependency in self.dependant.dependencies
            if hasattr(dependency.call, "operation")
        )

        async def recorded(request: Request):
            started = time.monotonic()
            status_code = 500
            try:
                response = await handler(request)
                status_code = response.status_code
                return response
            except ResourceNotFoundError:
                status_code = 404
                raise ResourceNotFoundError() from None
            except RequestValidationError:
                status_code = 422
                raise
            except (HTTPException, ValarisError) as error:
                status_code = error.status_code
                raise
            finally:
                _record(request, operation, status_code, started)

        return recorded


class PrivateDelegatedRoute(DelegatedRoute, PrivateContentRoute):
    """A delegated route that answers with the person's own captured content,
    as its web route does: a malformed request is not echoed back either."""


def _record(request: Request, operation: str, status_code: int, started: float) -> None:
    """Who did what, when and how it ended. Identifiers only: never a path,
    a query, a title or a body, which is where board content would be."""
    live = getattr(request.state, DELEGATED_STATE, None)
    grant = live.grant if live else None
    logger.info(
        "mcp delegated operation=%s grant=%s user=%s client=%s status=%d ms=%d",
        operation,
        grant.id if grant else "-",
        grant.user_id if grant else "-",
        _client_host(grant.client.client_id) if grant else "-",
        status_code,
        (time.monotonic() - started) * 1000,
    )


def _client_host(client_id: str) -> str:
    # A metadata-document client is named by its host; a pre-registered one
    # has an operator-chosen id that is safe to log as it is.
    return urlsplit(client_id).hostname or client_id


router = APIRouter(
    prefix="/api/delegated",
    tags=["remote-mcp"],
    dependencies=[Depends(require_remote_mcp_enabled)],
    route_class=DelegatedRoute,
)


def acting(operation: DelegatedOperation):
    """Dependency for one delegated route: the grant behind the request, read
    afresh, allowed to perform `operation`, in the granted workspace the path
    names (or in none, for the routes without one)."""

    async def act(
        request: Request, db: AsyncSession = Depends(get_db, scope="function")
    ) -> DelegatedService:
        require_service_channel(request)
        grant_id = delegated_grant_id(request.headers.get(DELEGATION_HEADER, ""))
        repo = McpOAuthRepository(db)
        live = await load_live_grant(
            repo, await repo.get_grant(grant_id) if grant_id else None, mcp_resource()
        )
        user = await repo.get_user(live.grant.user_id) if live else None
        if live is None or user is None:
            # Revoked, expired, a removed member: the connection is over, and
            # the service passes that on as a fresh authorization challenge.
            raise HTTPException(status_code=401, detail="Unauthorized")
        setattr(request.state, DELEGATED_STATE, live)

        current_agent_id.set(None)
        current_api_key_id.set(None)
        current_api_key_name.set(None)
        current_api_key_installation_id.set(None)
        current_authentication_method.set(AUTHENTICATION_METHOD)
        current_mcp_grant_id.set(live.grant.id)
        current_mcp_channel.set(live.channel)

        # Unconsented anywhere: the same answer whatever the path names.
        if operation.scope not in live.scopes:
            raise ForbiddenError(
                f"This connection is not allowed to {operation.name}.",
                error_code="insufficient_scope",
                error_params={"scope": operation.scope},
            )
        slug = request.path_params.get("slug")
        if slug is None:
            return DelegatedService(db, live, None, user)
        # Outside the grant reads like nothing there, before anything about
        # the person's role in that workspace could be told.
        here = live.workspace_by_slug(slug)
        if here is None:
            raise ResourceNotFoundError()
        if operation.scope not in here.scopes:
            raise ForbiddenError(
                f"Your role in this workspace does not allow {operation.name}.",
                error_code="insufficient_scope",
                error_params={"scope": operation.scope, "reason": "role"},
            )
        return DelegatedService(db, live, here, user)

    act.operation = operation
    return act


def _refuse_context_expansion(include_context: bool) -> None:
    if include_context:
        raise ForbiddenError(
            "include_context is not available on a remote connection.",
            error_code="mcp_context_expansion_unavailable",
        )


@router.get("/me", response_model=DelegatedIdentity)
async def whoami(service: DelegatedService = Depends(acting(policy.WHOAMI))):
    return service.identity()


@router.get("/workspaces", response_model=list[DelegatedWorkspace])
async def list_workspaces(
    service: DelegatedService = Depends(acting(policy.LIST_WORKSPACES)),
):
    return service.workspaces()


@router.get("/workspaces/{slug}/boards", response_model=list[DelegatedBoard])
async def list_boards(service: DelegatedService = Depends(acting(policy.LIST_BOARDS))):
    return await service.boards()


@router.get(BOARD, response_model=DelegatedBoardDetail)
async def get_board(
    board_id: str, service: DelegatedService = Depends(acting(policy.GET_BOARD))
):
    return await service.board(board_id)


@router.get(
    f"{BOARD}/cards/search",
    response_model=list[DelegatedCard] | list[DelegatedCardSummary],
)
async def search_cards(
    board_id: str,
    q: str | None = Query(default=None),
    priority: str | None = Query(default=None),
    card_type: str | None = Query(default=None),
    status: str | None = Query(default=None),
    label: str | None = Query(default=None),
    has_assignee: bool | None = Query(default=None),
    column_id: uuid.UUID | None = Query(default=None),
    column_type: str | None = Query(default=None),
    exclude_column_type: str | None = Query(default=None),
    include_untyped: bool | None = Query(default=None),
    overdue: bool | None = Query(default=None),
    summary_only: bool = Query(default=False),
    limit: int = Query(default=50, ge=1, le=100),
    service: DelegatedService = Depends(acting(policy.SEARCH_CARDS)),
):
    return await service.search_cards(
        board_id,
        summary_only=summary_only,
        q=q,
        priority=priority,
        card_type=card_type,
        status=status,
        label=label,
        has_assignee=has_assignee,
        column_id=column_id,
        column_type=column_type,
        exclude_column_type=exclude_column_type,
        include_untyped=True if include_untyped is None else include_untyped,
        overdue=overdue,
        limit=limit,
    )


# Declared before /{card_id} so the literal segment is never read as an id.
@router.get(f"{BOARD}/cards/resolve", response_model=DelegatedCard)
async def resolve_card(
    board_id: str,
    prefix: str = Query(...),
    include_context: bool = Query(default=False),
    service: DelegatedService = Depends(acting(policy.GET_CARD)),
):
    _refuse_context_expansion(include_context)
    return await service.resolve_card(board_id, prefix)


@router.get(f"{BOARD}/cards/{{card_id}}", response_model=DelegatedCard)
async def get_card(
    board_id: str,
    card_id: uuid.UUID,
    include_context: bool = Query(default=False),
    format: CardFormat = Query(default=CardFormat.prosemirror),
    service: DelegatedService = Depends(acting(policy.GET_CARD)),
):
    _refuse_context_expansion(include_context)
    return await service.card(
        board_id, card_id, as_markdown=format == CardFormat.markdown
    )


@router.get(
    f"{BOARD}/notes",
    response_model=list[DelegatedNote] | list[DelegatedNoteSummary],
)
async def list_notes(
    board_id: str,
    response: Response,
    card_id: uuid.UUID | None = Query(default=None),
    kinds: list[str] | None = Query(default=None),
    q: str | None = Query(default=None),
    summary_only: bool = Query(default=True),
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
    service: DelegatedService = Depends(acting(policy.LIST_NOTES)),
):
    notes, total = await service.notes_page(
        board_id,
        card_id=card_id,
        kinds=kinds,
        q=q,
        limit=limit,
        offset=offset,
        summary_only=summary_only,
    )
    response.headers["X-Total-Count"] = str(total)
    return notes


@router.get(f"{BOARD}/notes/resolve", response_model=DelegatedNote)
async def resolve_note(
    board_id: str,
    prefix: str = Query(...),
    service: DelegatedService = Depends(acting(policy.GET_NOTE)),
):
    return await service.resolve_note(board_id, prefix)


@router.get(f"{BOARD}/notes/{{note_id}}", response_model=DelegatedNote)
async def get_note(
    board_id: str,
    note_id: uuid.UUID,
    format: NoteFormat = Query(default=NoteFormat.prosemirror),
    service: DelegatedService = Depends(acting(policy.GET_NOTE)),
):
    return await service.note(
        board_id, note_id, as_markdown=format == NoteFormat.markdown
    )


@router.post(
    f"{BOARD}/notes",
    response_model=DelegatedNote,
    status_code=201,
    responses={200: {"model": DelegatedNote}},
)
async def create_note(
    board_id: str,
    data: DelegatedNoteCreate,
    response: Response,
    service: DelegatedService = Depends(acting(policy.CREATE_NOTE)),
):
    note, created = await service.create_note(board_id, data)
    if not created:
        response.status_code = 200
    return note


@router.post(
    f"{BOARD}/cards",
    response_model=DelegatedCardSummary,
    status_code=201,
    responses={200: {"model": DelegatedCardSummary}},
)
async def create_card(
    board_id: str,
    data: DelegatedCardCreate,
    response: Response,
    service: DelegatedService = Depends(acting(policy.CREATE_CARD)),
):
    card, created = await service.create_card(board_id, data)
    if not created:
        response.status_code = 200
    return card


@router.patch(f"{BOARD}/cards/{{card_id}}", response_model=DelegatedCardChange)
async def update_card(
    board_id: str,
    card_id: uuid.UUID,
    data: DelegatedCardUpdate,
    service: DelegatedService = Depends(acting(policy.UPDATE_CARD)),
):
    return await service.update_card(board_id, card_id, data)


@router.patch(f"{BOARD}/cards/{{card_id}}/move", response_model=DelegatedCardMoved)
async def move_card(
    board_id: str,
    card_id: uuid.UUID,
    data: DelegatedCardMove,
    service: DelegatedService = Depends(acting(policy.MOVE_CARD)),
):
    return await service.move_card(board_id, card_id, data)


@router.put(
    f"{BOARD}/cards/{{card_id}}/participants/me",
    response_model=DelegatedParticipation,
    status_code=201,
    responses={200: {"model": DelegatedParticipation}},
)
async def add_card_participant(
    board_id: str,
    card_id: uuid.UUID,
    data: DelegatedParticipantAdd,
    response: Response,
    service: DelegatedService = Depends(acting(policy.ADD_CARD_PARTICIPANT)),
):
    participation = await service.add_card_participant(board_id, card_id, data)
    if not participation.added:
        response.status_code = 200
    return participation


async def request_decision(
    board_id: str,
    data: DecisionSend,
    response: Response,
    service: DelegatedService = Depends(acting(policy.REQUEST_DECISION)),
):
    receipt, sent = await service.request_decision(board_id, data)
    if not sent:
        response.status_code = 200
    return receipt


async def get_decision_request(
    board_id: str,
    question_id: uuid.UUID,
    service: DelegatedService = Depends(acting(policy.GET_DECISION_REQUEST)),
):
    return await service.decision_request(board_id, question_id)


# The person's own exchange with someone, as its web routes treat it.
router.add_api_route(
    f"{BOARD}/decision-requests",
    request_decision,
    methods=["POST"],
    response_model=DelegatedDecisionReceipt,
    status_code=201,
    responses={200: {"model": DelegatedDecisionReceipt}},
    route_class_override=PrivateDelegatedRoute,
)
router.add_api_route(
    f"{BOARD}/decision-requests/{{question_id}}",
    get_decision_request,
    methods=["GET"],
    response_model=DelegatedDecision,
    route_class_override=PrivateDelegatedRoute,
)


async def get_my_resolution_center(
    query: Annotated[CenterQuery, Query()],
    service: DelegatedService = Depends(acting(policy.GET_MY_RESOLUTION_CENTER)),
):
    return await service.resolution_center(query)


router.add_api_route(
    "/me/resolution-center",
    get_my_resolution_center,
    methods=["GET"],
    response_model=ResolutionCenter,
    response_model_exclude_none=True,
    route_class_override=PrivateDelegatedRoute,
)
