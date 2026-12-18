# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""PostgreSQL rejects NUL in both event JSONB and the text derived from it."""

from copy import deepcopy

import pytest
from sqlalchemy import select

from app.models.agent_session import AgentSessionCapture, AgentSessionEvent
from app.schemas.beacon import canonical_json
from tests.rich_capture import declaration, rich_record, sha256
from tests.test_companion_ingest import record
from tests.test_session_content_postgres import (
    pg as capture_postgres_fixture,
    post_batch,
)
from tests.test_session_search import exact_match, search

pg = capture_postgres_fixture
pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("content_storage")]


def tool_result(output):
    return {
        "timestamp": "2026-10-08T14:01:00Z",
        "event": {"action": "tool.completed"},
        "harness": {"name": "codex_desktop"},
        "raw": {"attributes": {"event.name": "codex.tool_result", "output": output}},
    }


async def test_codex_output_nul_does_not_block_batch_or_change_replay_identity(pg):
    event = tool_result("a\x00b" + "\x00" * 31)
    event["extra"] = [{"key\x00": [12, True, None, "x\x00y", r"\u0000"]}]
    batch = [
        record(
            [item], pg["mapping_id"], harness="codex_desktop", collection_method="otlp"
        )
        for item in [tool_result("before"), event, tool_result("after")]
    ]
    first = await post_batch(pg, batch)
    assert first["acknowledged"] == [item["capture_id"] for item in batch]
    assert first["rejected"] == []
    assert await post_batch(pg, batch) == first

    async with pg["factory"].begin() as db:
        rows = (
            await db.scalars(
                select(AgentSessionEvent).where(
                    AgentSessionEvent.capture_id.in_(first["acknowledged"])
                )
            )
        ).all()
        assert len(rows) == 3
        row = next(row for row in rows if row.capture_id == batch[1]["capture_id"])
        assert row.event_id == sha256(canonical_json(event).encode())
        assert row.event["raw"]["attributes"]["output"] == "a\ufffdb" + "\ufffd" * 31
        assert row.event["extra"] == [
            {"key\ufffd": [12, True, None, "x\ufffdy", r"\u0000"]}
        ]
        receipt = await db.scalar(
            select(AgentSessionCapture).where(
                AgentSessionCapture.capture_id == row.capture_id
            )
        )
        assert receipt.content_hash == sha256(canonical_json(batch[1]).encode())

    changed = deepcopy(batch[1])
    changed["events"][0]["raw"]["attributes"]["output"] = "a\ufffdb" + "\ufffd" * 31
    conflict = await post_batch(pg, [changed])
    assert conflict["rejected"] == [
        {"capture_id": changed["capture_id"], "reason": "conflict"}
    ]


async def test_event_nul_is_safe_for_promoted_columns_and_search_but_body_is_exact(pg):
    event = tool_result("ok")
    event["tool"] = {"name": "cat\x00file", "output": "start\x00needle"}
    body = b"body\x00end"
    item = rich_record(pg["mapping_id"], [declaration(body)], events=[event])
    result = await post_batch(pg, [item])
    assert result["acknowledged"] == [item["capture_id"]]
    async with pg["factory"].begin() as db:
        row = await db.scalar(
            select(AgentSessionEvent).where(
                AgentSessionEvent.capture_id == item["capture_id"]
            )
        )
        assert row.tool_name == "cat\ufffdfile"
        path = f"/api/workspaces/{pg['slug']}/sessions/{row.session_id}"
    [match] = (await search(pg["client"], path, "needle"))["items"]
    assert match["field"] == "tool.output"
    exact_match(match, "start\ufffdneedle", "needle")
    content_id = result["contents"][0]["content_id"]
    read = await pg["client"].get(f"{path}/contents/{content_id}/body")
    assert read.json()["text"].encode() == body


async def test_nul_key_collision_does_not_overwrite_another_field_or_block_batch(pg):
    event = tool_result("ok")
    event["extra"] = {"a\x00": 1, "a\ufffd": 2}
    invalid = record([event], pg["mapping_id"])
    good = record([tool_result("after")], pg["mapping_id"])
    result = await post_batch(pg, [invalid, good])
    assert result["acknowledged"] == [good["capture_id"]]
    assert result["rejected"] == [
        {"capture_id": invalid["capture_id"], "reason": "invalid"}
    ]


async def test_unstorable_identifiers_only_reject_their_own_records(pg):
    bad_session = record(
        [tool_result("ok")], pg["mapping_id"], native_session_id="bad\x00"
    )
    bad_event = record([tool_result("ok")], pg["mapping_id"])
    bad_event["events"][0]["event"]["id"] = "bad\x00"
    bad_content = rich_record(
        pg["mapping_id"], [declaration(b"text", event_id="bad\x00")], events=[]
    )
    good = record([tool_result("ok")], pg["mapping_id"])
    result = await post_batch(pg, [bad_session, bad_event, bad_content, good])
    assert result["acknowledged"] == [good["capture_id"]]
    assert result["rejected"] == [
        {"capture_id": item["capture_id"], "reason": "invalid"}
        for item in (bad_session, bad_event, bad_content)
    ]
    assert result["contents"] == []
