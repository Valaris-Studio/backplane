# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Which backplane-mcp version this instance recommends, and whether a
person's MCP server is behind it.

Notify and guide, never update: the instance is the source of the
recommendation (not PyPI), and the notice tells the agent how to pin it. No
database access here, so GET /api/me carries the notice without a query.
"""

import json
import logging
import re
from datetime import datetime, timedelta
from pathlib import Path

from app.config import settings
from app.core.auth import (
    current_agent_id,
    current_api_key_id,
    current_api_key_installation_id,
)
from app.core.mcp_invocation import current_mcp_invocation_id
from app.core.time import as_utc
from app.models.api_key import ApiKey
from app.schemas.mcp_release import McpUpdateNotice

logger = logging.getLogger(__name__)

MCP_VERSION_HEADER = "X-Backplane-MCP-Version"
# The first backplane-mcp that sends MCP_VERSION_HEADER. A server that sends
# none can only be shown to be behind once the recommendation reaches this.
FIRST_VERSION_REPORTING_RELEASE = "0.10.5"
# A key whose MCP server last reported longer ago than this is probably not in
# use any more, so the key list stops urging its update.
RECENTLY_REPORTED_WINDOW = timedelta(days=30)

_RELEASE_FILE = Path(__file__).resolve().parents[1] / "data" / "mcp_release.json"
_QUALIFIED_RELEASE: str = json.loads(_RELEASE_FILE.read_text(encoding="utf-8"))[
    "recommended_version"
]

# Releases only: a pre-release or local tag (0.10.5rc1, 0.10.5+dev, unknown) is
# never compared, so a source checkout is never told to update. Parts are
# bounded because the value comes from a request header: int() raises past
# 4300 digits, and nothing about a real release needs more than nine.
_RELEASE_VERSION = re.compile(r"[0-9]{1,9}(\.[0-9]{1,9}){1,3}")
_RELEASE_COMPONENTS = 4
_MAX_VERSION_LENGTH = 32
_REPORTED_VERSION_TOKEN = re.compile(r"[0-9A-Za-z.+\-]{1,32}")
# Stored for a server that sent the header with a value we will not keep, so
# it stays apart from NULL ("before 0.10.5, cannot report"); never behind.
UNREADABLE_REPORTED_VERSION = "unknown"

_unusable_recommendations_logged: set[str] = set()


def parse_release_version(value: str | None) -> tuple[int, ...] | None:
    if (
        value is None
        or len(value) > _MAX_VERSION_LENGTH
        or not _RELEASE_VERSION.fullmatch(value)
    ):
        return None
    components = tuple(int(part) for part in value.split("."))
    return components + (0,) * (_RELEASE_COMPONENTS - len(components))


def recommended_version() -> str | None:
    configured = settings.MCP_RECOMMENDED_VERSION.strip()
    if configured.casefold() == "off":
        return None
    candidate = configured or _QUALIFIED_RELEASE
    if parse_release_version(candidate) is None:
        if candidate not in _unusable_recommendations_logged:
            _unusable_recommendations_logged.add(candidate)
            logger.warning(
                "MCP recommended version %r is not a release version; "
                "MCP update notices are off",
                candidate,
            )
        return None
    return candidate


def is_behind(reported: str | None, recommended: str | None) -> bool:
    recommended_release = parse_release_version(recommended)
    if recommended_release is None:
        return False
    if reported is None:
        return recommended_release >= parse_release_version(
            FIRST_VERSION_REPORTING_RELEASE
        )
    reported_release = parse_release_version(reported)
    return reported_release is not None and reported_release < recommended_release


def update_notice(
    reported: str | None, recommended: str | None
) -> McpUpdateNotice | None:
    if not is_behind(reported, recommended):
        return None
    return McpUpdateNotice(
        running_version=reported,
        recommended_version=recommended,
        message=_update_message(reported, recommended),
    )


def _update_message(running: str | None, recommended: str) -> str:
    running_server = (
        f"Backplane MCP {running} is running"
        if running is not None
        else "An older Backplane MCP server "
        f"(before {FIRST_VERSION_REPORTING_RELEASE}) is running"
    )
    package = f"backplane-mcp=={recommended}"
    # "Change only the package": an agent told to set the args would drop
    # other uvx flags (--from, --refresh, --python) along with the old pin.
    return (
        f"{running_server}; this Backplane recommends {recommended}. To update: in "
        "the MCP client configuration that launches this server, change only the "
        f"package to {package} and keep every other argument and environment "
        f'variable (a plain uvx entry\'s args become ["{package}"]), then ask the '
        "person to restart or reconnect the MCP server and start a new session. "
        "Tell the person about this update."
    )


def reported_version_token(raw: str | None) -> str | None:
    """What the stamp keeps of a reported version header: None when there was
    no header, the value when it is a short version-like token, otherwise
    UNREADABLE_REPORTED_VERSION."""
    if raw is None:
        return None
    if not _REPORTED_VERSION_TOKEN.fullmatch(raw):
        return UNREADABLE_REPORTED_VERSION
    return raw


def caller_holds_personal_key() -> bool:
    """A runner (an Agent points at its key) and the Companion launcher choose
    the MCP version they start, so only a person's own key is told to update."""
    return (
        current_api_key_id.get() is not None
        and current_agent_id.get() is None
        and current_api_key_installation_id.get() is None
    )


def update_notice_for_caller(reported_header: str | None) -> McpUpdateNotice | None:
    """The notice GET /api/me carries: a person's own key, and a request from
    an MCP server (its version header, or the invocation id that servers
    before 0.10.5 send during a tool call)."""
    if not caller_holds_personal_key():
        return None
    if reported_header is None and current_mcp_invocation_id.get() is None:
        return None
    return update_notice(reported_header, recommended_version())


def listed_key_update(
    api_key: ApiKey, *, linked_to_agent: bool, now: datetime
) -> McpUpdateNotice | None:
    seen_at = api_key.mcp_server_seen_at
    if linked_to_agent or api_key.installation_id is not None or seen_at is None:
        return None
    if now - as_utc(seen_at) > RECENTLY_REPORTED_WINDOW:
        return None
    return update_notice(api_key.mcp_server_version, recommended_version())
