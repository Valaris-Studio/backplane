# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from datetime import UTC, datetime

import pytest
from pydantic import TypeAdapter, ValidationError
from sqlalchemy import func, select

from app.core.auth import current_authentication_method
from app.models.notes.note import Note
from app.models.notifications.notification import Notification
from app.models.workspace import Workspace, WorkspaceMember
from app.schemas.personal_briefing import (
    BriefingQuery,
    BriefingSection,
    BriefingSourceRef,
)
from app.services.personal_briefing import PersonalBriefingService


@pytest.fixture
def personal_session():
    token = current_authentication_method.set("session")
    try:
        yield
    finally:
        current_authentication_method.reset(token)


def delivered_mention(user, note):
    return Notification(
        workspace_id=note.workspace_id,
        board_id=note.board_id,
        recipient_user_id=user.id,
        category="mention",
        entity_type="note",
        entity_id=note.id,
        dedupe_key=f"mention:{note.id}:{user.id}",
        created_at=datetime(2026, 12, 7, 12),
    )


async def test_revoked_workspace_excluded_before_count_and_next_page(
    db_session,
    test_user,
    second_user,
    test_note,
    personal_session,
):
    other = Workspace(name="Other", slug="other", created_by=second_user.id)
    db_session.add(other)
    await db_session.flush()
    membership = WorkspaceMember(
        workspace_id=other.id, user_id=test_user.id, role="member"
    )
    note = Note(title="Other note", workspace_id=other.id, created_by=second_user.id)
    db_session.add_all([membership, note])
    await db_session.flush()
    kept = delivered_mention(test_user, test_note)
    revoked = delivered_mention(test_user, note)
    stale_reference = delivered_mention(test_user, note)
    stale_reference.workspace_id = test_note.workspace_id
    stale_reference.dedupe_key = "stale-source-scope"
    db_session.add_all(
        [kept, revoked, delivered_mention(second_user, test_note), stale_reference]
    )
    await db_session.flush()

    window = BriefingQuery(
        start=datetime(2026, 12, 7, tzinfo=UTC), end=datetime(2026, 12, 8, tzinfo=UTC)
    )
    sources = await PersonalBriefingService(db_session).authorize(test_user, window)
    page = sources.mention_references().order_by(Notification.id)
    total = select(func.count()).select_from(page.subquery())
    assert await db_session.scalar(total) == 2
    assert len((await db_session.execute(page.limit(1))).all()) == 1

    await db_session.delete(membership)
    await db_session.flush()
    assert await db_session.scalar(
        select(Notification.id).where(Notification.id == revoked.id)
    )
    assert await db_session.scalar(total) == 1
    rows = (await db_session.execute(page)).all()
    assert [row.event_id for row in rows] == [kept.id]
    assert (await db_session.execute(page.offset(1))).all() == []


async def test_only_current_shared_sources_contribute_to_mention_projection(
    db_session,
    test_note,
    test_user,
    test_card,
    personal_session,
):
    note_event = delivered_mention(test_user, test_note)
    card_event = delivered_mention(test_user, test_note)
    card_event.entity_id = test_card.id
    card_event.entity_type = "card"
    card_event.dedupe_key = f"mention:{test_card.id}"
    db_session.add_all([note_event, card_event])
    test_note.author_principal_kind = "agent"
    await db_session.flush()

    query = BriefingQuery(start="2026-12-07T12:00:00Z", end="2026-12-08T00:00:00Z")
    sources = await PersonalBriefingService(db_session).authorize(test_user, query)
    statement = sources.mention_references()
    rows = (await db_session.execute(statement)).all()
    assert {row.event_id for row in rows} == {card_event.id, note_event.id}
    assert {BriefingSourceRef.model_validate(row).entity_id for row in rows} == {
        test_card.id,
        test_note.id,
    }

    private_event = delivered_mention(test_user, test_note)
    private_event.entity_type = "session"
    private_event.dedupe_key = "private-source"
    db_session.add(private_event)
    await db_session.flush()
    assert set(await db_session.scalars(statement)) == {card_event.id, note_event.id}
    await db_session.delete(test_note)
    await db_session.flush()
    assert list(await db_session.scalars(statement)) == [card_event.id]


