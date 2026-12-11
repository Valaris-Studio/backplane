# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from unittest.mock import AsyncMock, patch

import pytest

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.models.webhooks.webhook import Webhook, WebhookEvent
from app.services.webhooks.event_emitter import EventEmitter
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole


async def test_create_webhook_success(
    client: AsyncClient, test_workspace: Workspace
):
    response = await client.post(
        "/api/workspaces/default/webhooks",
        json={
            "url": "https://example.com/hook",
            "events": ["card.created", "card.moved"],
            "secret": "my-secret-key",
        },
    )
    assert response.status_code == 201
    data = response.json()
    assert data["url"] == "https://example.com/hook"
    assert data["events"] == ["card.created", "card.moved"]
    assert data["is_active"] is True
    assert data["failure_count"] == 0
    assert data["payload_format"] == "generic"
    assert data["name"] is None
    assert "secret" not in data
    assert "id" in data
    assert "created_at" in data


async def test_list_webhooks_empty(
    client: AsyncClient, test_workspace: Workspace
):
    response = await client.get("/api/workspaces/default/webhooks")
    assert response.status_code == 200
    assert response.json() == []


async def test_list_webhooks(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    for i in range(2):
        db_session.add(Webhook(
            workspace_id=test_workspace.id,
            url=f"https://example.com/hook{i}",
            events=["card.created"],
            secret="secret",
            created_by_id=test_user.id,
        ))
    await db_session.flush()

    response = await client.get("/api/workspaces/default/webhooks")
    assert response.status_code == 200
    data = response.json()
    assert len(data) == 2


async def test_get_webhook(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    webhook = Webhook(
        workspace_id=test_workspace.id,
        url="https://example.com/hook",
        events=["card.created"],
        secret="secret",
        created_by_id=test_user.id,
    )
    db_session.add(webhook)
    await db_session.flush()

    response = await client.get(f"/api/workspaces/default/webhooks/{webhook.id}")
    assert response.status_code == 200
    data = response.json()
    assert data["url"] == "https://example.com/hook"
    assert data["id"] == str(webhook.id)


async def test_get_webhook_not_found(
    client: AsyncClient, test_workspace: Workspace
):
    response = await client.get(f"/api/workspaces/default/webhooks/{uuid.uuid4()}")
    assert response.status_code == 404


async def _make_other_workspace_webhook(
    db_session: AsyncSession, test_user: User
) -> Webhook:
    """A webhook owned by a DIFFERENT workspace that test_user also belongs to.

    Membership in the other workspace is irrelevant to the IDOR: the request is
    routed through the /default/ slug, so cross-workspace access must be denied
    by the webhook's own workspace scoping, not by workspace membership.
    """
    other = Workspace(name="Other", slug="other", created_by=test_user.id)
    db_session.add(other)
    await db_session.flush()
    db_session.add(WorkspaceMember(
        workspace_id=other.id, user_id=test_user.id, role=WorkspaceRole.owner
    ))
    webhook = Webhook(
        workspace_id=other.id,
        url="https://example.com/other-hook",
        events=["card.created"],
        secret="secret",
        created_by_id=test_user.id,
    )
    db_session.add(webhook)
    await db_session.flush()
    return webhook


async def test_get_webhook_other_workspace_not_found(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    webhook = await _make_other_workspace_webhook(db_session, test_user)

    response = await client.get(f"/api/workspaces/default/webhooks/{webhook.id}")
    assert response.status_code == 404


async def test_update_webhook_other_workspace_not_found(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    webhook = await _make_other_workspace_webhook(db_session, test_user)

    response = await client.patch(
        f"/api/workspaces/default/webhooks/{webhook.id}",
        json={"url": "https://evil.example.com/hook"},
    )
    assert response.status_code == 404


async def test_delete_webhook_other_workspace_not_found(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    webhook = await _make_other_workspace_webhook(db_session, test_user)

    response = await client.delete(f"/api/workspaces/default/webhooks/{webhook.id}")
    assert response.status_code == 404


async def test_update_webhook(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    webhook = Webhook(
        workspace_id=test_workspace.id,
        url="https://example.com/old",
        events=["card.created"],
        secret="secret",
        created_by_id=test_user.id,
    )
    db_session.add(webhook)
    await db_session.flush()

    response = await client.patch(
        f"/api/workspaces/default/webhooks/{webhook.id}",
        json={"url": "https://example.com/new", "is_active": False},
    )
    assert response.status_code == 200
    data = response.json()
    assert data["url"] == "https://example.com/new"
    assert data["is_active"] is False


async def test_delete_webhook(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    webhook = Webhook(
        workspace_id=test_workspace.id,
        url="https://example.com/hook",
        events=["card.created"],
        secret="secret",
        created_by_id=test_user.id,
    )
    db_session.add(webhook)
    await db_session.flush()

    response = await client.delete(f"/api/workspaces/default/webhooks/{webhook.id}")
    assert response.status_code == 204

    response = await client.get(f"/api/workspaces/default/webhooks/{webhook.id}")
    assert response.status_code == 404


async def test_create_webhook_invalid_event(
    client: AsyncClient, test_workspace: Workspace
):
    response = await client.post(
        "/api/workspaces/default/webhooks",
        json={
            "url": "https://example.com/hook",
            "events": ["invalid.event"],
            "secret": "secret",
        },
    )
    assert response.status_code == 422


COLLECTION = "/api/workspaces/default/webhooks"


@pytest.mark.parametrize("payload_format", ["slack", "teams"])
async def test_configure_named_chat_destination(client, test_workspace, db_session, payload_format):
    destination = {
        "id": str(uuid.uuid4()),
        "name": "Operations",
        "url": "https://example.com/notify?token=private",
        "events": ["execution.completed"],
        "payload_format": payload_format,
    }
    first = await client.post(COLLECTION, json=destination)
    assert first.status_code == 201
    assert first.json()["name"] == "Operations"
    assert first.json()["id"] == destination["id"]
    assert first.json()["payload_format"] == payload_format
    assert "secret" not in first.json()
    assert "no-store" in first.headers["cache-control"]
    row = await db_session.get(Webhook, uuid.UUID(destination["id"]))
    assert len(row.secret) >= 32

    replay = await client.post(COLLECTION, json=destination)
    assert replay.status_code == 201
    assert replay.json()["id"] == first.json()["id"]
    assert len((await client.get(COLLECTION)).json()) == 1

    url = f"{COLLECTION}/{row.id}"
    assert (await client.patch(url, json={"payload_format": "generic"})).status_code == 422
    edited = await client.patch(url, json={
        "name": None, "payload_format": "generic", "secret": "new-shared-key",
    })
    assert edited.status_code == 200
    assert edited.json()["payload_format"] == "generic"
    assert edited.json()["name"] is None
    assert edited.json()["events"] == ["execution.completed"]
    assert row.secret == "new-shared-key"


async def test_create_retry_with_foreign_id_hides_existing_destination(
    client, test_workspace, db_session, test_user
):
    other = await _make_other_workspace_webhook(db_session, test_user)
    response = await client.post(COLLECTION, json={
        "id": str(other.id), "url": "https://example.com/unique", "events": ["card.moved"],
        "secret": "own-key",
    })
    assert response.status_code == 404
    assert other.url not in response.text
    assert (await client.get(COLLECTION)).json() == []


@pytest.mark.parametrize("role", [WorkspaceRole.member, WorkspaceRole.viewer])
async def test_webhook_settings_restricted_to_workspace_administrators(
    plain_key_client, test_workspace, db_session, test_user, role,
):
    destination = {
        "url": "https://example.com/notify?token=private",
        "events": ["card.created"],
        "secret": "shared-key",
    }
    created = await plain_key_client.post(COLLECTION, json=destination)
    member = await db_session.get(WorkspaceMember, (test_workspace.id, test_user.id))
    member.role = role
    await db_session.flush()
    detail = f"{COLLECTION}/{created.json()['id']}"
    for method, path, data in [
        ("GET", COLLECTION, None), ("GET", detail, None),
        ("POST", COLLECTION, destination), ("PATCH", detail, {"is_active": False}),
        ("POST", f"{detail}/test", None), ("DELETE", detail, None),
    ]:
        response = await plain_key_client.request(method, path, json=data)
        assert response.status_code == 403, (method, path)
        assert destination["url"] not in response.text


async def test_workspace_admin_can_list_canonical_event_catalog(client, test_workspace, db_session, test_user):
    member = await db_session.get(WorkspaceMember, (test_workspace.id, test_user.id))
    member.role = WorkspaceRole.admin
    await db_session.flush()
    response = await client.get(f"{COLLECTION}/events")
    assert response.status_code == 200
    assert set(response.json()) == {
        e.value for e in WebhookEvent if not e.value.startswith(("card.", "column."))
    }


async def test_explicit_test_delivery_is_scoped_and_redacts_transport_details(
    client, test_workspace, db_session, test_user
):
    hook = (await client.post(COLLECTION, json={
        "url": "https://example.com/notify?token=private",
        "events": ["card.created"], "secret": "shared-key",
    })).json()
    other = await _make_other_workspace_webhook(db_session, test_user)
    with patch.object(EventEmitter, "send_test", create=True, new_callable=AsyncMock) as send_test:
        send_test.return_value = {
            "delivered": False, "status_code": 403, "url": hook["url"], "body": "private",
        }
        denied = await client.post(f"{COLLECTION}/{other.id}/test")
        assert denied.status_code == 404
        send_test.assert_not_awaited()
        response = await client.post(f"{COLLECTION}/{hook['id']}/test")
        assert response.status_code == 200
        assert response.json() == {"delivered": False, "status_code": 403}
        assert str(send_test.await_args.args[0].id) == hook["id"]


@pytest.mark.parametrize("changes", [
    {"events": []}, {"secret": ""}, {"secret": None}, {"payload_format": "yaml"},
    {"name": "x" * 256},
])
async def test_invalid_destination_rejected_without_echoing_credentials(client, test_workspace, changes):
    data = {
        "url": "https://example.com/notify?token=private",
        "events": ["execution.started"], "secret": "shared-key", **changes,
    }
    response = await client.post(COLLECTION, json=data)
    assert response.status_code == 422
    assert data["url"] not in response.text
    assert "shared-key" not in response.text


@pytest.mark.parametrize("invalid_url", ["https://example.com:bad/hook", "https://[invalid"])
async def test_malformed_webhook_url_returns_actionable_response(client, test_workspace, invalid_url):
    response = await client.post(COLLECTION, json={
        "url": invalid_url, "events": ["execution.started"], "secret": "shared-key",
    })
    assert response.status_code == 400
    assert response.json()["error_code"] == "invalid_webhook_url"


async def test_resume_after_auto_pause_starts_new_failure_streak(client, test_workspace, db_session, test_user):
    hook = Webhook(
        workspace_id=test_workspace.id, created_by_id=test_user.id,
        url="https://example.com/ops", secret="shared-key", events=["card.moved"],
        is_active=False, failure_count=10,
    )
    db_session.add(hook)
    await db_session.flush()
    response = await client.patch(f"{COLLECTION}/{hook.id}", json={"is_active": True})
    assert response.status_code == 200
    assert response.json()["failure_count"] == 0
    assert response.json()["events"] == ["card.moved"]


@pytest.mark.parametrize("changes", [
    {"events": []}, {"events": None}, {"secret": ""}, {"secret": None}, {"url": None},
    {"is_active": None}, {"payload_format": None},
])
async def test_invalid_patch_does_not_corrupt_destination(client, test_workspace, changes):
    hook = (await client.post(COLLECTION, json={
        "url": "https://example.com/hook", "events": ["card.moved"], "secret": "key",
    })).json()
    response = await client.patch(f"{COLLECTION}/{hook['id']}", json=changes)
    assert response.status_code == 422
    assert (await client.get(f"{COLLECTION}/{hook['id']}")).json() == hook


@pytest.mark.parametrize("changes", [
    {"name": "Edited after retry"}, {"secret": "a-different-key"},
    {"url": "https://example.com/a-different-destination"},
    {"events": ["card.moved"]}, {"payload_format": "slack"},
])
async def test_changed_create_replay_requires_new_id(client, test_workspace, changes):
    data = {
        "id": str(uuid.uuid4()), "name": "Ops", "url": "https://example.com/credentials",
        "events": ["execution.started"], "secret": "original-key",
    }
    first = await client.post(COLLECTION, json=data)
    assert first.status_code == 201
    changed = await client.post(COLLECTION, json={**data, **changes})
    assert changed.status_code == 409
    assert data["url"] not in changed.text
    assert data["secret"] not in changed.text
    assert (await client.get(COLLECTION)).json() == [first.json()]
    replay = await client.post(COLLECTION, json=data)
    assert replay.status_code == 201
    assert replay.json() == first.json()


async def test_create_replay_by_another_admin_hides_existing_destination(
    client, test_workspace, db_session, second_user
):
    hook = Webhook(
        workspace_id=test_workspace.id, created_by_id=second_user.id,
        url="https://example.com/admin-private", secret="private", events=["card.moved"],
    )
    db_session.add(hook)
    await db_session.flush()
    response = await client.post(COLLECTION, json={
        "id": str(hook.id), "url": "https://example.com/another", "events": ["card.moved"],
        "secret": "new",
    })
    assert response.status_code == 404
    assert hook.url not in response.text
