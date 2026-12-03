# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-3 — publish and restore show up in the activity feed, localizable.

RED phase. Each publish and each restore records exactly ONE activity on the
existing path (entity `skill`, action `published`, bus event
`activity.skill.published`) with a real message key and data-only parameters:

    activity.skill.published
        skill_slug, skill_name, skill_version, credential_kind,
        change_reason, diff_from_version, diff_to_version
    activity.skill.restored
        the same, plus restored_from_version

    credential_kind    `api_key` for a key, `session` for every interactive
                       login (cookie, IAP, the dev header these tests use)
    change_reason      the reason as given, null when none was
    diff_*_version     the pair for GET .../diff: the version this one
                       replaced as latest published, and this one. Nothing to
                       compare on a first publish, so `diff_from_version` is
                       then empty (null or 0).

Restore keeps action `published` because adding an action needs a Postgres
enum migration and the card allows none; the message key tells them apart.
The legacy `summary` stays filled for readers that do not know the key.
"""

from unittest.mock import AsyncMock, patch

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import Activity, ActivityAction
from app.models.user import User
from app.models.workspace import Workspace

from tests.conftest import _raw_api_key
from tests.routers.skills.conftest import mint_agent_key
from tests.routers.skills.skx3_support import (
    APPROVALS_URL,
    BAD_BODY,
    GOOD_BODY,
    PROPOSALS_URL,
    PUBLISHED_MESSAGE_KEY,
    RESTORED_MESSAGE_KEY,
    SKILL_NAME,
    SKILL_PUBLISHED_EVENT,
    SKILLS_URL,
    SLUG,
    THIRD_BODY,
    add_version,
    audit_events,
    bundle,
    publish,
    restore,
    seed_published_versions,
    seeded_skill,
    skill_activities,
)

SESSION = "session"
PLAIN_KEY = "plain_key"


@pytest.fixture
def owner_headers(test_workspace: Workspace, test_user: User) -> dict[str, str]:
    return {"X-User-Email": test_user.email}


@pytest.fixture
def bus():
    with patch("app.services.activity.event_bus") as mock_bus:
        mock_bus.publish = AsyncMock()
        yield mock_bus


async def _headers_for(
    db: AsyncSession, user: User, kind: str, owner_headers: dict
) -> dict[str, str]:
    if kind == SESSION:
        return owner_headers
    key, raw_key = _raw_api_key(user, "personal-activity-key")
    db.add(key)
    await db.flush()
    return {"Authorization": f"Bearer {raw_key}"}


async def _activities_recorded_by(db: AsyncSession, request) -> list[Activity]:
    known = {activity.id for activity in await skill_activities(db)}
    response = await request()
    assert response.status_code in (200, 201), response.text
    return [
        activity
        for activity in await skill_activities(db)
        if activity.id not in known
    ]


def _bus_payloads(bus, event_type: str) -> list[dict]:
    return [
        call.kwargs["payload"]
        for call in bus.publish.await_args_list
        if call.kwargs["event_type"] == event_type
    ]


# --- publish ----------------------------------------------------------------------


async def test_publish_version_records_one_activity_with_message_key_and_params(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
    bus,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(role_client, owner_headers, BAD_BODY, base_version=1)
    assert drafted.status_code == 201, drafted.text
    skill = await seeded_skill(db_session)

    recorded = await _activities_recorded_by(
        db_session,
        lambda: publish(role_client, owner_headers, 2, reason="tighten the steps"),
    )

    assert len(recorded) == 1
    activity = recorded[0]
    assert activity.action == ActivityAction.published
    assert activity.entity_id == skill.id
    assert activity.actor_id == test_user.id
    assert activity.summary
    assert activity.message_key == PUBLISHED_MESSAGE_KEY
    params = activity.message_params
    assert params["skill_slug"] == SLUG
    assert params["skill_name"] == SKILL_NAME
    assert params["skill_version"] == 2
    assert params["credential_kind"] == "session"
    assert params["change_reason"] == "tighten the steps"
    assert params["diff_from_version"] == 1
    assert params["diff_to_version"] == 2
    assert "restored_from_version" not in params


async def test_publish_version_without_reason_has_null_change_reason(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    bus,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(role_client, owner_headers, BAD_BODY)
    assert drafted.status_code == 201, drafted.text

    recorded = await _activities_recorded_by(
        db_session, lambda: publish(role_client, owner_headers, 2)
    )

    assert len(recorded) == 1
    assert recorded[0].message_key == PUBLISHED_MESSAGE_KEY
    assert recorded[0].message_params.get("change_reason") is None


async def test_publish_first_version_has_nothing_to_diff_against(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    bus,
):
    created = await role_client.post(
        SKILLS_URL, json={"slug": SLUG, "files": bundle(GOOD_BODY)}, headers=owner_headers
    )
    assert created.status_code == 201, created.text

    recorded = await _activities_recorded_by(
        db_session, lambda: publish(role_client, owner_headers, 1)
    )

    assert len(recorded) == 1
    params = recorded[0].message_params
    assert recorded[0].message_key == PUBLISHED_MESSAGE_KEY
    assert params["skill_version"] == 1
    assert params["diff_to_version"] == 1
    assert not params.get("diff_from_version")


@pytest.mark.parametrize(
    ("kind", "credential_kind"), [(SESSION, "session"), (PLAIN_KEY, "api_key")]
)
async def test_publish_version_activity_names_the_credential_kind(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
    bus,
    kind: str,
    credential_kind: str,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(role_client, owner_headers, BAD_BODY)
    assert drafted.status_code == 201, drafted.text
    headers = await _headers_for(db_session, test_user, kind, owner_headers)

    recorded = await _activities_recorded_by(
        db_session, lambda: publish(role_client, headers, 2)
    )

    assert len(recorded) == 1
    assert recorded[0].message_key == PUBLISHED_MESSAGE_KEY
    assert recorded[0].message_params["credential_kind"] == credential_kind


async def test_publish_version_emits_the_message_on_the_event_bus(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    bus,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(role_client, owner_headers, BAD_BODY)
    assert drafted.status_code == 201, drafted.text
    bus.publish.reset_mock()

    recorded = await _activities_recorded_by(
        db_session, lambda: publish(role_client, owner_headers, 2, reason="why")
    )

    payloads = _bus_payloads(bus, SKILL_PUBLISHED_EVENT)
    assert len(payloads) == 1
    assert payloads[0]["entity_type"] == "skill"
    assert payloads[0]["message_key"] == PUBLISHED_MESSAGE_KEY
    assert payloads[0]["message_params"] == recorded[0].message_params
    assert payloads[0]["message_params"]["skill_version"] == 2


async def test_publish_version_reason_reaches_the_published_audit_event(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    bus,
):
    """`reason` is optional on publish; the route takes no body today."""
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    drafted = await add_version(role_client, owner_headers, BAD_BODY)
    assert drafted.status_code == 201, drafted.text

    response = await publish(role_client, owner_headers, 2, reason="tighten the steps")

    assert response.status_code == 200, response.text
    published = [
        event
        for event in await audit_events(db_session)
        if event.version == 2 and event.event_type == "published"
    ]
    assert len(published) == 1
    assert published[0].reason == "tighten the steps"


async def test_republish_published_version_records_no_second_activity(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    bus,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY])
    bus.publish.reset_mock()

    recorded = await _activities_recorded_by(
        db_session, lambda: publish(role_client, owner_headers, 1, reason="again")
    )

    assert recorded == []
    assert _bus_payloads(bus, SKILL_PUBLISHED_EVENT) == []


# --- restore ----------------------------------------------------------------------


async def test_restore_version_records_one_activity_with_message_key_and_params(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
    bus,
):
    await seed_published_versions(
        role_client, owner_headers, [GOOD_BODY, BAD_BODY, THIRD_BODY]
    )
    skill = await seeded_skill(db_session)

    recorded = await _activities_recorded_by(
        db_session,
        lambda: restore(role_client, owner_headers, 1, reason="v3 broke releases"),
    )

    assert len(recorded) == 1
    activity = recorded[0]
    assert activity.action == ActivityAction.published
    assert activity.entity_id == skill.id
    assert activity.actor_id == test_user.id
    assert activity.summary
    assert activity.message_key == RESTORED_MESSAGE_KEY
    params = activity.message_params
    assert params["skill_slug"] == SLUG
    assert params["skill_name"] == SKILL_NAME
    assert params["skill_version"] == 4
    assert params["restored_from_version"] == 1
    assert params["credential_kind"] == "session"
    assert params["change_reason"] == "v3 broke releases"
    assert params["diff_from_version"] == 3
    assert params["diff_to_version"] == 4


async def test_restore_version_without_reason_has_null_change_reason(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    bus,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])

    recorded = await _activities_recorded_by(
        db_session, lambda: restore(role_client, owner_headers, 1)
    )

    assert len(recorded) == 1
    assert recorded[0].message_key == RESTORED_MESSAGE_KEY
    assert recorded[0].message_params.get("change_reason") is None


@pytest.mark.parametrize(
    ("kind", "credential_kind"), [(SESSION, "session"), (PLAIN_KEY, "api_key")]
)
async def test_restore_version_activity_names_the_credential_kind(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
    bus,
    kind: str,
    credential_kind: str,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    headers = await _headers_for(db_session, test_user, kind, owner_headers)

    recorded = await _activities_recorded_by(
        db_session, lambda: restore(role_client, headers, 1)
    )

    assert len(recorded) == 1
    assert recorded[0].message_key == RESTORED_MESSAGE_KEY
    assert recorded[0].message_params["credential_kind"] == credential_kind


async def test_restore_version_emits_the_message_on_the_event_bus(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    bus,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    bus.publish.reset_mock()

    recorded = await _activities_recorded_by(
        db_session, lambda: restore(role_client, owner_headers, 1, reason="undo")
    )

    assert len(recorded) == 1
    payloads = _bus_payloads(bus, SKILL_PUBLISHED_EVENT)
    assert len(payloads) == 1
    assert payloads[0]["message_key"] == RESTORED_MESSAGE_KEY
    assert payloads[0]["message_params"] == recorded[0].message_params
    assert payloads[0]["message_params"]["restored_from_version"] == 1


async def test_restore_noop_records_no_activity_and_publishes_no_event(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    bus,
):
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    bus.publish.reset_mock()

    response = await restore(role_client, owner_headers, 2)

    assert response.status_code == 200, response.text
    assert bus.publish.await_args_list == []


# --- a runner's proposal, published by one click -------------------------------------


async def test_approve_proposal_publish_activity_carries_the_message_key(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner_headers: dict,
    test_user: User,
    bus,
):
    """Today the approval path records the same `message_key=None` summary as
    a direct publish; it shares `publish_version`, so it gains the key too.
    The credential is the approver's, not the runner's."""
    runner_headers = {
        "Authorization": f"Bearer {await mint_agent_key(db_session, test_user)}"
    }
    proposed = await role_client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": bundle(GOOD_BODY)},
        headers=runner_headers,
    )
    assert proposed.status_code == 201, proposed.text

    recorded = await _activities_recorded_by(
        db_session,
        lambda: role_client.post(
            f"{APPROVALS_URL}/{proposed.json()['approval_id']}/decide",
            json={"decision": "approved", "reason": "one click"},
            headers=owner_headers,
        ),
    )

    published = [a for a in recorded if a.action == ActivityAction.published]
    assert len(published) == 1
    assert published[0].message_key == PUBLISHED_MESSAGE_KEY
    params = published[0].message_params
    assert params["skill_slug"] == SLUG
    assert params["skill_version"] == 1
    assert params["credential_kind"] == "session"
    assert "one click" in params["change_reason"]
