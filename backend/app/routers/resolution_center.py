# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.private_route import PrivateContentRoute
from app.database import get_db
from app.routers.personal_access import PersonalUser
from app.schemas.resolution_center import (
    CenterQuery,
    QuestionCount,
    QuestionCounts,
    ResolutionCenter,
)
from app.services.resolution_center import ResolutionCenterService

router = APIRouter(tags=["resolution center"], route_class=PrivateContentRoute)


@router.get(
    "/api/me/resolution-center",
    response_model=ResolutionCenter,
    response_model_exclude_none=True,
)
async def get_my_resolution_center(
    query: Annotated[CenterQuery, Query()],
    user: PersonalUser,
    db: AsyncSession = Depends(get_db, scope="function"),
):
    return await ResolutionCenterService(db).read(user, query)


@router.get(
    "/api/me/resolution-center/question-count", response_model_exclude_none=True
)
async def question_count(
    user: PersonalUser,
    db: AsyncSession = Depends(get_db, scope="function"),
    workspace: str | None = Query(None, min_length=1),
) -> QuestionCount:
    count = await ResolutionCenterService(db).question_count(user, workspace)
    return QuestionCount(count=count, workspace=workspace)


@router.get("/api/me/resolution-center/question-counts")
async def question_counts(
    user: PersonalUser,
    db: AsyncSession = Depends(get_db, scope="function"),
) -> QuestionCounts:
    return await ResolutionCenterService(db).question_counts(user)
