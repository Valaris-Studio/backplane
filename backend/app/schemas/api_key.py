# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from datetime import datetime

from app.core.json_response import UTCModel
from app.schemas.mcp_release import McpUpdateNotice


class ApiKeyCreate(UTCModel):
    name: str


class ApiKeyRead(UTCModel):
    id: uuid.UUID
    name: str
    key_prefix: str
    created_at: datetime
    last_used_at: datetime | None = None
    # The companion installation that minted this key for its agents.
    installation_id: uuid.UUID | None = None
    # The MCP server that last recorded an invocation through this key. A
    # seen_at with no version is a server before 0.10.5, which cannot say.
    mcp_server_version: str | None = None
    mcp_server_seen_at: datetime | None = None
    # Only for a person's own key whose server reported in the last 30 days
    # and is behind the version this instance recommends.
    mcp_update: McpUpdateNotice | None = None

    model_config = {"from_attributes": True}


class ApiKeyCreated(ApiKeyRead):
    raw_key: str
