# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    Field,
    StringConstraints,
    model_validator,
)

from app.schemas.personal_briefing import BriefingSourceRef

WatchStatus = Literal["active", "closed"]
PG_TEXT = r"^[^\x00]*$"
Label = Annotated[
    str,
    StringConstraints(
        strip_whitespace=True, min_length=1, max_length=200, pattern=PG_TEXT
    ),
]
Annotation = Annotated[str, Field(max_length=2000, pattern=PG_TEXT)]
Revision = Annotated[str, Field(pattern=r"^[0-9a-f]{64}$")]


class WatchCreate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    notification_id: UUID
    source_revision: Revision
    selection: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True, min_length=1, max_length=500, pattern=PG_TEXT
        ),
    ]
    occurrence: int | None = Field(default=None, ge=0)
    label: Label
    annotation: Annotation | None = None
    client_request_id: UUID | None = None


class WatchUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    label: Label | None = None
    annotation: Annotation | None = None
    status: WatchStatus | None = None

    expected_label: Label | None = None
    expected_annotation: Annotation | None = None

    @model_validator(mode="after")
    def validate_changes(self) -> Self:
        if not self.model_fields_set:
            raise ValueError("Provide at least one change")
        for key in ("label", "annotation"):
            if (
                f"expected_{key}" in self.model_fields_set
                and key not in self.model_fields_set
            ):
                raise ValueError(f"expected_{key} requires a change to {key}")
        for key in self.model_fields_set & {"label", "status", "expected_label"}:
            if getattr(self, key) is None:
                raise ValueError(f"{key} cannot be null")
        return self


class WatchSource(BaseModel):
    notification_id: UUID
    source_revision: Revision
    text: str
    current_title: str
    workspace: str
    source: BriefingSourceRef


class WatchRead(BaseModel):
    id: UUID
    notification_id: UUID
    workspace: str
    source: BriefingSourceRef
    current_title: str
    source_revision: Revision
    selection: str
    occurrence: int
    needs_review: bool
    label: str
    annotation: str | None
    status: WatchStatus
    created_at: AwareDatetime
    updated_at: AwareDatetime


class WatchPage(BaseModel):
    items: list[WatchRead]
    total: int
    next_cursor: str | None = None
