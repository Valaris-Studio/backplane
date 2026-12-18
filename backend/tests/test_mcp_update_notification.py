# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""One in-app notification per key per recommended version, raised when a
person's own MCP server that is behind records an invocation in a workspace."""

from unittest.mock import patch

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from app.config import settings
from app.core.event_bus import event_bus
from app.database import get_db
from app.models.mcp_invocation import MCPInvocation
from app.models.notifications.notification import Notification
from app.models.notifications.preference import NotificationPreference
from app.services.notifications.preferences import (
    CATEGORY_DEFAULTS,
    EVERYTHING,
    WATCHING,
)
from tests.mcp_update_keys import (
    MCP_VERSION_HEADER,
    add_companion_key,
    add_personal_key,
    add_runner_key,
    captured_writes,
    invocation_outcome,
    key_headers,
    stored_mcp_report,
)

CATEGORY = "mcp_update_available"


@pytest.fixture
def recommend(monkeypatch):
    def set_recommended(value: str) -> None:
        monkeypatch.setattr(settings, "MCP_RECOMMENDED_VERSION", value)

    return set_recommended


@pytest_asyncio.fixture
async def real_auth_client(http_app_factory, db_session) -> AsyncClient:
    app = http_app_factory()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as ac:
        yield ac


async def _record(client, raw_key, *, version=None, invocation=False, **outcome):
    response = await client.post(
        "/api/me/mcp-invocations",
        json=invocation_outcome(**outcome),
        headers=key_headers(raw_key, version=version, invocation=invocation),
    )
    assert response.status_code == 200
    return response


async def _update_notifications(db_session):
    return list(
        await db_session.scalars(
            select(Notification).where(Notification.category == CATEGORY)
        )
    )


def test_category_is_on_by_default_in_both_scopes():
    assert CATEGORY_DEFAULTS[CATEGORY] == {WATCHING: True, EVERYTHING: True}


async def test_record_invocation_behind_personal_key_notifies_owner_once(
    real_auth_client, db_session, test_user, test_workspace, recommend
):
    recommend("0.10.5")
    key, raw_key = await add_personal_key(db_session, test_user, "Laptop agent")

    await _record(real_auth_client, raw_key, version="0.10.4")
    await _record(real_auth_client, raw_key, version="0.10.4")

    [notification] = await _update_notifications(db_session)
    assert notification.recipient_user_id == test_user.id
    assert notification.workspace_id == test_workspace.id
    assert notification.board_id is None
    assert notification.actor_id is None
    assert notification.is_agent_actor is False
    assert notification.entity_type == "api_key"
    assert notification.entity_id == key.id
    assert notification.params == {
        "key_name": "Laptop agent",
        "running_version": "0.10.4",
        "recommended_version": "0.10.5",
    }
    assert notification.link == {
        "kind": "settings_api_keys",
        "workspace_slug": test_workspace.slug,
    }
    assert notification.dedupe_key == f"mcp_update:{key.id}:0.10.5"
    assert notification.read_at is None


async def test_record_invocation_notification_is_listed_in_the_inbox(
    real_auth_client, client, db_session, test_user, test_workspace, recommend
):
    recommend("0.10.5")
    key, raw_key = await add_personal_key(db_session, test_user)

    await _record(real_auth_client, raw_key, version="0.10.4")

    inbox = (await client.get("/api/notifications")).json()
    assert [item["category"] for item in inbox] == [CATEGORY]
    assert inbox[0]["entity_id"] == str(key.id)


async def test_record_invocation_notification_pushes_once_after_commit(
    real_auth_client, db_session, test_user, test_workspace, recommend, monkeypatch
):
    recommend("0.10.5")
    _, raw_key = await add_personal_key(db_session, test_user)
    pushes = []
    original_publish = event_bus.publish

    async def capture(event_type, payload, workspace_id):
        if event_type == "notification.created":
            pushes.append((payload, workspace_id))
        return await original_publish(event_type, payload, workspace_id)

    monkeypatch.setattr(event_bus, "publish", capture)

    await _record(real_auth_client, raw_key, version="0.10.4")
    assert pushes == []
    await db_session.commit()
    await _record(real_auth_client, raw_key, version="0.10.4")
    await db_session.commit()

    [notification] = await _update_notifications(db_session)
    assert len(pushes) == 1
    payload, workspace_id = pushes[0]
    assert workspace_id == test_workspace.id
    assert payload["notification_id"] == str(notification.id)
    assert payload["recipient_user_id"] == str(test_user.id)
    assert payload["category"] == CATEGORY
    assert payload["link"] == notification.link


