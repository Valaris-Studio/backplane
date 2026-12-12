# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Which MCP server version reported through a key, and the update notice a
person's own MCP server gets on GET /api/me and the API key list."""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select

from app.config import settings
from app.database import get_db
from app.models.mcp_invocation import MCPInvocation
from app.services.mcp_release import update_notice
from tests.mcp_update_keys import (
    INVOCATION_HEADER,
    MCP_VERSION_HEADER,
    add_companion_key,
    add_personal_key,
    add_runner_key,
    captured_writes,
    invocation_outcome,
    key_headers,
    stored_mcp_report,
)

# Matches the release pattern digit for digit, past Python's 4300-digit int()
# limit: parsing it naively raises.
HUGE_NUMERIC_VERSION = "0." + "1" * 4400


@pytest.fixture
def recommend(monkeypatch):
    def set_recommended(value: str) -> None:
        monkeypatch.setattr(settings, "MCP_RECOMMENDED_VERSION", value)

    return set_recommended


@pytest_asyncio.fixture
async def real_auth_client(http_app_factory, db_session) -> AsyncClient:
    """No get_current_user override: API keys and dev headers authenticate for real."""
    app = http_app_factory()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as ac:
        yield ac


# --- GET /api/me -----------------------------------------------------------


async def test_get_me_browser_session_never_carries_mcp_update(client, recommend):
    recommend("0.10.5")

    response = await client.get(
        "/api/me",
        headers={MCP_VERSION_HEADER: "0.10.4", INVOCATION_HEADER: "not-checked"},
    )

    assert response.status_code == 200
    assert "mcp_update" in response.json()
    assert response.json()["mcp_update"] is None


async def test_get_me_header_login_never_carries_mcp_update(
    real_auth_client, test_user, recommend
):
    recommend("0.10.5")

    response = await real_auth_client.get(
        "/api/me",
        headers={"X-User-Email": test_user.email, MCP_VERSION_HEADER: "0.10.4"},
    )

    assert response.status_code == 200
    assert response.json()["mcp_update"] is None


async def test_get_me_personal_key_behind_gets_notice(
    real_auth_client, db_session, test_user, recommend
):
    recommend("0.10.5")
    _, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.get(
        "/api/me", headers=key_headers(raw_key, version="0.10.4")
    )

    assert response.status_code == 200
    assert response.json()["mcp_update"] == update_notice(
        "0.10.4", "0.10.5"
    ).model_dump(mode="json")


async def test_get_me_personal_key_current_gets_no_notice(
    real_auth_client, db_session, test_user, recommend
):
    recommend("0.10.5")
    _, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.get(
        "/api/me", headers=key_headers(raw_key, version="0.10.5")
    )

    assert response.json()["mcp_update"] is None


async def test_get_me_personal_key_without_mcp_headers_gets_no_notice(
    real_auth_client, db_session, test_user, recommend
):
    recommend("0.10.5")
    _, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.get("/api/me", headers=key_headers(raw_key))

    assert response.json()["mcp_update"] is None


async def test_get_me_older_server_in_a_tool_call_gets_older_notice(
    real_auth_client, db_session, test_user, recommend
):
    recommend("0.10.5")
    _, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.get(
        "/api/me", headers=key_headers(raw_key, invocation=True)
    )

    notice = response.json()["mcp_update"]
    assert notice["running_version"] is None
    assert notice["recommended_version"] == "0.10.5"
    assert notice["message"].startswith("An older Backplane MCP server (before 0.10.5)")


async def test_get_me_older_server_gets_nothing_while_recommending_0_10_4(
    real_auth_client, db_session, test_user, recommend
):
    recommend("0.10.4")
    _, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.get(
        "/api/me", headers=key_headers(raw_key, invocation=True)
    )

    assert response.json()["mcp_update"] is None


async def test_get_me_huge_numeric_version_header_gets_no_notice(
    real_auth_client, db_session, test_user, recommend
):
    recommend("0.10.5")
    _, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.get(
        "/api/me", headers=key_headers(raw_key, version=HUGE_NUMERIC_VERSION)
    )

    assert response.status_code == 200
    assert response.json()["mcp_update"] is None


async def test_get_me_source_checkout_gets_no_notice(
    real_auth_client, db_session, test_user, recommend
):
    recommend("0.10.5")
    _, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.get(
        "/api/me", headers=key_headers(raw_key, version="unknown")
    )

    assert response.json()["mcp_update"] is None


