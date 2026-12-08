# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import UTC, datetime
from typing import Annotated, Generic, Literal, Self, TypeVar
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    field_validator,
    model_validator,
)

BRIEFING_EXCERPT_LENGTH = 200

SectionName = Literal["mentions", "approvals", "changes"]


class BriefingQuery(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    start: AwareDatetime
    end: AwareDatetime
    workspace: str | None = Field(default=None, min_length=1)

    section: SectionName | None = None
    cursor: str | None = Field(default=None, min_length=1, max_length=512)
    limit: int = Field(default=20, ge=1, le=100)

    @field_validator("start", "end", mode="before")
    @classmethod
    def parse_instant(cls, value) -> datetime:
        # Pydantic also accepts bare Unix timestamps; the briefing contract
        # requires callers to specify the offset of each calendar boundary.
        if isinstance(value, datetime):
            return value
        if isinstance(value, str):
            return datetime.fromisoformat(value)
        raise ValueError("expected an offset-aware datetime")

    @field_validator("start", "end")
    @classmethod
    def normalize_to_utc(cls, instant: datetime) -> datetime:
        try:
            return instant.astimezone(UTC)
        except OverflowError as exc:
            raise ValueError("datetime outside the supported UTC range") from exc

    @model_validator(mode="after")
    def check_window(self) -> Self:
        if self.cursor is not None and self.section is None:
            raise ValueError("a continuation requires its section")
        if self.start >= self.end:
            raise ValueError("end must be later than start")
        return self


class BriefingSourceRef(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    workspace_id: UUID
    board_id: UUID | None
    entity_type: str
    entity_id: UUID


Item = TypeVar("Item")


class CompleteSection(BaseModel, Generic[Item]):
    status: Literal["complete"] = "complete"
    items: list[Item]


class ContinuedSection(BaseModel, Generic[Item]):
    status: Literal["truncated"] = "truncated"
    items: list[Item]
    next_cursor: str = Field(min_length=1)


class UnavailableSection(BaseModel):
    status: Literal["unavailable"] = "unavailable"


type BriefingSection[T] = Annotated[
    CompleteSection[T] | ContinuedSection[T] | UnavailableSection,
    Field(discriminator="status"),
]


class DeliveredMention(BaseModel):
    kind: Literal["mention"] = "mention"
    reason: Literal["delivered_mention"] = "delivered_mention"
    notification_id: UUID
    occurred_at: AwareDatetime
    workspace: str
    source: BriefingSourceRef
    destination: str
    current_title: str
    current_excerpt: str | None = None


class PendingApproval(BaseModel):
    kind: Literal["approval"] = "approval"
    reason: Literal["eligible_pending_approval"] = "eligible_pending_approval"
    audience: Literal["shared"] = "shared"
    status: Literal["pending"]
    approval_id: UUID
    created_at: AwareDatetime
    workspace: str
    source: BriefingSourceRef
    destination: str
    category: str
    description: str


class RecordedChange(BaseModel):
    kind: Literal["change"] = "change"
    reason: Literal["recorded_activity"] = "recorded_activity"
    activity_id: UUID
    workspace: str
    occurred_at: AwareDatetime
    source: BriefingSourceRef
    action: str
    summary: str
    destination: str


class WorkspaceChanges(BaseModel):
    kind: Literal["workspace_changes"] = "workspace_changes"
    workspace: str
    workspace_id: UUID
    count: int
    latest_at: AwareDatetime
    examples: list[RecordedChange]


class PersonalBriefing(BaseModel):
    model_config = ConfigDict(validate_assignment=True)

    start: AwareDatetime
    end: AwareDatetime
    checked_at: AwareDatetime
    mentions: BriefingSection[DeliveredMention] | None = None
    approvals: BriefingSection[PendingApproval] | None = None
    changes: BriefingSection[WorkspaceChanges | RecordedChange] | None = None
