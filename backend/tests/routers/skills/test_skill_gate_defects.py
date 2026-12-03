# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-1 — the four gates between an unreviewed skill version and a runner.

1. A board binding may pin only a PUBLISHED version (draft, proposed and
   rejected pins are a 422).
2. The effective set serves only published versions. A stale pin at a
   non-published version makes the skill DROP OUT — it never falls back to a
   different version than the one the operator pinned.
3. Deciding a `skill_publication` approval needs the right to publish that
   skill directly (SKX-2 round 2, replacing "member or above"): admin or owner
   under the `reviewed` policy, member or above under `trusted_team`. Every
   other approval kind keeps today's membership-only gate.
4. Agent-linked API keys can never write a board skill binding, whatever the
   role of the person who created the agent.

Unpublished versions are seeded straight onto the models (as
tests/services/approvals/test_skill_publication_hook.py does) so each rule is
pinned independently of the proposals endpoint.
"""

import uuid

import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agents.agent import Agent
from app.models.approvals.approval import (
    ApprovalCategory,
    ApprovalRequest,
    ApprovalStatus,
)
from app.models.kanban.board import Board
from app.models.skills.skill import BoardSkill, Skill, SkillVersion
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.models.workspace_config import WorkspaceConfig

from tests.routers.skills.conftest import mint_agent_key, skill_md
from tests.routers.skills.test_board_skills import (
    _seed_skill,
    board_bindings_url,
    board_skills_url,
)
from tests.services.approvals.test_skill_publication_hook import seed_proposal

APPROVALS_URL = "/api/workspaces/default/approvals"

UNPUBLISHED_STATUSES = ["draft", "proposed", "rejected"]
DECISIONS = ["approved", "rejected"]


async def _add_version(
    db: AsyncSession, skill_id: str, version: int, status: str
) -> SkillVersion:
    row = SkillVersion(
        skill_id=skill_id,
        version=version,
        files=[
            {
                "path": "SKILL.md",
                "content": skill_md(body=f"{status} v{version} body\n"),
            }
        ],
        status=status,
        content_hash=f"{version:064d}",
    )
    db.add(row)
    await db.flush()
    return row


async def _seed_skill_with_unpublished_v2(
    client: AsyncClient, db: AsyncSession, slug: str, status: str
) -> Skill:
    """Published v1 (still `latest_published_version`) topped by a v2 in
    `status` — the fallback target a wrong fix would silently serve."""
    detail = await _seed_skill(client, slug, published_versions=1)
    skill = (
        await db.execute(select(Skill).where(Skill.slug == detail["slug"]))
    ).scalar_one()
    await _add_version(db, skill.id, 2, status)
    return skill


async def _force_pin(
    db: AsyncSession, board: Board, skill: Skill, version: int
) -> None:
    """Rule 1 forbids this state through the API; rows written before the
    rule (or a version rejected after being pinned) can still carry it."""
    await db.execute(
        update(BoardSkill)
        .where(BoardSkill.board_id == board.id, BoardSkill.skill_id == skill.id)
        .values(pinned_version=version)
    )
    await db.flush()


async def _add_workspace_user(
    db: AsyncSession, workspace: Workspace, role: WorkspaceRole
) -> User:
    user = User(email=f"{role.value}-decider@valaris.dev", name=role.value)
    db.add(user)
    await db.flush()
    db.add(WorkspaceMember(workspace_id=workspace.id, user_id=user.id, role=role))
    await db.flush()
    return user


async def _trust_the_team(db: AsyncSession, workspace: Workspace) -> None:
    db.add(WorkspaceConfig(workspace_id=workspace.id, skills_policy="trusted_team"))
    await db.flush()


async def _bindings(client: AsyncClient, board: Board) -> list[dict]:
    response = await client.get(board_bindings_url(board))
    assert response.status_code == 200, response.text
    return response.json()["bindings"]


async def _effective(client: AsyncClient, board: Board) -> list[dict]:
    response = await client.get(board_skills_url(board))
    assert response.status_code == 200, response.text
    return response.json()["skills"]


async def _stored_bindings(db: AsyncSession, board: Board) -> list[tuple]:
    rows = await db.execute(
        select(BoardSkill.enabled, BoardSkill.pinned_version).where(
            BoardSkill.board_id == board.id
        )
    )
    return [tuple(row) for row in rows.all()]


# --- rule 1: only a published version can be pinned ---------------------------


@pytest.mark.parametrize("unpublished_status", UNPUBLISHED_STATUSES)
async def test_bind_skill_pin_unpublished_version_422(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    unpublished_status: str,
):
    await _seed_skill_with_unpublished_v2(
        client, db_session, "gated", unpublished_status
    )

    response = await client.put(
        f"{board_skills_url(test_board)}/gated", json={"pinned_version": 2}
    )

    assert response.status_code == 422, response.text
    assert "published" in str(response.json()["detail"]).lower()
    assert await _bindings(client, test_board) == []


@pytest.mark.parametrize("unpublished_status", UNPUBLISHED_STATUSES)
async def test_repin_binding_to_unpublished_version_422_keeps_existing_pin(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    unpublished_status: str,
):
    await _seed_skill_with_unpublished_v2(
        client, db_session, "gated", unpublished_status
    )
    url = f"{board_skills_url(test_board)}/gated"
    bound = await client.put(url, json={"pinned_version": 1})
    assert bound.status_code == 200, bound.text

    response = await client.put(url, json={"pinned_version": 2, "enabled": False})

    assert response.status_code == 422, response.text
    assert "published" in str(response.json()["detail"]).lower()
    # The refusal is atomic: the `enabled` half of the PUT did not land either.
    binding = (await _bindings(client, test_board))[0]
    assert binding["pinned_version"] == 1
    assert binding["enabled"] is True
    assert [item["version"] for item in await _effective(client, test_board)] == [1]


async def test_bind_skill_pin_draft_of_never_published_skill_422(
    client: AsyncClient, test_workspace: Workspace, test_board: Board
):
    created = await client.post(
        "/api/workspaces/default/skills",
        json={
            "slug": "draft-only",
            "files": [{"path": "SKILL.md", "content": skill_md(name="draft-only")}],
        },
    )
    assert created.status_code == 201, created.text

    response = await client.put(
        f"{board_skills_url(test_board)}/draft-only", json={"pinned_version": 1}
    )

    assert response.status_code == 422, response.text
    assert "published" in str(response.json()["detail"]).lower()
    assert await _bindings(client, test_board) == []


@pytest.mark.parametrize("unpublished_status", UNPUBLISHED_STATUSES)
async def test_bind_skill_pin_published_version_beside_unpublished_succeeds(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    unpublished_status: str,
):
    await _seed_skill_with_unpublished_v2(
        client, db_session, "gated", unpublished_status
    )

    response = await client.put(
        f"{board_skills_url(test_board)}/gated", json={"pinned_version": 1}
    )

    assert response.status_code == 200, response.text
    assert response.json()["pinned_version"] == 1
    assert [item["version"] for item in await _effective(client, test_board)] == [1]


async def test_bind_skill_pin_version_published_by_approval_succeeds(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_agent: Agent,
):
    _, _, approval = await seed_proposal(db_session, test_workspace, test_agent)
    decided = await client.post(
        f"{APPROVALS_URL}/{approval.id}/decide",
        json={"decision": "approved", "reason": "reviewed"},
    )
    assert decided.status_code == 200, decided.text

    response = await client.put(
        f"{board_skills_url(test_board)}/code-review-ritual",
        json={"pinned_version": 1},
    )

    assert response.status_code == 200, response.text
    assert response.json()["pinned_version"] == 1


@pytest.mark.parametrize("unpublished_status", UNPUBLISHED_STATUSES)
async def test_unpin_binding_with_stale_unpublished_pin_succeeds(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    unpublished_status: str,
):
    """The unpin lever is the operator's way OUT of a stale pin, so the
    published-only check must look at the requested pin, never the stored one."""
    skill = await _seed_skill_with_unpublished_v2(
        client, db_session, "gated", unpublished_status
    )
    url = f"{board_skills_url(test_board)}/gated"
    await client.put(url, json={"pinned_version": 1})
    await _force_pin(db_session, test_board, skill, 2)

    toggled = await client.put(url, json={"enabled": True})
    assert toggled.status_code == 200, toggled.text
    unpinned = await client.put(url, json={"pinned_version": None})

    assert unpinned.status_code == 200, unpinned.text
    assert unpinned.json()["pinned_version"] is None
    assert [item["version"] for item in await _effective(client, test_board)] == [1]


# --- rule 2: the effective set serves only published versions -----------------


@pytest.mark.parametrize("unpublished_status", UNPUBLISHED_STATUSES)
async def test_effective_set_drops_skill_pinned_to_unpublished_version(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    unpublished_status: str,
):
    """Drop out, do not fall back: published v1 exists, and serving it would
    hand runners a version the operator explicitly pinned away from."""
    skill = await _seed_skill_with_unpublished_v2(
        client, db_session, "stale-pin", unpublished_status
    )
    await _seed_skill(client, "healthy", published_versions=1)
    await client.put(
        f"{board_skills_url(test_board)}/stale-pin", json={"pinned_version": 1}
    )
    await client.put(f"{board_skills_url(test_board)}/healthy", json={})
    await _force_pin(db_session, test_board, skill, 2)

    effective = await _effective(client, test_board)

    assert [(item["slug"], item["version"]) for item in effective] == [("healthy", 1)]
    # The operator's binding row is untouched — only the served set shrinks.
    stale = next(
        b for b in await _bindings(client, test_board) if b["slug"] == "stale-pin"
    )
    assert stale["pinned_version"] == 2
    assert stale["enabled"] is True


async def test_effective_set_drops_skill_pinned_to_draft_when_nothing_published(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
):
    created = await client.post(
        "/api/workspaces/default/skills",
        json={
            "slug": "draft-only",
            "files": [{"path": "SKILL.md", "content": skill_md(name="draft-only")}],
        },
    )
    assert created.status_code == 201, created.text
    skill = (
        await db_session.execute(select(Skill).where(Skill.slug == "draft-only"))
    ).scalar_one()
    bound = await client.put(f"{board_skills_url(test_board)}/draft-only", json={})
    assert bound.status_code == 200, bound.text
    await _force_pin(db_session, test_board, skill, 1)

    assert await _effective(client, test_board) == []


async def test_effective_set_serves_pin_again_once_pinned_version_is_published(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
):
    skill = await _seed_skill_with_unpublished_v2(
        client, db_session, "stale-pin", "draft"
    )
    await client.put(
        f"{board_skills_url(test_board)}/stale-pin", json={"pinned_version": 1}
    )
    await _force_pin(db_session, test_board, skill, 2)
    assert await _effective(client, test_board) == []

    published = await client.post(
        "/api/workspaces/default/skills/stale-pin/versions/2/publish"
    )
    assert published.status_code == 200, published.text

    effective = await _effective(client, test_board)
    assert [(item["slug"], item["version"]) for item in effective] == [("stale-pin", 2)]


@pytest.mark.parametrize("unpublished_status", UNPUBLISHED_STATUSES)
async def test_effective_set_keeps_published_pin_beside_unpublished_version(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    unpublished_status: str,
):
    await _seed_skill_with_unpublished_v2(
        client, db_session, "steady", unpublished_status
    )
    await client.put(
        f"{board_skills_url(test_board)}/steady", json={"pinned_version": 1}
    )

    effective = await _effective(client, test_board)

    assert [(item["slug"], item["version"]) for item in effective] == [("steady", 1)]


# --- rule 3: deciding a skill publication needs the right to publish ----------


@pytest.mark.parametrize("decision", DECISIONS)
async def test_decide_skill_publication_viewer_forbidden(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    decision: str,
):
    skill, version, approval = await seed_proposal(
        db_session, test_workspace, test_agent
    )
    viewer = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.viewer)

    response = await role_client.post(
        f"{APPROVALS_URL}/{approval.id}/decide",
        json={"decision": decision, "reason": "viewer decision"},
        headers={"X-User-Email": viewer.email},
    )

    assert response.status_code == 403, response.text
    await db_session.refresh(approval)
    await db_session.refresh(version)
    await db_session.refresh(skill)
    assert approval.status == ApprovalStatus.pending
    assert approval.decided_by_id is None
    assert version.status == "proposed"
    assert skill.latest_published_version is None


async def test_decide_skill_publication_viewer_may_still_read_the_approval(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
):
    _, _, approval = await seed_proposal(db_session, test_workspace, test_agent)
    viewer = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.viewer)

    response = await role_client.get(
        f"{APPROVALS_URL}/{approval.id}", headers={"X-User-Email": viewer.email}
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "pending"


@pytest.mark.parametrize("role", [WorkspaceRole.admin, WorkspaceRole.owner])
@pytest.mark.parametrize("decision", DECISIONS)
async def test_decide_skill_publication_admin_and_owner_allowed(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    role: WorkspaceRole,
    decision: str,
):
    _, version, approval = await seed_proposal(db_session, test_workspace, test_agent)
    decider = await _add_workspace_user(db_session, test_workspace, role)

    response = await role_client.post(
        f"{APPROVALS_URL}/{approval.id}/decide",
        json={"decision": decision, "reason": "reviewed"},
        headers={"X-User-Email": decider.email},
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == decision
    assert response.json()["decided_by_id"] == str(decider.id)
    await db_session.refresh(version)
    assert version.status == ("published" if decision == "approved" else "rejected")


@pytest.mark.parametrize("decision", DECISIONS)
async def test_decide_skill_publication_member_forbidden_under_reviewed(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    decision: str,
):
    """A member cannot publish directly under `reviewed`, so approving a
    proposal must not be a second door to the same outcome."""
    skill, version, approval = await seed_proposal(
        db_session, test_workspace, test_agent
    )
    member = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.member)

    response = await _decide_as(role_client, approval, member, decision)

    assert response.status_code == 403, response.text
    await db_session.refresh(version)
    await db_session.refresh(skill)
    assert version.status == "proposed"
    assert skill.latest_published_version is None
    await _assert_still_pending(db_session, approval)


@pytest.mark.parametrize("decision", DECISIONS)
async def test_decide_skill_publication_member_allowed_under_trusted_team(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    decision: str,
):
    await _trust_the_team(db_session, test_workspace)
    _, version, approval = await seed_proposal(db_session, test_workspace, test_agent)
    member = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.member)

    response = await _decide_as(role_client, approval, member, decision)

    assert response.status_code == 200, response.text
    assert response.json()["decided_by_id"] == str(member.id)
    await db_session.refresh(version)
    assert version.status == ("published" if decision == "approved" else "rejected")


@pytest.mark.parametrize("decision", DECISIONS)
async def test_decide_skill_publication_viewer_forbidden_under_trusted_team(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    decision: str,
):
    await _trust_the_team(db_session, test_workspace)
    _, version, approval = await seed_proposal(db_session, test_workspace, test_agent)
    viewer = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.viewer)

    response = await _decide_as(role_client, approval, viewer, decision)

    assert response.status_code == 403, response.text
    await db_session.refresh(version)
    assert version.status == "proposed"
    await _assert_still_pending(db_session, approval)


@pytest.mark.parametrize("decision", DECISIONS)
async def test_decide_non_skill_approval_viewer_still_allowed(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    decision: str,
):
    """Pins TODAY's behaviour for every other kind: membership alone decides.
    SKX-1 narrows `skill_publication` only."""
    _, _, approval = await seed_proposal(db_session, test_workspace, test_agent)
    approval.category = ApprovalCategory.deletion
    approval.action_payload = {"endpoint": "/api/cards/bulk-delete"}
    await db_session.flush()
    viewer = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.viewer)

    response = await role_client.post(
        f"{APPROVALS_URL}/{approval.id}/decide",
        json={"decision": decision, "reason": "viewer decision"},
        headers={"X-User-Email": viewer.email},
    )

    assert response.status_code == 200, response.text
    assert response.json()["status"] == decision
    assert response.json()["decided_by_id"] == str(viewer.id)


# --- rule 4: agent keys never write a board skill binding ---------------------


async def test_bind_skill_agent_key_forbidden(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_user: User,
):
    await _seed_skill(client, "agent-gate", published_versions=2)
    # Owned by the workspace OWNER, so the admin gate cannot be what refuses.
    raw = await mint_agent_key(db_session, test_user)
    headers = {"Authorization": f"Bearer {raw}"}
    url = f"{board_skills_url(test_board)}/agent-gate"

    for body in ({}, {"pinned_version": 1}, {"enabled": False}):
        response = await role_client.put(url, json=body, headers=headers)
        assert response.status_code == 403, (body, response.status_code, response.text)

    assert await _stored_bindings(db_session, test_board) == []


async def test_change_existing_binding_agent_key_forbidden(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_user: User,
):
    await _seed_skill(client, "agent-gate", published_versions=2)
    url = f"{board_skills_url(test_board)}/agent-gate"
    bound = await client.put(url, json={"pinned_version": 1})
    assert bound.status_code == 200, bound.text
    raw = await mint_agent_key(db_session, test_user)
    headers = {"Authorization": f"Bearer {raw}"}

    writes = [
        ("put", {"pinned_version": 2}),
        ("put", {"pinned_version": None}),
        ("put", {"enabled": False}),
        ("put", {}),
    ]
    for method, body in writes:
        response = await getattr(role_client, method)(url, json=body, headers=headers)
        assert response.status_code == 403, (body, response.status_code, response.text)

    assert await _stored_bindings(db_session, test_board) == [(True, 1)]


async def test_unbind_skill_agent_key_forbidden(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_user: User,
):
    await _seed_skill(client, "agent-gate", published_versions=1)
    url = f"{board_skills_url(test_board)}/agent-gate"
    bound = await client.put(url, json={})
    assert bound.status_code == 200, bound.text
    raw = await mint_agent_key(db_session, test_user)

    response = await role_client.delete(
        url, headers={"Authorization": f"Bearer {raw}"}
    )

    assert response.status_code == 403, response.text
    assert await _stored_bindings(db_session, test_board) == [(True, None)]


async def test_list_board_skills_agent_key_still_reads(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_user: User,
):
    """Runners fetch the effective set with exactly this kind of key."""
    await _seed_skill(client, "agent-readable", published_versions=1)
    await client.put(f"{board_skills_url(test_board)}/agent-readable", json={})
    raw = await mint_agent_key(db_session, test_user)
    headers = {"Authorization": f"Bearer {raw}"}

    effective = await role_client.get(board_skills_url(test_board), headers=headers)
    bindings = await role_client.get(board_bindings_url(test_board), headers=headers)

    assert effective.status_code == 200, effective.text
    assert [item["slug"] for item in effective.json()["skills"]] == ["agent-readable"]
    assert bindings.status_code == 200, bindings.text


async def test_bind_pin_and_unbind_skill_human_api_key_still_allowed(
    plain_key_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
):
    await _seed_skill(client, "human-key", published_versions=2)
    url = f"{board_skills_url(test_board)}/human-key"

    bound = await plain_key_client.put(url, json={})
    assert bound.status_code == 200, bound.text
    pinned = await plain_key_client.put(url, json={"pinned_version": 1})
    assert pinned.status_code == 200, pinned.text
    assert await _stored_bindings(db_session, test_board) == [(True, 1)]

    unbound = await plain_key_client.delete(url)
    assert unbound.status_code == 204, unbound.text
    assert await _stored_bindings(db_session, test_board) == []


async def test_bind_skill_human_admin_session_still_allowed(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
):
    await _seed_skill(client, "admin-bound", published_versions=1)
    admin = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.admin)
    headers = {"X-User-Email": admin.email}
    url = f"{board_skills_url(test_board)}/admin-bound"

    bound = await role_client.put(url, json={"pinned_version": 1}, headers=headers)
    assert bound.status_code == 200, bound.text
    unbound = await role_client.delete(url, headers=headers)
    assert unbound.status_code == 204, unbound.text


# --- review gap A: only a version's own pending proposal can decide it --------
#
# `POST /approvals` takes `category=skill_publication` with any payload from any
# caller, so the approval row alone proves nothing. The version must be
# `proposed` AND carry this approval's id — the link only the proposals
# endpoint writes.


async def _seed_genuine_proposal(
    db: AsyncSession, workspace: Workspace, agent: Agent
) -> tuple[Skill, SkillVersion, ApprovalRequest]:
    # seed_proposal leaves `approval_id` unset; propose_skill always links it.
    skill, version, approval = await seed_proposal(db, workspace, agent)
    version.approval_id = approval.id
    await db.flush()
    return skill, version, approval


async def _forge_publication_approval(
    client: AsyncClient,
    db: AsyncSession,
    agent: Agent,
    skill: Skill,
    version: int,
) -> ApprovalRequest:
    """The payload shape propose_skill writes, sent through the generic route."""
    response = await client.post(
        APPROVALS_URL,
        json={
            "agent_id": str(agent.id),
            "category": "skill_publication",
            "action_description": f"Publish skill {skill.slug} version {version}",
            "action_payload": {
                "skill_id": str(skill.id),
                "version": version,
                "slug": skill.slug,
            },
        },
    )
    assert response.status_code == 201, response.text
    assert response.json()["status"] == "pending"
    forged = (
        await db.execute(
            select(ApprovalRequest).where(
                ApprovalRequest.id == uuid.UUID(response.json()["id"])
            )
        )
    ).scalar_one()
    return forged


async def _decide_as(
    role_client: AsyncClient, approval: ApprovalRequest, decider: User, decision: str
):
    return await role_client.post(
        f"{APPROVALS_URL}/{approval.id}/decide",
        json={"decision": decision, "reason": "reviewed"},
        headers={"X-User-Email": decider.email},
    )


async def _assert_still_pending(db: AsyncSession, approval: ApprovalRequest) -> None:
    await db.refresh(approval)
    assert approval.status == ApprovalStatus.pending
    assert approval.decided_by_id is None


async def test_decide_forged_publication_approved_does_not_publish_draft(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_agent: Agent,
):
    skill = await _seed_skill_with_unpublished_v2(client, db_session, "forged", "draft")
    bound = await client.put(f"{board_skills_url(test_board)}/forged", json={})
    assert bound.status_code == 200, bound.text
    forged = await _forge_publication_approval(
        client, db_session, test_agent, skill, version=2
    )
    admin = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.admin)

    response = await _decide_as(role_client, forged, admin, "approved")

    assert response.status_code == 409, response.text
    draft = (
        await db_session.execute(
            select(SkillVersion).where(
                SkillVersion.skill_id == skill.id, SkillVersion.version == 2
            )
        )
    ).scalar_one()
    await db_session.refresh(draft)
    await db_session.refresh(skill)
    assert draft.status == "draft"
    assert skill.latest_published_version == 1
    assert [
        (item["slug"], item["version"]) for item in await _effective(client, test_board)
    ] == [("forged", 1)]
    await _assert_still_pending(db_session, forged)


async def test_decide_forged_publication_approved_does_not_publish_never_published_draft(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_agent: Agent,
):
    created = await client.post(
        "/api/workspaces/default/skills",
        json={
            "slug": "draft-only",
            "files": [{"path": "SKILL.md", "content": skill_md(name="draft-only")}],
        },
    )
    assert created.status_code == 201, created.text
    skill = (
        await db_session.execute(select(Skill).where(Skill.slug == "draft-only"))
    ).scalar_one()
    bound = await client.put(f"{board_skills_url(test_board)}/draft-only", json={})
    assert bound.status_code == 200, bound.text
    forged = await _forge_publication_approval(
        client, db_session, test_agent, skill, version=1
    )
    admin = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.admin)

    response = await _decide_as(role_client, forged, admin, "approved")

    assert response.status_code == 409, response.text
    await db_session.refresh(skill)
    assert skill.latest_published_version is None
    assert await _effective(client, test_board) == []
    await _assert_still_pending(db_session, forged)


async def test_decide_forged_publication_rejected_does_not_reject_published_version(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    test_agent: Agent,
):
    detail = await _seed_skill(client, "live", published_versions=1)
    skill = (
        await db_session.execute(select(Skill).where(Skill.slug == detail["slug"]))
    ).scalar_one()
    bound = await client.put(f"{board_skills_url(test_board)}/live", json={})
    assert bound.status_code == 200, bound.text
    forged = await _forge_publication_approval(
        client, db_session, test_agent, skill, version=1
    )
    admin = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.admin)

    response = await _decide_as(role_client, forged, admin, "rejected")

    assert response.status_code == 409, response.text
    published = (
        await db_session.execute(
            select(SkillVersion).where(
                SkillVersion.skill_id == skill.id, SkillVersion.version == 1
            )
        )
    ).scalar_one()
    await db_session.refresh(published)
    await db_session.refresh(skill)
    assert published.status == "published"
    assert skill.latest_published_version == 1
    assert [
        (item["slug"], item["version"]) for item in await _effective(client, test_board)
    ] == [("live", 1)]
    await _assert_still_pending(db_session, forged)


@pytest.mark.parametrize("decision", DECISIONS)
async def test_decide_second_approval_naming_proposed_version_does_not_decide_it(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    decision: str,
):
    skill, version, genuine = await _seed_genuine_proposal(
        db_session, test_workspace, test_agent
    )
    forged = await _forge_publication_approval(
        client, db_session, test_agent, skill, version=version.version
    )
    admin = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.admin)

    response = await _decide_as(role_client, forged, admin, decision)

    assert response.status_code == 409, response.text
    await db_session.refresh(version)
    await db_session.refresh(skill)
    assert version.status == "proposed"
    assert version.approval_id == genuine.id
    assert skill.latest_published_version is None
    await _assert_still_pending(db_session, forged)
    await _assert_still_pending(db_session, genuine)


async def test_decide_genuine_approval_still_publishes_after_forged_one_is_refused(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
):
    skill, version, genuine = await _seed_genuine_proposal(
        db_session, test_workspace, test_agent
    )
    forged = await _forge_publication_approval(
        client, db_session, test_agent, skill, version=version.version
    )
    admin = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.admin)

    refused = await _decide_as(role_client, forged, admin, "approved")
    assert refused.status_code == 409, refused.text
    await db_session.refresh(version)
    assert version.status == "proposed"

    response = await _decide_as(role_client, genuine, admin, "approved")

    assert response.status_code == 200, response.text
    await db_session.refresh(version)
    await db_session.refresh(skill)
    assert version.status == "published"
    assert skill.latest_published_version == version.version


async def test_decide_genuine_proposal_approved_by_member_publishes_under_trusted_team(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
):
    await _trust_the_team(db_session, test_workspace)
    skill, version, genuine = await _seed_genuine_proposal(
        db_session, test_workspace, test_agent
    )
    member = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.member)

    response = await _decide_as(role_client, genuine, member, "approved")

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "approved"
    assert response.json()["decided_by_id"] == str(member.id)
    await db_session.refresh(version)
    await db_session.refresh(skill)
    assert version.status == "published"
    assert skill.latest_published_version == 1


async def test_decide_genuine_proposal_rejected_by_member_marks_version_rejected_under_trusted_team(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
):
    await _trust_the_team(db_session, test_workspace)
    skill, version, genuine = await _seed_genuine_proposal(
        db_session, test_workspace, test_agent
    )
    member = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.member)

    response = await _decide_as(role_client, genuine, member, "rejected")

    assert response.status_code == 200, response.text
    assert response.json()["status"] == "rejected"
    await db_session.refresh(version)
    await db_session.refresh(skill)
    assert version.status == "rejected"
    assert skill.latest_published_version is None


@pytest.mark.parametrize("decision", DECISIONS)
async def test_decide_already_decided_skill_publication_viewer_forbidden(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    decision: str,
):
    """403, not the 409 an allowed decider gets: the role check comes first, so
    a viewer learns nothing about the approval's state from the status code."""
    _, version, genuine = await _seed_genuine_proposal(
        db_session, test_workspace, test_agent
    )
    first = await client.post(
        f"{APPROVALS_URL}/{genuine.id}/decide",
        json={"decision": "approved", "reason": "reviewed"},
    )
    assert first.status_code == 200, first.text
    viewer = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.viewer)

    response = await _decide_as(role_client, genuine, viewer, decision)

    assert response.status_code == 403, response.text
    await db_session.refresh(genuine)
    await db_session.refresh(version)
    assert genuine.status == ApprovalStatus.approved
    assert version.status == "published"


