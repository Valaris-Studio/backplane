# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import json

import pytest

from app.services.notes.selection_text import editor_selection_text


@pytest.mark.parametrize(
    ("stored", "expected"),
    [
        ("Leave _this_ here.", "Leave _this_ here."),
        (">= 2 workers?", ">= 2 workers?"),
        ("> 2 workers?", "2 workers?"),
        ("**Ship** the note?", "Ship the note?"),
        ("<strong>Ship</strong>!<br>Then &amp; now.", "Ship! Then & now."),
    ],
)
def test_legacy_text_anchors_follow_the_editor(stored, expected):
    assert editor_selection_text(stored) == expected


def test_incomplete_stored_nodes_expose_only_displayable_text():
    content = json.dumps(
        {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [
                        {"type": "mention", "attrs": {"label": 17}},
                        {"type": "text"},
                        {"type": "text", "text": ", approved?"},
                    ],
                },
                {"type": "paragraph", "content": 12},
            ],
        }
    )
    assert editor_selection_text(content) == "@, approved?"