@pytest.mark.parametrize("add_key", [add_runner_key, add_companion_key])
async def test_get_me_runner_and_companion_keys_get_no_notice(
    real_auth_client, db_session, test_user, recommend, add_key
):
    recommend("0.10.5")
    _, raw_key = await add_key(db_session, test_user)

    for headers in (
        key_headers(raw_key, version="0.10.4"),
        key_headers(raw_key, invocation=True),
    ):
        response = await real_auth_client.get("/api/me", headers=headers)
        assert response.status_code == 200
        assert response.json()["mcp_update"] is None


async def test_get_me_recommendation_off_gets_no_notice(
    real_auth_client, db_session, test_user, recommend
):
    recommend("off")
    _, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.get(
        "/api/me", headers=key_headers(raw_key, version="0.9.0", invocation=True)
    )

    assert response.json()["mcp_update"] is None


async def test_get_me_with_mcp_headers_writes_nothing(
    real_auth_client, db_session, test_user, recommend
):
    recommend("0.10.5")
    key, raw_key = await add_personal_key(db_session, test_user)
    # A fresh last-use stamp keeps the existing auth touch quiet too.
    key.last_used_at = datetime.now(timezone.utc)
    await db_session.flush()

    with captured_writes(db_session) as writes:
        response = await real_auth_client.get(
            "/api/me", headers=key_headers(raw_key, version="0.10.4", invocation=True)
        )

    assert response.json()["mcp_update"] is not None
    assert writes == []
    assert await stored_mcp_report(db_session, key.id) == (None, None)


# --- POST /api/me/mcp-invocations stamps the reporting version --------------


async def test_record_invocation_stamps_reported_mcp_version(
    real_auth_client, db_session, test_user, test_workspace
):
    key, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.post(
        "/api/me/mcp-invocations",
        json=invocation_outcome(),
        headers=key_headers(raw_key, version="0.10.5"),
    )

    assert response.status_code == 200
    version, seen_at = await stored_mcp_report(db_session, key.id)
    assert version == "0.10.5"
    assert seen_at is not None


async def test_record_invocation_stamps_null_version_for_server_that_cannot_report(
    real_auth_client, db_session, test_user, test_workspace
):
    key, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.post(
        "/api/me/mcp-invocations",
        json=invocation_outcome(),
        headers=key_headers(raw_key, invocation=True),
    )

    assert response.status_code == 200
    version, seen_at = await stored_mcp_report(db_session, key.id)
    assert version is None
    assert seen_at is not None


INSANE_VERSION_HEADERS = [
    "0.10.5 beta",
    "1" * 33,
    "<b>0.10.5</b>",
    "",
    "0.10.5é".encode("latin-1"),
    HUGE_NUMERIC_VERSION,
]


@pytest.mark.parametrize("insane", INSANE_VERSION_HEADERS)
async def test_record_invocation_stamps_unknown_for_an_insane_version_token(
    real_auth_client, db_session, test_user, test_workspace, insane, recommend
):
    recommend("0.10.5")
    key, raw_key = await add_personal_key(db_session, test_user)

    response = await real_auth_client.post(
        "/api/me/mcp-invocations",
        json=invocation_outcome(),
        headers=key_headers(raw_key, version=insane),
    )

    assert response.status_code == 200
    version, seen_at = await stored_mcp_report(db_session, key.id)
    assert version == "unknown"
    assert seen_at is not None
    # The stamp is a bulk UPDATE; a real list request reads it in a new session.
    await db_session.refresh(key)
    listed = _listed(
        await real_auth_client.get("/api/me/api-keys", headers=key_headers(raw_key)),
        key,
    )
    assert listed["mcp_server_version"] == "unknown"
    assert listed["mcp_update"] is None


async def test_record_invocation_huge_numeric_version_header_is_still_recorded(
    real_auth_client, db_session, test_user, test_workspace, recommend
):
    recommend("0.10.5")
    _, raw_key = await add_personal_key(db_session, test_user)
    outcome = invocation_outcome()

    response = await real_auth_client.post(
        "/api/me/mcp-invocations",
        json=outcome,
        headers=key_headers(raw_key, version=HUGE_NUMERIC_VERSION),
    )

    assert response.status_code == 200
    read_back = await real_auth_client.get(
        f"/api/me/mcp-invocations/{outcome['id']}", headers=key_headers(raw_key)
    )
    assert read_back.status_code == 200
    assert read_back.json()["id"] == outcome["id"]
    assert await db_session.scalar(select(func.count()).select_from(MCPInvocation)) == 1


