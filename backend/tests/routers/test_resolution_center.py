# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from tests.routers.test_personal_briefing import personal_key, scope_client  # noqa: F401


async def test_new_center_session_distinguishes_empty_sections_from_unsupported_questions(
    scope_client,  # noqa: F811
    db_session,
    test_user,
):
    _, headers = await personal_key(db_session, test_user)
    result = await scope_client.get("/api/me/resolution-center", headers=headers)
    assert result.status_code == 200
    assert result.headers["cache-control"] == "private, no-store"
    data = result.json()
    assert data["watches"]["items"] == [] and data["watches"]["total"] == 0
    assert data["approvals"] == {"status": "complete", "items": []}
    assert data["questions"] == {"status": "unsupported"}


async def test_personal_watch_routes_reject_unrecognized_bearer(scope_client):  # noqa: F811
    result = await scope_client.get(
        "/api/me/watches", headers={"Authorization": "Bearer scoped"}
    )
    assert result.status_code == 403


async def test_center_continuation_keeps_one_section_and_rechecks_current_approval_eligibility(
    scope_client,  # noqa: F811
    db_session,
    test_user,
    test_workspace,
    test_agent,
    second_user,
):
    from datetime import datetime
    from sqlalchemy import delete
    from app.models.approvals.approval import ApprovalRequest
    from app.models.workspace import WorkspaceMember

    path = "/api/me/resolution-center"
    at = datetime(2026, 12, 7, 12)
    db_session.add_all(
        [
            ApprovalRequest(
                workspace_id=test_workspace.id,
                agent_id=test_agent.id,
                category="deployment",
                status="pending",
                action_description="Synthetic gate",
                expires_at=at,
                created_at=at,
            )
            for _ in range(3)
        ]
    )
    _, owner = await personal_key(db_session, test_user)
    _, peer = await personal_key(db_session, second_user)
    result = await scope_client.get(path, headers=owner, params={"limit": 1})
    assert result.status_code == 200
    cursor = result.json()["approvals"]["next_cursor"]
    query = {"section": "approvals", "cursor": cursor, "limit": 1}
    page = (await scope_client.get(path, headers=owner, params=query)).json()
    assert "watches" not in page
    assert (
        page["approvals"]["items"][0]["approval_id"]
        != result.json()["approvals"]["items"][0]["approval_id"]
    )
    for headers, params in [
        (peer, query),
        (owner, {**query, "workspace": test_workspace.slug}),
        (owner, {**query, "section": "watches"}),
        (owner, {"cursor": cursor}),
    ]:
        assert (
            await scope_client.get(path, headers=headers, params=params)
        ).status_code == 422
    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
    )
    assert (await scope_client.get(path, headers=owner, params=query)).json()[
        "approvals"
    ] == {"status": "complete", "items": []}
    assert (
        await scope_client.get(
            path, headers=owner, params={"workspace": test_workspace.slug}
        )
    ).status_code == 404


async def test_temporarily_unavailable_watches_preserve_approvals_but_visibility_failure_fails_closed(
    scope_client,  # noqa: F811
    db_session,
    test_user,
    monkeypatch,
):
    from unittest.mock import AsyncMock
    from sqlalchemy.exc import OperationalError
    from app.exceptions import ForbiddenError
    from app.repositories.personal_watches import PersonalWatchRepository
    from app.services import resolution_center

    _, headers = await personal_key(db_session, test_user)
    failure = OperationalError("select", {}, TimeoutError())
    monkeypatch.setattr(PersonalWatchRepository, "page", AsyncMock(side_effect=failure))
    partial = await scope_client.get("/api/me/resolution-center", headers=headers)
    assert partial.json()["watches"] == {"status": "unavailable"}
    assert partial.json()["approvals"] == {"status": "complete", "items": []}

    def deny_personal_source():
        raise ForbiddenError()

    monkeypatch.setattr(
        resolution_center, "require_personal_connection", deny_personal_source
    )
    denied = await scope_client.get("/api/me/resolution-center", headers=headers)
    assert denied.status_code == 403
    assert "approvals" not in denied.json()


async def test_private_errors_are_uncacheable_and_omit_invalid_annotation(
    scope_client,  # noqa: F811
    db_session,
    test_user,
):
    _, headers = await personal_key(db_session, test_user)
    marker = "confidential test annotation"
    for method, path, body in [
        ("PATCH", "/api/me/watches/not-a-uuid", {"annotation": [marker]}),
        ("GET", "/api/me/resolution-center?section=unknown", None),
        ("GET", "/api/me/watch-sources/00000000-0000-0000-0000-000000000001", None),
    ]:
        response = await scope_client.request(method, path, headers=headers, json=body)
        assert response.status_code in {404, 422}
        assert response.headers.get("cache-control") == "private, no-store"
        assert marker not in response.text
