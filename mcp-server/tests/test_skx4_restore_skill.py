# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: `restore_skill` republishes an earlier version's bytes.

The backend answers 201 when it wrote a new version and 200 when the latest
published version already carries those bytes; only the HTTP status tells the
two apart, so the tool has to read it.
"""
from __future__ import annotations

import pytest

from .skx4_support import (
    SKILL,
    SKILL_ROOT,
    WORKSPACE,
    backend,  # noqa: F401  fixture
    call,
    error_body,
    schema_properties,
    schema_required,
    skx_ctx,  # noqa: F401  fixture
)

pytestmark = pytest.mark.anyio

RESTORE_V2_PATH = f"{SKILL_ROOT}/versions/2/restore"


def _version_read(version: int, restored_from: int | None) -> dict:
    return {
        "id": "5f2f3c0a-6f55-4a37-9d59-1f0a5b0c7a11",
        "version": version,
        "status": "published",
        "content_hash": "abc",
        "created_at": "2026-11-29T10:00:00Z",
        "base_version": None,
        "reason": "Version 5 broke the merge step",
        "provenance": {
            "user_name": "Ana Soto",
            "agent_name": None,
            "authentication_method": "api_key",
            "restored_from_version": restored_from,
        },
        "lint_warnings": [],
    }


async def _restore(ctx, **kwargs) -> dict:
    return await call(
        "restore_skill", ctx, workspace_slug=WORKSPACE, slug=SKILL, version=2, **kwargs
    )


async def test_restore_skill_posts_to_the_version_restore_route_with_the_reason(backend, skx_ctx):
    backend.on("POST", RESTORE_V2_PATH, 201, _version_read(6, restored_from=2))
    await _restore(skx_ctx, reason="Version 5 broke the merge step")
    request = backend.only("POST", RESTORE_V2_PATH)
    assert request.body == {"reason": "Version 5 broke the merge step"}
    assert len(backend.requests) == 1


async def test_restore_skill_without_a_reason_sends_none(backend, skx_ctx):
    backend.on("POST", RESTORE_V2_PATH, 201, _version_read(6, restored_from=2))
    await _restore(skx_ctx)
    body = backend.only("POST", RESTORE_V2_PATH).body
    assert (body or {}).get("reason") is None


async def test_restore_skill_created_reports_restored_with_the_new_version(backend, skx_ctx):
    backend.on("POST", RESTORE_V2_PATH, 201, _version_read(6, restored_from=2))
    result = await _restore(skx_ctx)
    # The backend's own `status` is the version's ("published"); the tool
    # reports what the call did.
    assert result["status"] == "restored"
    assert result["version"] == 6
    assert result["restored_from_version"] == 2
    assert "error" not in result


async def test_restore_skill_already_current_reports_unchanged(backend, skx_ctx):
    backend.on("POST", RESTORE_V2_PATH, 200, _version_read(5, restored_from=None))
    result = await _restore(skx_ctx)
    assert result["status"] == "unchanged"
    assert result["version"] == 5
    assert "error" not in result


async def test_restore_skill_refusal_for_an_agent_linked_key_is_surfaced(backend, skx_ctx):
    detail = "Agent keys cannot perform agent administration"
    backend.on("POST", RESTORE_V2_PATH, 403, error_body(detail, "forbidden"))
    result = await _restore(skx_ctx)
    assert result["error"] is True
    assert result["status"] == 403
    assert result["message"] == detail


async def test_restore_skill_unknown_version_is_surfaced(backend, skx_ctx):
    backend.on("POST", RESTORE_V2_PATH, 404, error_body("Skill version not found", "not_found"))
    result = await _restore(skx_ctx)
    assert result["error"] is True
    assert result["status"] == 404
    assert result["message"] == "Skill version not found"


async def test_restore_skill_unpublished_source_is_surfaced(backend, skx_ctx):
    detail = "Only a published version can be restored"
    backend.on("POST", RESTORE_V2_PATH, 422, error_body(detail, "unprocessable_entity"))
    result = await _restore(skx_ctx)
    assert result["error"] is True
    assert result["status"] == 422
    assert result["message"] == detail


async def test_restore_skill_wire_schema():
    assert set(schema_properties("restore_skill")) == {
        "workspace_slug",
        "slug",
        "version",
        "reason",
    }
    assert schema_required("restore_skill") == {"workspace_slug", "slug", "version"}
    assert schema_properties("restore_skill")["version"]["type"] == "integer"
