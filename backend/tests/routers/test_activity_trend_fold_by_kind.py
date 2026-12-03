# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import uuid
from collections import Counter
from datetime import datetime

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import Activity, ActivityAction, ActivityEntityType
from app.models.agents.agent import Agent, AgentType
from app.models.user import User
from app.models.workspace import Workspace

TREND_URL = "/api/workspaces/default/activity-trend"
NOON_UTC_NOV_29 = datetime(2026, 11, 29, 12, 0)
THIS_WEEK = datetime(2026, 11, 28, 9, 0)
LAST_WEEK = datetime(2026, 11, 19, 9, 0)

PEOPLE_FOLD = "others:user"
AGENTS_FOLD = "others:agent"


@pytest.fixture(autouse=True)
def _frozen_clock(monkeypatch):
    monkeypatch.setattr("app.services.activity_trend.utcnow", lambda: NOON_UTC_NOV_29)


async def _add(db_session: AsyncSession, rows: list) -> None:
    db_session.add_all(rows)
    await db_session.flush()


def _by_person(workspace: Workspace, person: User, when: datetime, times: int) -> list[Activity]:
    return [
        Activity(
            workspace_id=workspace.id,
            actor_id=person.id,
            entity_type=ActivityEntityType.card,
            entity_id=uuid.uuid4(),
            action=ActivityAction.created,
            principal_key="",
            summary="trend fixture",
            created_at=when,
        )
        for _ in range(times)
    ]


def _by_agent(
    workspace: Workspace, agent: Agent, when: datetime, times: int
) -> list[Activity]:
    return [
        Activity(
            workspace_id=workspace.id,
            # The key's owner; the activity is the agent's.
            actor_id=agent.created_by_id,
            agent_id=agent.id,
            principal_key=str(agent.id),
            entity_type=ActivityEntityType.card,
            entity_id=uuid.uuid4(),
            action=ActivityAction.moved,
            summary="trend fixture",
            created_at=when,
        )
        for _ in range(times)
    ]


async def _people(db_session: AsyncSession, count: int, prefix: str = "person") -> list[User]:
    people = [
        User(email=f"{prefix}{index:02d}@valaris.dev", name=f"{prefix.title()} {index:02d}")
        for index in range(count)
    ]
    await _add(db_session, people)
    return people


async def _agents(db_session: AsyncSession, owner: User, count: int) -> list[Agent]:
    agents = [
        Agent(
            name=f"runner-{index:02d}",
            agent_type=AgentType.coding,
            created_by_id=owner.id,
            is_active=True,
        )
        for index in range(count)
    ]
    await _add(db_session, agents)
    return agents


async def _trend(client: AsyncClient) -> dict:
    response = await client.get(TREND_URL, params={"days": 7, "tz": "UTC"})
    assert response.status_code == 200
    return response.json()


def _folds(trend: dict) -> dict[str, dict]:
    folds = [actor for actor in trend["actors"] if actor["kind"] == "others"]
    by_kind = {fold["folded_kind"]: fold for fold in folds}
    assert len(by_kind) == len(folds), "at most one fold per kind"
    return by_kind


def _assert_cells_add_up(trend: dict) -> None:
    keys = [actor["key"] for actor in trend["actors"]]
    assert len(set(keys)) == len(keys), "every actor entry has its own key"
    by_actor: Counter[int] = Counter()
    for _day, _family, actor_index, count in trend["cells"]:
        assert 0 <= actor_index < len(trend["actors"])
        by_actor[actor_index] += count
    for actor_index, actor in enumerate(trend["actors"]):
        assert actor["total"] == by_actor[actor_index], actor["key"]
    assert trend["total"] == sum(by_actor.values())
    for _family, actor_index, _count in trend["previous"]["cells"]:
        assert 0 <= actor_index < len(trend["actors"])
    # Named actors first, folds after every one of them.
    kinds = [actor["kind"] for actor in trend["actors"]]
    assert kinds == sorted(kinds, key=lambda kind: kind == "others")


