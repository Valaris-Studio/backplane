# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import base64
import hashlib
import json
from datetime import datetime
from uuid import UUID

from app.exceptions import ValidationError
from app.schemas.personal_briefing import BriefingQuery, SectionName


class ScopedCursor:
    def __init__(self, scope: list):
        self.scope = hashlib.sha256(json.dumps(scope).encode()).hexdigest()

    def encode(self, at: datetime, row_id: UUID) -> str:
        payload = [self.scope, at.isoformat(), str(row_id)]
        return base64.urlsafe_b64encode(json.dumps(payload).encode()).decode()

    def decode(self, cursor: str) -> tuple[datetime, UUID]:
        try:
            data = base64.b64decode(cursor, altchars=b"-_", validate=True)
            scope, at, row_id = json.loads(data)
            position = datetime.fromisoformat(at), UUID(row_id)
            if (
                scope != self.scope
                or position[0].tzinfo
                or self.encode(*position) != cursor
            ):
                raise ValueError
            return position
        except (ValueError, TypeError, AttributeError) as exc:
            raise ValidationError("Invalid personal briefing continuation") from exc


class BriefingCursor(ScopedCursor):
    def __init__(self, user_id: UUID, query: BriefingQuery, section: SectionName):
        # The token is a keyset position. Every query still applies current access.
        scope = [
            "v1-newest-first",
            str(user_id),
            query.start.isoformat(),
            query.end.isoformat(),
            query.workspace,
            section,
        ]
        super().__init__(scope)
