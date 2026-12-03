# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-2 — the workspace skills policy: `reviewed` or `trusted_team`.

RED phase. The rule table every test below is derived from:

    writes (create, add version, publish, archive, unarchive, catalog activate,
    bind, pin, unbind)
                      reviewed            trusted_team
      owner / admin   session, own key    session, own key
      member          refused             session, own key
      viewer          refused             refused
      agent-linked    refused             refused          (whoever owns the key)

    reads                    every workspace member and every key, both levels
    propose                  agent-linked keys only, both levels; always a
                             pending approval, never an auto-publish
    decide a proposal        whoever may publish directly: the same cell of
                             the writes table, so a member only under
                             `trusted_team`; never an agent-linked key
    read the policy          every workspace member
    change the policy        owner / admin, refused whenever the request
                             authenticated with an API key (any key); a key
                             re-sending the stored value is a no-op, not a
                             refusal

`reviewed` is today's behaviour, so its half of every matrix is a pin that is
green before any implementation. `trusted_team` is reached through
`PATCH /config {"skills_policy": ...}` — the assumed shape, see
`_switch_policy`.

"Session" in the matrices is every non-key login: the dev header here, a
session cookie or IAP in production. The policy-change rule is drawn on that
same line — refused for `api_key`, allowed for everything else.
"""

import uuid
from dataclasses import dataclass

import pytest
import pytest_asyncio
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.agents.agent import Agent
from app.models.approvals.approval import ApprovalRequest, ApprovalStatus
from app.models.kanban.board import Board
from app.models.skills.skill import BoardSkill, Skill, SkillAuditEvent, SkillVersion
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.models.workspace_config import WorkspaceConfig

from tests.conftest import _raw_api_key
from tests.routers.skills.conftest import mint_agent_key, skill_md
from tests.services.approvals.test_skill_publication_hook import seed_proposal

CONFIG_URL = "/api/workspaces/default/config"
SKILLS_URL = "/api/workspaces/default/skills"
PROPOSALS_URL = f"{SKILLS_URL}/proposals"
CATALOG_URL = "/api/workspaces/default/skill-catalog"
APPROVALS_URL = "/api/workspaces/default/approvals"

CATALOG_ID = "commit-message-conventions"
SLUG = "matrix-skill"

REVIEWED = "reviewed"
TRUSTED_TEAM = "trusted_team"
POLICIES = [REVIEWED, TRUSTED_TEAM]

ROLES = ["owner", "admin", "member", "viewer"]

SESSION = "session"
PLAIN_KEY = "plain_key"
AGENT_KEY = "agent_key"
HUMAN_CREDENTIALS = [SESSION, PLAIN_KEY]
CREDENTIALS = [SESSION, PLAIN_KEY, AGENT_KEY]

# What a non-key login is recorded as: `session` behind a cookie, `dev` in the
# header tier this test app runs.
INTERACTIVE_METHODS = {"session", "dev"}

REJECTED_POLICY_VALUES = [
    # Designed, deliberately not built.
    "open",
    "",
    "TRUSTED_TEAM",
    "trusted-team",
    "admin_only",
    7,
    True,
    ["trusted_team"],
]


@dataclass(frozen=True)
class Credential:
    user: User
    headers: dict[str, str]
    api_key_id: uuid.UUID | None


@pytest_asyncio.fixture
async def people(
    db_session: AsyncSession, test_workspace: Workspace, test_user: User
) -> dict[str, User]:
    by_role = {"owner": test_user}
    for role in (WorkspaceRole.admin, WorkspaceRole.member, WorkspaceRole.viewer):
        user = User(email=f"{role.value}-skx2@valaris.dev", name=role.value)
        db_session.add(user)
        await db_session.flush()
        db_session.add(
            WorkspaceMember(
                workspace_id=test_workspace.id, user_id=user.id, role=role
            )
        )
        by_role[role.value] = user
    await db_session.flush()
    return by_role


def _session_of(user: User) -> Credential:
    return Credential(user, {"X-User-Email": user.email}, None)


async def _credential(db: AsyncSession, user: User, kind: str) -> Credential:
    if kind == SESSION:
        return _session_of(user)
    if kind == PLAIN_KEY:
        key, raw = _raw_api_key(user, f"personal-{user.name}")
        db.add(key)
        await db.flush()
        return Credential(user, {"Authorization": f"Bearer {raw}"}, key.id)
    raw = await mint_agent_key(db, user)
    return Credential(user, {"Authorization": f"Bearer {raw}"}, None)


def _may_write(policy: str, role: str, kind: str) -> bool:
    if kind == AGENT_KEY or role == "viewer":
        return False
    if role in ("owner", "admin"):
        return True
    return policy == TRUSTED_TEAM


async def _stored_policy(client: AsyncClient, owner: User):
    response = await client.get(CONFIG_URL, headers=_session_of(owner).headers)
    assert response.status_code == 200, response.text
    return response.json().get("skills_policy")


async def _switch_policy(client: AsyncClient, owner: User, policy: str) -> None:
    """`reviewed` is left untouched on purpose: the pins must hold for a
    workspace that has never heard of the setting."""
    if policy == REVIEWED:
        return
    response = await client.patch(
        CONFIG_URL, json={"skills_policy": policy}, headers=_session_of(owner).headers
    )
    assert response.status_code == 200, response.text
    # Without this a refusal under `trusted_team` would pass against a backend
    # that silently dropped the unknown field and is still on `reviewed`.
    assert response.json().get("skills_policy") == policy, (
        "PATCH /config did not store skills_policy"
    )


def _files(body: str = "v1 body\n", name: str = SLUG) -> list[dict]:
    return [{"path": "SKILL.md", "content": skill_md(name=name, body=body)}]


def _binding_url(board: Board, slug: str = SLUG) -> str:
    return f"/api/workspaces/default/boards/{board.id}/skills/{slug}"


async def _owner_seeds_skill(
    client: AsyncClient, owner: User, *, publish: bool = True, slug: str = SLUG
) -> None:
    headers = _session_of(owner).headers
    created = await client.post(
        SKILLS_URL, json={"slug": slug, "files": _files(name=slug)}, headers=headers
    )
    assert created.status_code == 201, created.text
    if publish:
        published = await client.post(
            f"{SKILLS_URL}/{slug}/versions/1/publish", headers=headers
        )
        assert published.status_code == 200, published.text


# --- the nine write routes ------------------------------------------------------
#
# Each action is (owner-side preparation, the request under test, success code).


async def _prepare_nothing(client, owner, board):
    return None


async def _prepare_published_skill(client, owner, board):
    await _owner_seeds_skill(client, owner)


async def _prepare_draft_skill(client, owner, board):
    await _owner_seeds_skill(client, owner, publish=False)


async def _prepare_archived_skill(client, owner, board):
    await _owner_seeds_skill(client, owner)
    archived = await client.post(
        f"{SKILLS_URL}/{SLUG}/archive", headers=_session_of(owner).headers
    )
    assert archived.status_code == 200, archived.text


async def _prepare_bound_skill(client, owner, board):
    await _owner_seeds_skill(client, owner)
    bound = await client.put(
        _binding_url(board), json={}, headers=_session_of(owner).headers
    )
    assert bound.status_code == 200, bound.text


async def _send_create(client, headers, board):
    return await client.post(
        SKILLS_URL, json={"slug": SLUG, "files": _files()}, headers=headers
    )


async def _send_add_version(client, headers, board):
    return await client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={"files": _files(body="v2 body\n")},
        headers=headers,
    )


async def _send_publish(client, headers, board):
    return await client.post(f"{SKILLS_URL}/{SLUG}/versions/1/publish", headers=headers)


async def _send_archive(client, headers, board):
    return await client.post(f"{SKILLS_URL}/{SLUG}/archive", headers=headers)


async def _send_unarchive(client, headers, board):
    return await client.post(f"{SKILLS_URL}/{SLUG}/unarchive", headers=headers)


async def _send_activate_catalog(client, headers, board):
    return await client.post(f"{CATALOG_URL}/{CATALOG_ID}/activate", headers=headers)


async def _send_bind(client, headers, board):
    return await client.put(_binding_url(board), json={}, headers=headers)


async def _send_pin(client, headers, board):
    return await client.put(
        _binding_url(board), json={"pinned_version": 1}, headers=headers
    )


async def _send_unbind(client, headers, board):
    return await client.delete(_binding_url(board), headers=headers)


WRITE_ACTIONS = {
    "create": (_prepare_nothing, _send_create, 201),
    "add_version": (_prepare_published_skill, _send_add_version, 201),
    "publish": (_prepare_draft_skill, _send_publish, 200),
    "archive": (_prepare_published_skill, _send_archive, 200),
    "unarchive": (_prepare_archived_skill, _send_unarchive, 200),
    "activate_catalog": (_prepare_nothing, _send_activate_catalog, 201),
    "bind": (_prepare_published_skill, _send_bind, 200),
    "pin": (_prepare_published_skill, _send_pin, 200),
    "unbind": (_prepare_bound_skill, _send_unbind, 204),
}


@pytest.mark.parametrize("action", list(WRITE_ACTIONS))
@pytest.mark.parametrize("kind", CREDENTIALS)
@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize("policy", POLICIES)
async def test_write_skill_role_credential_policy_matrix(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    policy: str,
    role: str,
    kind: str,
    action: str,
):
    prepare, send, success_status = WRITE_ACTIONS[action]
    await _switch_policy(role_client, people["owner"], policy)
    await prepare(role_client, people["owner"], test_board)
    credential = await _credential(db_session, people[role], kind)

    response = await send(role_client, credential.headers, test_board)

    expected = success_status if _may_write(policy, role, kind) else 403
    assert response.status_code == expected, (
        f"{action} as {role}/{kind} under {policy}: "
        f"{response.status_code} {response.text}"
    )


@pytest.mark.parametrize("kind", CREDENTIALS)
@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize("policy", POLICIES)
async def test_read_skills_open_to_every_member_and_key(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    policy: str,
    role: str,
    kind: str,
):
    await _switch_policy(role_client, people["owner"], policy)
    await _prepare_bound_skill(role_client, people["owner"], test_board)
    credential = await _credential(db_session, people[role], kind)

    listing = await role_client.get(SKILLS_URL, headers=credential.headers)
    detail = await role_client.get(f"{SKILLS_URL}/{SLUG}", headers=credential.headers)
    effective = await role_client.get(
        f"/api/workspaces/default/boards/{test_board.id}/skills",
        headers=credential.headers,
    )

    assert listing.status_code == 200, listing.text
    assert detail.status_code == 200, detail.text
    assert effective.status_code == 200, effective.text
    assert [item["slug"] for item in effective.json()["skills"]] == [SLUG]


# --- refusals leave nothing behind -----------------------------------------------


@pytest.mark.parametrize("policy", POLICIES)
async def test_create_skill_viewer_refused_leaves_no_skill(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    policy: str,
):
    await _switch_policy(role_client, people["owner"], policy)

    response = await _send_create(
        role_client, _session_of(people["viewer"]).headers, None
    )

    assert response.status_code == 403, response.text
    assert (await db_session.execute(select(Skill))).scalars().all() == []


@pytest.mark.parametrize("policy", POLICIES)
async def test_bind_skill_member_owned_agent_key_refused_leaves_no_binding(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    policy: str,
):
    await _switch_policy(role_client, people["owner"], policy)
    await _owner_seeds_skill(role_client, people["owner"])
    runner = await _credential(db_session, people["member"], AGENT_KEY)

    for body in ({}, {"pinned_version": 1}, {"enabled": False}):
        response = await role_client.put(
            _binding_url(test_board), json=body, headers=runner.headers
        )
        assert response.status_code == 403, (body, response.text)

    assert (await db_session.execute(select(BoardSkill))).scalars().all() == []


# --- the outcome the card promises -------------------------------------------------


@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
async def test_member_authors_publishes_and_binds_without_an_admin_under_trusted_team(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    kind: str,
):
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    member = await _credential(db_session, people["member"], kind)

    created = await _send_create(role_client, member.headers, test_board)
    assert created.status_code == 201, created.text
    edited = await _send_add_version(role_client, member.headers, test_board)
    assert edited.status_code == 201, edited.text
    published = await role_client.post(
        f"{SKILLS_URL}/{SLUG}/versions/2/publish", headers=member.headers
    )
    assert published.status_code == 200, published.text
    bound = await _send_bind(role_client, member.headers, test_board)
    assert bound.status_code == 200, bound.text

    effective = await role_client.get(
        f"/api/workspaces/default/boards/{test_board.id}/skills",
        headers=member.headers,
    )
    assert [(item["slug"], item["version"]) for item in effective.json()["skills"]] == [
        (SLUG, 2)
    ]


async def test_member_loses_write_access_when_policy_returns_to_reviewed(
    role_client: AsyncClient, test_board: Board, people: dict[str, User]
):
    owner_headers = _session_of(people["owner"]).headers
    member_headers = _session_of(people["member"]).headers
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    created = await _send_create(role_client, member_headers, test_board)
    assert created.status_code == 201, created.text

    restored = await role_client.patch(
        CONFIG_URL, json={"skills_policy": REVIEWED}, headers=owner_headers
    )
    assert restored.status_code == 200, restored.text
    assert restored.json()["skills_policy"] == REVIEWED

    for send in (_send_add_version, _send_publish, _send_archive, _send_bind):
        response = await send(role_client, member_headers, test_board)
        assert response.status_code == 403, (send.__name__, response.text)


async def test_trusted_team_in_one_workspace_does_not_relax_another(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
):
    other = Workspace(name="Other", slug="other", created_by=people["owner"].id)
    db_session.add(other)
    await db_session.flush()
    db_session.add_all(
        [
            WorkspaceMember(
                workspace_id=other.id,
                user_id=people["owner"].id,
                role=WorkspaceRole.owner,
            ),
            WorkspaceMember(
                workspace_id=other.id,
                user_id=people["member"].id,
                role=WorkspaceRole.member,
            ),
        ]
    )
    await db_session.flush()
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)

    response = await role_client.post(
        "/api/workspaces/other/skills",
        json={"slug": SLUG, "files": _files()},
        headers=_session_of(people["member"]).headers,
    )

    assert response.status_code == 403, response.text
    other_config = await role_client.get(
        "/api/workspaces/other/config", headers=_session_of(people["owner"]).headers
    )
    assert other_config.json()["skills_policy"] == REVIEWED


# --- SKX-1 gates survive the relaxed level ------------------------------------------


async def test_pin_draft_version_member_422_under_trusted_team(
    role_client: AsyncClient, test_board: Board, people: dict[str, User]
):
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    await _owner_seeds_skill(role_client, people["owner"])
    member_headers = _session_of(people["member"]).headers
    drafted = await _send_add_version(role_client, member_headers, test_board)
    assert drafted.status_code == 201, drafted.text

    response = await role_client.put(
        _binding_url(test_board), json={"pinned_version": 2}, headers=member_headers
    )

    assert response.status_code == 422, response.text
    assert "published" in str(response.json()["detail"]).lower()


async def test_effective_set_ignores_member_draft_under_trusted_team(
    role_client: AsyncClient, test_board: Board, people: dict[str, User]
):
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    member_headers = _session_of(people["member"]).headers
    await _owner_seeds_skill(role_client, people["owner"])
    bound = await _send_bind(role_client, member_headers, test_board)
    assert bound.status_code == 200, bound.text
    drafted = await _send_add_version(role_client, member_headers, test_board)
    assert drafted.status_code == 201, drafted.text

    effective = await role_client.get(
        f"/api/workspaces/default/boards/{test_board.id}/skills",
        headers=member_headers,
    )

    assert [item["version"] for item in effective.json()["skills"]] == [1]


# --- runner proposals: still an approval, one click from a member -------------------


async def _propose(client: AsyncClient, headers: dict, slug: str = SLUG):
    return await client.post(
        PROPOSALS_URL, json={"slug": slug, "files": _files(name=slug)}, headers=headers
    )


@pytest.mark.parametrize("key_owner_role", ["owner", "member"])
@pytest.mark.parametrize("policy", POLICIES)
async def test_propose_skill_agent_key_waits_for_approval_and_never_auto_publishes(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    policy: str,
    key_owner_role: str,
):
    await _switch_policy(role_client, people["owner"], policy)
    runner = await _credential(db_session, people[key_owner_role], AGENT_KEY)

    response = await _propose(role_client, runner.headers)

    assert response.status_code == 201, response.text
    approval = (
        await db_session.execute(
            select(ApprovalRequest).where(
                ApprovalRequest.id == uuid.UUID(response.json()["approval_id"])
            )
        )
    ).scalar_one()
    assert approval.status == ApprovalStatus.pending
    skill = (await db_session.execute(select(Skill))).scalar_one()
    version = (await db_session.execute(select(SkillVersion))).scalar_one()
    assert version.status == "proposed"
    assert skill.latest_published_version is None


@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
@pytest.mark.parametrize("role", ["owner", "member"])
@pytest.mark.parametrize("policy", POLICIES)
async def test_propose_skill_human_caller_forbidden_at_both_levels(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    policy: str,
    role: str,
    kind: str,
):
    await _switch_policy(role_client, people["owner"], policy)
    credential = await _credential(db_session, people[role], kind)

    response = await _propose(role_client, credential.headers)

    assert response.status_code == 403, response.text
    assert (await db_session.execute(select(Skill))).scalars().all() == []


@pytest.mark.parametrize("decision", ["approved", "rejected"])
@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize("policy", POLICIES)
async def test_decide_skill_proposal_follows_the_direct_publish_rule(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    people: dict[str, User],
    policy: str,
    role: str,
    kind: str,
    decision: str,
):
    await _switch_policy(role_client, people["owner"], policy)
    skill, version, approval = await seed_proposal(
        db_session, test_workspace, test_agent
    )
    credential = await _credential(db_session, people[role], kind)

    response = await role_client.post(
        f"{APPROVALS_URL}/{approval.id}/decide",
        json={"decision": decision, "reason": "one click"},
        headers=credential.headers,
    )

    await db_session.refresh(version)
    await db_session.refresh(skill)
    await db_session.refresh(approval)
    if _may_write(policy, role, kind):
        assert response.status_code == 200, response.text
        assert response.json()["decided_by_id"] == str(people[role].id)
        assert version.status == (
            "published" if decision == "approved" else "rejected"
        )
    else:
        assert response.status_code == 403, response.text
        assert version.status == "proposed"
        assert skill.latest_published_version is None
        assert approval.status == ApprovalStatus.pending


@pytest.mark.parametrize("role", ["member", "viewer"])
@pytest.mark.parametrize("policy", POLICIES)
async def test_decide_non_skill_approval_stays_membership_only(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_agent: Agent,
    people: dict[str, User],
    policy: str,
    role: str,
):
    await _switch_policy(role_client, people["owner"], policy)
    created = await role_client.post(
        APPROVALS_URL,
        json={
            "agent_id": str(test_agent.id),
            "category": "deletion",
            "action_description": "Delete a stale branch",
            "action_payload": {"branch": "stale"},
        },
        headers=_session_of(people["owner"]).headers,
    )
    assert created.status_code == 201, created.text
    assert created.json()["status"] == "pending"

    response = await role_client.post(
        f"{APPROVALS_URL}/{created.json()['id']}/decide",
        json={"decision": "approved", "reason": "fine"},
        headers=_session_of(people[role]).headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["decided_by_id"] == str(people[role].id)


@pytest.mark.parametrize("key_owner_role", ["owner", "member"])
@pytest.mark.parametrize("policy", POLICIES)
async def test_decide_skill_proposal_agent_key_forbidden(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_agent: Agent,
    people: dict[str, User],
    policy: str,
    key_owner_role: str,
):
    """A runner that could approve would publish its own submission."""
    await _switch_policy(role_client, people["owner"], policy)
    skill, version, approval = await seed_proposal(
        db_session, test_workspace, test_agent
    )
    runner = await _credential(db_session, people[key_owner_role], AGENT_KEY)

    response = await role_client.post(
        f"{APPROVALS_URL}/{approval.id}/decide",
        json={"decision": "approved", "reason": "self approval"},
        headers=runner.headers,
    )

    assert response.status_code == 403, response.text
    await db_session.refresh(version)
    await db_session.refresh(approval)
    assert version.status == "proposed"
    assert approval.status == ApprovalStatus.pending


async def test_runner_proposal_published_by_one_member_click_under_trusted_team(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
):
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    runner = await _credential(db_session, people["owner"], AGENT_KEY)
    proposed = await _propose(role_client, runner.headers)
    assert proposed.status_code == 201, proposed.text
    member_headers = _session_of(people["member"]).headers

    decided = await role_client.post(
        f"{APPROVALS_URL}/{proposed.json()['approval_id']}/decide",
        json={"decision": "approved", "reason": "looks right"},
        headers=member_headers,
    )

    assert decided.status_code == 200, decided.text
    detail = await role_client.get(f"{SKILLS_URL}/{SLUG}", headers=member_headers)
    assert detail.json()["latest_published_version"] == 1
    bound = await _send_bind(role_client, member_headers, test_board)
    assert bound.status_code == 200, bound.text


# --- credential kind on every publish -------------------------------------------------


@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
@pytest.mark.parametrize(
    ("policy", "role"), [(REVIEWED, "owner"), (TRUSTED_TEAM, "member")]
)
async def test_publish_skill_records_credential_kind_on_published_event(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_board: Board,
    people: dict[str, User],
    policy: str,
    role: str,
    kind: str,
):
    await _switch_policy(role_client, people["owner"], policy)
    await _owner_seeds_skill(role_client, people["owner"], publish=False)
    credential = await _credential(db_session, people[role], kind)

    response = await _send_publish(role_client, credential.headers, test_board)

    assert response.status_code == 200, response.text
    published_event = (
        await db_session.execute(
            select(SkillAuditEvent).where(SkillAuditEvent.event_type == "published")
        )
    ).scalar_one()
    actor = published_event.actor
    assert actor["user_id"] == str(people[role].id)
    assert actor["agent_id"] is None
    if kind == PLAIN_KEY:
        assert actor["authentication_method"] == "api_key"
        assert actor["credential_id"] == str(credential.api_key_id)
    else:
        assert actor["authentication_method"] in INTERACTIVE_METHODS
        assert actor["credential_id"] is None


# --- reading the policy ---------------------------------------------------------------


@pytest.mark.parametrize("kind", CREDENTIALS)
@pytest.mark.parametrize("role", ROLES)
async def test_get_config_skills_policy_defaults_to_reviewed_for_every_member(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    role: str,
    kind: str,
):
    credential = await _credential(db_session, people[role], kind)

    response = await role_client.get(CONFIG_URL, headers=credential.headers)

    assert response.status_code == 200, response.text
    assert response.json().get("skills_policy") == REVIEWED


@pytest.mark.parametrize("role", ROLES)
async def test_get_config_skills_policy_shows_trusted_team_to_every_member(
    role_client: AsyncClient, people: dict[str, User], role: str
):
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)

    response = await role_client.get(
        CONFIG_URL, headers=_session_of(people[role]).headers
    )

    assert response.status_code == 200, response.text
    assert response.json()["skills_policy"] == TRUSTED_TEAM


async def test_get_config_skills_policy_non_member_forbidden(
    role_client: AsyncClient, people: dict[str, User]
):
    response = await role_client.get(
        CONFIG_URL, headers={"X-User-Email": "stranger-skx2@valaris.dev"}
    )

    assert response.status_code == 403, response.text


async def test_get_config_skills_policy_reviewed_for_config_row_predating_the_setting(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    people: dict[str, User],
):
    db_session.add(WorkspaceConfig(workspace_id=test_workspace.id))
    await db_session.flush()

    assert await _stored_policy(role_client, people["owner"]) == REVIEWED


def test_skills_policy_column_backfills_existing_rows_as_reviewed():
    column = WorkspaceConfig.__table__.c.get("skills_policy")

    assert column is not None, "workspace_configs has no skills_policy column"
    assert column.nullable is False
    assert column.server_default is not None
    assert str(column.server_default.arg).strip("'") == REVIEWED


# --- changing the policy ----------------------------------------------------------------


@pytest.mark.parametrize("role", ["owner", "admin"])
async def test_update_skills_policy_admin_without_api_key_persists(
    role_client: AsyncClient, people: dict[str, User], role: str
):
    response = await role_client.patch(
        CONFIG_URL,
        json={"skills_policy": TRUSTED_TEAM},
        headers=_session_of(people[role]).headers,
    )

    assert response.status_code == 200, response.text
    assert response.json().get("skills_policy") == TRUSTED_TEAM
    assert await _stored_policy(role_client, people["owner"]) == TRUSTED_TEAM


@pytest.mark.parametrize("role", ["member", "viewer"])
@pytest.mark.parametrize("starting_policy", POLICIES)
async def test_update_skills_policy_non_admin_without_api_key_forbidden(
    role_client: AsyncClient,
    people: dict[str, User],
    starting_policy: str,
    role: str,
):
    """Under `trusted_team` a member may publish, but still may not move the
    workspace between levels — in either direction."""
    await _switch_policy(role_client, people["owner"], starting_policy)
    requested = REVIEWED if starting_policy == TRUSTED_TEAM else TRUSTED_TEAM

    response = await role_client.patch(
        CONFIG_URL,
        json={"skills_policy": requested},
        headers=_session_of(people[role]).headers,
    )

    assert response.status_code == 403, response.text
    assert await _stored_policy(role_client, people["owner"]) == starting_policy


def _other_policy(policy: str) -> str:
    return REVIEWED if policy == TRUSTED_TEAM else TRUSTED_TEAM


@pytest.mark.parametrize("kind", [PLAIN_KEY, AGENT_KEY])
@pytest.mark.parametrize("role", ["owner", "admin"])
async def test_update_skills_policy_admin_api_key_refused_by_the_api_key_gate(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    role: str,
    kind: str,
):
    credential = await _credential(db_session, people[role], kind)

    response = await role_client.patch(
        CONFIG_URL, json={"skills_policy": TRUSTED_TEAM}, headers=credential.headers
    )

    assert response.status_code == 403, response.text
    # The role is sufficient, so only the credential kind can be the reason.
    assert "session_required" in response.text
    assert await _stored_policy(role_client, people["owner"]) == REVIEWED


@pytest.mark.parametrize("kind", [PLAIN_KEY, AGENT_KEY])
@pytest.mark.parametrize("role", ["member", "viewer"])
@pytest.mark.parametrize("starting_policy", POLICIES)
async def test_update_skills_policy_non_admin_api_key_refused_by_the_admin_gate(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    starting_policy: str,
    role: str,
    kind: str,
):
    """Refused for the role before the credential kind is even considered —
    also under `trusted_team`, where a member's key does write skills."""
    await _switch_policy(role_client, people["owner"], starting_policy)
    credential = await _credential(db_session, people[role], kind)
    if starting_policy == TRUSTED_TEAM and role == "member" and kind == PLAIN_KEY:
        # Proves this key is live and trusted with skills, so the 403 below is
        # the config gate and not a dead credential.
        created = await _send_create(role_client, credential.headers, None)
        assert created.status_code == 201, created.text

    response = await role_client.patch(
        CONFIG_URL,
        json={"skills_policy": _other_policy(starting_policy)},
        headers=credential.headers,
    )

    assert response.status_code == 403, response.text
    assert "Insufficient permissions" in response.text
    assert "session_required" not in response.text
    assert await _stored_policy(role_client, people["owner"]) == starting_policy


