# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import hashlib
import secrets

import pytest
from fastapi import Depends
from httpx import ASGITransport, AsyncClient

from app.database import get_db
from app.main import create_app
from app.models.api_key import ApiKey
from app.routers.personal_briefing import get_personal_briefing_sources

WINDOW = {"start": "2026-12-07T00:00:00Z", "end": "2026-12-08T00:00:00Z"}


@pytest.fixture
async def scope_client(db_session):
    app = create_app()

    # Exercise the production dependency through FastAPI's real credential
    # verifier. Section endpoints will consume it as their readers land.
    @app.get("/scope")
    async def resolve(sources=Depends(get_personal_briefing_sources)):
        return list(await db_session.scalars(sources.workspace_ids()))

    async def database():
        yield db_session

    app.dependency_overrides[get_db] = database
    async with AsyncClient(
        transport=ASGITransport(app), base_url="http://test"
    ) as client:
        yield client


async def personal_key(db, user):
    raw = "vlr_" + secrets.token_urlsafe(32)
    key = ApiKey(
        user_id=user.id,
        name="test",
        key_hash=hashlib.sha256(raw.encode()).hexdigest(),
        key_prefix=raw[:8],
    )
    db.add(key)
    await db.flush()
    return key, {"Authorization": f"Bearer {raw}"}


async def test_scope_uses_authenticated_key_owner_and_rejects_runner_binding(
    scope_client,
    db_session,
    test_workspace,
    test_user,
    test_agent,
    second_user,
):
    key, headers = await personal_key(db_session, test_user)
    personal = await scope_client.get("/scope", params=WINDOW, headers=headers)
    assert personal.status_code == 200
    assert personal.json() == [str(test_workspace.id)]

    scoped = await scope_client.get(
        "/scope", params={**WINDOW, "workspace": test_workspace.slug}, headers=headers
    )
    assert scoped.status_code == 200 and scoped.json() == personal.json()

    _, other_headers = await personal_key(db_session, second_user)
    other = await scope_client.get("/scope", params=WINDOW, headers=other_headers)
    assert other.status_code == 200 and other.json() == []
    test_agent.api_key_id = key.id
    await db_session.flush()
    refused = await scope_client.get("/scope", params=WINDOW, headers=headers)
    assert refused.status_code == 403


async def test_selected_workspace_missing_and_inaccessible_are_indistinguishable(
    scope_client,
    db_session,
    second_user,
    test_workspace,
):
    _, headers = await personal_key(db_session, second_user)
    responses = [
        await scope_client.get(
            "/scope", params={**WINDOW, "workspace": slug}, headers=headers
        )
        for slug in (test_workspace.slug, "missing")
    ]
    assert [r.status_code for r in responses] == [404, 404]
    assert responses[0].json() == responses[1].json()


async def test_unrecognized_bearer_cannot_fall_back_to_personal_dev_identity(
    scope_client,
):
    response = await scope_client.get(
        "/scope", params=WINDOW, headers={"Authorization": "Bearer scoped"}
    )
    assert response.status_code == 403


@pytest.mark.parametrize(
    "params",
    [
        {"start": WINDOW["start"]},
        {**WINDOW, "start": "1700000000"},
        {**WINDOW, "start": "0001-01-01T00:00:00+01:00"},
        {**WINDOW, "end": "2026-12-07T01:00:00+01:00"},
        {**WINDOW, "end": "2026-12-06T00:00:00Z"},
        {**WINDOW, "start": "2026-12-07T00:00:00"},
        {**WINDOW, "user_id": "someone-else"},
    ],
)
async def test_invalid_query(scope_client, params):
    assert (await scope_client.get("/scope", params=params)).status_code == 422
