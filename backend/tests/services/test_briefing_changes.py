# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import datetime

from app.core.auth import current_authentication_method
from app.models.activity import Activity
from app.models.workspace import Workspace, WorkspaceMember
from app.schemas.personal_briefing import BriefingQuery
from app.services.personal_briefing import PersonalBriefingService


async def test_workspace_pages_keep_quiet_workspace_and_drill_through_tied_events(
    db_session,
    test_user,
    test_workspace,
):
    quiet = Workspace(name="Quiet", slug="quiet", created_by=test_user.id)
    db_session.add(quiet)
    await db_session.flush()
    db_session.add(
        WorkspaceMember(workspace_id=quiet.id, user_id=test_user.id, role="member")
    )
    events = [
        Activity(
            workspace_id=space.id,
            entity_type="workspace",
            entity_id=space.id,
            actor_id=test_user.id,
            action="updated",
            summary="Synthetic update",
            created_at=datetime(2026, 12, 7, 12),
        )
        for space in [test_workspace] * 8 + [quiet]
    ]
    db_session.add_all(events)
    await db_session.flush()
    token = current_authentication_method.set("session")
    try:
        svc = PersonalBriefingService(db_session)
        query = BriefingQuery(
            start="2026-12-07T00:00:00Z",
            end="2026-12-08T00:00:00Z",
            limit=1,
            section="changes",
        )
        first = (await svc.read(test_user, query)).changes
        second = (
            await svc.read(
                test_user, query.model_copy(update={"cursor": first.next_cursor})
            )
        ).changes
        groups = first.items + second.items
        assert {group.workspace: group.count for group in groups} == {
            "default": 8,
            "quiet": 1,
        }
        assert all(0 < len(group.examples) <= 3 for group in groups)
        assert second.status == "complete"

        query = query.model_copy(update={"workspace": "default", "limit": 3})
        seen = []
        while True:
            page = (await svc.read(test_user, query)).changes
            seen.extend(event.activity_id for event in page.items)
            if page.status == "complete":
                break
            query = query.model_copy(update={"cursor": page.next_cursor})
        assert seen == sorted([event.id for event in events[:-1]], reverse=True)
        import pytest
        from sqlalchemy import delete

        from app.exceptions import ResourceNotFoundError

        await db_session.execute(
            delete(WorkspaceMember).where(
                WorkspaceMember.workspace_id == test_workspace.id,
                WorkspaceMember.user_id == test_user.id,
            )
        )
        with pytest.raises(ResourceNotFoundError):
            await svc.read(test_user, query)
        overview = await svc.read(
            test_user, query.model_copy(update={"workspace": None, "cursor": None})
        )
        assert [group.workspace for group in overview.changes.items] == ["quiet"]
    finally:
        current_authentication_method.reset(token)


async def test_overview_is_one_bounded_query_and_omits_foreign_sources(
    db_session,
    test_user,
    second_user,
    test_note,
    test_workspace,
    test_agent,
):
    from sqlalchemy import event as sqlalchemy_event

    test_agent.created_by_id = second_user.id
    spaces = [
        Workspace(name=f"Space {i}", slug=f"space-{i}", created_by=test_user.id)
        for i in range(21)
    ]
    db_session.add_all(spaces)
    await db_session.flush()

    def record(space, kind, identity, timestamp):
        return Activity(
            workspace_id=space.id,
            entity_type=kind,
            entity_id=identity,
            actor_id=test_user.id,
            action="updated",
            summary="Synthetic",
            created_at=timestamp,
        )

    start = datetime(2026, 11, 1, 5, 30)
    for space in spaces:
        db_session.add_all(
            [
                WorkspaceMember(
                    workspace_id=space.id, user_id=test_user.id, role="member"
                ),
                record(space, "workspace", space.id, start),
                record(space, "workspace", space.id, datetime(2026, 11, 1, 6, 30)),
            ]
        )
    db_session.add_all(
        [
            record(test_workspace, "agent", test_agent.id, start),
            record(spaces[0], "note", test_note.id, start),
        ]
    )
    await db_session.flush()
    queries = []

    def capture(conn, cursor, statement, parameters, context, executemany):
        if statement.lstrip().upper().startswith(("SELECT", "WITH")):
            queries.append(statement)

    engine = db_session.bind.sync_engine
    token = current_authentication_method.set("session")
    sqlalchemy_event.listen(engine, "before_cursor_execute", capture)
    try:
        service = PersonalBriefingService(db_session)
        query = BriefingQuery(
            start="2026-11-01T01:30:00-04:00",
            end="2026-11-01T01:30:00-05:00",
            limit=5,
            section="changes",
        )
        groups = (await service.read(test_user, query)).changes
        assert len(queries) <= 2
        assert groups.status == "truncated"
        assert len(groups.items) == 5
        assert all(item.count == 1 for item in groups.items)
        seen = {item.workspace for item in groups.items}
        while groups.status == "truncated":
            groups = (
                await service.read(
                    test_user, query.model_copy(update={"cursor": groups.next_cursor})
                )
            ).changes
            assert all(item.count == 1 for item in groups.items)
            seen.update(item.workspace for item in groups.items)
        assert seen == {space.slug for space in spaces}
        assert (
            await service.read(
                test_user, query.model_copy(update={"workspace": test_workspace.slug})
            )
        ).changes.items == []
    finally:
        sqlalchemy_event.remove(engine, "before_cursor_execute", capture)
        current_authentication_method.reset(token)


async def test_section_failure_preserves_healthy_results_and_authority_failure_propagates(
    db_session,
    test_user,
    test_workspace,
    monkeypatch,
):
    import pytest
    from sqlalchemy.exc import OperationalError

    query = BriefingQuery(start="2026-12-07T00:00:00Z", end="2026-12-08T00:00:00Z")
    original = db_session.execute

    async def fail_activity(statement, *args, **kwargs):
        if "ranked_activity" in str(statement):
            raise OperationalError(
                None, None, RuntimeError("synthetic read interruption")
            )
        return await original(statement, *args, **kwargs)

    token = current_authentication_method.set("session")
    try:
        monkeypatch.setattr(db_session, "execute", fail_activity)
        service = PersonalBriefingService(db_session)
        response = await service.read(test_user, query)
        assert response.changes.status == "unavailable"
        assert response.mentions.status == response.approvals.status == "complete"

        async def fail_authority(*args, **kwargs):
            raise OperationalError(None, None, RuntimeError("membership unavailable"))

        monkeypatch.setattr(db_session, "scalar", fail_authority)
        with pytest.raises(OperationalError):
            await service.read(test_user, query)
    finally:
        current_authentication_method.reset(token)
