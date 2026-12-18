# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later
# ruff: noqa: F811 — scope_client and world are imported pytest fixtures.
"""A new request consumes the same delivery budget across all source boards."""

from datetime import datetime, timedelta
from uuid import uuid4

import pytest
from sqlalchemy import func, select

from app.config import settings
from app.models.kanban.board import Board
from app.models.notes.note import Note
from app.models.shared_question import (
    DecisionDelivery,
    DecisionSendReceipt,
    SharedQuestion,
)
from app.models.user import User
from app.services import shared_questions
from tests.routers.test_agent_decision_requests import (
    ask,
    delivered_to,
    join,
    named_key,
    signed_in,
    world,  # noqa: F401
)
from tests.routers.test_personal_briefing import scope_client  # noqa: F401

START = datetime(2030, 1, 1, 9)


async def make_source(db, workspace, author, label):
    board = Board(
        workspace_id=workspace.id, name=label, slug=label, created_by=author.id
    )
    db.add(board)
    await db.flush()
    note = Note(
        workspace_id=workspace.id,
        board_id=board.id,
        title=label,
        content="Review the synthetic delivery plan.",
        created_by=author.id,
    )
    db.add(note)
    await db.flush()
    url = f"/api/workspaces/{workspace.slug}/boards/{board.id}/decision-requests"
    return url, str(note.id)


def payload(world, source, number):
    return ask(
        world,
        source_type="note",
        source_id=source,
        question=f"Confirm option {number}?",
        client_request_id=str(uuid4()),
    )


async def footprint(db, recipient):
    result = []
    for model in (SharedQuestion, DecisionDelivery, DecisionSendReceipt):
        result.append(await db.scalar(select(func.count()).select_from(model)))
    result.append(await delivered_to(db, recipient))
    return tuple(result)


def rejected(response):
    assert response.status_code == 429, response.text
    assert response.json()["error_code"] == "decision_limit_reached"
    assert response.json()["detail"] == "Request was not sent. Try later."
    assert "no-store" in response.headers["cache-control"]
    assert "retry-after" not in response.headers
    assert not response.json().get("error_params")


@pytest.mark.parametrize("pair_limit", [3, 6])
async def test_distinct_notes_across_three_boards(
    scope_client, db_session, test_workspace, world, monkeypatch, pair_limit
):
    monkeypatch.setattr(settings, "DECISION_PAIR_LIMIT", pair_limit)
    monkeypatch.setattr(settings, "DECISION_RECIPIENT_LIMIT", 12)
    now = START
    monkeypatch.setattr(shared_questions, "utcnow", lambda: now)
    boards = [
        await make_source(db_session, test_workspace, world["owner"], label)
        for label in ("alpha", "beta", "gamma")
    ]
    agent, recipient = world["agent"], world["colleague"]
    delivered = []
    for i in range(pair_limit):
        now = START + timedelta(minutes=i)
        path, source = boards[min(i // 2, 2)]
        data = payload(world, source, i)
        response = await scope_client.post(path, headers=agent, json=data)
        assert response.status_code == 201, response.text
        delivered.append((path, data, response.json()["id"]))
    path, source = boards[2]
    next_request = payload(world, source, pair_limit)
    full = (pair_limit,) * 4
    assert await footprint(db_session, recipient) == full
    rejected(await scope_client.post(path, headers=agent, json=next_request))
    assert await footprint(db_session, recipient) == full
    if pair_limit == 3:
        assert (await scope_client.get(path, headers=agent)).json()["items"] == []
    first_path, data, question_id = delivered[0]
    closed = await scope_client.post(
        f"{first_path}/{question_id}/response",
        headers=signed_in(recipient),
        json={"outcome": "declined"},
    )
    assert closed.status_code == 200
    replay = await scope_client.post(first_path, headers=agent, json=data)
    assert replay.status_code == 200 and replay.json()["id"] == question_id
    assert replay.json()["delivery"] == "already_sent"
    conflict = await scope_client.post(
        first_path, headers=agent, json={**data, "question": "Different payload?"}
    )
    assert conflict.status_code == 409
    now = START + timedelta(hours=24) - timedelta(microseconds=1)
    rejected(await scope_client.post(path, headers=agent, json=next_request))
    assert await footprint(db_session, recipient) == full
    now = START + timedelta(hours=24)
    accepted = await scope_client.post(path, headers=agent, json=next_request)
    assert accepted.status_code == 201, accepted.text
    assert await footprint(db_session, recipient) == (
        pair_limit + 1,
        pair_limit,
        pair_limit + 1,
        pair_limit + 1,
    )


async def test_recipient_limit_alone_returns_same_public_error(
    scope_client, db_session, test_workspace, world, monkeypatch
):
    monkeypatch.setattr(settings, "DECISION_PAIR_LIMIT", 3)
    monkeypatch.setattr(settings, "DECISION_RECIPIENT_LIMIT", 12)
    monkeypatch.setattr(shared_questions, "utcnow", lambda: START)
    path, source = await make_source(
        db_session, test_workspace, world["owner"], "delta"
    )
    for i in range(4):
        person = User(email=f"person{i}@example.test", name=f"Person {i}")
        db_session.add(person)
        await db_session.flush()
        await join(db_session, test_workspace, person)
        _, headers = await named_key(db_session, person)
        for j in range(3):
            sent = await scope_client.post(
                path, headers=headers, json=payload(world, source, 3 * i + j)
            )
            assert sent.status_code == 201, sent.text
    rejected(
        await scope_client.post(
            path, headers=world["agent"], json=payload(world, source, 13)
        )
    )
    assert await footprint(db_session, world["colleague"]) == (12, 12, 12, 12)