@pytest.mark.parametrize("kind", [PLAIN_KEY, AGENT_KEY])
async def test_update_skills_policy_api_key_refused_when_tightening_to_reviewed(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    kind: str,
):
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    credential = await _credential(db_session, people["owner"], kind)

    response = await role_client.patch(
        CONFIG_URL, json={"skills_policy": REVIEWED}, headers=credential.headers
    )

    assert response.status_code == 403, response.text
    assert await _stored_policy(role_client, people["owner"]) == TRUSTED_TEAM


async def test_update_skills_policy_api_key_refused_applies_no_other_field(
    role_client: AsyncClient, db_session: AsyncSession, people: dict[str, User]
):
    owner_key = await _credential(db_session, people["owner"], PLAIN_KEY)
    before = await role_client.get(CONFIG_URL, headers=owner_key.headers)

    response = await role_client.patch(
        CONFIG_URL,
        json={"skills_policy": TRUSTED_TEAM, "max_rework_attempts": 9},
        headers=owner_key.headers,
    )

    assert response.status_code == 403, response.text
    after = await role_client.get(CONFIG_URL, headers=owner_key.headers)
    assert after.json()["max_rework_attempts"] == before.json()["max_rework_attempts"]
    assert after.json()["skills_policy"] == REVIEWED


