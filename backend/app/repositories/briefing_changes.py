# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

from sqlalchemy import and_, func, or_, select

from app.models.activity import Activity
from app.models.agents.agent import Agent
from app.models.channels.channel import Channel
from app.models.config_template import ConfigTemplate
from app.models.definitions.definition import Definition
from app.models.git.git_repo import GitRepo
from app.models.kanban.board import Board
from app.models.kanban.card import Card
from app.models.kanban.column import Column
from app.models.notes.note import Note
from app.models.resources.resource import Resource
from app.models.skills.skill import Skill
from app.models.workspace import Workspace, WorkspaceMember
from app.repositories.personal_briefing import BriefingSources, keyset_page


def visible_activity(sources: BriefingSources):
    event = Activity

    def existing(kind, identity, *conditions):
        return and_(
            event.entity_type == kind,
            select(identity)
            .where(identity == event.entity_id, *conditions)
            .correlate(event)
            .exists(),
        )

    board = (
        select(Board.id)
        .where(Board.id == event.board_id, Board.workspace_id == event.workspace_id)
        .correlate(event)
        .exists()
    )
    note_parent = (
        select(Card.id)
        .where(Card.id == Note.card_id, Card.board_id == Note.board_id)
        .exists()
    )
    current_source = or_(
        and_(event.entity_type == "workspace", event.entity_id == event.workspace_id),
        existing("board", Board.id, Board.workspace_id == event.workspace_id),
        existing("column", Column.id, Column.board_id == event.board_id),
        existing("card", Card.id, Card.board_id == event.board_id),
        existing(
            "note",
            Note.id,
            Note.workspace_id == event.workspace_id,
            Note.board_id.is_not_distinct_from(event.board_id),
            or_(Note.card_id.is_(None), note_parent),
        ),
        existing(
            "resource",
            Resource.id,
            Resource.workspace_id == event.workspace_id,
            Resource.board_id.is_not_distinct_from(event.board_id),
        ),
        existing(
            "definition",
            Definition.id,
            Definition.workspace_id == event.workspace_id,
            Definition.board_id == event.board_id,
        ),
        existing(
            "git_repo",
            GitRepo.id,
            GitRepo.workspace_id == event.workspace_id,
            GitRepo.board_id == event.board_id,
        ),
        existing("channel", Channel.id, Channel.workspace_id == event.workspace_id),
        existing(
            "member",
            WorkspaceMember.user_id,
            WorkspaceMember.workspace_id == event.workspace_id,
        ),
        existing("agent", Agent.id, Agent.created_by_id == sources.user_id),
        existing(
            "loop_template",
            ConfigTemplate.id,
            ConfigTemplate.workspace_id == event.workspace_id,
            ConfigTemplate.kind == "loop",
        ),
        existing("skill", Skill.id, Skill.workspace_id == event.workspace_id),
    )
    return (
        select(
            event.id.label("event_id"),
            event.workspace_id,
            Workspace.slug,
            event.board_id,
            event.entity_type,
            event.entity_id,
            event.action,
            event.summary,
            event.created_at,
        )
        .join(Workspace, Workspace.id == event.workspace_id)
        .where(
            event.workspace_id.in_(sources.workspace_ids()),
            sources.within_window(event.created_at),
            or_(event.board_id.is_(None), board),
            current_source,
        )
    )


EXAMPLES_PER_WORKSPACE = 3


def group_activity(events, position, limit):
    events = events.subquery()
    by_workspace = {"partition_by": events.c.workspace_id}
    ranked = select(
        events,
        func.count().over(**by_workspace).label("event_count"),
        func.row_number()
        .over(
            **by_workspace,
            order_by=(events.c.created_at.desc(), events.c.event_id.desc()),
        )
        .label("rank"),
    ).cte("ranked_activity")
    groups = select(ranked.c.workspace_id.label("event_id"), ranked.c.created_at).where(
        ranked.c.rank == 1
    )
    groups = keyset_page(groups, position, limit).cte("workspace_page")
    return (
        select(ranked, groups.c.created_at.label("group_at"))
        .join(groups, groups.c.event_id == ranked.c.workspace_id)
        .where(ranked.c.rank <= EXAMPLES_PER_WORKSPACE)
        .order_by(groups.c.created_at.desc(), groups.c.event_id.desc(), ranked.c.rank)
    )
