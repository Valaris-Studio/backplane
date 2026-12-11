# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""A caller acting through a remote MCP grant is told apart from the person
the grant belongs to, and is never trusted with credentials."""

import hashlib
import uuid
from datetime import datetime, timedelta, timezone

import pytest
from sqlalchemy import select

from app.core.auth import (
    current_mcp_grant_id,
    forbid_credential_management,
    is_delegated_actor,
    may_manage_credentials,
)
from app.exceptions import ForbiddenError
from app.models.mcp_oauth import TOKEN_KIND_REFRESH, McpGrant, McpOAuthToken
from tests.mcp_oauth.conftest import connect, introspect


def test_delegated_actor_is_marked_and_cannot_manage_credentials():
    assert not is_delegated_actor()
    assert may_manage_credentials()

    marker = current_mcp_grant_id.set(uuid.uuid4())
    try:
        assert is_delegated_actor()
        assert not may_manage_credentials()
        with pytest.raises(ForbiddenError):
            forbid_credential_management(None)
    finally:
        current_mcp_grant_id.reset(marker)

    assert may_manage_credentials()


async def test_introspection_judges_a_token_by_its_stored_kind_not_its_spelling(
    oauth_http, db_session, test_user, test_workspace, test_board
):
    """The prefix is a convenience for humans and scanners. What makes a token
    an access token is the row behind it."""
    await connect(oauth_http, test_user, workspace=test_workspace, boards=[test_board])
    grant = (await db_session.execute(select(McpGrant))).scalar_one()
    refresh_spelled_like_access = "bpm_at_actually-a-refresh-token"
    db_session.add(
        McpOAuthToken(
            token_hash=hashlib.sha256(refresh_spelled_like_access.encode()).hexdigest(),
            kind=TOKEN_KIND_REFRESH,
            grant_id=grant.id,
            expires_at=datetime.now(timezone.utc) + timedelta(days=1),
        )
    )
    await db_session.flush()

    assert await introspect(oauth_http, refresh_spelled_like_access) == {"active": False}