@pytest.mark.parametrize("kind", [PLAIN_KEY, AGENT_KEY])
@pytest.mark.parametrize("role", ROLES)
async def test_update_config_without_skills_policy_api_key_unchanged_from_today(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    role: str,
    kind: str,
):
    """The API-key refusal is scoped to bodies carrying `skills_policy`; it
    must neither tighten nor loosen the rest of the config PATCH, which keys
    of both kinds drive today behind the admin gate alone."""
    credential = await _credential(db_session, people[role], kind)

    response = await role_client.patch(
        CONFIG_URL, json={"max_rework_attempts": 9}, headers=credential.headers
    )

    if role in ("owner", "admin"):
        assert response.status_code == 200, response.text
        assert response.json()["max_rework_attempts"] == 9
    else:
        assert response.status_code == 403, response.text


async def test_update_other_config_field_admin_session_keeps_skills_policy(
    role_client: AsyncClient, people: dict[str, User]
):
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)

    response = await role_client.patch(
        CONFIG_URL,
        json={"max_rework_attempts": 9},
        headers=_session_of(people["admin"]).headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["skills_policy"] == TRUSTED_TEAM


@pytest.mark.parametrize(
    "rejected_value", REJECTED_POLICY_VALUES, ids=lambda value: repr(value)
)
async def test_update_skills_policy_invalid_value_422(
    role_client: AsyncClient, people: dict[str, User], rejected_value
):
    owner_headers = _session_of(people["owner"]).headers

    response = await role_client.patch(
        CONFIG_URL, json={"skills_policy": rejected_value}, headers=owner_headers
    )

    assert response.status_code == 422, response.text
    assert await _stored_policy(role_client, people["owner"]) == REVIEWED


async def test_update_skills_policy_invalid_value_keeps_trusted_team(
    role_client: AsyncClient, people: dict[str, User]
):
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)

    response = await role_client.patch(
        CONFIG_URL,
        json={"skills_policy": "open"},
        headers=_session_of(people["owner"]).headers,
    )

    assert response.status_code == 422, response.text
    assert await _stored_policy(role_client, people["owner"]) == TRUSTED_TEAM