@pytest.mark.parametrize("decision", DECISIONS)
async def test_decide_already_decided_skill_publication_member_forbidden_under_reviewed(
    role_client: AsyncClient,
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    decision: str,
):
    _, version, genuine = await _seed_genuine_proposal(
        db_session, test_workspace, test_agent
    )
    first = await client.post(
        f"{APPROVALS_URL}/{genuine.id}/decide",
        json={"decision": "approved", "reason": "reviewed"},
    )
    assert first.status_code == 200, first.text
    member = await _add_workspace_user(db_session, test_workspace, WorkspaceRole.member)

    response = await _decide_as(role_client, genuine, member, decision)

    assert response.status_code == 403, response.text
    await db_session.refresh(genuine)
    await db_session.refresh(version)
    assert genuine.status == ApprovalStatus.approved
    assert version.status == "published"


# --- review gap B: the bindings listing never resolves an unpublished pin -----


@pytest.mark.parametrize("unpublished_status", UNPUBLISHED_STATUSES)
async def test_list_bindings_stale_unpublished_pin_resolves_to_nothing(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    unpublished_status: str,
):
    """`resolved_version` promises what the effective set WOULD use, and rule 2
    makes that nothing — not the pinned row, and not a fallback to v1."""
    skill = await _seed_skill_with_unpublished_v2(
        client, db_session, "stale-pin", unpublished_status
    )
    await client.put(
        f"{board_skills_url(test_board)}/stale-pin", json={"pinned_version": 1}
    )
    await _force_pin(db_session, test_board, skill, 2)

    bindings = await _bindings(client, test_board)

    assert [b["slug"] for b in bindings] == ["stale-pin"]
    assert bindings[0]["pinned_version"] == 2
    assert bindings[0]["enabled"] is True
    assert bindings[0]["resolved_version"] is None


