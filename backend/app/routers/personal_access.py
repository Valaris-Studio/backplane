# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from typing import Annotated

from fastapi import Depends, Request, Response

from app.core.auth import current_authentication_method, get_current_user
from app.exceptions import ForbiddenError
from app.models.user import User


async def personal_user(
    request: Request, response: Response, user: User = Depends(get_current_user)
) -> User:
    # A bearer that fell through to a session or proxy must not widen its authority.
    header = request.headers.get("authorization", "").split()
    if (
        header
        and header[0].lower() == "bearer"
        and current_authentication_method.get() != "api_key"
    ):
        raise ForbiddenError("A personal connection is required")
    response.headers["Cache-Control"] = "private, no-store"
    return user


PersonalUser = Annotated[User, Depends(personal_user)]
