# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, func, select

from app.database import get_db
from app.main import create_app
from app.models.workspace import WorkspaceMember
from tests.routers.test_personal_briefing import personal_key
from tests.services.test_personal_briefing import delivered_mention

WATCHES = "/api/me/watches"
PRIVATE_ANNOTATION = "My private chassis shortlist"
FIRST_ASK = "Choose the VM versions."
SECOND_ASK = "Validate withdrawals."


@pytest.fixture
async def watch_client(db_session):
    app = create_app()

    async def database():
        yield db_session

    app.dependency_overrides[get_db] = database
    async with AsyncClient(
        transport=ASGITransport(app), base_url="http://test"
    ) as client:
        yield client


@pytest.fixture
async def watch_delivery(db_session, test_user, test_note):
    test_note.content = f"{FIRST_ASK} {SECOND_ASK} {SECOND_ASK}"
    item = delivered_mention(test_user, test_note)
    db_session.add(item)
    await db_session.flush()
    return item


async def selection(client, headers, delivery):
    result = await client.get(f"/api/me/watch-sources/{delivery.id}", headers=headers)
    assert result.status_code == 200, result.text
    return {
        "notification_id": str(delivery.id),
        "source_revision": result.json()["source_revision"],
        "selection": FIRST_ASK,
        "label": "Firewall versions",
        "annotation": PRIVATE_ANNOTATION,
        "client_request_id": str(uuid4()),
    }


async def test_owner_and_coworker_observe_separate_surfaces(
    watch_client,
    db_session,
    test_user,
    second_user,
    test_note,
    test_workspace,
    watch_delivery,
):
    client = watch_client
    db_session.add(
        WorkspaceMember(
            workspace_id=test_workspace.id, user_id=second_user.id, role="admin"
        )
    )
    peer_delivery = delivered_mention(second_user, test_note)
    db_session.add(peer_delivery)
    await db_session.flush()
    _, owner = await personal_key(db_session, test_user)
    _, other_device = await personal_key(db_session, test_user)
    _, peer = await personal_key(db_session, second_user)

    board = f"/api/workspaces/{test_workspace.slug}/boards/{test_note.board_id}"
    shared = [
        "/api/notifications",
        "/api/notifications/unread-count",
        f"/api/workspaces/{test_workspace.slug}/history",
        f"{board}/notes/{test_note.id}",
        f"{board}/notes?q=shortlist",
        f"{board}/cards/search?q=shortlist",
    ]

    async def peer_snapshot():
        result = []
        for path in shared:
            response = await client.get(path, headers=peer)
            assert response.status_code == 200, (path, response.text)
            result.append(response.json())
        return result

    before = await peer_snapshot()
    payload = await selection(client, owner, watch_delivery)
    create = await client.post(WATCHES, json=payload, headers=owner)
    assert create.status_code == 200, create.text
    target = f"{WATCHES}/{create.json()['id']}"
    assert (await client.get(target, headers=other_device)).json()[
        "annotation"
    ] == PRIVATE_ANNOTATION
    missing = f"{WATCHES}/{uuid4()}"
    for path in (target, missing):
        response = await client.get(path, headers=peer)
        assert response.status_code == 404
        assert PRIVATE_ANNOTATION not in response.text
        assert (
            await client.patch(path, json={"status": "closed"}, headers=peer)
        ).status_code == 404
        assert (await client.delete(path, headers=peer)).status_code == 204
    assert (await client.get(WATCHES, headers=peer)).json()["total"] == 0
    assert (
        await client.get(f"/api/me/watch-sources/{watch_delivery.id}", headers=peer)
    ).status_code == 404
    for status in ("closed", "active"):
        response = await client.patch(
            target, json={"status": status}, headers=other_device
        )
        assert response.status_code == 200, response.text
        assert (
            await client.get(WATCHES, params={"status": status}, headers=owner)
        ).json()["total"] == 1
        assert (await client.get(WATCHES, headers=owner)).json()["total"] == (
            status == "active"
        )
    assert await peer_snapshot() == before
    assert watch_delivery.read_at is None and peer_delivery.read_at is None
    for _ in range(2):
        assert (await client.delete(target, headers=owner)).status_code == 204
    assert (await client.get(WATCHES, headers=owner)).json()["total"] == 0


