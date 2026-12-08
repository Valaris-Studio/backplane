# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from typing import Literal, Self

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from app.schemas.personal_briefing import (
    BriefingSection,
    PendingApproval,
    UnavailableSection,
)
from app.schemas.personal_watches import WatchPage


class CenterQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    workspace: str | None = Field(None, min_length=1)
    status: Literal["active", "closed"] = "active"
    section: Literal["watches", "approvals"] | None = None
    cursor: str | None = Field(None, min_length=1, max_length=512)
    limit: int = Field(20, ge=1, le=100)

    @model_validator(mode="after")
    def require_cursor_section(self) -> Self:
        if self.cursor and self.section is None:
            raise ValueError("a continuation requires its section")
        return self


class UnsupportedQuestions(BaseModel):
    status: Literal["unsupported"] = "unsupported"


class CenterWatchPage(WatchPage):
    status: Literal["complete", "truncated"]


class ResolutionCenter(BaseModel):
    checked_at: AwareDatetime
    questions: UnsupportedQuestions = Field(default_factory=UnsupportedQuestions)
    watches: CenterWatchPage | UnavailableSection | None = None
    approvals: BriefingSection[PendingApproval] | None = None
