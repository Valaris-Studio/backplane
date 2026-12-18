# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import logging

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.auth import current_api_key_id, current_api_key_name
from app.schemas.mcp_invocation import MCPInvocationRead
from app.services.api_key import ApiKeyService
from app.services.mcp_release import (
    caller_holds_personal_key,
    is_behind,
    recommended_version,
    reported_version_token,
)
from app.services.notifications.generation import NotificationService

logger = logging.getLogger(__name__)

MCP_UPDATE_CATEGORY = "mcp_update_available"


class McpServerReportService:
    """What the MCP server that recorded an invocation says about itself:
    the key remembers its version, and a person whose own server is behind
    hears about it once per key and recommended version.

    Both are side effects of recording, so neither may fail the invocation:
    each runs in its own savepoint and only logs a failure.
    """

    def __init__(self, db: AsyncSession):
        self.db = db

    async def observe(
        self, invocation: MCPInvocationRead, reported_header: str | None
    ) -> None:
        api_key_id = current_api_key_id.get()
        if api_key_id is None:
            return
        await ApiKeyService(self.db).stamp_mcp_server(api_key_id, reported_header)
        try:
            # Deciding reads the request header too, so it sits inside the
            # isolation: nothing computed for a side effect may escape.
            recommended = self._recommendation_to_announce(invocation, reported_header)
            if recommended is None:
                return
            async with self.db.begin_nested():
                await NotificationService(self.db).notify_directly(
                    recipient_user_id=invocation.owner_id,
                    workspace_id=invocation.workspace_id,
                    category=MCP_UPDATE_CATEGORY,
                    entity_type="api_key",
                    entity_id=api_key_id,
                    params={
                        "key_name": current_api_key_name.get(),
                        "running_version": reported_version_token(reported_header),
                        "recommended_version": recommended,
                    },
                    link={"kind": "settings_api_keys"},
                    dedupe_key=f"mcp_update:{api_key_id}:{recommended}",
                    # A notice naming an earlier recommendation is out of date.
                    supersedes_unread_for_entity=True,
                )
        except Exception:
            logger.exception("mcp update notification failed key=%s", api_key_id)

    @staticmethod
    def _recommendation_to_announce(
        invocation: MCPInvocationRead, reported_header: str | None
    ) -> str | None:
        if not caller_holds_personal_key():
            return None
        if invocation.scope_status != "authorized" or invocation.workspace_id is None:
            return None
        recommended = recommended_version()
        return recommended if is_behind(reported_header, recommended) else None
