# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

from fastapi import APIRouter, Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import forbid_credential_management, get_current_user
from app.database import get_db
from app.models.user import User
from app.schemas.api_key import ApiKeyCreate, ApiKeyCreated, ApiKeyRead
from app.schemas.mcp_oauth import ConnectionChange, ConnectionRead, ConsentWorkspace
from app.schemas.user import MyProfile
from app.services.api_key import ApiKeyService
from app.services.mcp_oauth.connections import ConnectionService
from app.services.mcp_release import MCP_VERSION_HEADER, update_notice_for_caller

router = APIRouter(prefix="/api/me", tags=["me"])


@router.get("", response_model=MyProfile)
async def get_me(request: Request, user: User = Depends(get_current_user)):
    profile = MyProfile.model_validate(user)
    profile.workspace_note_decision_requests_available = (
        request.app.state.workspace_note_decision_requests_available
    )
    profile.mcp_update = update_notice_for_caller(
        request.headers.get(MCP_VERSION_HEADER)
    )
    return profile


@router.get(
    "/api-keys",
    response_model=list[ApiKeyRead],
    dependencies=[Depends(forbid_credential_management)],
)
async def list_api_keys(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    return await ApiKeyService(db).list_key_reads(user.id)


@router.post(
    "/api-keys",
    response_model=ApiKeyCreated,
    status_code=201,
    dependencies=[Depends(forbid_credential_management)],
)
async def create_api_key(
    data: ApiKeyCreate,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    service = ApiKeyService(db)
    api_key, raw_key = await service.create_key(user.id, data.name)
    # model_validate rather than field-by-field so ApiKeyRead can grow columns
    # without this route silently dropping them.
    return ApiKeyCreated.model_validate(
        {**ApiKeyRead.model_validate(api_key).model_dump(), "raw_key": raw_key}
    )


@router.delete(
    "/api-keys/{key_id}",
    status_code=204,
    dependencies=[Depends(forbid_credential_management)],
)
async def delete_api_key(
    key_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    service = ApiKeyService(db)
    await service.delete_key(key_id, user.id)


@router.get(
    "/mcp-connections",
    response_model=list[ConnectionRead],
    dependencies=[Depends(forbid_credential_management)],
)
async def list_mcp_connections(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    return await ConnectionService(db).list_connections(user)


@router.get(
    "/mcp-connections/choices",
    response_model=list[ConsentWorkspace],
    dependencies=[Depends(forbid_credential_management)],
)
async def list_mcp_connection_choices(
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    return await ConnectionService(db).choices(user)


@router.patch(
    "/mcp-connections/{grant_id}",
    response_model=ConnectionRead,
    dependencies=[Depends(forbid_credential_management)],
)
async def change_mcp_connection(
    grant_id: uuid.UUID,
    change: ConnectionChange,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    return await ConnectionService(db).change(user, grant_id, change)


@router.delete(
    "/mcp-connections/{grant_id}",
    status_code=204,
    dependencies=[Depends(forbid_credential_management)],
)
async def revoke_mcp_connection(
    grant_id: uuid.UUID,
    user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    await ConnectionService(db).revoke(user, grant_id)
