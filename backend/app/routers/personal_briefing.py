# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.routers.personal_access import PersonalUser
from app.repositories.personal_briefing import BriefingSources
from app.schemas.personal_briefing import BriefingQuery, PersonalBriefing
from app.services.personal_briefing import PersonalBriefingService


async def get_personal_briefing_sources(
    query: Annotated[BriefingQuery, Query()],
    user: PersonalUser,
    db: AsyncSession = Depends(get_db, scope="function"),
) -> BriefingSources:
    return await PersonalBriefingService(db).authorize(user, query)


router = APIRouter(tags=["personal briefing"])


@router.get(
    "/api/me/briefing",
    response_model=PersonalBriefing,
    response_model_exclude_none=True,
)
async def get_my_briefing(
    sources: BriefingSources = Depends(get_personal_briefing_sources),
    db: AsyncSession = Depends(get_db, scope="function"),
):
    return await PersonalBriefingService(db).read_authorized(sources)
