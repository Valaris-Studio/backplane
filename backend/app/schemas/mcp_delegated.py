# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""What a remote MCP grant is shown. Each model lists its fields outright
instead of inheriting the REST ones: people, executions, approvals, budgets
and workspace-wide totals are not part of reading a board, and a field added
to a REST model must not reach delegated callers by accident."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import ConfigDict, Field, model_validator

from app.core.json_response import UTCModel
from app.models.kanban.card import CardType, ParticipantRole, Priority
from app.models.kanban.column import ColumnType
from app.schemas.bounded import Str500
from app.schemas.kanban.card import STATUS_MAX_LENGTH, TITLE_MAX_LENGTH


class DelegatedIdentity(UTCModel):
    id: uuid.UUID
    email: str
    name: str

    model_config = ConfigDict(from_attributes=True)


class DelegatedWorkspace(UTCModel):
    id: uuid.UUID
    slug: str
    name: str
    # What the connection may do here for the person's current role, so an
    # agent can tell where it may write before trying.
    permissions: list[str]


class DelegatedBoard(UTCModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    name: str
    slug: str | None = None
    description: str
    tags: list[str] = []
    is_frozen: bool = False
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DelegatedCardSummary(UTCModel):
    """A card without its body: enough to pick the one to read in full."""

    id: uuid.UUID
    board_id: uuid.UUID
    column_id: uuid.UUID
    column_name: str | None = None
    column_type: ColumnType | None = None
    title: str
    card_type: CardType
    priority: Priority
    position: float
    status: str | None = None
    labels: list[str] | None = None
    due_date: date | None = None

    model_config = ConfigDict(from_attributes=True)


class DelegatedCard(DelegatedCardSummary):
    description: str
    pr_url: str | None = None
    branch_name: str | None = None
    created_at: datetime
    updated_at: datetime


class DelegatedColumn(UTCModel):
    id: uuid.UUID
    name: str
    position: float
    column_type: ColumnType | None = None
    cards: list[DelegatedCard] = []

    model_config = ConfigDict(from_attributes=True)


class DelegatedBoardDetail(DelegatedBoard):
    columns: list[DelegatedColumn] = []


class DelegatedNoteSummary(UTCModel):
    id: uuid.UUID
    board_id: uuid.UUID
    card_id: uuid.UUID
    title: str
    preview: str = ""
    kind: str
    created_at: datetime
    updated_at: datetime


class DelegatedNote(UTCModel):
    id: uuid.UUID
    board_id: uuid.UUID
    card_id: uuid.UUID
    title: str
    content: str
    kind: str
    created_at: datetime
    updated_at: datetime

    model_config = ConfigDict(from_attributes=True)


class DelegatedNoteCreate(UTCModel):
    """An ordinary note on a card. Anything else a note can carry elsewhere
    (pinning, structural kinds, excerpt sources, provenance) is not a field
    here, and an unknown field is refused rather than ignored."""

    title: Str500
    content: str = ""
    # Both are required; they are optional in the schema only so their absence
    # is answered with an instruction an agent can act on.
    card_id: uuid.UUID | None = None
    client_request_id: str | None = None

    model_config = ConfigDict(extra="forbid")


class DelegatedCardCreate(UTCModel):
    """A card in a column of the board. What a card carries elsewhere (a pull
    request, a branch, a repository, a completion mode, who works on it) is
    not a field here, and an unknown field is refused rather than ignored."""

    title: str = Field(max_length=TITLE_MAX_LENGTH)
    column_id: uuid.UUID
    # Markdown, stored the way every card description is.
    description: str = ""
    card_type: CardType = CardType.task
    priority: Priority = Priority.none
    status: str | None = Field(default=None, max_length=STATUS_MAX_LENGTH)
    labels: list[str] | None = None
    due_date: date | None = None
    # Required; optional in the schema only so its absence is answered with
    # an instruction an agent can act on.
    client_request_id: str | None = None

    model_config = ConfigDict(extra="forbid")


ClearableCardField = Literal["status", "labels", "due_date"]


class DelegatedCardUpdate(UTCModel):
    """Only the fields sent change. A field is emptied by naming it in
    `clear`, never by sending null, which could mean either "leave it" or
    "empty it"."""

    title: str | None = Field(default=None, max_length=TITLE_MAX_LENGTH)
    # Markdown; "" empties the description.
    description: str | None = None
    status: str | None = Field(default=None, max_length=STATUS_MAX_LENGTH)
    priority: Priority | None = None
    # Replaces the whole list.
    labels: list[str] | None = None
    card_type: CardType | None = None
    due_date: date | None = None
    clear: list[ClearableCardField] = Field(default_factory=list, max_length=3)

    model_config = ConfigDict(extra="forbid")

    @model_validator(mode="after")
    def _one_unambiguous_change(self):
        sent = self.model_fields_set - {"clear"}
        null = sorted(field for field in sent if getattr(self, field) is None)
        if null:
            raise ValueError(
                f"{', '.join(null)} cannot be null: leave a field out to keep it, "
                "and name status, labels or due_date in clear to empty them"
            )
        set_and_cleared = sorted(sent & set(self.clear))
        if set_and_cleared:
            raise ValueError(
                f"{', '.join(set_and_cleared)} is both given a value and cleared: "
                "send one or the other"
            )
        if not sent and not self.clear:
            raise ValueError(
                "Send at least one field to change, or name fields in clear"
            )
        return self

    def requested(self) -> dict:
        """Every field this update asks for, a cleared one as None."""
        values = {field: getattr(self, field) for field in self.model_fields_set}
        values.pop("clear", None)
        return {**values, **dict.fromkeys(self.clear)}


class DelegatedCardMove(UTCModel):
    column_id: uuid.UUID
    # Omitted: the end of the column. Must be finite; the service refuses NaN
    # and infinities itself, because a validation error would echo the value
    # back and JSON cannot carry it.
    position: float | None = None

    model_config = ConfigDict(extra="forbid")


class DelegatedParticipantAdd(UTCModel):
    """Always the person behind the connection: there is no one else to name."""

    role: ParticipantRole = ParticipantRole.hero

    model_config = ConfigDict(extra="forbid")


class DelegatedCardChange(UTCModel):
    card: DelegatedCardSummary
    # What this call wrote; empty when the card already held every value sent.
    changed: list[str]


class DelegatedCardMoved(UTCModel):
    card: DelegatedCardSummary
    moved: bool


class DelegatedParticipation(UTCModel):
    card_id: uuid.UUID
    board_id: uuid.UUID
    # The role the person holds now: an earlier participation keeps its own.
    role: str
    added: bool


class DelegatedDecision(UTCModel):
    """A decision request the person sent or was asked, as their connection
    reads it. `url` opens it in the app, where alone it can be answered."""

    id: uuid.UUID
    workspace: str
    board_id: uuid.UUID
    board_frozen: bool
    source_type: Literal["card", "note"]
    source_id: uuid.UUID
    source_title: str
    sent_at: datetime
    question: str
    outcome: Literal["answered", "declined", "resolved"] | None
    answer: str | None
    resolution_note: str | None
    responded_at: datetime | None
    sender_id: uuid.UUID
    sender_name: str
    responder_id: uuid.UUID
    responder_name: str
    origin: Literal["person", "agent"]
    requested_via: str | None
    url: str


class DelegatedDecisionReceipt(DelegatedDecision):
    delivery: Literal["sent", "already_sent"]