async def test_list_bindings_stale_draft_pin_keeps_healthy_neighbour_resolved(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
):
    skill = await _seed_skill_with_unpublished_v2(
        client, db_session, "stale-pin", "draft"
    )
    await _seed_skill(client, "healthy", published_versions=1)
    await client.put(
        f"{board_skills_url(test_board)}/stale-pin", json={"pinned_version": 1}
    )
    await client.put(f"{board_skills_url(test_board)}/healthy", json={})
    await _force_pin(db_session, test_board, skill, 2)

    bindings = await _bindings(client, test_board)

    assert [
        (b["slug"], b["pinned_version"], b["resolved_version"]) for b in bindings
    ] == [("healthy", None, 1), ("stale-pin", 2, None)]


@pytest.mark.parametrize("unpublished_status", UNPUBLISHED_STATUSES)
async def test_list_bindings_published_pin_beside_unpublished_version_resolves_to_pin(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    unpublished_status: str,
):
    await _seed_skill_with_unpublished_v2(
        client, db_session, "steady", unpublished_status
    )
    await client.put(
        f"{board_skills_url(test_board)}/steady", json={"pinned_version": 1}
    )

    binding = (await _bindings(client, test_board))[0]

    assert binding["pinned_version"] == 1
    assert binding["resolved_version"] == 1


@pytest.mark.parametrize("unpublished_status", UNPUBLISHED_STATUSES)
async def test_list_bindings_unpinned_resolves_to_latest_published(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_board: Board,
    unpublished_status: str,
):
    await _seed_skill_with_unpublished_v2(
        client, db_session, "floating", unpublished_status
    )
    await client.put(f"{board_skills_url(test_board)}/floating", json={})

    binding = (await _bindings(client, test_board))[0]

    assert binding["pinned_version"] is None
    assert binding["resolved_version"] == 1
