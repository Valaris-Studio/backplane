# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.private_route import PrivateContentRoute
from app.database import get_db
from app.routers.personal_access import PersonalUser
from app.schemas.personal_watches import (
    WatchCreate,
    WatchPage,
    WatchRead,
    WatchSource,
    WatchUpdate,
)
from app.services.personal_watches import PersonalWatchService

router = APIRouter(
    prefix="/api/me", tags=["personal watches"], route_class=PrivateContentRoute
)
Database = Annotated[AsyncSession, Depends(get_db, scope="function")]


@router.get("/watch-sources/{notification_id}", response_model=WatchSource)
async def get_watch_source(notification_id: UUID, user: PersonalUser, db: Database):
    return await PersonalWatchService(db).source(user, notification_id)


@router.post("/watches", response_model=WatchRead)
async def create_personal_watch(data: WatchCreate, user: PersonalUser, db: Database):
    return await PersonalWatchService(db).create(user, data)


@router.get("/watches", response_model=WatchPage)
async def list_personal_watches(
    user: PersonalUser,
    db: Database,
    workspace: str | None = Query(default=None, min_length=1),
    status: Literal["active", "closed"] = "active",
    limit: int = Query(20, ge=1, le=100),
    cursor: str | None = Query(default=None, min_length=1, max_length=512),
):
    return await PersonalWatchService(db).list(
        user, workspace=workspace, status=status, limit=limit, cursor=cursor
    )


@router.get("/watches/{watch_id}", response_model=WatchRead)
async def get_personal_watch(watch_id: UUID, user: PersonalUser, db: Database):
    return await PersonalWatchService(db).get(user, watch_id)


@router.patch("/watches/{watch_id}", response_model=WatchRead)
async def update_personal_watch(
    watch_id: UUID, data: WatchUpdate, user: PersonalUser, db: Database
):
    return await PersonalWatchService(db).update(user, watch_id, data)


@router.delete("/watches/{watch_id}", status_code=204)
async def delete_personal_watch(watch_id: UUID, user: PersonalUser, db: Database):
    await PersonalWatchService(db).delete(user, watch_id)