async def test_selections_replay_edit_revocation_and_source_purge(
    watch_client, db_session, test_user, test_note, test_workspace, watch_delivery
):
    client = watch_client
    _, headers = await personal_key(db_session, test_user)
    payload = await selection(client, headers, watch_delivery)
    created = await client.post(WATCHES, json=payload, headers=headers)
    assert created.status_code == 200, created.text
    watch_id = created.json()["id"]
    target = f"{WATCHES}/{watch_id}"
    assert (await client.post(WATCHES, json=payload, headers=headers)).json()[
        "id"
    ] == watch_id
    conflict = await client.post(
        WATCHES,
        json={**payload, "selection": SECOND_ASK, "occurrence": 0},
        headers=headers,
    )
    assert conflict.status_code == 409
    repeated = {**payload, "client_request_id": str(uuid4()), "selection": SECOND_ASK}
    assert (
        await client.post(WATCHES, json=repeated, headers=headers)
    ).status_code == 409
    for occurrence in (0, 1):
        response = await client.post(
            WATCHES,
            json={
                **repeated,
                "client_request_id": str(uuid4()),
                "occurrence": occurrence,
            },
            headers=headers,
        )
        assert response.status_code == 200, response.text
    first = (await client.get(WATCHES, params={"limit": 1}, headers=headers)).json()
    assert first["total"] == 3 and len(first["items"]) == 1
    assert first["next_cursor"]
    test_note.content = "First ask replaced."
    test_note.history_revision += 1
    await db_session.flush()
    assert (await client.get(target, headers=headers)).json()["needs_review"]
    assert (
        await client.post(
            WATCHES,
            json={**payload, "client_request_id": str(uuid4())},
            headers=headers,
        )
    ).status_code == 409
    await db_session.execute(
        delete(WorkspaceMember).where(
            WorkspaceMember.workspace_id == test_workspace.id,
            WorkspaceMember.user_id == test_user.id,
        )
    )
    for params in ({}, {"cursor": first["next_cursor"], "limit": 1}):
        response = await client.get(WATCHES, params=params, headers=headers)
        assert response.status_code == 200
        assert response.json()["total"] == 0 and response.json()["items"] == []
    assert (await client.get(target, headers=headers)).status_code == 404
    assert (
        await client.patch(target, json={"status": "closed"}, headers=headers)
    ).status_code == 404
    assert (
        await client.post(WATCHES, json=payload, headers=headers)
    ).status_code == 404
    assert (await client.delete(target, headers=headers)).status_code == 204
    db_session.add(
        WorkspaceMember(
            workspace_id=test_workspace.id, user_id=test_user.id, role="member"
        )
    )
    await db_session.flush()
    assert (await client.get(target, headers=headers)).status_code == 200
    await db_session.delete(test_note)
    await db_session.flush()
    assert (await client.get(WATCHES, headers=headers)).json()["total"] == 0
    from app.models.personal_watch import PersonalWatch

    assert await db_session.scalar(select(func.count()).select_from(PersonalWatch)) == 0


async def test_runner_bound_key_cannot_read_or_mutate_any_private_watch(
    watch_client, db_session, test_user, test_agent, watch_delivery
):
    client = watch_client
    key, headers = await personal_key(db_session, test_user)
    payload = await selection(client, headers, watch_delivery)
    response = await client.post(WATCHES, json=payload, headers=headers)
    assert response.status_code == 200, response.text
    target = f"{WATCHES}/{response.json()['id']}"
    test_agent.api_key_id = key.id
    await db_session.flush()
    for method, path, body in (
        ("GET", WATCHES, None),
        ("GET", target, None),
        ("GET", f"/api/me/watch-sources/{watch_delivery.id}", None),
        ("POST", WATCHES, payload),
        ("PATCH", target, {"status": "closed"}),
        ("DELETE", target, None),
    ):
        result = await client.request(method, path, json=body, headers=headers)
        assert result.status_code == 403
        assert PRIVATE_ANNOTATION not in result.text


