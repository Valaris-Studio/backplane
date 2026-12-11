# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.private_route import PrivateRoute
from app.core.workspace import WorkspaceContext, get_workspace_admin
from app.database import get_db
from app.models.webhooks.webhook import WebhookEvent
from app.schemas.webhooks.webhook import WebhookCreate, WebhookRead, WebhookTestResult, WebhookUpdate
from app.services.webhooks.webhook import WebhookService

router = APIRouter(tags=["webhooks"], route_class=PrivateRoute)


@router.post(
    "/api/workspaces/{slug}/webhooks",
    response_model=WebhookRead,
    status_code=201,
)
async def create_webhook(
    data: WebhookCreate,
    ctx: WorkspaceContext = Depends(get_workspace_admin),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    service = WebhookService(db)
    return await service.create(ctx.workspace.id, ctx.user.id, data)


@router.get(
    "/api/workspaces/{slug}/webhooks",
    response_model=list[WebhookRead],
)
async def list_webhooks(
    ctx: WorkspaceContext = Depends(get_workspace_admin),
    db: AsyncSession = Depends(get_db, scope="function"),
    is_active: bool | None = Query(default=None),
):
    service = WebhookService(db)
    return await service.list(ctx.workspace.id, is_active)


@router.get(
    "/api/workspaces/{slug}/webhooks/events",
    response_model=list[WebhookEvent],
)
async def list_webhook_events(ctx: WorkspaceContext = Depends(get_workspace_admin)):
    return WebhookService.events()


@router.get(
    "/api/workspaces/{slug}/webhooks/{webhook_id}",
    response_model=WebhookRead,
)
async def get_webhook(
    webhook_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(get_workspace_admin),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    service = WebhookService(db)
    webhook = await service.get(webhook_id, ctx.workspace.id)
    return webhook


@router.patch(
    "/api/workspaces/{slug}/webhooks/{webhook_id}",
    response_model=WebhookRead,
)
async def update_webhook(
    webhook_id: uuid.UUID,
    data: WebhookUpdate,
    ctx: WorkspaceContext = Depends(get_workspace_admin),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    service = WebhookService(db)
    return await service.update(webhook_id, ctx.workspace.id, data)


@router.delete(
    "/api/workspaces/{slug}/webhooks/{webhook_id}",
    status_code=204,
)
async def delete_webhook(
    webhook_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(get_workspace_admin),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    service = WebhookService(db)
    await service.delete(webhook_id, ctx.workspace.id)


@router.post(
    "/api/workspaces/{slug}/webhooks/{webhook_id}/test",
    response_model=WebhookTestResult,
)
async def test_webhook_destination(
    webhook_id: uuid.UUID,
    ctx: WorkspaceContext = Depends(get_workspace_admin),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    return await WebhookService(db).send_test(webhook_id, ctx.workspace.id)
