# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import datetime
from typing import Literal, Self
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator

from app.schemas.personal_briefing import (
    BriefingSection,
    PendingApproval,
    UnavailableSection,
)
from app.schemas.personal_watches import WatchPage
from app.schemas.shared_question import DecisionOutcome, DecisionRead


QuestionSection = Literal[
    "questions", "sent_questions", "paused_questions", "question_history"
]


class CenterQuery(BaseModel):
    model_config = ConfigDict(extra="forbid")
    workspace: str | None = Field(None, min_length=1)
    status: Literal["active", "closed"] = "active"
    section: Literal["watches", "approvals"] | QuestionSection | None = None
    cursor: str | None = Field(None, min_length=1, max_length=512)
    limit: int = Field(20, ge=1, le=100)

    @model_validator(mode="after")
    def require_cursor_section(self) -> Self:
        if self.cursor and self.section is None:
            raise ValueError("a continuation requires its section")
        return self


class UnsupportedQuestions(BaseModel):
    status: Literal["unsupported"] = "unsupported"


class QuestionCount(BaseModel):
    count: int
    workspace: str | None = None


class QuestionCounts(BaseModel):
    status: Literal["complete"]
    checked_at: AwareDatetime
    counts: dict[str, int]
    total: int


class CenterDecision(DecisionRead):
    # The personal center omits nulls; source detail routes return them explicitly.
    board_id: UUID | None = None
    outcome: DecisionOutcome | None = None
    answer: str | None = None
    resolution_note: str | None = None
    responded_at: datetime | None = None


class QuestionPage(BaseModel):
    status: Literal["complete", "truncated"]
    items: list[CenterDecision]
    total: int
    next_cursor: str | None = None


class CenterWatchPage(WatchPage):
    status: Literal["complete", "truncated"]


class ResolutionCenter(BaseModel):
    checked_at: AwareDatetime
    questions: QuestionPage | UnsupportedQuestions | UnavailableSection | None = None
    sent_questions: QuestionPage | UnavailableSection | None = None
    paused_questions: QuestionPage | UnavailableSection | None = None
    question_history: QuestionPage | UnavailableSection | None = None
    watches: CenterWatchPage | UnavailableSection | None = None
    approvals: BriefingSection[PendingApproval] | None = None
