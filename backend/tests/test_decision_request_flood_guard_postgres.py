# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Set DREQ_TEST_DATABASE_URL to a disposable local database migrated to head."""

import asyncio
import os
from uuid import uuid4

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import delete, select
from sqlalchemy.engine import make_url
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.database import get_db
from app.main import create_app
from app.models.kanban.board import Board
from app.models.notes.note import Note
from app.models.notifications.notification import Notification
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember

pytestmark = [pytest.mark.slow, pytest.mark.timeout(45)]

RECIPIENT_LIMIT = 12
PAIR_LIMIT = 3


@pytest.fixture
async def decision_board():
    url = os.environ.get("DREQ_TEST_DATABASE_URL")
    if not url:
        pytest.skip("requires a disposable migrated DREQ_TEST_DATABASE_URL")
    assert make_url(url).host in {"127.0.0.1", "::1", "localhost"}
    engine = create_async_engine(url, hide_parameters=True)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    marker = uuid4().hex
    people = [
        User(name=name, email=f"{name}-{marker}@example.test")
        for name in ("recipient", "ada", "bea", "cy", "di", "eli", "flo")
    ]
    questions = [f"Accept option {i}?" for i in range(RECIPIENT_LIMIT + 1)]
    try:
        async with sessions.begin() as db:
            db.add_all(people)
            await db.flush()
            workspace = Workspace(
                name="Decision test", slug=marker, created_by=people[1].id
            )
            db.add(workspace)
            await db.flush()
            db.add_all(
                WorkspaceMember(user_id=p.id, workspace_id=workspace.id, role="member")
                for p in people
            )
            board = Board(
                workspace_id=workspace.id,
                name="Pilot",
                slug="pilot",
                created_by=people[1].id,
            )
            db.add(board)
            await db.flush()
            source = Note(
                workspace_id=workspace.id,
                board_id=board.id,
                created_by=people[1].id,
                title="Options",
                content="\n".join(questions),
            )
            db.add(source)
            await db.flush()

        async def transaction():
            async with sessions() as db:
                try:
                    yield db
                    await db.commit()
                except Exception:
                    await db.rollback()
                    raise

        app = create_app()
        app.dependency_overrides[get_db] = transaction
        async with AsyncClient(
            transport=ASGITransport(app=app), base_url="http://test"
        ) as client:
            path = (
                f"/api/workspaces/{workspace.slug}/boards/{board.id}/decision-requests"
            )
            yield client, sessions, path, people, source, questions
    finally:
        try:
            async with sessions.begin() as db:
                await db.execute(delete(Workspace).where(Workspace.slug == marker))
                await db.execute(
                    delete(User).where(User.email.in_([p.email for p in people]))
                )
        finally:
            await engine.dispose()


