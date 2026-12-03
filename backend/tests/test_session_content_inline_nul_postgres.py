# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Inline NUL bodies on a disposable PostgreSQL, including durable retries."""

import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import func, select, update

from app.database import get_db
from app.main import create_app
from app.models.agent_session import AgentSessionContent
from app.models.companion import CompanionProjectMapping
from app.models.session_search import SessionSearchSource
from app.services.session_retention import SessionRetentionService
from app.services.storage.session_content import content_store, stored
from tests.rich_capture import declaration, sha256
from tests.test_session_content_postgres import (
    installation_bytes,
    pg as capture_postgres_fixture,
    post_batch,
    session_record,
)
from tests.test_session_search import exact_match, search

pg = capture_postgres_fixture
pytestmark = [pytest.mark.slow, pytest.mark.usefixtures("content_storage")]


@pytest.mark.parametrize(
    "body", [b"\x00after", "前🙂 before\x00after".encode(), b"x" * 2048 + b"\x00after"]
)
async def test_inline_nul_body_preserves_bytes_search_and_replay(pg, body):
    normal = b"ordinary neighbor"
    record = session_record(pg, "inline-nul", [declaration(body), declaration(normal)])
    first = await post_batch(pg, [record])
    assert first["acknowledged"] == [record["capture_id"]]
    assert first["rejected"] == []
    assert [ack["outcome"] for ack in first["contents"]] == ["available", "available"]
    content_id = uuid.UUID(first["contents"][0]["content_id"])
    async with pg["factory"].begin() as db:
        content = await db.get(AgentSessionContent, content_id)
        assert content.inline_text is None
        assert content.byte_count == len(body)
        assert content.sha256 == sha256(body)
        assert content.delivery == "inline"
        assert content.coverage == "captured"
        key = content.storage_key
        path = f"/api/workspaces/{pg['slug']}/sessions/{content.session_id}/contents"
        source = await db.scalar(
            select(SessionSearchSource).where(
                SessionSearchSource.content_id == content_id
            )
        )
        assert source.status == "indexed"
        assert source.source_digest == sha256(body)
        assert source.chunk_count > 0
    assert await stored(content_store().read, key) == body
    read = await pg["client"].get(f"{path}/{content_id}/body")
    assert read.status_code == 200, read.text
    assert read.json()["text"].encode() == body
    page = await search(pg["client"], path.removesuffix("/contents"), "after")
    [match] = page["items"]
    assert match["content_id"] == str(content_id)
    exact_match(match, body.decode(), "after")
    listed = await pg["client"].get(path)
    item = next(
        item for item in listed.json()["items"] if item["id"] == str(content_id)
    )
    assert item["preview"]["text"] == body[:2048].split(b"\x00", 1)[0].decode()
    assert item["preview"]["truncated"] is True
    assert await installation_bytes(pg) == len(body) + len(normal)
    replay = await post_batch(pg, [record])
    assert replay == first
    assert await installation_bytes(pg) == len(body) + len(normal)
    async with pg["factory"].begin() as db:
        assert (
            await db.scalar(
                select(func.count())
                .select_from(AgentSessionContent)
                .where(AgentSessionContent.installation_id == pg["installation_id"])
            )
            == 2
        )

    deleted = await pg["client"].delete(path.removesuffix("/contents"))
    assert deleted.status_code == 204
    await SessionRetentionService(pg["factory"]).run_purge()
    assert await stored(content_store().stat, key) is None
    assert await installation_bytes(pg) == 0


async def test_inline_nul_storage_failure_keeps_batch_retryable(pg, monkeypatch):
    body = b"before\x00after"
    record = session_record(pg, "retry-nul", [declaration(body)])
    store = content_store()
    original_put = store.put

    def unavailable(*_args):
        raise OSError("synthetic storage outage")

    monkeypatch.setattr(store, "put", unavailable)
    response = await pg["client"].post(
        "/api/companion/ingest", json={"records": [record]}, headers=pg["headers"]
    )
    assert response.status_code == 503, response.text
    assert await installation_bytes(pg) == 0
    async with pg["factory"].begin() as db:
        assert (
            await db.scalar(
                select(func.count())
                .select_from(AgentSessionContent)
                .where(AgentSessionContent.installation_id == pg["installation_id"])
            )
            == 0
        )
    monkeypatch.setattr(store, "put", original_put)
    result = await post_batch(pg, [record])
    assert result["contents"][0]["outcome"] == "available"
    assert await installation_bytes(pg) == len(body)


async def test_inline_nul_commit_failure_does_not_acknowledge_or_double_count(pg):
    body = b"before\x00after"
    record = session_record(pg, "commit-nul", [declaration(body)])
    reached_commit = []
    app = create_app()

    async def fail_commit():
        async with pg["factory"]() as db:
            try:
                yield db
                reached_commit.append(True)
                raise RuntimeError("synthetic commit failure")
            finally:
                await db.rollback()

    app.dependency_overrides[get_db] = fail_commit
    async with AsyncClient(
        transport=ASGITransport(app, raise_app_exceptions=False), base_url="http://test"
    ) as client:
        response = await client.post(
            "/api/companion/ingest", json={"records": [record]}, headers=pg["headers"]
        )
    assert response.status_code == 500
    assert reached_commit == [True]
    assert await installation_bytes(pg) == 0
    result = await post_batch(pg, [record])
    assert result["contents"][0]["outcome"] == "available"
    assert await installation_bytes(pg) == len(body)


async def test_inline_nul_withheld_by_policy_never_writes_body(pg, monkeypatch):
    async with pg["factory"].begin() as db:
        await db.execute(
            update(CompanionProjectMapping)
            .where(CompanionProjectMapping.id == pg["mapping_id"])
            .values(content_level="full")
        )

    def unexpected_write(*_args):
        pytest.fail("withheld content reached object storage")

    monkeypatch.setattr(content_store(), "put", unexpected_write)
    result = await post_batch(
        pg, [session_record(pg, "withheld-nul", [declaration(b"before\x00after")])]
    )
    [ack] = result["contents"]
    assert ack["outcome"] == "recorded"
    assert ack["coverage"] == "withheld_by_policy"
    assert await installation_bytes(pg) == 0