async def test_update_skills_policy_same_value_twice_is_idempotent(
    role_client: AsyncClient, people: dict[str, User]
):
    owner_headers = _session_of(people["owner"]).headers

    first = await role_client.patch(
        CONFIG_URL, json={"skills_policy": TRUSTED_TEAM}, headers=owner_headers
    )
    second = await role_client.patch(
        CONFIG_URL, json={"skills_policy": TRUSTED_TEAM}, headers=owner_headers
    )

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert second.json()["skills_policy"] == TRUSTED_TEAM


# --- a key re-sending the stored value is a no-op -----------------------------------------


async def _config_as_owner(client: AsyncClient, owner: User) -> dict:
    response = await client.get(CONFIG_URL, headers=_session_of(owner).headers)
    assert response.status_code == 200, response.text
    return response.json()


@pytest.mark.parametrize("kind", [PLAIN_KEY, AGENT_KEY])
@pytest.mark.parametrize("stored_policy", POLICIES)
async def test_update_skills_policy_api_key_resending_stored_value_writes_nothing(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    stored_policy: str,
    kind: str,
):
    """Clients that read the config and PATCH it back whole must keep working
    with a key, and must not bump the version every time they do."""
    await _switch_policy(role_client, people["owner"], stored_policy)
    before = await _config_as_owner(role_client, people["owner"])
    credential = await _credential(db_session, people["owner"], kind)

    response = await role_client.patch(
        CONFIG_URL, json={"skills_policy": stored_policy}, headers=credential.headers
    )

    assert response.status_code == 200, response.text
    assert response.json()["skills_policy"] == stored_policy
    assert response.json()["version"] == before["version"]
    after = await _config_as_owner(role_client, people["owner"])
    assert after["skills_policy"] == stored_policy
    assert after["version"] == before["version"]