async def test_record_invocation_stamp_throttled_within_an_hour_writes_nothing(
    real_auth_client, db_session, test_user, test_workspace
):
    key, raw_key = await add_personal_key(db_session, test_user)
    recent = datetime.now(timezone.utc) - timedelta(minutes=10)
    key.last_used_at = datetime.now(timezone.utc)
    key.mcp_server_version = "0.10.5"
    key.mcp_server_seen_at = recent
    await db_session.flush()

    with captured_writes(db_session) as writes:
        response = await real_auth_client.post(
            "/api/me/mcp-invocations",
            json=invocation_outcome(),
            headers=key_headers(raw_key, version="0.10.5"),
        )

    assert response.status_code == 200
    assert [statement for statement in writes if "api_keys" in statement] == []
    _, seen_at = await stored_mcp_report(db_session, key.id)
    assert seen_at.replace(tzinfo=None) == recent.replace(tzinfo=None)


async def test_record_invocation_stamp_rewrites_when_the_version_changes(
    real_auth_client, db_session, test_user, test_workspace
):
    key, raw_key = await add_personal_key(db_session, test_user)
    key.mcp_server_version = "0.10.4"
    key.mcp_server_seen_at = datetime.now(timezone.utc) - timedelta(minutes=10)
    await db_session.flush()

    await real_auth_client.post(
        "/api/me/mcp-invocations",
        json=invocation_outcome(),
        headers=key_headers(raw_key, version="0.10.5"),
    )

    version, _ = await stored_mcp_report(db_session, key.id)
    assert version == "0.10.5"


async def test_record_invocation_stamp_rewrites_when_a_server_stops_reporting(
    real_auth_client, db_session, test_user, test_workspace
):
    key, raw_key = await add_personal_key(db_session, test_user)
    key.mcp_server_version = "0.10.5"
    key.mcp_server_seen_at = datetime.now(timezone.utc) - timedelta(minutes=10)
    await db_session.flush()

    await real_auth_client.post(
        "/api/me/mcp-invocations",
        json=invocation_outcome(),
        headers=key_headers(raw_key, invocation=True),
    )

    version, _ = await stored_mcp_report(db_session, key.id)
    assert version is None


async def test_record_invocation_stamp_refreshes_after_an_hour(
    real_auth_client, db_session, test_user, test_workspace
):
    key, raw_key = await add_personal_key(db_session, test_user)
    stale = datetime.now(timezone.utc) - timedelta(hours=2)
    key.mcp_server_version = "0.10.5"
    key.mcp_server_seen_at = stale
    await db_session.flush()

    await real_auth_client.post(
        "/api/me/mcp-invocations",
        json=invocation_outcome(),
        headers=key_headers(raw_key, version="0.10.5"),
    )

    _, seen_at = await stored_mcp_report(db_session, key.id)
    assert seen_at.replace(tzinfo=None) > stale.replace(tzinfo=None)


@pytest.mark.parametrize("add_key", [add_runner_key, add_companion_key])
async def test_record_invocation_stamps_runner_and_companion_keys(
    real_auth_client, db_session, test_user, test_workspace, add_key
):
    key, raw_key = await add_key(db_session, test_user)

    response = await real_auth_client.post(
        "/api/me/mcp-invocations",
        json=invocation_outcome(),
        headers=key_headers(raw_key, version="0.10.4"),
    )

    assert response.status_code == 200
    version, seen_at = await stored_mcp_report(db_session, key.id)
    assert version == "0.10.4"
    assert seen_at is not None


async def test_record_invocation_from_browser_session_stamps_no_key(
    client, db_session, test_user, test_workspace
):
    key, _ = await add_personal_key(db_session, test_user)

    response = await client.post(
        "/api/me/mcp-invocations",
        json=invocation_outcome(),
        headers={MCP_VERSION_HEADER: "0.10.5"},
    )

    assert response.status_code == 200
    assert await stored_mcp_report(db_session, key.id) == (None, None)


async def test_record_invocation_survives_a_failed_stamp(
    real_auth_client, db_session, test_user, test_workspace
):
    import app.services.api_key as api_key_module

    _, raw_key = await add_personal_key(db_session, test_user)
    outcome = invocation_outcome()

    with patch.object(
        api_key_module.ApiKeyRepository,
        "stamp_mcp_server",
        side_effect=RuntimeError("db is on fire"),
    ):
        response = await real_auth_client.post(
            "/api/me/mcp-invocations",
            json=outcome,
            headers=key_headers(raw_key, version="0.10.5"),
        )

    assert response.status_code == 200
    assert response.json()["id"] == outcome["id"]
    assert await db_session.scalar(select(func.count()).select_from(MCPInvocation)) == 1


