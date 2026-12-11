# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import Field, field_validator

from app.core.json_response import UTCModel
from app.models.webhooks.webhook import WebhookEvent, WebhookPayloadFormat
from app.schemas.bounded import Str255, Str2048

SigningSecret = Annotated[Str255, Field(min_length=1)]
SubscribedEvents = Annotated[list[WebhookEvent], Field(min_length=1)]


class WebhookCreate(UTCModel):
    id: uuid.UUID | None = Field(
        default=None, description="Optional UUID to reuse when retrying this same configuration.",
    )
    name: Str255 | None = None
    payload_format: WebhookPayloadFormat = WebhookPayloadFormat.generic
    url: Str2048
    events: SubscribedEvents
    secret: SigningSecret | None = Field(
        default=None, description="Required for generic JSON. Never returned in responses.",
    )


class WebhookUpdate(UTCModel):
    name: Str255 | None = None
    payload_format: WebhookPayloadFormat | None = None
    url: Str2048 | None = None
    events: SubscribedEvents | None = None
    secret: SigningSecret | None = None
    is_active: bool | None = None

    @field_validator("payload_format", "url", "events", "secret", "is_active")
    @classmethod
    def reject_explicit_null(cls, value):
        if value is None:
            raise ValueError("Provide a value or omit this field")
        return value


class WebhookRead(UTCModel):
    id: uuid.UUID
    workspace_id: uuid.UUID
    name: str | None
    payload_format: WebhookPayloadFormat
    url: str
    events: list[str]
    is_active: bool
    last_delivered_at: datetime | None
    failure_count: int
    created_by_id: uuid.UUID
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class WebhookTestResult(UTCModel):
    delivered: bool
    status_code: int | None