async def test_record_invocation_new_recommendation_notifies_again(
    real_auth_client, db_session, test_user, test_workspace, recommend
):
    key, raw_key = await add_personal_key(db_session, test_user)

    recommend("0.10.5")
    await _record(real_auth_client, raw_key, version="0.10.4")
    recommend("0.10.6")
    await _record(real_auth_client, raw_key, version="0.10.4")

    notifications = await _update_notifications(db_session)
    assert sorted(n.dedupe_key for n in notifications) == [
        f"mcp_update:{key.id}:0.10.5",
        f"mcp_update:{key.id}:0.10.6",
    ]


async def _read_state(db_session) -> dict[str, bool]:
    """dedupe_key -> still unread, read past the identity map."""
    rows = await db_session.execute(
        select(Notification.dedupe_key, Notification.read_at).where(
            Notification.category == CATEGORY
        )
    )
    return {dedupe_key: read_at is None for dedupe_key, read_at in rows}


async def test_record_invocation_new_recommendation_supersedes_the_older_unread_one(
    real_auth_client, db_session, test_user, second_user, test_workspace, recommend
):
    key, raw_key = await add_personal_key(db_session, test_user)
    other_key, other_raw_key = await add_personal_key(db_session, test_user, "other")
    # Another person's row about the same key id: never theirs to retire.
    db_session.add(
        Notification(
            recipient_user_id=second_user.id,
            workspace_id=test_workspace.id,
            category=CATEGORY,
            entity_type="api_key",
            entity_id=key.id,
            params={},
            link={"kind": "settings_api_keys"},
            dedupe_key=f"mcp_update:{key.id}:0.10.5",
        )
    )
    await db_session.flush()

    recommend("0.10.5")
    await _record(real_auth_client, raw_key, version="0.10.4")
    await _record(real_auth_client, other_raw_key, version="0.10.4")
    recommend("0.10.6")
    await _record(real_auth_client, raw_key, version="0.10.4")

    state = await _read_state(db_session)
    own = {
        dedupe_key: unread
        for dedupe_key, unread in state.items()
        if dedupe_key.startswith(f"mcp_update:{key.id}:")
    }
    assert own == {
        f"mcp_update:{key.id}:0.10.5": False,
        f"mcp_update:{key.id}:0.10.6": True,
    }
    assert state[f"mcp_update:{other_key.id}:0.10.5"] is True
    others = await db_session.execute(
        select(Notification.read_at).where(
            Notification.recipient_user_id == second_user.id
        )
    )
    assert [read_at for (read_at,) in others] == [None]


async def test_record_invocation_already_notified_writes_no_supersede(
    real_auth_client, db_session, test_user, test_workspace, recommend
):
    recommend("0.10.5")
    _, raw_key = await add_personal_key(db_session, test_user)
    await _record(real_auth_client, raw_key, version="0.10.4")

    with captured_writes(db_session) as writes:
        await _record(real_auth_client, raw_key, version="0.10.4")

    assert [statement for statement in writes if "notifications" in statement] == []


@pytest.mark.parametrize("workspace_slug", [None, "not-a-member-workspace"])
async def test_record_invocation_without_an_authorized_workspace_does_not_notify(
    real_auth_client, db_session, test_user, test_workspace, recommend, workspace_slug
):
    recommend("0.10.5")
    key, raw_key = await add_personal_key(db_session, test_user)

    await _record(
        real_auth_client, raw_key, version="0.10.4", workspace_slug=workspace_slug
    )

    assert await _update_notifications(db_session) == []
    assert (await stored_mcp_report(db_session, key.id))[0] == "0.10.4"


async def test_record_invocation_current_server_does_not_notify(
    real_auth_client, db_session, test_user, test_workspace, recommend
):
    recommend("0.10.5")
    _, raw_key = await add_personal_key(db_session, test_user)

    await _record(real_auth_client, raw_key, version="0.10.5")
    await _record(real_auth_client, raw_key, version="unknown")

    assert await _update_notifications(db_session) == []


async def test_record_invocation_older_server_notifies_only_when_recommending_a_reporting_release(
    real_auth_client, db_session, test_user, test_workspace, recommend
):
    _, raw_key = await add_personal_key(db_session, test_user)

    recommend("0.10.4")
    await _record(real_auth_client, raw_key, invocation=True)
    assert await _update_notifications(db_session) == []

    recommend("0.10.5")
    await _record(real_auth_client, raw_key, invocation=True)
    [notification] = await _update_notifications(db_session)
    assert notification.params["running_version"] is None


