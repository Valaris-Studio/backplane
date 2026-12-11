# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime

from app.core.json_response import UTCModel


class UserRead(UTCModel):
    id: uuid.UUID
    email: str
    name: str
    avatar_url: str | None = None
    created_at: datetime

    model_config = {"from_attributes": True}


class MyProfile(UserRead):
    # Only newer backends provide actionable decision counts during a rolling upgrade.
    decision_requests_available: bool = True
    workspace_note_decision_requests_available: bool = False
