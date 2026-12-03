# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The notifications `before` cursor is compared with a naive UTC column.

The API emits `created_at` with a `+00:00` offset, so the client sends a
zone-aware cursor back. asyncpg refuses it against the naive column, and SQLite
silently compares the wall-clock digits, so these tests pin the contract SQLite
can observe: every spelling of one instant selects the same rows, and the
repository only ever receives a naive value.
"""

import uuid
from datetime import datetime

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.models.workspace import Workspace
from app.repositories.notifications.notification import NotificationRepository

NOTIFICATIONS = "/api/notifications"
CURSOR_NAIVE_UTC = datetime(2026, 11, 23, 3, 0, 0)
CURSOR_SPELLINGS = {
    "naive": "2026-11-23T03:00:00",
    "zulu": "2026-11-23T03:00:00.000Z",
    "utc_offset": "2026-11-23T03:00:00+00:00",
    "minus_five": "2026-11-22T22:00:00-05:00",
    "plus_five_thirty": "2026-11-23T08:30:00+05:30",
}
AWARE_SPELLINGS = [name for name in CURSOR_SPELLINGS if name != "naive"]
LABELS_BEFORE_CURSOR = ["at 02:00", "at 01:00"]
# Valid ISO-8601 whose UTC instant falls outside datetime's year range.
OUT_OF_RANGE_CURSORS = ["9999-12-31T23:59:59-05:00", "0001-01-01T00:00:00+05:00"]


@pytest_asyncio.fixture
async def hourly_notifications(
    db_session: AsyncSession, test_workspace: Workspace, test_user: User
) -> None:
    # Read as wall-clock digits, the -05:00 spelling (2026-11-22 22:00) would
    # drop every row and the +05:30 one (08:30) would let 03:00 and 04:00 in.
    repo = NotificationRepository(db_session)
    for hour in (1, 2, 3, 4):
        await repo.create(
            recipient_user_id=test_user.id,
            workspace_id=test_workspace.id,
            category="card_participant_changed",
            entity_type="card",
            entity_id=uuid.uuid4(),
            params={"label": f"at {hour:02d}:00"},
            dedupe_key=f"hourly:{hour}",
            created_at=datetime(2026, 11, 23, hour, 0, 0),
        )


async def _labels(client: AsyncClient, spelling: str) -> list[str]:
    response = await client.get(
        NOTIFICATIONS, params={"before": CURSOR_SPELLINGS[spelling]}
    )
    assert response.status_code == 200, response.text
    return [row["params"]["label"] for row in response.json()]


@pytest.mark.parametrize("spelling", list(CURSOR_SPELLINGS))
async def test_list_notifications_before_selects_same_rows_for_every_spelling(
    client: AsyncClient, hourly_notifications: None, spelling: str
):
    assert await _labels(client, spelling) == LABELS_BEFORE_CURSOR


@pytest.mark.parametrize("spelling", list(CURSOR_SPELLINGS))
async def test_list_notifications_before_excludes_the_boundary_row(
    client: AsyncClient, hourly_notifications: None, spelling: str
):
    assert "at 03:00" not in await _labels(client, spelling)


@pytest.mark.parametrize("before", OUT_OF_RANGE_CURSORS)
async def test_list_notifications_before_without_representable_utc_instant_is_validation_error(
    client: AsyncClient, test_workspace: Workspace, before: str
):
    response = await client.get(NOTIFICATIONS, params={"before": before})
    assert response.status_code == 422, response.text
    body = response.json()
    assert (body["error_code"], body["detail"]) == (
        "validation_error",
        "Invalid before filter",
    )


def _record_before_argument(monkeypatch) -> list:
    received = []
    original = NotificationRepository.list_for_recipient

    async def recording(self, recipient_user_id, **filters):
        received.append(filters.get("before"))
        return await original(self, recipient_user_id, **filters)

    monkeypatch.setattr(NotificationRepository, "list_for_recipient", recording)
    return received


@pytest.mark.parametrize("spelling", AWARE_SPELLINGS)
async def test_list_notifications_hands_repository_a_naive_utc_before(
    client: AsyncClient, test_workspace: Workspace, monkeypatch, spelling: str
):
    received = _record_before_argument(monkeypatch)

    await _labels(client, spelling)

    assert received == [CURSOR_NAIVE_UTC]
    assert received[0].tzinfo is None


async def test_list_notifications_without_before_hands_repository_none(
    client: AsyncClient, test_workspace: Workspace, monkeypatch
):
    received = _record_before_argument(monkeypatch)

    assert (await client.get(NOTIFICATIONS)).status_code == 200

    assert received == [None]