async def test_record_invocation_recommendation_off_does_not_notify(
    real_auth_client, db_session, test_user, test_workspace, recommend
):
    recommend("off")
    _, raw_key = await add_personal_key(db_session, test_user)

    await _record(real_auth_client, raw_key, version="0.9.0")
    await _record(real_auth_client, raw_key, invocation=True)

    assert await _update_notifications(db_session) == []


@pytest.mark.parametrize("add_key", [add_runner_key, add_companion_key])
async def test_record_invocation_runner_and_companion_keys_do_not_notify(
    real_auth_client, db_session, test_user, test_workspace, recommend, add_key
):
    recommend("0.10.5")
    _, raw_key = await add_key(db_session, test_user)

    await _record(real_auth_client, raw_key, version="0.10.4")
    await _record(real_auth_client, raw_key, invocation=True)

    assert await _update_notifications(db_session) == []


async def test_record_invocation_browser_session_does_not_notify(
    client, db_session, test_user, test_workspace, recommend
):
    recommend("0.10.5")

    response = await client.post(
        "/api/me/mcp-invocations",
        json=invocation_outcome(),
        headers={MCP_VERSION_HEADER: "0.10.4"},
    )

    assert response.status_code == 200
    assert await _update_notifications(db_session) == []


@pytest.mark.parametrize(
    "preference",
    [
        {"muted": True},
        {"category_overrides": {CATEGORY: {"in_app": False}}},
    ],
)
async def test_record_invocation_respects_mute_and_category_preference(
    real_auth_client, db_session, test_user, test_workspace, recommend, preference
):
    recommend("0.10.5")
    db_session.add(
        NotificationPreference(
            user_id=test_user.id, workspace_id=test_workspace.id, **preference
        )
    )
    await db_session.flush()
    _, raw_key = await add_personal_key(db_session, test_user)

    await _record(real_auth_client, raw_key, version="0.10.4")

    assert await _update_notifications(db_session) == []


async def test_record_invocation_survives_a_failed_notification(
    real_auth_client, db_session, test_user, test_workspace, recommend
):
    import app.services.notifications.generation as generation_module

    recommend("0.10.5")
    key, raw_key = await add_personal_key(db_session, test_user)
    outcome = invocation_outcome()

    with patch.object(
        generation_module.NotificationRepository,
        "insert_if_absent",
        side_effect=RuntimeError("db is on fire"),
    ):
        response = await real_auth_client.post(
            "/api/me/mcp-invocations",
            json=outcome,
            headers=key_headers(raw_key, version="0.10.4"),
        )

    assert response.status_code == 200
    assert response.json()["id"] == outcome["id"]
    assert await db_session.scalar(select(func.count()).select_from(MCPInvocation)) == 1
    assert (await stored_mcp_report(db_session, key.id))[0] == "0.10.4"
    assert await _update_notifications(db_session) == []


async def test_record_invocation_survives_a_failure_after_the_notification_insert(
    real_auth_client, db_session, test_user, test_workspace, recommend, monkeypatch
):
    from app.services.notifications.channels import InAppChannel

    recommend("0.10.5")
    key, raw_key = await add_personal_key(db_session, test_user)
    outcome = invocation_outcome()
    pushes = []
    original_publish = event_bus.publish

    async def capture(event_type, payload, workspace_id):
        if event_type == "notification.created":
            pushes.append(payload)
        return await original_publish(event_type, payload, workspace_id)

    monkeypatch.setattr(event_bus, "publish", capture)

    with (
        patch.object(
            InAppChannel, "deliver", side_effect=RuntimeError("push is on fire")
        ),
        captured_writes(db_session) as writes,
    ):
        response = await real_auth_client.post(
            "/api/me/mcp-invocations",
            json=outcome,
            headers=key_headers(raw_key, version="0.10.4"),
        )

    # The notification row really was written before the failure.
    assert any(
        statement.startswith("INSERT INTO notifications") for statement in writes
    )
    assert response.status_code == 200
    read_back = await real_auth_client.get(
        f"/api/me/mcp-invocations/{outcome['id']}", headers=key_headers(raw_key)
    )
    assert read_back.status_code == 200
    assert (await stored_mcp_report(db_session, key.id))[0] == "0.10.4"
    assert await _update_notifications(db_session) == []
    await db_session.commit()
    assert pushes == []
