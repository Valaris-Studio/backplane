# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF review 2, finding 4: a takeover leaves a marker.

RED phase unless a test says PIN.

Taking over an emptied row keeps its id, so the new skill used to carry the
old one's audit history and `created_at` with nothing to tell them apart.
Every create path that takes a row over now:

    marker      records one audit event `taken_over`, with no version, by
                whoever took it over, whose details hold what the row was:
                `previous_name`, `previous_created_by` (a user id as a string,
                or null) and `previous_created_at` (ISO 8601).
    created_at  is reset to now.
    history     the earlier events stay in the skill's history, every one of
                them after the marker; every event of the new skill comes
                before it (newest first).
"""

import uuid
from datetime import datetime, timezone

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User

from tests.routers.skills.skf_review2_support import (
    TAKEN_OVER_DETAIL_KEYS,
    TAKEN_OVER_EVENT,
    audit_events_of_type,
    skill_row,
)
from tests.routers.skills.skf_support import discard, history_events
from tests.routers.skills.skx4_support import (  # noqa: F401  (fixtures)
    FIRST_BODY,
    SECOND_BODY,
    SKILL_NAME,
    SKILLS_URL,
    SLUG,
    manifest_file,
    save,
    skill_detail,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    STANDARD_SLUG,
    Credential,
    FakeRepo,
    as_epoch,
    github,
    import_client,
    import_standard,
    owner,
    people,
    session_of,
    standard_repo,
)

CATALOG_URL = "/api/workspaces/default/skill-catalog"
CATALOG_SLUG = "release-checklist"
RENAMED = "Rollback Checklist"
# Far enough back that a reset to now cannot be mistaken for the old value.
OLD_CREATED_AT = datetime(2025, 1, 1, tzinfo=timezone.utc)
RECENT_SECONDS = 300

TAKEOVER_ROUTES = ["create", "save", "catalog", "import"]
SLUG_OF_ROUTE = {
    "create": SLUG,
    "save": SLUG,
    "catalog": CATALOG_SLUG,
    "import": STANDARD_SLUG,
}


async def _emptied_skill_by(
    client: AsyncClient, db: AsyncSession, author: Credential, slug: str
) -> str:
    """A hand-written skill created by `author` long ago, whose only draft was
    discarded. Returns the id of the row that is kept."""
    created = await client.post(
        SKILLS_URL,
        json={"slug": slug, "files": [manifest_file(FIRST_BODY)]},
        headers=author.headers,
    )
    assert created.status_code == 201, created.text[:1000]
    row = await skill_row(db, slug)
    row.created_at = OLD_CREATED_AT
    await db.flush()
    discarded = await discard(client, author, slug, 1)
    assert discarded.status_code == 204, discarded.text[:1000]
    return created.json()["id"]


async def _take_over(client: AsyncClient, taker: Credential, route: str) -> None:
    slug = SLUG_OF_ROUTE[route]
    if route == "create":
        response = await client.post(
            SKILLS_URL,
            json={"slug": slug, "files": [manifest_file(SECOND_BODY, name=RENAMED)]},
            headers=taker.headers,
        )
    elif route == "save":
        response = await save(
            client, taker, slug, files=[manifest_file(SECOND_BODY, name=RENAMED)]
        )
    elif route == "catalog":
        response = await client.post(
            f"{CATALOG_URL}/{slug}/activate", headers=taker.headers
        )
    else:
        await import_standard(client, taker)
        return
    assert response.status_code == 201, response.text[:1000]


def _day_of(value: str) -> tuple[int, int, int]:
    # SQLite gives timestamps back without their zone: compare the day only.
    parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
    return parsed.year, parsed.month, parsed.day


@pytest.mark.parametrize("route", TAKEOVER_ROUTES)
async def test_take_over_an_emptied_skill_records_one_taken_over_event_of_what_it_was(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
    route: str,
):
    slug = SLUG_OF_ROUTE[route]
    skill_id = await _emptied_skill_by(import_client, db_session, owner, slug)
    admin = session_of(people["admin"])

    await _take_over(import_client, admin, route)

    events = await audit_events_of_type(db_session, uuid.UUID(skill_id), TAKEN_OVER_EVENT)
    assert str((await skill_row(db_session, slug)).id) == skill_id
    assert len(events) == 1, [event.details for event in events]
    marker = events[0]
    assert marker.version is None
    assert marker.actor["user_id"] == str(admin.user.id)
    assert set(marker.details) == TAKEN_OVER_DETAIL_KEYS, marker.details
    assert marker.details["previous_name"] == SKILL_NAME
    assert marker.details["previous_created_by"] == str(owner.user.id)
    assert _day_of(marker.details["previous_created_at"]) == (2025, 1, 1)


@pytest.mark.parametrize("route", TAKEOVER_ROUTES)
async def test_take_over_an_emptied_skill_resets_its_created_at_to_now(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    route: str,
):
    slug = SLUG_OF_ROUTE[route]
    await _emptied_skill_by(import_client, db_session, owner, slug)

    await _take_over(import_client, owner, route)

    created_at = (await skill_detail(import_client, owner, slug))["created_at"]
    assert _day_of(created_at) != (2025, 1, 1), created_at
    assert abs(as_epoch(created_at) - datetime.now(timezone.utc).timestamp()) < RECENT_SECONDS


@pytest.mark.parametrize("route", TAKEOVER_ROUTES)
async def test_list_skill_history_after_a_takeover_puts_the_marker_between_the_two_skills(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    route: str,
):
    """The old skill only ever had version 1 and the new one starts at 2, so
    the version an event names tells whose it is."""
    slug = SLUG_OF_ROUTE[route]
    await _emptied_skill_by(import_client, db_session, owner, slug)

    await _take_over(import_client, owner, route)

    events = await history_events(import_client, owner, slug)
    assert events.count((TAKEN_OVER_EVENT, None)) == 1, events
    marker_at = events.index((TAKEN_OVER_EVENT, None))
    newer, older = events[:marker_at], events[marker_at + 1 :]
    assert newer and all(version == 2 for _, version in newer), events
    assert ("discarded", 1) in older and all(version == 1 for _, version in older), events


async def test_create_skill_again_on_a_taken_over_slug_records_no_second_marker(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    skill_id = await _emptied_skill_by(import_client, db_session, owner, SLUG)
    request = {"slug": SLUG, "files": [manifest_file(SECOND_BODY)]}
    first = await import_client.post(SKILLS_URL, json=request, headers=owner.headers)
    assert first.status_code == 201, first.text[:1000]

    again = await import_client.post(SKILLS_URL, json=request, headers=owner.headers)

    assert again.status_code == 200, again.text[:1000]
    assert again.json()["id"] == skill_id
    markers = await audit_events_of_type(db_session, uuid.UUID(skill_id), TAKEN_OVER_EVENT)
    assert len(markers) == 1


async def test_create_skill_at_a_free_slug_records_no_taken_over_event(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    """PIN: only a row that held an emptied skill is taken over."""
    created = await import_client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert created.status_code == 201, created.text[:1000]

    skill_id = uuid.UUID(created.json()["id"])
    assert await audit_events_of_type(db_session, skill_id, TAKEN_OVER_EVENT) == []