async def test_window_compares_utc_instants_with_inclusive_start_exclusive_end(
    db_session,
    test_user,
    test_note,
    personal_session,
):
    event = delivered_mention(test_user, test_note)
    db_session.add(event)
    sources = await PersonalBriefingService(db_session).authorize(
        test_user,
        BriefingQuery(
            start="2026-11-01T01:30:00-04:00", end="2026-11-01T01:30:00-05:00"
        ),
    )
    for timestamp, visible in [
        (datetime(2026, 11, 1, 5, 30), True),
        (datetime(2026, 11, 1, 6, 30), False),
    ]:
        event.created_at = timestamp
        await db_session.flush()
        rows = list(await db_session.scalars(sources.mention_references()))
        assert rows == ([event.id] if visible else [])


def test_complete_empty_partial_and_unavailable_sections_are_distinct():
    section = TypeAdapter(BriefingSection[int])
    empty = section.validate_python({"status": "complete", "items": []})
    assert empty.items == []
    more = section.validate_python(
        {"status": "truncated", "items": [1], "next_cursor": "next"}
    )
    assert more.next_cursor == "next"
    unavailable = section.validate_python({"status": "unavailable"})
    assert unavailable.model_dump() == {"status": "unavailable"}
    with pytest.raises(ValidationError):
        section.validate_python({"status": "truncated", "items": [1]})


async def test_read_mention_and_old_pending_approval_survive_two_reads(
    db_session,
    test_user,
    test_agent,
    test_card,
    test_note,
    test_workspace,
    personal_session,
    client,
):
    from app.models.approvals.approval import ApprovalRequest

    test_note.card_id = test_card.id
    delivered = delivered_mention(test_user, test_note)
    delivered.read_at = datetime(2026, 12, 7, 13)
    pending, decided = [
        ApprovalRequest(
            workspace_id=test_workspace.id,
            board_id=test_card.board_id,
            agent_id=test_agent.id,
            category="deployment",
            status=status,
            action_description="Deploy synthetic fixture",
            created_at=datetime(2026, 11, 1),
            expires_at=datetime(2026, 11, 2),
        )
        for status in ("pending", "approved")
    ]
    db_session.add_all([delivered, pending, decided])
    await db_session.flush()
    unread = Notification(
        workspace_id=test_workspace.id,
        recipient_user_id=test_user.id,
        category="approval_requested",
        entity_type="approval",
        entity_id=decided.id,
        dedupe_key="decided-unread",
        created_at=datetime(2026, 12, 7, 12),
    )
    db_session.add(unread)
    await db_session.flush()
    window = BriefingQuery(start="2026-12-07T00:00:00Z", end="2026-12-08T00:00:00Z")
    for _ in range(2):
        service = PersonalBriefingService(db_session)
        result = await service.read(test_user, window)
        assert [item.notification_id for item in result.mentions.items] == [
            delivered.id
        ]
        mention = result.mentions.items[0]
        assert mention.source.entity_id == test_note.id
        assert (await client.get(mention.destination)).json()["id"] == str(test_note.id)
        assert [item.approval_id for item in result.approvals.items] == [pending.id]
        assert result.approvals.items[0].audience == "shared"
        assert result.checked_at.tzinfo is not None
    await db_session.refresh(unread)
    await db_session.refresh(delivered)
    assert unread.read_at is None
    assert delivered.read_at == datetime(2026, 12, 7, 13)
    pending.status = "approved"
    await db_session.flush()
    assert (await service.read(test_user, window)).approvals.items == []


