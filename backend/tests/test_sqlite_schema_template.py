# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid

import pytest
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine

from app import database
from app.models.base import Base
from app.models.session_search import SessionSearchSource
from app.models.user import User
from app.models.workspace import Workspace
from tests.rich_capture import declare_and_upload, enroll_rich


async def schema_objects(engine):
    async with engine.connect() as connection:
        return (
            await connection.exec_driver_sql(
                "SELECT type, name, tbl_name, sql FROM sqlite_schema ORDER BY type, name"
            )
        ).all()


async def test_new_connection_restores_the_schema_without_issuing_ddl(db_engine):
    # Force a new physical connection, even when other tests have already
    # materialized this worker's schema.
    async with db_engine.connect() as connection:
        await connection.exec_driver_sql("SELECT 1 FROM users")
    await db_engine.dispose()

    @event.listens_for(db_engine.sync_engine, "before_cursor_execute")
    def forbid_ddl(conn, cursor, statement, parameters, context, executemany):
        assert not statement.lstrip().upper().startswith("CREATE "), statement

    async with db_engine.connect() as connection:
        assert await connection.scalar(text("SELECT count(*) FROM users")) == 0


async def test_schema_copy_preserves_metadata_and_all_sqlite_objects(db_engine):
    reference = create_async_engine("sqlite+aiosqlite:///:memory:")
    try:
        async with reference.begin() as connection:
            await connection.exec_driver_sql("PRAGMA foreign_keys=ON")
            await connection.run_sync(Base.metadata.create_all)
        objects = await schema_objects(db_engine)
        assert objects == await schema_objects(reference)
        assert set(Base.metadata.tables) <= {
            row.name for row in objects if row.type == "table"
        }
    finally:
        await reference.dispose()


async def test_schema_copy_starts_empty(db_engine):
    async with db_engine.connect() as connection:
        for table in Base.metadata.tables.values():
            query = select(1).select_from(table).limit(1)
            assert await connection.scalar(query) is None, table.name


async def test_schema_copies_isolate_committed_rows(
    db_engine, sqlite_engine_factory, monkeypatch
):
    def forbid_another_schema_build(*args, **kwargs):
        pytest.fail("Creating a second test database rebuilt the worker schema")

    monkeypatch.setattr(Base.metadata, "create_all", forbid_another_schema_build)
    # Keep both engines alive to catch an accidentally shared StaticPool, even
    # when xdist puts each test in this module on a different worker.
    other_engine = sqlite_engine_factory()
    copies = ((db_engine, "first@example.test"), (other_engine, "second@example.test"))
    try:
        for engine, email in copies:
            async with engine.begin() as connection:
                assert (await connection.execute(select(User.email))).all() == []
                await connection.execute(
                    User.__table__.insert().values(email=email, name="Fixture")
                )

        for engine, email in copies:
            async with engine.connect() as connection:
                assert (await connection.scalars(select(User.email))).all() == [email]
    finally:
        await other_engine.dispose()


async def test_schema_copy_enforces_foreign_keys(db_engine):
    async with db_engine.begin() as connection:
        assert await connection.scalar(text("PRAGMA foreign_keys")) == 1
        with pytest.raises(IntegrityError, match="FOREIGN KEY constraint failed"):
            await connection.execute(
                Workspace.__table__.insert().values(
                    name="Orphan", slug="orphan", created_by=uuid.uuid4()
                )
            )


async def test_post_commit_indexer_writes_to_the_test_database(
    http_app_factory,
    client,
    db_engine,
    db_session,
    test_workspace,
    test_board,
    content_storage,
):
    assert database.async_session.kw["bind"] is db_engine
    capture = await enroll_rich(client, client, db_session, test_workspace, test_board)
    await db_session.commit()

    # A real request commits before its background processor opens new sessions.
    async with AsyncClient(
        transport=ASGITransport(app=http_app_factory()), base_url="http://test"
    ) as device:
        uploaded = await declare_and_upload(
            device, capture, b"private index fixture " * 1000
        )

    assert uploaded["state"]["state"] == "available"
    content_id = uuid.UUID(uploaded["ack"]["content_id"])
    assert (
        await db_session.scalar(
            select(SessionSearchSource.status).where(
                SessionSearchSource.content_id == content_id
            )
        )
        == "indexed"
    )
