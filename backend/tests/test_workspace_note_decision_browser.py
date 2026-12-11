# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import json
import os

import pytest

from app.models.notes.note import Note
from tests.routers.test_resolution_center_transport import browser_flow, serve
from tests.test_decision_request_flood_guard_postgres import decision_board  # noqa: F401


@pytest.mark.slow
@pytest.mark.timeout(130)
@pytest.mark.parametrize("locale", ["en", "es", "pt-BR"])
async def test_workspace_note_request_from_editor_to_bell_and_history(
    decision_board,  # noqa: F811 — shared disposable PostgreSQL fixture
    tmp_path,
    locale,
):
    if not os.environ.get("DREQ_TEST_BROWSER"):
        pytest.skip("Set DREQ_TEST_BROWSER for the local Chromium qualification")
    client, sessions, path, (responder, sender, peer, *_), board_note, _ = (
        decision_board
    )
    ask = "Publish the workspace guide?"
    async with sessions.begin() as db:
        note = Note(
            workspace_id=board_note.workspace_id,
            created_by=sender.id,
            title="Workspace guide",
            content=json.dumps(
                {
                    "type": "doc",
                    "content": [
                        {
                            "type": "paragraph",
                            "content": [
                                {
                                    "type": "mention",
                                    "attrs": {
                                        "id": str(responder.id),
                                        "label": responder.name,
                                    },
                                },
                                {"type": "text", "text": ", " + ask},
                            ],
                        }
                    ],
                }
            ),
        )
        db.add(note)
        await db.flush()
    async with serve(client._transport.app) as url:
        await browser_flow(
            tmp_path,
            url,
            {
                "locale": locale,
                "slug": path.split("/")[3],
                "ask": ask,
                "title": note.title,
                "note": str(note.id),
                "sender": sender.email,
                "recipient": responder.email,
                "recipientName": responder.name,
                "peer": peer.email,
            },
            spec="workspace-note-decisions.live.spec.ts",
        )
