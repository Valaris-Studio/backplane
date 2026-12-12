# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from app.core.json_response import UTCModel


class McpUpdateNotice(UTCModel):
    # None: a server before 0.10.5, which cannot say which version it is.
    running_version: str | None
    recommended_version: str
    # Agent-facing English; the MCP server relays it verbatim.
    message: str


class McpServerRecommendation(UTCModel):
    recommended_version: str | None
