# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import datetime
from typing import Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, computed_field, model_validator

from app.core.json_response import UTCModel


DecisionOutcome = Literal["answered", "declined", "resolved"]
DecisionOrigin = Literal["person", "agent"]


class DecisionInput(UTCModel):
    model_config = ConfigDict(extra="forbid")
    source_type: Literal["card", "note"]
    source_id: UUID
    responder_id: UUID
    question: str = Field(min_length=1, max_length=4000)
    selection: str | None = Field(default=None, min_length=1, max_length=4000)
    occurrence: int = Field(default=0, ge=0)


class DecisionSend(UTCModel):
    """What a person's agent sends in one call, with no review to confirm."""

    model_config = ConfigDict(extra="forbid")
    source_type: Literal["card", "note"]
    source_id: UUID
    # A member's user id, email or name; anything but exactly one match is refused.
    responder: str = Field(min_length=1, max_length=320)
    question: str = Field(min_length=1, max_length=4000)
    client_request_id: UUID | None = None


class DecisionPreview(DecisionInput):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    sender_id: UUID
    board_id: UUID | None
    source_title: str = ""
    expires_at: datetime
    source_revision: str


class DecisionRead(UTCModel):
    model_config = ConfigDict(from_attributes=True)
    id: UUID
    sender_id: UUID
    responder_id: UUID
    workspace: str
    board_id: UUID | None
    board_frozen: bool
    source_type: Literal["card", "note"]
    source_id: UUID
    source_title: str
    sent_at: datetime
    question: str
    outcome: DecisionOutcome | None
    can_resolve: bool = False
    resolution_note: str | None
    answer: str | None
    responded_at: datetime | None
    sender_name: str
    responder_name: str
    origin: DecisionOrigin = "person"
    requested_via: str | None = None

    @computed_field
    @property
    def source_scope(self) -> Literal["board", "workspace"]:
        return "board" if self.board_id is not None else "workspace"


class DecisionReceipt(DecisionRead):
    url: str
    delivery: Literal["sent", "already_sent"]


class DecisionPage(BaseModel):
    items: list[DecisionRead]
    next_cursor: str | None = None


class DecisionResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")
    outcome: Literal["answered", "declined"]
    answer: str | None = Field(default=None, max_length=10000)

    @model_validator(mode="after")
    def valid_answer(self) -> Self:
        if self.outcome == "answered" and not (self.answer and self.answer.strip()):
            raise ValueError("An answer is required")
        if self.outcome == "declined" and self.answer is not None:
            raise ValueError("Declining takes no answer")
        return self


class RequesterResolution(BaseModel):
    model_config = ConfigDict(extra="forbid")
    note: str | None = Field(default=None, max_length=10000)
