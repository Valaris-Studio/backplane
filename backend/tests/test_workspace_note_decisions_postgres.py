# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import asyncio

import pytest
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError

from app.config import settings
from app.models.notes.note import Note
from app.models.shared_question import DecisionDelivery, SharedQuestion
from app.models.workspace import Workspace
from tests.test_decision_request_flood_guard_postgres import decision_board  # noqa: F401

pytestmark = [pytest.mark.slow, pytest.mark.timeout(45)]


async def test_mixed_note_scopes_compete_for_one_delivery_and_keep_their_real_source(
    decision_board,  # noqa: F811
    monkeypatch,
):
    client, sessions, board_path, (recipient, sender, *_), board_note, _ = (
        decision_board
    )
    async with sessions.begin() as db:
        slug = await db.scalar(
            select(Workspace.slug).where(Workspace.id == board_note.workspace_id)
        )
        workspace_note = Note(
            workspace_id=board_note.workspace_id,
            created_by=sender.id,
            title="Workspace decision",
            content="Ready?",
        )
        db.add(workspace_note)
        await db.flush()

    ws_path = f"/api/workspaces/{slug}/decision-requests"
    headers = {"X-User-Email": sender.email}

    async def preview(path, note):
        result = await client.post(
            path + "/previews",
            headers=headers,
            json={
                "source_type": "note",
                "source_id": str(note.id),
                "question": "Ready?",
                "responder_id": str(recipient.id),
            },
        )
        assert result.status_code == 201, result.text
        return f"{path}/previews/{result.json()['id']}/confirm"

    monkeypatch.setattr(settings, "DECISION_RECIPIENT_LIMIT", 1)
    board_confirm = await preview(board_path, board_note)
    workspace_confirm = await preview(ws_path, workspace_note)
    attempts = [board_confirm, workspace_confirm]
    results = await asyncio.gather(
        *(client.post(target, headers=headers) for target in attempts)
    )
    assert sorted(r.status_code for r in results) == [201, 429]
    winner = next(i for i, result in enumerate(results) if result.status_code == 201)
    replay = await client.post(attempts[winner], headers=headers)
    assert replay.json()["id"] == results[winner].json()["id"]
    async with sessions.begin() as db:
        charges = list(
            await db.scalars(
                select(DecisionDelivery.question_id).where(
                    DecisionDelivery.responder_id == recipient.id
                )
            )
        )
        assert list(map(str, charges)) == [replay.json()["id"]]
        with pytest.raises(IntegrityError, match="ck_shared_questions_workspace_note"):
            async with db.begin_nested():
                await db.execute(
                    update(SharedQuestion)
                    .where(SharedQuestion.source_id == workspace_note.id)
                    .values(source_type="card")
                )
