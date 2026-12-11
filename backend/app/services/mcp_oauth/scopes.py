# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The operations a person can consent to for a remote MCP connection."""

from collections.abc import Iterable

from app.models.workspace import WorkspaceRole

BOARDS_READ = "boards:read"
# The person's own watches and the approvals waiting on them, gathered from
# the granted boards. Consented to apart from reading boards: it is about the
# person, not about a board. Any role may hold it.
RESOLUTION_READ = "resolution:read"
# Asking a workspace member for a decision as the person, and reading the
# decision requests the person sent or received. Consented to apart from the
# resolution center, whose grants predate it. Any role may hold it: reading
# follows the grant, sending also needs a writing role, checked at each send.
DECISIONS_REQUEST = "decisions:request"
NOTES_WRITE = "notes:write"
CARDS_WRITE = "cards:write"
OFFLINE_ACCESS = "offline_access"

# What the /mcp resource asks for. offline_access is the issuer's to offer:
# MCP has resources leave it out of their metadata and challenges.
RESOURCE_SCOPES = (
    BOARDS_READ,
    RESOLUTION_READ,
    DECISIONS_REQUEST,
    NOTES_WRITE,
    CARDS_WRITE,
)
ISSUER_SCOPES = (*RESOURCE_SCOPES, OFFLINE_ACCESS)

# Reading is the floor of every connection: no other scope stands without it.
BASELINE_SCOPE = BOARDS_READ

WRITE_SCOPES = frozenset({NOTES_WRITE, CARDS_WRITE})
WRITING_ROLES = frozenset(
    {WorkspaceRole.owner, WorkspaceRole.admin, WorkspaceRole.member}
)
# The v1 name, kept for one release.
NOTE_WRITING_ROLES = WRITING_ROLES


def canonical(scopes: Iterable[str]) -> list[str]:
    """Known scopes only, de-duplicated, in the issuer's published order."""
    requested = set(scopes)
    return [scope for scope in ISSUER_SCOPES if scope in requested]


def parse(scope: str | None) -> list[str]:
    return canonical((scope or "").split())


def render(scopes: Iterable[str]) -> str:
    return " ".join(canonical(scopes))


def effective_for_role(granted: Iterable[str], role: WorkspaceRole) -> list[str]:
    """What a grant is worth right now in one workspace. Writing follows the
    person's current role there: someone demoted to viewer keeps reading and
    stops writing, without anybody having to touch the grant."""
    effective = set(granted)
    if role not in WRITING_ROLES:
        effective -= WRITE_SCOPES
    return canonical(effective)