async def test_tied_mention_pages_bind_to_caller_section_scope_and_window(
    db_session,
    test_user,
    second_user,
    test_card,
    test_note,
    test_workspace,
    personal_session,
):
    from app.exceptions import ValidationError as InvalidQuery

    note_event = delivered_mention(test_user, test_note)
    card_event = delivered_mention(test_user, test_note)
    test_note.card_id = test_card.id
    card_event.entity_id = test_card.id
    card_event.entity_type = "card"
    card_event.dedupe_key = "other-delivery"
    db_session.add_all([note_event, card_event])
    await db_session.flush()
    query = BriefingQuery(
        start="2026-12-07T00:00:00Z",
        end="2026-12-08T00:00:00Z",
        section="mentions",
        limit=1,
    )
    service = PersonalBriefingService(db_session)
    first = (await service.read(test_user, query)).mentions
    query = query.model_copy(update={"cursor": first.next_cursor})
    second = (await service.read(test_user, query)).mentions
    assert second.status == "complete"
    assert {first.items[0].notification_id, second.items[0].notification_id} == {
        note_event.id,
        card_event.id,
    }
    for variation in (
        {"section": "approvals"},
        {"workspace": test_workspace.slug},
        {"end": datetime(2026, 12, 9, tzinfo=UTC)},
        {"cursor": "!"},
    ):
        with pytest.raises(InvalidQuery):
            await service.read(test_user, query.model_copy(update=variation))
    with pytest.raises(InvalidQuery):
        await service.read(second_user, query)
    membership = await db_session.scalar(
        select(WorkspaceMember).where(
            WorkspaceMember.user_id == test_user.id,
            WorkspaceMember.workspace_id == test_workspace.id,
        )
    )
    await db_session.delete(membership)
    await db_session.flush()
    assert (await service.read(test_user, query)).mentions.items == []


async def test_current_skill_policy_filters_before_approval_pagination(
    db_session,
    test_user,
    test_workspace,
    test_agent,
    personal_session,
):
    from app.models.approvals.approval import ApprovalRequest
    from app.models.workspace_config import WorkspaceConfig

    membership = await db_session.scalar(
        select(WorkspaceMember).where(
            WorkspaceMember.user_id == test_user.id,
            WorkspaceMember.workspace_id == test_workspace.id,
        )
    )
    approval = ApprovalRequest(
        workspace_id=test_workspace.id,
        agent_id=test_agent.id,
        category="skill_publication",
        action_description="Proposed skill",
        expires_at=datetime(2026, 1, 1),
    )
    db_session.add(approval)
    service = PersonalBriefingService(db_session)
    query = BriefingQuery(
        start="2026-12-07T00:00:00Z",
        end="2026-12-08T00:00:00Z",
        section="approvals",
        limit=1,
    )
    for role, expected in [("owner", True), ("viewer", False), ("member", False)]:
        membership.role = role
        await db_session.flush()
        result = await service.read(test_user, query)
        assert bool(result.approvals.items) == expected
    db_session.add(
        WorkspaceConfig(workspace_id=test_workspace.id, skills_policy="trusted_team")
    )
    await db_session.flush()
    assert (await service.read(test_user, query)).approvals.items[
        0
    ].approval_id == approval.id


async def test_muted_mention_is_absent_until_the_producer_delivers_one(
    db_session,
    test_user,
    second_user,
    test_workspace,
    test_board,
    test_card,
    personal_session,
):
    from app.models.notifications.preference import NotificationPreference
    from app.services.notifications.generation import NotificationService

    preference = NotificationPreference(
        user_id=test_user.id, workspace_id=test_workspace.id, muted=True
    )
    db_session.add(preference)
    await db_session.flush()
    event = dict(
        workspace_id=test_workspace.id,
        board_id=test_board.id,
        category="mention",
        actor_id=second_user.id,
        is_agent_actor=False,
        entity_type="card",
        entity_id=test_card.id,
        dedupe_seed=str(test_card.id),
        params={"mentioned_user_id": str(test_user.id)},
        link={"kind": "card", "card_id": str(test_card.id)},
    )
    query = BriefingQuery(
        start="2000-01-01T00:00:00Z", end="2100-01-01T00:00:00Z", section="mentions"
    )
    producer = NotificationService(db_session)
    service = PersonalBriefingService(db_session)
    await producer.generate_for_event(db_session, **event)
    assert (await service.read(test_user, query)).mentions.items == []
    preference.muted = False
    await db_session.flush()
    await producer.generate_for_event(db_session, **event)
    assert [
        i.source.entity_id
        for i in (await service.read(test_user, query)).mentions.items
    ] == [test_card.id]