async def test_get_activity_trend_busy_agents_outrank_quiet_people_and_only_people_fold(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    people = await _people(db_session, 12)
    agents = await _agents(db_session, test_user, 3)
    await _add(
        db_session,
        [
            *[row for person in people for row in _by_person(test_workspace, person, THIS_WEEK, 1)],
            *[row for agent in agents for row in _by_agent(test_workspace, agent, THIS_WEEK, 1_000)],
        ],
    )

    trend = await _trend(client)

    named = [actor for actor in trend["actors"] if actor["kind"] != "others"]
    assert len(named) == 12
    assert [(actor["kind"], actor["total"]) for actor in named[:3]] == [("agent", 1_000)] * 3
    assert [(actor["kind"], actor["total"]) for actor in named[3:]] == [("user", 1)] * 9
    assert all(actor["folded_kind"] is None for actor in named)
    folds = _folds(trend)
    assert set(folds) == {"user"}
    assert folds["user"]["key"] == PEOPLE_FOLD
    assert folds["user"]["name"] is None
    assert folds["user"]["total"] == 3
    assert folds["user"]["member_count"] == 3
    assert trend["total"] == 3 * 1_000 + 12
    _assert_cells_add_up(trend)


async def test_get_activity_trend_folds_people_and_agents_apart_when_both_overflow(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    busy_people = await _people(db_session, 12, prefix="busy")
    quiet_people = await _people(db_session, 2, prefix="quiet")
    quiet_agents = await _agents(db_session, test_user, 3)
    await _add(
        db_session,
        [
            *[row for person in busy_people for row in _by_person(test_workspace, person, THIS_WEEK, 5)],
            *[row for person in quiet_people for row in _by_person(test_workspace, person, THIS_WEEK, 1)],
            *_by_agent(test_workspace, quiet_agents[0], THIS_WEEK, 1),
            *_by_agent(test_workspace, quiet_agents[1], THIS_WEEK, 2),
            *_by_agent(test_workspace, quiet_agents[2], THIS_WEEK, 3),
        ],
    )

    trend = await _trend(client)

    named = [actor for actor in trend["actors"] if actor["kind"] != "others"]
    assert len(named) == 12
    assert {actor["kind"] for actor in named} == {"user"}
    folds = _folds(trend)
    assert set(folds) == {"user", "agent"}
    assert (folds["user"]["key"], folds["user"]["total"], folds["user"]["member_count"]) == (
        PEOPLE_FOLD, 2, 2,
    )
    assert (folds["agent"]["key"], folds["agent"]["total"], folds["agent"]["member_count"]) == (
        AGENTS_FOLD, 6, 3,
    )
    assert trend["total"] == 12 * 5 + 2 + 6
    _assert_cells_add_up(trend)


async def test_get_activity_trend_folds_only_agents_when_only_agents_overflow(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    people = await _people(db_session, 10)
    agents = await _agents(db_session, test_user, 4)
    await _add(
        db_session,
        [
            *[row for person in people for row in _by_person(test_workspace, person, THIS_WEEK, 5)],
            *[row for agent in agents for row in _by_agent(test_workspace, agent, THIS_WEEK, 2)],
            # A folded agent active last week too: its previous cells follow
            # it into the agents' fold.
            *_by_agent(test_workspace, agents[0], LAST_WEEK, 7),
            *_by_agent(test_workspace, agents[1], LAST_WEEK, 7),
            *_by_agent(test_workspace, agents[2], LAST_WEEK, 7),
            *_by_agent(test_workspace, agents[3], LAST_WEEK, 7),
        ],
    )

    trend = await _trend(client)

    named = [actor for actor in trend["actors"] if actor["kind"] != "others"]
    assert len(named) == 12
    assert Counter(actor["kind"] for actor in named) == {"user": 10, "agent": 2}
    folds = _folds(trend)
    assert set(folds) == {"agent"}
    assert (folds["agent"]["key"], folds["agent"]["total"], folds["agent"]["member_count"]) == (
        AGENTS_FOLD, 4, 2,
    )
    agents_fold_index = trend["actors"].index(folds["agent"])
    previous_into_fold = sum(
        count
        for _family, actor_index, count in trend["previous"]["cells"]
        if actor_index == agents_fold_index
    )
    assert previous_into_fold == 14
    _assert_cells_add_up(trend)


async def test_get_activity_trend_previous_only_actors_point_at_a_zero_fold_of_their_own_kind(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
    second_user: User,
):
    """Fewer than twelve actors now. Someone active only last week still needs
    an entry to point at: a fold of their own kind, total and member count 0."""
    (gone_agent,) = await _agents(db_session, test_user, 1)
    await _add(
        db_session,
        [
            *_by_person(test_workspace, test_user, THIS_WEEK, 1),
            *_by_person(test_workspace, second_user, LAST_WEEK, 2),
            *_by_agent(test_workspace, gone_agent, LAST_WEEK, 3),
        ],
    )

    trend = await _trend(client)

    folds = _folds(trend)
    assert set(folds) == {"user", "agent"}
    for kind, key in (("user", PEOPLE_FOLD), ("agent", AGENTS_FOLD)):
        assert folds[kind]["key"] == key
        assert folds[kind]["total"] == 0
        assert folds[kind]["member_count"] == 0
    previous_by_fold = {
        trend["actors"][actor_index]["folded_kind"]: count
        for _family, actor_index, count in trend["previous"]["cells"]
    }
    assert previous_by_fold == {"user": 2, "agent": 3}
    assert trend["total"] == 1
    _assert_cells_add_up(trend)


async def test_get_activity_trend_no_fold_without_an_actor_past_the_cap_or_before_it(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
):
    """Guard, green before the fix: folds appear only when someone needs one."""
    (agent,) = await _agents(db_session, test_user, 1)
    await _add(
        db_session,
        [
            *_by_person(test_workspace, test_user, THIS_WEEK, 2),
            *_by_agent(test_workspace, agent, THIS_WEEK, 1),
            *_by_person(test_workspace, test_user, LAST_WEEK, 4),
        ],
    )

    trend = await _trend(client)

    assert [actor["kind"] for actor in trend["actors"]] == ["user", "agent"]
