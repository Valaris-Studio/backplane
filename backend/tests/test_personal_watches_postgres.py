# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Set WATCH_TEST_DATABASE_URL to a disposable PostgreSQL database migrated to head."""

import asyncio
import os
from uuid import uuid4

import pytest
from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine

from app.core.auth import current_authentication_method
from app.models.notes.note import Note
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember
from tests.services.test_personal_briefing import delivered_mention

pytestmark = pytest.mark.slow


@pytest.fixture
async def watch_database():
    url = os.environ.get("WATCH_TEST_DATABASE_URL")
    if not url:
        pytest.skip("requires disposable migrated PostgreSQL WATCH_TEST_DATABASE_URL")
    engine = create_async_engine(url, hide_parameters=True)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    identifier = uuid4().hex
    async with sessions.begin() as db:
        owner = User(name="Owner", email=f"watch-owner-{identifier}@example.test")
        author = User(name="Author", email=f"watch-author-{identifier}@example.test")
        db.add_all([owner, author])
        await db.flush()
        workspace = Workspace(
            name="Synthetic", slug=f"watch-{identifier}", created_by=author.id
        )
        db.add(workspace)
        await db.flush()
        note = Note(
            workspace_id=workspace.id,
            title="Synthetic",
            content="Choose VM versions.",
            created_by=author.id,
        )
        db.add_all(
            [
                note,
                WorkspaceMember(
                    user_id=owner.id, workspace_id=workspace.id, role="member"
                ),
            ]
        )
        await db.flush()
        notification = delivered_mention(owner, note)
        db.add(notification)
        await db.flush()
    auth = current_authentication_method.set("session")
    try:
        yield sessions, owner, notification.id
    finally:
        current_authentication_method.reset(auth)
        async with sessions.begin() as db:
            await db.execute(delete(Workspace).where(Workspace.id == workspace.id))
            await db.execute(delete(User).where(User.id.in_([owner.id, author.id])))
        await engine.dispose()


@pytest.mark.parametrize(
    "first_rolls_back,same_retry_key", [(False, True), (False, False), (True, True)]
)
async def test_uncommitted_duplicate_selection_converges(
    watch_database, first_rolls_back, same_retry_key
):
    from app.models.personal_watch import PersonalWatch
    from app.schemas.personal_watches import WatchCreate
    from app.services.personal_watches import PersonalWatchService

    sessions, owner, notification = watch_database
    async with sessions.begin() as db:
        source = await PersonalWatchService(db).source(owner, notification)
    payload = WatchCreate(
        notification_id=notification,
        source_revision=source.source_revision,
        selection="Choose VM versions.",
        label="Pilot",
        client_request_id=uuid4(),
    )
    other = (
        payload
        if same_retry_key
        else payload.model_copy(update={"client_request_id": uuid4()})
    )
    contender_pid = asyncio.get_running_loop().create_future()

    async def second_connection():
        async with sessions.begin() as contender:
            contender_pid.set_result(
                await contender.scalar(text("SELECT pg_backend_pid()"))
            )
            return await PersonalWatchService(contender).create(owner, other)

    async with sessions() as first:
        first_pid = await first.scalar(text("SELECT pg_backend_pid()"))
        earlier = await PersonalWatchService(first).create(owner, payload)
        runner = asyncio.create_task(second_connection())
        try:
            async with asyncio.timeout(8):
                pid = await contender_pid
                async with sessions() as observer:
                    while first_pid not in await observer.scalar(
                        text("SELECT pg_blocking_pids(:pid)"), {"pid": pid}
                    ):
                        if runner.done():
                            await runner
                            pytest.fail(
                                "Second insert completed before the outer transaction finished"
                            )
                        await asyncio.sleep(0.01)
            if first_rolls_back:
                await first.rollback()
            else:
                await first.commit()
            later = await runner
        finally:
            if not runner.done():
                await first.rollback()
                runner.cancel()
                await asyncio.gather(runner, return_exceptions=True)

    async with sessions.begin() as reader:
        service = PersonalWatchService(reader)
        page = await service.list(owner)
        assert [item.id for item in page.items] == [later.id]
        if not first_rolls_back:
            assert earlier.id == later.id
        # Both client payloads, including a retried aborted first request,
        # resolve to the committed selection.
        assert (await service.create(owner, payload)).id == later.id
        assert (await service.create(owner, other)).id == later.id
        await reader.execute(delete(User).where(User.id == owner.id))
        assert (
            await reader.scalar(
                select(func.count())
                .select_from(PersonalWatch)
                .where(PersonalWatch.id == later.id)
            )
            == 0
        )


async def test_concurrent_edits_check_only_changed_fields_atomically(watch_database):
    from app.exceptions import ConflictError
    from app.schemas.personal_watches import WatchCreate, WatchUpdate
    from app.services.personal_watches import PersonalWatchService

    sessions, owner, notification = watch_database
    async with sessions.begin() as db:
        service = PersonalWatchService(db)
        source = await service.source(owner, notification)
        watch = await service.create(
            owner,
            WatchCreate(
                notification_id=notification,
                source_revision=source.source_revision,
                selection="Choose VM versions.",
                label="Initial",
            ),
        )

    async def edit(**fields):
        try:
            async with sessions.begin() as db:
                await PersonalWatchService(db).update(
                    owner, watch.id, WatchUpdate(**fields)
                )
            return "saved"
        except ConflictError:
            return "conflict"

    assert sorted(
        await asyncio.gather(
            edit(label="Laptop", expected_label="Initial"),
            edit(label="Mobile", expected_label="Initial"),
            edit(annotation="Private", expected_annotation=None),
        )
    ) == ["conflict", "saved", "saved"]
    async with sessions.begin() as db:
        saved = await PersonalWatchService(db).get(owner, watch.id)
        assert saved.label in {"Laptop", "Mobile"} and saved.annotation == "Private"
