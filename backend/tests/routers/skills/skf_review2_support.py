# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Shared helpers for the tests of the second SKF review.

Two ways of making an interleaving certain without sleeping on a guess:
holding one GitHub request until the test lets it go, and running another
request at the exact moment a database read has its answer.
"""

import asyncio
from collections.abc import Awaitable, Callable, Iterator
from contextlib import contextmanager
from dataclasses import dataclass, field

import httpx
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Session
from sqlalchemy.util import await_only

from app.models.kanban.board import Board
from app.models.skills.skill import BoardSkill, Skill, SkillAuditEvent

from tests.routers.skills.skx6_security_support import SecurityFakeGitHub, request_kind

SUPERSEDED_CHECK_ERROR_CODE = "upstream_check_superseded"
TAKEN_OVER_EVENT = "taken_over"
TAKEN_OVER_DETAIL_KEYS = {"previous_name", "previous_created_by", "previous_created_at"}

# Long enough for a request on the test's own machine, short enough that a
# test that never lets a held request go fails instead of hanging.
HOLD_DEADLINE_SECONDS = 10


@dataclass
class HeldRequest:
    reached: asyncio.Event = field(default_factory=asyncio.Event)
    release: asyncio.Event = field(default_factory=asyncio.Event)


def hold_first_request_of(github: SecurityFakeGitHub, kind: str) -> HeldRequest:
    """The first GitHub request of `kind` waits until `release` is set; every
    other request is answered at once, so an import can run to its end while
    a check is held."""
    held = HeldRequest()
    serve = github.handler

    async def handler_holding_the_first(request: httpx.Request) -> httpx.Response:
        if (
            request_kind(request.url.host, request.url.path) == kind
            and not held.reached.is_set()
        ):
            held.reached.set()
            await asyncio.wait_for(held.release.wait(), HOLD_DEADLINE_SECONDS)
        return await serve(request)

    # Looked up on the instance each time a request builds its client.
    github.handler = handler_holding_the_first
    return held


@contextmanager
def after_first_read_of(
    entity: type, other_request: Callable[[], Awaitable]
) -> Iterator[list[bool]]:
    """Runs `other_request` to its end right after the first ORM read that
    loads `entity` rows has its answer, before the code that read it goes on:
    what another request committing at that moment looks like.

    For sessions that each hold their own connection (the pooled and the
    Postgres harnesses). Yields a list that holds True once it fired."""
    fired: list[bool] = []

    def run_other_request_after_the_read(state):
        if fired or not state.is_select:
            return None
        if not any(mapper.class_ is entity for mapper in state.all_mappers):
            return None
        fired.append(True)
        answer = state.invoke_statement().freeze()
        # The session's statements run in a greenlet: this awaits the other
        # request on the event loop while this one waits here.
        await_only(other_request())
        return answer()

    event.listen(Session, "do_orm_execute", run_other_request_after_the_read)
    try:
        yield fired
    finally:
        event.remove(Session, "do_orm_execute", run_other_request_after_the_read)


async def add_stale_binding(
    db: AsyncSession, board: Board, skill_id, *, enabled: bool = True
) -> None:
    """A binding row of a skill that reads as gone, as a bind racing the
    discard could leave before the fix."""
    db.add(BoardSkill(board_id=board.id, skill_id=skill_id, enabled=enabled))
    await db.flush()


async def stored_bindings(db: AsyncSession) -> list[BoardSkill]:
    rows = list((await db.scalars(select(BoardSkill))).all())
    for row in rows:
        await db.refresh(row)
    return rows


async def audit_events_of_type(
    db: AsyncSession, skill_id, event_type: str
) -> list[SkillAuditEvent]:
    return list(
        (
            await db.scalars(
                select(SkillAuditEvent)
                .where(
                    SkillAuditEvent.skill_id == skill_id,
                    SkillAuditEvent.event_type == event_type,
                )
                .order_by(SkillAuditEvent.created_at)
            )
        ).all()
    )


async def skill_row(db: AsyncSession, slug: str) -> Skill:
    """The row at `slug`, emptied or not."""
    skill = (await db.execute(select(Skill).where(Skill.slug == slug))).scalar_one()
    await db.refresh(skill)
    return skill