async def test_two_senders_compete_for_one_recipient_slot(decision_board):
    client, sessions, path, (recipient, *senders), source, questions = decision_board

    async def preview(sender, question):
        headers = {"X-User-Email": sender.email}
        response = await client.post(
            f"{path}/previews",
            headers=headers,
            json={
                "source_type": "note",
                "source_id": str(source.id),
                "responder_id": str(recipient.id),
                "question": question,
            },
        )
        assert response.status_code == 201, response.text
        return headers, response.json()["id"]

    async def confirm(review):
        headers, preview_id = review
        return await client.post(
            f"{path}/previews/{preview_id}/confirm", headers=headers
        )

    # Distinct senders fill the recipient's budget without exceeding the pair limit.
    sent = []
    for i in range(RECIPIENT_LIMIT - 1):
        response = await confirm(await preview(senders[i // PAIR_LIMIT], questions[i]))
        assert response.status_code == 201, response.text
        sent.append(response.json()["id"])

    contenders = [
        await preview(sender, question)
        for sender, question in zip(senders[-2:], questions[-2:], strict=True)
    ]
    results = await asyncio.gather(*(confirm(review) for review in contenders))
    assert sorted(r.status_code for r in results) == [201, 429]
    winner = next(i for i, result in enumerate(results) if result.status_code == 201)
    sent.append(results[winner].json()["id"])
    replay = await confirm(contenders[winner])
    assert replay.is_success and replay.json()["id"] == sent[-1]

    listed = await client.get(
        path, headers={"X-User-Email": recipient.email}, params={"limit": 100}
    )
    assert listed.status_code == 200, listed.text
    assert sorted(q["id"] for q in listed.json()["items"]) == sorted(sent)
    async with sessions() as db:
        notified = await db.scalars(
            select(Notification.entity_id).where(
                Notification.recipient_user_id == recipient.id,
                Notification.board_id == source.board_id,
            )
        )
        assert sorted(str(question_id) for question_id in notified) == sorted(sent)


async def test_only_responder_counts_and_resolves_the_confirmed_question(
    decision_board,
):
    client, sessions, path, (recipient, sender, peer, *_), source, asks = decision_board
    sender_headers = {"X-User-Email": sender.email}
    recipient_headers = {"X-User-Email": recipient.email}
    peer_headers = {"X-User-Email": peer.email}
    center_path = "/api/me/resolution-center"

    async def pending(headers):
        data = await client.get(center_path, headers=headers)
        assert data.status_code == 200, data.text
        assert (
            data.json()["watches"]["total"] == 0
            and data.json()["approvals"]["items"] == []
        )
        return data.json()["questions"]["total"]

    for ask, outcome in zip(
        asks, [{"outcome": "answered", "answer": "Yes."}, {"outcome": "declined"}]
    ):
        draft = await client.post(
            f"{path}/previews",
            headers=sender_headers,
            json={
                "question": ask,
                "responder_id": str(recipient.id),
                "source_type": "note",
                "source_id": str(source.id),
            },
        )
        assert draft.status_code == 201
        assert await pending(recipient_headers) == 0
        delivery = await client.post(
            f"{path}/previews/{draft.json()['id']}/confirm", headers=sender_headers
        )
        assert delivery.status_code == 201
        url = f"{path}/{delivery.json()['id']}"
        assert await pending(recipient_headers) == 1
        inbox = await client.get("/api/notifications", headers=recipient_headers)
        notification = next(
            row for row in inbox.json() if row["entity_id"] == delivery.json()["id"]
        )
        marked = await client.post(
            "/api/notifications/" + notification["id"] + "/read",
            headers=recipient_headers,
        )
        assert marked.status_code == 200
        assert await pending(recipient_headers) == 1
        assert await pending(peer_headers) == await pending(sender_headers) == 0
        assert (await client.get(url, headers=peer_headers)).status_code == 404
        assert (
            await client.post(url + "/response", headers=sender_headers, json=outcome)
        ).status_code == 404
        answer = await client.post(
            url + "/response", headers=recipient_headers, json=outcome
        )
        assert answer.status_code == 200, answer.text
        assert (await client.get(url, headers=sender_headers)).json()[
            "outcome"
        ] == outcome["outcome"]
        assert await pending(recipient_headers) == 0

    async with sessions.begin() as db:
        await db.execute(
            delete(WorkspaceMember).where(WorkspaceMember.user_id == recipient.id)
        )
    assert (await client.get(url, headers=recipient_headers)).status_code in (403, 404)
    inbox = await client.get("/api/notifications", headers=recipient_headers)
    assert inbox.status_code == 200 and inbox.json() == []


@pytest.mark.parametrize("locale", ["en", "es", "pt-BR"])
@pytest.mark.timeout(130)
async def test_decision_browser_on_saved_card_and_note(
    decision_board, tmp_path, locale
):
    if not os.environ.get("DREQ_TEST_BROWSER"):
        pytest.skip("set DREQ_TEST_BROWSER for the local Chromium qualification")
    import json

    from tests.mcp_oauth.test_delegated_resolution_center import card_on
    from tests.routers.test_resolution_center_transport import browser_flow, serve
    from tests.services.test_personal_briefing import delivered_mention

    client, sessions, path, (responder, sender, peer, *_), note, _ = decision_board

    def content(kind):
        paragraph = {
            "type": "paragraph",
            "content": [
                {
                    "type": "mention",
                    "attrs": {"id": str(responder.id), "label": responder.name},
                },
                {"type": "text", "text": ", Ship the "},
                {"type": "text", "text": kind, "marks": [{"type": "bold"}]},
                {"type": "text", "text": "?"},
            ],
        }
        first = {
            "type": "paragraph",
            "content": [
                paragraph["content"][0],
                {"type": "text", "text": ","},
                {"type": "hardBreak"},
                {"type": "text", "text": "Ship the "},
                *paragraph["content"][2:],
            ],
        }
        return json.dumps({"type": "doc", "content": [first, paragraph]})

    async with sessions.begin() as db:
        board = await db.get(Board, note.board_id)
        card = await card_on(db, board, sender, description=content("card"))
        saved = await db.get(Note, note.id)
        saved.content = content("note")
        db.add(delivered_mention(responder, saved))
    async with serve(client._transport.app) as url:
        await browser_flow(
            tmp_path,
            url,
            {
                "locale": locale,
                "slug": path.split("/")[3],
                "board": str(board.id),
                "card": str(card.id),
                "note": str(note.id),
                "sender": sender.email,
                "recipient": responder.email,
                "peer": peer.email,
            },
            spec="decision-requests.live.spec.ts",
        )


async def test_consent_rechecks_source_membership_and_authenticated_human(
    decision_board,
):
    from datetime import timedelta

    from app.models.shared_question import SharedQuestion
    from app.utils import utcnow
    from tests.routers.test_personal_briefing import personal_key

    client, sessions, path, (recipient, sender, third, *_), source, asks = (
        decision_board
    )
    sender_auth = {"X-User-Email": sender.email}
    recipient_auth = {"X-User-Email": recipient.email}

    async def preview():
        res = await client.post(
            path + "/previews",
            headers=sender_auth,
            json={
                "source_type": "note",
                "source_id": str(source.id),
                "question": asks[0],
                "responder_id": str(recipient.id),
            },
        )
        assert res.status_code == 201, res.text
        return res.json()["id"]

    async def confirm(review, auth):
        return await client.post(f"{path}/previews/{review}/confirm", headers=auth)

    from uuid import UUID

    cancelled = await preview()
    cancel = await client.delete(f"{path}/previews/{cancelled}", headers=sender_auth)
    assert cancel.status_code == 204
    assert (await confirm(cancelled, sender_auth)).status_code == 404
    expired = await preview()
    async with sessions.begin() as db:
        row = await db.get(SharedQuestion, UUID(expired))
        row.expires_at = utcnow() - timedelta(seconds=1)
    assert (await confirm(expired, sender_auth)).status_code == 409
    stale = await preview()
    async with sessions.begin() as db:
        note = await db.get(Note, source.id)
        note.title += " rev 2"
    assert (await confirm(stale, sender_auth)).status_code == 409

    current = await preview()
    duplicate = await preview()
    async with sessions.begin() as db:
        _, key_auth = await personal_key(db, sender)
    assert (await confirm(current, key_auth)).status_code == 403
    assert (await confirm(current, recipient_auth)).status_code == 404
    results = await asyncio.gather(
        confirm(current, sender_auth), confirm(duplicate, sender_auth)
    )
    assert {r.status_code for r in results} == {201}
    ids = {r.json()["id"] for r in results}
    assert len(ids) == 1
    target = path + "/" + ids.pop()
    outcomes = await asyncio.gather(
        *[
            client.post(target + "/response", headers=recipient_auth, json=payload)
            for payload in (
                {"outcome": "answered", "answer": "Yes"},
                {"outcome": "declined"},
            )
        ]
    )
    assert sorted(r.status_code for r in outcomes) == [200, 409]
    async with sessions.begin() as db:
        await db.execute(
            delete(WorkspaceMember).where(WorkspaceMember.user_id == recipient.id)
        )
    assert (await confirm(current, sender_auth)).status_code == 404
    assert (
        await client.get(target, headers={"X-User-Email": third.email})
    ).status_code == 404


async def test_rollback_consumes_no_delivery_and_limits_span_workspaces(
    decision_board, monkeypatch
):
    from datetime import timedelta
    from uuid import UUID

    from app.config import settings
    from app.models.shared_question import DecisionDelivery
    from app.repositories.notifications.notification import NotificationRepository
    from app.utils import utcnow

    client, sessions, path, (recipient, sender, *_), source, asks = decision_board
    monkeypatch.setattr(settings, "DECISION_PAIR_LIMIT", 1)
    sender_auth = {"X-User-Email": sender.email}
    other_slug = uuid4().hex
    try:
        async with sessions.begin() as db:
            ws = Workspace(name="Second", slug=other_slug, created_by=sender.id)
            db.add(ws)
            await db.flush()
            db.add_all(
                WorkspaceMember(user_id=p.id, workspace_id=ws.id, role="member")
                for p in (sender, recipient)
            )
            board = Board(
                workspace_id=ws.id, name="Other", slug="other", created_by=sender.id
            )
            db.add(board)
            await db.flush()
            note = Note(
                workspace_id=ws.id,
                board_id=board.id,
                created_by=sender.id,
                title="Other",
                content=asks[1],
            )
            db.add(note)
            await db.flush()

        async def review(base, source_id, ask):
            response = await client.post(
                base + "/previews",
                headers=sender_auth,
                json={
                    "source_type": "note",
                    "source_id": str(source_id),
                    "responder_id": str(recipient.id),
                    "question": ask,
                },
            )
            assert response.status_code == 201
            return base + "/previews/" + response.json()["id"] + "/confirm"

        first = await review(path, source.id, asks[0])
        other = await review(
            f"/api/workspaces/{other_slug}/boards/{board.id}/decision-requests",
            note.id,
            asks[1],
        )

        async def fail_delivery(*args, **kwargs):
            raise RuntimeError("injected rollback")

        with monkeypatch.context() as patch:
            patch.setattr(NotificationRepository, "create", fail_delivery)
            with pytest.raises(RuntimeError, match="injected rollback"):
                await client.post(first, headers=sender_auth)
        admitted = await client.post(other, headers=sender_auth)
        assert admitted.status_code == 201
        assert (await client.post(first, headers=sender_auth)).status_code == 429
        async with sessions.begin() as db:
            q = await db.get(DecisionDelivery, UUID(admitted.json()["id"]))
            q.sent_at = utcnow() - timedelta(hours=24, seconds=1)
        assert (await client.post(first, headers=sender_auth)).status_code == 201
    finally:
        async with sessions.begin() as db:
            await db.execute(delete(Workspace).where(Workspace.slug == other_slug))


async def test_independent_occurrences_and_rewording_of_an_open_ask(decision_board):
    client, sessions, path, (person, sender, *_), source, _ = decision_board
    async with sessions.begin() as db:
        note = await db.get(Note, source.id)
        note.content = "First pilot: Ship now? Second pilot: Ship now?"
    headers = {"X-User-Email": sender.email}

    async def send(occurrence, question):
        preview = await client.post(
            path + "/previews",
            headers=headers,
            json={
                "source_type": "note",
                "source_id": str(source.id),
                "responder_id": str(person.id),
                "selection": "Ship now?",
                "occurrence": occurrence,
                "question": question,
            },
        )
        assert preview.status_code == 201, preview.text
        return await client.post(
            path + "/previews/" + preview.json()["id"] + "/confirm", headers=headers
        )

    first = await send(0, "Ship now?")
    assert first.status_code == 201
    assert (await send(0, "Ship this one today?")).status_code == 409
    second = await send(1, "Ship now?")
    assert second.status_code == 201 and second.json()["id"] != first.json()["id"]


async def test_removing_source_access_clears_an_open_question_and_pending_review(
    decision_board,
):
    client, sessions, path, (recipient, sender, *_), source, asks = decision_board
    headers = {"X-User-Email": sender.email}
    responder = {"X-User-Email": recipient.email}

    async def review(ask):
        response = await client.post(
            path + "/previews",
            headers=headers,
            json={
                "source_type": "note",
                "source_id": str(source.id),
                "responder_id": str(recipient.id),
                "question": ask,
            },
        )
        assert response.status_code == 201
        return path + "/previews/" + response.json()["id"] + "/confirm"

    confirmed = await review(asks[0])
    sent = await client.post(confirmed, headers=headers)
    assert sent.status_code == 201
    target = path + "/" + sent.json()["id"]
    waiting = await review(asks[1])
    count = "/api/me/resolution-center/question-count"
    assert (await client.get(count, headers=responder)).json() == {"count": 1}
    async with sessions.begin() as db:
        await db.execute(
            delete(WorkspaceMember).where(WorkspaceMember.user_id == recipient.id)
        )
    assert (await client.post(waiting, headers=headers)).status_code == 404
    assert (await client.post(confirmed, headers=headers)).status_code == 404
    assert (await client.get(count, headers=responder)).json() == {"count": 0}
    assert (await client.get("/api/me/resolution-center", headers=responder)).json()[
        "questions"
    ]["items"] == []
    assert (await client.get("/api/notifications", headers=responder)).json() == []
    assert (
        await client.post(
            target + "/response", headers=responder, json={"outcome": "declined"}
        )
    ).status_code in (403, 404)


async def test_requester_resolution_and_recipient_answer_compete_for_one_terminal_record(
    decision_board,
):
    client, _, base, (recipient, requester, peer, *_), source, questions = (
        decision_board
    )
    owner = {"x-user-email": requester.email}
    responder = {"x-user-email": recipient.email}
    review = await client.post(
        base + "/previews",
        headers=owner,
        json={
            "source_type": "note",
            "source_id": str(source.id),
            "responder_id": str(recipient.id),
            "question": questions[0],
        },
    )
    assert review.status_code == 201
    sent = await client.post(
        base + "/previews/" + review.json()["id"] + "/confirm", headers=owner
    )
    assert sent.status_code == 201
    detail = base + "/" + sent.json()["id"]
    outsider = await client.post(
        detail + "/resolve", headers={"x-user-email": peer.email}, json={}
    )
    assert outsider.status_code == 404
    resolved, answered = await asyncio.gather(
        client.post(detail + "/resolve", headers=owner, json={}),
        client.post(
            detail + "/response",
            headers=responder,
            json={"outcome": "answered", "answer": "Yes"},
        ),
    )
    assert sorted((resolved.status_code, answered.status_code)) == [200, 409]
    row = (await client.get(detail, headers=owner)).json()
    assert row == (await client.get(detail, headers=responder)).json()
    expected = (
        ("resolved", None) if resolved.status_code == 200 else ("answered", "Yes")
    )
    assert (row["outcome"], row["answer"]) == expected
    assert row["resolution_note"] is None
    for headers in (owner, responder):
        center = (await client.get("/api/me/resolution-center", headers=headers)).json()
        assert center["questions"]["total"] == center["sent_questions"]["total"] == 0
        assert center["question_history"]["total"] == 1
        (closed,) = center["question_history"]["items"]
        assert closed == {key: value for key, value in row.items() if value is not None}


async def agent_key(sessions, person):
    import hashlib
    import secrets

    from app.models.api_key import ApiKey

    raw = "vlr_" + secrets.token_urlsafe(32)
    async with sessions.begin() as db:
        db.add(
            ApiKey(
                user_id=person.id,
                name="Agent",
                key_hash=hashlib.sha256(raw.encode()).hexdigest(),
                key_prefix=raw[:8],
            )
        )
    return {"Authorization": f"Bearer {raw}"}


async def notified(sessions, recipient, source):
    async with sessions() as db:
        return sorted(
            str(question_id)
            for question_id in await db.scalars(
                select(Notification.entity_id).where(
                    Notification.recipient_user_id == recipient.id,
                    Notification.board_id == source.board_id,
                )
            )
        )


async def test_concurrent_agent_retries_send_one_request(decision_board):
    client, sessions, path, (recipient, sender, *_), source, questions = decision_board
    agent = await agent_key(sessions, sender)
    body = {
        "source_type": "note",
        "source_id": str(source.id),
        "responder": recipient.email,
        "question": questions[0],
        "client_request_id": str(uuid4()),
    }
    unkeyed = {key: value for key, value in body.items() if key != "client_request_id"}

    results = await asyncio.gather(
        *(client.post(path, headers=agent, json=body) for _ in range(3)),
        *(client.post(path, headers=agent, json=unkeyed) for _ in range(3)),
    )

    assert sorted(result.status_code for result in results) == [200] * 5 + [201]
    (request_id,) = {result.json()["id"] for result in results}
    assert await notified(sessions, recipient, source) == [request_id]


async def test_agent_and_person_compete_for_the_last_recipient_slot(decision_board):
    client, sessions, path, (recipient, *senders), source, questions = decision_board
    for i in range(RECIPIENT_LIMIT - 1):
        headers = {"X-User-Email": senders[i // PAIR_LIMIT].email}
        preview = await client.post(
            f"{path}/previews",
            headers=headers,
            json={
                "source_type": "note",
                "source_id": str(source.id),
                "responder_id": str(recipient.id),
                "question": questions[i],
            },
        )
        sent = await client.post(
            f"{path}/previews/{preview.json()['id']}/confirm", headers=headers
        )
        assert sent.status_code == 201, sent.text
    person, agent_owner = senders[-2:]
    preview = await client.post(
        f"{path}/previews",
        headers={"X-User-Email": person.email},
        json={
            "source_type": "note",
            "source_id": str(source.id),
            "responder_id": str(recipient.id),
            "question": questions[-2],
        },
    )
    agent = await agent_key(sessions, agent_owner)

    results = await asyncio.gather(
        client.post(
            f"{path}/previews/{preview.json()['id']}/confirm",
            headers={"X-User-Email": person.email},
        ),
        client.post(
            path,
            headers=agent,
            json={
                "source_type": "note",
                "source_id": str(source.id),
                "responder": str(recipient.id),
                "question": questions[-1],
            },
        ),
    )

    assert sorted(result.status_code for result in results) == [201, 429]
    assert len(await notified(sessions, recipient, source)) == RECIPIENT_LIMIT


async def test_one_request_id_raced_for_two_people_sends_one(decision_board):
    client, sessions, path, (first, sender, second, *_), source, asks = decision_board
    agent = await agent_key(sessions, sender)
    request_id = str(uuid4())

    results = await asyncio.gather(
        *(
            client.post(
                path,
                headers=agent,
                json={
                    "source_type": "note",
                    "source_id": str(source.id),
                    "responder": str(responder.id),
                    "question": asks[0],
                    "client_request_id": request_id,
                },
            )
            for responder in (first, second)
        )
    )

    assert sorted(result.status_code for result in results) == [201, 409]
    refused = next(result for result in results if result.status_code == 409)
    assert refused.json()["error_code"] == "client_request_conflict"
    assert len(
        await notified(sessions, first, source) + await notified(sessions, second, source)
    ) == 1