async def test_record_invocation_stamp_reads_the_key_through_the_repository(
    real_auth_client, db_session, test_user, test_workspace
):
    import app.services.api_key as api_key_module

    key, raw_key = await add_personal_key(db_session, test_user)
    read_key_ids = []
    original_get_by_id = api_key_module.ApiKeyRepository.get_by_id

    async def spy(repo, key_id):
        read_key_ids.append(key_id)
        return await original_get_by_id(repo, key_id)

    with patch.object(api_key_module.ApiKeyRepository, "get_by_id", spy):
        await real_auth_client.post(
            "/api/me/mcp-invocations",
            json=invocation_outcome(),
            headers=key_headers(raw_key, version="0.10.5"),
        )

    assert key.id in read_key_ids
    assert (await stored_mcp_report(db_session, key.id))[0] == "0.10.5"


# --- GET /api/me/api-keys ---------------------------------------------------


def _listed(response, key):
    return next(item for item in response.json() if item["id"] == str(key.id))


async def test_list_api_keys_reports_mcp_server_version_and_seen_at(
    client, db_session, test_user
):
    key, _ = await add_personal_key(db_session, test_user)
    key.mcp_server_version = "0.10.5"
    key.mcp_server_seen_at = datetime(2026, 12, 10, 9, 30, tzinfo=timezone.utc)
    await db_session.flush()

    listed = _listed(await client.get("/api/me/api-keys"), key)

    assert listed["mcp_server_version"] == "0.10.5"
    assert listed["mcp_server_seen_at"].startswith("2026-12-10T09:30")


async def test_list_api_keys_never_seen_key_has_null_mcp_fields(
    client, db_session, test_user, recommend
):
    recommend("0.10.5")
    key, _ = await add_personal_key(db_session, test_user)

    listed = _listed(await client.get("/api/me/api-keys"), key)

    assert listed["mcp_server_version"] is None
    assert listed["mcp_server_seen_at"] is None
    assert listed["mcp_update"] is None


async def test_list_api_keys_flags_a_behind_personal_key(
    client, db_session, test_user, recommend
):
    recommend("0.10.5")
    key, _ = await add_personal_key(db_session, test_user)
    key.mcp_server_version = "0.10.4"
    key.mcp_server_seen_at = datetime.now(timezone.utc) - timedelta(days=1)
    await db_session.flush()

    listed = _listed(await client.get("/api/me/api-keys"), key)

    assert listed["mcp_update"] == update_notice("0.10.4", "0.10.5").model_dump(
        mode="json"
    )


async def test_list_api_keys_no_update_for_a_key_unseen_for_30_days(
    client, db_session, test_user, recommend
):
    recommend("0.10.5")
    key, _ = await add_personal_key(db_session, test_user)
    key.mcp_server_version = "0.10.4"
    key.mcp_server_seen_at = datetime.now(timezone.utc) - timedelta(days=31)
    await db_session.flush()

    listed = _listed(await client.get("/api/me/api-keys"), key)

    assert listed["mcp_server_version"] == "0.10.4"
    assert listed["mcp_update"] is None


@pytest.mark.parametrize("add_key", [add_runner_key, add_companion_key])
async def test_list_api_keys_no_update_for_runner_or_companion_keys(
    client, db_session, test_user, recommend, add_key
):
    recommend("0.10.5")
    key, _ = await add_key(db_session, test_user)
    key.mcp_server_version = "0.10.4"
    key.mcp_server_seen_at = datetime.now(timezone.utc) - timedelta(days=1)
    await db_session.flush()

    listed = _listed(await client.get("/api/me/api-keys"), key)

    assert listed["mcp_server_version"] == "0.10.4"
    assert listed["mcp_update"] is None


async def test_list_api_keys_older_server_flagged_only_when_recommending_a_reporting_release(
    client, db_session, test_user, recommend
):
    key, _ = await add_personal_key(db_session, test_user)
    key.mcp_server_seen_at = datetime.now(timezone.utc) - timedelta(days=1)
    await db_session.flush()

    recommend("0.10.4")
    assert _listed(await client.get("/api/me/api-keys"), key)["mcp_update"] is None

    recommend("0.10.5")
    notice = _listed(await client.get("/api/me/api-keys"), key)["mcp_update"]
    assert notice["running_version"] is None
    assert notice["recommended_version"] == "0.10.5"


async def test_create_api_key_response_has_null_mcp_fields(client):
    created = (await client.post("/api/me/api-keys", json={"name": "Fresh"})).json()

    assert created["mcp_server_version"] is None
    assert created["mcp_server_seen_at"] is None
    assert created["mcp_update"] is None
