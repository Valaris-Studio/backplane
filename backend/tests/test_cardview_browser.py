# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import os
from datetime import timedelta

import pytest

from app.models.kanban.board import Board
from app.models.shared_question import SharedQuestion
from app.models.workspace import Workspace
from app.utils import utcnow
from tests.mcp_oauth.test_delegated_resolution_center import card_on, workspace_note
from tests.routers.test_resolution_center_transport import browser_flow, serve
from tests.test_decision_request_flood_guard_postgres import decision_board  # noqa: F401


@pytest.mark.slow
@pytest.mark.timeout(130)
async def test_card_panels_and_participant_source_history(decision_board, tmp_path):  # noqa: F811
    if not os.environ.get("DREQ_TEST_BROWSER"):
        pytest.skip("requires local Chromium and a disposable migrated database")
    client, sessions, path, (recipient, sender, peer, *_), note, _ = decision_board
    async with sessions.begin() as db:
        board = await db.get(Board, note.board_id)
        space = await db.get(Workspace, note.workspace_id)
        card = await card_on(db, board, sender, "Revisar los criterios de aceptación.")
        card.title = "Preparar la guía de entrega"
        workspace_source = await workspace_note(db, space, sender)
        # Historical rows span two pages. Every question was closed days ago.
        start = utcnow() - timedelta(days=70)
        for source, scope, kind, size in (
            (card, board.id, "card", 51),
            (note, board.id, "note", 2),
            (workspace_source, None, "note", 2),
        ):
            for index in range(size):
                sent = start + timedelta(days=index)
                db.add(
                    SharedQuestion(
                        source_id=source.id,
                        source_type=kind,
                        workspace_id=space.id,
                        board_id=scope,
                        sender_id=sender.id,
                        responder_id=recipient.id,
                        question=f"¿Publicamos la revisión {index + 1}?",
                        anchor_key=str(index),
                        source_revision="fixture",
                        sent_at=sent,
                        expires_at=sent + timedelta(hours=1),
                        responded_at=sent + timedelta(minutes=10),
                        outcome="answered",
                        answer=f"Revisión {index + 1} aprobada.",
                    )
                )
    async with serve(client._transport.app) as url:
        await browser_flow(
            tmp_path,
            url,
            {
                "slug": path.split("/")[3],
                "board": str(board.id),
                "card": str(card.id),
                "note": str(note.id),
                "workspaceNote": str(workspace_source.id),
                "sender": sender.email,
                "peer": peer.email,
            },
            spec="cardview.live.spec.ts",
        )
