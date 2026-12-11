# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import html
from datetime import datetime, timezone

_CHAT_FIELDS = {
    "approval": ("category", "status", "approval_id"),
    "execution": ("status", "execution_id", "card_id"),
    "agent": ("liveness", "is_active", "agent_id"),
    "config": ("entity", "action", "entity_id"),
    "cost": ("current_usd", "threshold_usd", "action"),
}


def _chat_detail(event: str, payload: dict) -> str:
    if event == "webhook.test":
        return "This is a test message from your Backplane workspace."
    for field in ("summary", "title"):
        value = payload.get(field)
        if isinstance(value, str) and value.strip():
            return value.strip()[:500]
    keys = _CHAT_FIELDS.get(event.partition(".")[0], ("entity_id",))
    return " · ".join(
        f"{key.replace('_', ' ').capitalize()}: {str(payload[key])[:100]}"
        for key in keys
        if payload.get(key) is not None and isinstance(payload[key], (str, int, float))
    )


def delivery_payload(payload_format: str, event: str, payload: dict) -> dict:
    if payload_format == "generic":
        return {
            "event": event,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "payload": payload,
        }

    event_name = event.removeprefix("activity.").replace(".", " ").replace("_", " ")
    title = f"Backplane · {event_name.capitalize()}"
    detail = _chat_detail(event, payload)
    if payload_format == "slack":
        text = "\n".join(filter(None, (title, detail)))
        return {
            "text": html.escape(text, quote=False),
            "mrkdwn": False,
            "unfurl_links": False,
            "unfurl_media": False,
        }
    if payload_format != "teams":
        raise ValueError("Unknown webhook payload format")

    blocks = [{"type": "TextBlock", "text": title, "weight": "Bolder", "wrap": True}]
    if detail:
        # TextRun renders user-supplied card and note titles as literal text.
        blocks.append(
            {"type": "RichTextBlock", "inlines": [{"type": "TextRun", "text": detail}]}
        )
    return {
        "type": "message",
        "attachments": [
            {
                "contentType": "application/vnd.microsoft.card.adaptive",
                "contentUrl": None,
                "content": {
                    "$schema": "http://adaptivecards.io/schemas/adaptive-card.json",
                    "type": "AdaptiveCard",
                    "version": "1.2",
                    "body": blocks,
                },
            }
        ],
    }
