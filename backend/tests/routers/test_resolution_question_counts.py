# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later
# ruff: noqa: F811 — scope_client and recipient are imported pytest fixtures.

from datetime import datetime

from sqlalchemy import delete, event
from sqlalchemy.exc import OperationalError

from app.models.notes.note import Note
from app.models.shared_question import SharedQuestion
from app.models.workspace import Workspace, WorkspaceMember
from tests.routers.test_decision_center_participants import (
    CENTER,
    read_center,
    recipient,  # noqa: F401
    send_from_note,
)
from tests.routers.test_personal_briefing import personal_key, scope_client  # noqa: F401

COUNTS = CENTER + "/question-counts"


async def counts_for(client, person):
    response = await client.get(COUNTS, headers={"x-user-email": person.email})
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "private, no-store"
    body = response.json()
    assert set(body) == {"status", "checked_at", "counts", "total"}
    assert body["status"] == "complete"
    assert datetime.fromisoformat(body["checked_at"]).tzinfo is not None
    assert body["total"] == sum(body["counts"].values())
    return body["counts"]


async def test_counts_cover_every_member_workspace_in_one_read_beyond_the_first_page(
    scope_client, db_engine, db_session, test_user, recipient, test_workspace, test_note
):
    spaces = [
        Workspace(name=f"Team {i}", slug=f"team-{i}", created_by=test_user.id)
        for i in range(80)
    ]
    db_session.add_all(spaces)
    await db_session.flush()
    # The final workspace is outside this person's membership.
    db_session.add_all(
        WorkspaceMember(workspace_id=w.id, user_id=recipient.id, role="viewer")
        for w in spaces[:-1]
    )
    note = Note(workspace_id=spaces[0].id, title="Plan", created_by=test_user.id)
    db_session.add(note)
    await db_session.flush()

    at = datetime(2026, 12, 16, 10)

    def request(source, **changes):
        fields = dict(
            sender_id=test_user.id,
            responder_id=recipient.id,
            workspace_id=source.workspace_id,
            board_id=source.board_id,
            source_type="note",
            source_id=source.id,
            source_revision="source",
            anchor_key="anchor",
            question="Private question",
            expires_at=at,
            sent_at=at,
        )
        return SharedQuestion(**(fields | changes))

    db_session.add_all(request(test_note, anchor_key=str(i)) for i in range(104))
    db_session.add_all(
        [
            request(test_note, sent_at=None),
            request(test_note, outcome="declined", responded_at=at),
            request(note, origin="agent", sender_id=recipient.id),
            request(note, workspace_id=spaces[1].id),
        ]
    )
    await db_session.flush()
    reads = []

    def observe(conn, cursor, statement, *args):
        if "shared_questions" in statement or "workspace_members" in statement:
            reads.append(statement)

    event.listen(db_engine.sync_engine, "before_cursor_execute", observe)
    try:
        counts = await counts_for(scope_client, recipient)
    finally:
        event.remove(db_engine.sync_engine, "before_cursor_execute", observe)
    assert len(reads) == 1
    assert "GROUP BY" in reads[0]
    assert "shared_questions.question" not in reads[0]
    assert counts == {
        test_workspace.slug: 104,
        spaces[0].slug: 1,
        **{w.slug: 0 for w in spaces[1:-1]},
    }
    page = await read_center(
        scope_client, recipient, workspace=test_workspace.slug, section="questions"
    )
    assert page["questions"]["status"] == "truncated"
    assert page["questions"]["total"] == counts[test_workspace.slug]
    badge = await scope_client.get(
        CENTER + "/question-count", headers={"x-user-email": recipient.email}
    )
    assert badge.json() == {"count": sum(counts.values())}
    assert await counts_for(scope_client, test_user) == {test_workspace.slug: 0}


async def test_counts_recheck_board_freeze_source_deletion_and_membership_revocation(
    scope_client,
    db_session,
    test_user,
    recipient,
    test_workspace,
    test_board,
    test_note,
):
    await send_from_note(
        scope_client, test_user, recipient, test_note, test_workspace, "Which date?"
    )
    assert await counts_for(scope_client, recipient) == {test_workspace.slug: 1}
    test_board.is_frozen = True
    await db_session.flush()
    assert await counts_for(scope_client, recipient) == {test_workspace.slug: 0}
    test_board.is_frozen = False
    await db_session.flush()
    assert await counts_for(scope_client, recipient) == {test_workspace.slug: 1}
    await db_session.delete(test_note)
    await db_session.flush()
    assert await counts_for(scope_client, recipient) == {test_workspace.slug: 0}
    await db_session.execute(
        delete(WorkspaceMember).where(WorkspaceMember.user_id == recipient.id)
    )
    assert await counts_for(scope_client, recipient) == {}


async def test_counts_require_a_personal_connection(
    scope_client, db_session, test_user, test_agent
):
    key, headers = await personal_key(db_session, test_user)
    assert (await scope_client.get(COUNTS, headers=headers)).status_code == 200
    test_agent.api_key_id = key.id
    await db_session.flush()
    for credential in (headers, {"Authorization": "Bearer scoped"}):
        response = await scope_client.get(COUNTS, headers=credential)
        assert response.status_code == 403
        assert response.headers["cache-control"] == "private, no-store"
        assert "counts" not in response.json()


async def test_counts_fail_closed_when_the_aggregate_is_unavailable(
    scope_client, db_engine, test_workspace
):
    def interrupt(conn, cursor, statement, *args):
        if "shared_questions" in statement:
            raise OperationalError(None, None, TimeoutError())

    event.listen(db_engine.sync_engine, "before_cursor_execute", interrupt)
    try:
        response = await scope_client.get(COUNTS)
    finally:
        event.remove(db_engine.sync_engine, "before_cursor_execute", interrupt)
    assert response.status_code == 503
    assert response.headers["cache-control"] == "private, no-store"
    assert "counts" not in response.json() and "total" not in response.json()
