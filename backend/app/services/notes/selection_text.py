# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import json
import re
from html import unescape

from app.services.notes.content_normalizer import normalize_note_content
from app.services.notes.content_serializer import prosemirror_to_markdown

# Legacy card descriptions follow parseContent in frontend/src/lib/editor-utils.ts.
_HTML_TAG = re.compile(r"</?[a-z].*?>", re.IGNORECASE | re.DOTALL)
_MARKDOWN_HINT = re.compile(
    r"^\s*(?:#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```|---\s*$|\[[^\]]+\]\([^)]+\)|\|.*\|)"
    r"|\*\*[^*]+\*\*|`[^`]+`",
    re.MULTILINE,
)


def editor_selection_text(content: str | None) -> str:
    """Match the editor's ProseMirror textBetween projection for anchoring a selection."""
    if not content:
        return ""
    try:
        doc = json.loads(content)
    except (TypeError, ValueError):
        doc = None
    if not isinstance(doc, dict) or doc.get("type") != "doc":
        if _HTML_TAG.search(content):
            return " ".join(unescape(prosemirror_to_markdown(content)).split())
        if not _MARKDOWN_HINT.search(content):
            return " ".join(content.split())
        doc = json.loads(normalize_note_content(content))
    parts: list[str] = []

    def collect(node: dict) -> None:
        kind = node.get("type")
        if kind == "text":
            text = node.get("text")
            if isinstance(text, str):
                parts.append(text)
        elif kind == "mention":
            attrs = node.get("attrs") or {}
            label = attrs.get("label") if isinstance(attrs, dict) else ""
            parts.append("@" + (label if isinstance(label, str) else ""))
        elif kind == "hardBreak":
            parts.append("\n")
        else:
            if kind in {"paragraph", "heading", "codeBlock"}:
                parts.append("\n")
            children = node.get("content")
            if isinstance(children, list):
                for child in children:
                    if isinstance(child, dict):
                        collect(child)

    collect(doc)
    return " ".join("".join(parts).split())
