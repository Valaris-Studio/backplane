# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.private_route import PrivateContentRoute
from app.core.workspace import WorkspaceContext, get_workspace, resolve_board_id
from app.database import get_db
from app.routers.personal_access import personal_user
from app.schemas.shared_question import (
    DecisionInput,
    DecisionPage,
    DecisionPreview,
    DecisionRead,
    DecisionReceipt,
    DecisionResponse,
    DecisionSend,
    RequesterResolution,
)
from app.services.shared_questions import SharedQuestionService


def board_service(
    ctx: Annotated[WorkspaceContext, Depends(get_workspace)],
    board: Annotated[UUID, Depends(resolve_board_id)],
    db: Annotated[AsyncSession, Depends(get_db, scope="function")],
):
    return SharedQuestionService(db, ctx, board)


def workspace_service(
    ctx: Annotated[WorkspaceContext, Depends(get_workspace)],
    db: Annotated[AsyncSession, Depends(get_db, scope="function")],
):
    return SharedQuestionService(db, ctx, None)


def scoped_router(prefix, service, *, accept_new):
    router = APIRouter(
        prefix=prefix,
        tags=["shared questions"],
        dependencies=[Depends(personal_user)],
        route_class=PrivateContentRoute,
    )
    Service = Annotated[SharedQuestionService, Depends(service)]

    if accept_new:

        @router.post("/previews", status_code=201, response_model=DecisionPreview)
        async def prepare(data: DecisionInput, decisions: Service):
            return await decisions.prepare(data)

        @router.post(
            "/previews/{preview_id}/confirm",
            status_code=201,
            response_model=DecisionRead,
        )
        async def confirm(preview_id: UUID, decisions: Service):
            return await decisions.confirm(preview_id)

    @router.delete("/previews/{preview_id}", status_code=204)
    async def cancel(preview_id: UUID, decisions: Service):
        await decisions.cancel(preview_id)

    if accept_new:

        @router.post(
            "",
            status_code=201,
            response_model=DecisionReceipt,
            responses={200: {"model": DecisionReceipt}},
        )
        async def send_from_agent(
            data: DecisionSend, decisions: Service, response: Response
        ):
            """A person's agent sends with their API key, in one call. A retry
            answers 200 with the request already sent."""
            receipt, sent = await decisions.send_with_personal_key(data)
            if not sent:
                response.status_code = 200
            return receipt

    @router.get("", response_model=DecisionPage, response_model_exclude_unset=True)
    async def list_questions(
        decisions: Service,
        limit: int = Query(50, ge=1, le=100),
        source_id: UUID | None = None,
        source_type: Literal["card", "note"] | None = None,
        cursor: str | None = Query(None, min_length=1, max_length=512),
    ):
        return await decisions.list(limit, source_id, source_type, cursor)

    @router.get("/{question_id}", response_model=DecisionRead)
    async def get_question(question_id: UUID, decisions: Service):
        return await decisions.read(question_id)

    @router.post("/{question_id}/response", response_model=DecisionRead)
    async def respond(question_id: UUID, data: DecisionResponse, decisions: Service):
        return await decisions.record_outcome(question_id, data.outcome, data.answer)

    @router.post("/{question_id}/resolve", response_model=DecisionRead)
    async def resolve(question_id: UUID, data: RequesterResolution, decisions: Service):
        return await decisions.record_outcome(question_id, "resolved", data.note)

    return router