async def test_card_watch_preserves_edited_private_state_across_create_retries(
    watch_client, db_session, test_user, test_note, test_card
):
    client = watch_client
    _, headers = await personal_key(db_session, test_user)
    test_card.description = FIRST_ASK
    item = delivered_mention(test_user, test_note)
    item.entity_type = "card"
    item.entity_id = test_card.id
    db_session.add(item)
    await db_session.flush()
    payload = await selection(client, headers, item)
    created = await client.post(WATCHES, json=payload, headers=headers)
    assert created.status_code == 200, created.text
    watch_id = created.json()["id"]
    assert created.json()["source"]["entity_id"] == str(test_card.id)
    edited_label = "My revised label"
    patch = {"label": edited_label, "annotation": None, "status": "closed"}
    changed = await client.patch(f"{WATCHES}/{watch_id}", json=patch, headers=headers)
    assert changed.status_code == 200
    for key in (payload["client_request_id"], str(uuid4())):
        replay = await client.post(
            WATCHES, json={**payload, "client_request_id": key}, headers=headers
        )
        assert replay.status_code == 200, replay.text
        saved = replay.json()
        assert saved["id"] == watch_id and saved["status"] == "closed"
        assert saved["label"] == edited_label and saved["annotation"] is None
    await db_session.delete(test_card)
    await db_session.flush()
    closed = (
        await client.get(WATCHES, params={"status": "closed"}, headers=headers)
    ).json()
    assert closed["total"] == 0 and closed["items"] == []
    assert (
        await client.get(f"{WATCHES}/{watch_id}", headers=headers)
    ).status_code == 404


@pytest.mark.parametrize("field", ["label", "annotation"])
def test_private_text_rejects_nul_before_reaching_storage(field):
    from pydantic import ValidationError

    from app.schemas.personal_watches import WatchCreate, WatchUpdate

    value = "Private\0text"
    with pytest.raises(ValidationError):
        WatchUpdate.model_validate({field: value})
    with pytest.raises(ValidationError):
        WatchCreate.model_validate(
            {
                "notification_id": uuid4(),
                "source_revision": "a" * 64,
                "selection": FIRST_ASK,
                "label": "Private",
                field: value,
            }
        )


async def test_two_clients_edit_only_the_fields_they_saw(
    watch_client, db_session, test_user, watch_delivery
):
    _, headers = await personal_key(db_session, test_user)
    payload = await selection(watch_client, headers, watch_delivery)
    created = await watch_client.post(WATCHES, json=payload, headers=headers)
    target = f"{WATCHES}/{created.json()['id']}"
    assert (
        await watch_client.patch(
            target, headers=headers, json={"annotation": "Mobile annotation"}
        )
    ).status_code == 200
    label_edit = {"label": "Laptop label", "expected_label": payload["label"]}
    for _ in range(2):
        saved = await watch_client.patch(target, headers=headers, json=label_edit)
        assert saved.status_code == 200
        assert saved.json()["annotation"] == "Mobile annotation"
    stale = {
        "annotation": "Old draft",
        "expected_annotation": payload["annotation"],
        "label": "Mixed edit",
    }
    assert (
        await watch_client.patch(target, headers=headers, json=stale)
    ).status_code == 409
    current = (await watch_client.get(target, headers=headers)).json()
    assert (current["label"], current["annotation"]) == (
        "Laptop label",
        "Mobile annotation",
    )
    clear = {"annotation": None, "expected_annotation": "Mobile annotation"}
    assert (
        await watch_client.patch(target, headers=headers, json=clear)
    ).status_code == 200
    assert (
        await watch_client.patch(
            target,
            headers=headers,
            json={"annotation": "Fresh", "expected_annotation": None},
        )
    ).status_code == 200