@pytest.mark.parametrize("stored_policy", POLICIES)
async def test_update_skills_policy_api_key_resending_stored_value_on_existing_row_writes_nothing(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    stored_policy: str,
):
    """Same no-op against a config row that already exists and has a version
    history — the untouched-default workspace above has no row at all."""
    owner_headers = _session_of(people["owner"]).headers
    seeded = await role_client.patch(
        CONFIG_URL, json={"max_rework_attempts": 5}, headers=owner_headers
    )
    assert seeded.status_code == 200, seeded.text
    await _switch_policy(role_client, people["owner"], stored_policy)
    before = await _config_as_owner(role_client, people["owner"])
    owner_key = await _credential(db_session, people["owner"], PLAIN_KEY)

    response = await role_client.patch(
        CONFIG_URL, json={"skills_policy": stored_policy}, headers=owner_key.headers
    )

    assert response.status_code == 200, response.text
    after = await _config_as_owner(role_client, people["owner"])
    assert after["version"] == before["version"]
    assert after["skills_policy"] == stored_policy
    assert after["max_rework_attempts"] == 5


@pytest.mark.parametrize("kind", [PLAIN_KEY, AGENT_KEY])
@pytest.mark.parametrize("stored_policy", POLICIES)
async def test_update_config_api_key_resending_stored_policy_beside_another_field_applies_it(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    stored_policy: str,
    kind: str,
):
    await _switch_policy(role_client, people["owner"], stored_policy)
    credential = await _credential(db_session, people["owner"], kind)

    response = await role_client.patch(
        CONFIG_URL,
        json={"skills_policy": stored_policy, "max_rework_attempts": 9},
        headers=credential.headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["max_rework_attempts"] == 9
    assert response.json()["skills_policy"] == stored_policy


# --- explicit null and stale versions -------------------------------------------------------


@pytest.mark.parametrize("kind", CREDENTIALS)
@pytest.mark.parametrize("stored_policy", POLICIES)
async def test_update_skills_policy_explicit_null_is_treated_as_omitted(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    stored_policy: str,
    kind: str,
):
    await _switch_policy(role_client, people["owner"], stored_policy)
    before = await _config_as_owner(role_client, people["owner"])
    credential = await _credential(db_session, people["owner"], kind)

    response = await role_client.patch(
        CONFIG_URL, json={"skills_policy": None}, headers=credential.headers
    )

    assert response.status_code == 200, response.text
    assert response.json()["skills_policy"] == stored_policy
    after = await _config_as_owner(role_client, people["owner"])
    assert after["skills_policy"] == stored_policy
    assert after["version"] == before["version"]


async def test_update_skills_policy_explicit_null_beside_another_field_applies_only_that_field(
    role_client: AsyncClient, people: dict[str, User]
):
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)

    response = await role_client.patch(
        CONFIG_URL,
        json={"skills_policy": None, "max_rework_attempts": 9},
        headers=_session_of(people["admin"]).headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["max_rework_attempts"] == 9
    assert response.json()["skills_policy"] == TRUSTED_TEAM


@pytest.mark.parametrize("stored_policy", POLICIES)
async def test_update_skills_policy_stale_expected_version_409_changes_nothing(
    role_client: AsyncClient, people: dict[str, User], stored_policy: str
):
    admin_headers = _session_of(people["admin"]).headers
    # The version guard only exists once a config row does.
    seeded = await role_client.patch(
        CONFIG_URL, json={"max_rework_attempts": 5}, headers=admin_headers
    )
    assert seeded.status_code == 200, seeded.text
    await _switch_policy(role_client, people["owner"], stored_policy)
    before = await _config_as_owner(role_client, people["owner"])

    response = await role_client.patch(
        CONFIG_URL,
        json={
            "skills_policy": _other_policy(stored_policy),
            "max_rework_attempts": 9,
            "expected_version": before["version"] - 1,
        },
        headers=admin_headers,
    )

    assert response.status_code == 409, response.text
    assert "stale_version" in response.text
    after = await _config_as_owner(role_client, people["owner"])
    assert after["skills_policy"] == stored_policy
    assert after["max_rework_attempts"] == 5
    assert after["version"] == before["version"]


@pytest.mark.parametrize("stored_policy", POLICIES)
async def test_update_skills_policy_current_expected_version_applies(
    role_client: AsyncClient, people: dict[str, User], stored_policy: str
):
    """Known-good twin of the stale case, so its 409 is the version and nothing
    about sending the two fields together."""
    admin_headers = _session_of(people["admin"]).headers
    seeded = await role_client.patch(
        CONFIG_URL, json={"max_rework_attempts": 5}, headers=admin_headers
    )
    assert seeded.status_code == 200, seeded.text
    await _switch_policy(role_client, people["owner"], stored_policy)
    before = await _config_as_owner(role_client, people["owner"])

    response = await role_client.patch(
        CONFIG_URL,
        json={
            "skills_policy": _other_policy(stored_policy),
            "expected_version": before["version"],
        },
        headers=admin_headers,
    )

    assert response.status_code == 200, response.text
    assert response.json()["skills_policy"] == _other_policy(stored_policy)
