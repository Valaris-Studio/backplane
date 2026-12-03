# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Shared helpers for the SKX-4 tests: POST /skills/{skill_slug}/save.

One route carries the whole save: who calls decides between `published` and
`pending_review`, and the body carries only what changed since `base_version`.
"""

import json
import uuid
from dataclasses import dataclass

import pytest_asyncio
from httpx import AsyncClient, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.activity import Activity
from app.models.approvals.approval import ApprovalRequest
from app.models.kanban.board import Board
from app.models.skills.skill import Skill, SkillAuditEvent, SkillVersion
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole

from tests.conftest import _raw_api_key
from tests.routers.skills.conftest import mint_agent_key, skill_md
from tests.routers.skills.skx5_support import stored_entry

SKILLS_URL = "/api/workspaces/default/skills"
PROPOSALS_URL = f"{SKILLS_URL}/proposals"
APPROVALS_URL = "/api/workspaces/default/approvals"
CONFIG_URL = "/api/workspaces/default/config"
BOARDS_URL = "/api/workspaces/default/boards"

SLUG = "deploy-checklist"
SKILL_NAME = "Deploy Checklist"

PUBLISHED = "published"
PENDING_REVIEW = "pending_review"
UNCHANGED = "unchanged"
RESPONSE_REQUIRED_KEYS = {"status", "skill_slug", "version", "approval_id", "warnings"}

STALE_BASE_ERROR_CODE = "stale_base_version"
PUBLISHED_MESSAGE_KEY = "activity.skill.published"

REVIEWED = "reviewed"
TRUSTED_TEAM = "trusted_team"
POLICIES = [REVIEWED, TRUSTED_TEAM]

SESSION = "session"
PLAIN_KEY = "plain_key"
AGENT_KEY = "agent_key"
HUMAN_CREDENTIALS = [SESSION, PLAIN_KEY]

# What a non-key login is recorded as: `session` behind a cookie, `dev` in the
# header tier this test app runs.
INTERACTIVE_METHODS = {"session", "dev"}

FIRST_BODY = "## Steps\n\n1. Freeze the release branch.\n"
SECOND_BODY = "## Steps\n\n1. Freeze the release branch.\n2. Run the smoke suite.\n"
THIRD_BODY = "## Steps\n\n1. Freeze the release branch.\n2. Run the smoke suite.\n3. Tag.\n"
FOURTH_BODY = "## Steps\n\n1. Ship on Friday afternoon.\n"

STYLE_PATH = "references/style.md"
SCRIPT_PATH = "scripts/run.sh"
CRLF_PATH = "references/windows-notes.md"


def manifest_file(body: str = FIRST_BODY, name: str = SKILL_NAME) -> dict:
    return {"path": "SKILL.md", "content": skill_md(name=name, body=body)}


def base_bundle(body: str = FIRST_BODY) -> list[dict]:
    """A manifest, a plain reference, an executable script and a CRLF file
    with trailing spaces: everything an inherit must carry over untouched."""
    return [
        manifest_file(body),
        {"path": STYLE_PATH, "content": "Prefer small diffs.\n"},
        {"path": SCRIPT_PATH, "content": "#!/bin/sh\necho ok\n", "executable": True},
        {"path": CRLF_PATH, "content": "line one  \r\nline two\t\r\n"},
    ]


def merged(
    base: list[dict], changed: list[dict], delete_paths: tuple[str, ...] = ()
) -> list[dict]:
    """The bundle a save must produce: base files, `changed` replacing or
    adding by path, `delete_paths` removed."""
    by_path = {f["path"]: f for f in base if f["path"] not in delete_paths}
    by_path.update({f["path"]: f for f in changed})
    return list(by_path.values())


def stored_form(files: list[dict]) -> dict[str, dict]:
    return {f["path"]: stored_entry(f) for f in files}


def read_form(read_files: list[dict]) -> dict[str, dict]:
    """Version-detail files reduced to what `stored_form` holds."""
    return {f["path"]: stored_entry(f) for f in read_files}


@dataclass(frozen=True)
class Credential:
    user: User
    headers: dict[str, str]
    kind: str


def session_of(user: User) -> Credential:
    return Credential(user, {"X-User-Email": user.email}, SESSION)


async def credential_for(db: AsyncSession, user: User, kind: str) -> Credential:
    if kind == SESSION:
        return session_of(user)
    if kind == PLAIN_KEY:
        key, raw = _raw_api_key(user, f"personal-{user.name}")
        db.add(key)
        await db.flush()
        return Credential(user, {"Authorization": f"Bearer {raw}"}, kind)
    raw = await mint_agent_key(db, user)
    return Credential(user, {"Authorization": f"Bearer {raw}"}, kind)


@pytest_asyncio.fixture
async def people(
    db_session: AsyncSession, test_workspace: Workspace, test_user: User
) -> dict[str, User]:
    by_role = {"owner": test_user}
    for role in (WorkspaceRole.admin, WorkspaceRole.member, WorkspaceRole.viewer):
        user = User(email=f"{role.value}-skx4@valaris.dev", name=role.value)
        db_session.add(user)
        await db_session.flush()
        db_session.add(
            WorkspaceMember(workspace_id=test_workspace.id, user_id=user.id, role=role)
        )
        by_role[role.value] = user
    await db_session.flush()
    return by_role


@pytest_asyncio.fixture
async def owner(people: dict[str, User]) -> Credential:
    return session_of(people["owner"])


@pytest_asyncio.fixture
async def runner(db_session: AsyncSession, people: dict[str, User]) -> Credential:
    """An agent-linked key. Owned by the workspace OWNER, so nothing about the
    outcome can be put down to the key owner's role."""
    return await credential_for(db_session, people["owner"], AGENT_KEY)


def may_write(policy: str, role: str) -> bool:
    if role in ("owner", "admin"):
        return True
    return role == "member" and policy == TRUSTED_TEAM


async def switch_policy(client: AsyncClient, owner_user: User, policy: str) -> None:
    """`reviewed` is left untouched on purpose: it must hold for a workspace
    that has never heard of the setting."""
    if policy == REVIEWED:
        return
    response = await client.patch(
        CONFIG_URL, json={"skills_policy": policy}, headers=session_of(owner_user).headers
    )
    assert response.status_code == 200, response.text
    assert response.json().get("skills_policy") == policy


def save_url(slug: str = SLUG) -> str:
    return f"{SKILLS_URL}/{slug}/save"


async def save(
    client: AsyncClient, credential: Credential, slug: str = SLUG, **body
) -> Response:
    if "board_id" in body:
        body["board_id"] = str(body["board_id"])
    return await client.post(save_url(slug), json=body, headers=credential.headers)


async def seed_published(
    client: AsyncClient,
    owner_credential: Credential,
    bundles: list[list[dict]],
    slug: str = SLUG,
) -> None:
    """One skill whose version N is published with `bundles[N - 1]`, built on
    the routes that exist before the save route does."""
    headers = owner_credential.headers
    created = await client.post(
        SKILLS_URL, json={"slug": slug, "files": bundles[0]}, headers=headers
    )
    assert created.status_code == 201, created.text[:2000]
    for number, files in enumerate(bundles, start=1):
        if number > 1:
            added = await client.post(
                f"{SKILLS_URL}/{slug}/versions", json={"files": files}, headers=headers
            )
            assert added.status_code == 201, added.text[:2000]
        published = await client.post(
            f"{SKILLS_URL}/{slug}/versions/{number}/publish", headers=headers
        )
        assert published.status_code == 200, published.text[:2000]


async def add_draft(
    client: AsyncClient, owner_credential: Credential, files: list[dict], slug: str = SLUG
) -> int:
    added = await client.post(
        f"{SKILLS_URL}/{slug}/versions",
        json={"files": files},
        headers=owner_credential.headers,
    )
    assert added.status_code == 201, added.text[:2000]
    return added.json()["version"]


async def version_detail(
    client: AsyncClient, credential: Credential, version: int, slug: str = SLUG
) -> dict:
    response = await client.get(
        f"{SKILLS_URL}/{slug}/versions/{version}", headers=credential.headers
    )
    assert response.status_code == 200, response.text[:2000]
    return response.json()


async def skill_detail(
    client: AsyncClient, credential: Credential, slug: str = SLUG
) -> dict:
    response = await client.get(f"{SKILLS_URL}/{slug}", headers=credential.headers)
    assert response.status_code == 200, response.text[:2000]
    return response.json()


async def bind(
    client: AsyncClient, owner_credential: Credential, board: Board, slug: str = SLUG
) -> None:
    bound = await client.put(
        f"{BOARDS_URL}/{board.id}/skills/{slug}", json={}, headers=owner_credential.headers
    )
    assert bound.status_code == 200, bound.text


async def effective_versions(
    client: AsyncClient, credential: Credential, board: Board
) -> dict[str, int]:
    response = await client.get(
        f"{BOARDS_URL}/{board.id}/skills", headers=credential.headers
    )
    assert response.status_code == 200, response.text
    return {item["slug"]: item["version"] for item in response.json()["skills"]}


async def decide(
    client: AsyncClient, credential: Credential, approval_id: str, decision: str = "approved"
) -> Response:
    return await client.post(
        f"{APPROVALS_URL}/{approval_id}/decide",
        json={"decision": decision, "reason": "one click"},
        headers=credential.headers,
    )


def error_text(response: Response) -> str:
    return json.dumps(response.json()["detail"], ensure_ascii=False).lower()


def assert_save_shape(response: Response, *, status: str, version: int, slug: str = SLUG) -> dict:
    expected_code = 200 if status == UNCHANGED else 201
    assert response.status_code == expected_code, response.text[:2000]
    data = response.json()
    assert RESPONSE_REQUIRED_KEYS <= set(data), sorted(data)
    assert data["status"] == status
    assert data["skill_slug"] == slug
    assert data["version"] == version
    assert isinstance(data["warnings"], list)
    if status == PENDING_REVIEW:
        uuid.UUID(data["approval_id"])
    else:
        assert data["approval_id"] is None
    return data


def assert_stale_base(response: Response, *, current_version: int) -> None:
    assert response.status_code == 409, response.text[:2000]
    body = response.json()
    assert body["error_code"] == STALE_BASE_ERROR_CODE
    assert body["context"]["current_version"] == current_version


@dataclass(frozen=True)
class WrittenRows:
    skills: int
    versions: int
    audit_events: int
    activities: int
    approvals: int


async def written_rows(db: AsyncSession) -> WrittenRows:
    """Counts only, read as scalars: safe after a rolled-back request has
    expired every loaded object."""

    async def count(model) -> int:
        return await db.scalar(select(func.count()).select_from(model))

    return WrittenRows(
        skills=await count(Skill),
        versions=await count(SkillVersion),
        audit_events=await count(SkillAuditEvent),
        activities=await count(Activity),
        approvals=await count(ApprovalRequest),
    )


async def stored_skill(db: AsyncSession, slug: str = SLUG) -> Skill:
    skill = (await db.execute(select(Skill).where(Skill.slug == slug))).scalar_one()
    await db.refresh(skill)
    return skill


async def stored_version(db: AsyncSession, version: int, slug: str = SLUG) -> SkillVersion:
    skill = await stored_skill(db, slug)
    row = (
        await db.execute(
            select(SkillVersion).where(
                SkillVersion.skill_id == skill.id, SkillVersion.version == version
            )
        )
    ).scalar_one()
    await db.refresh(row)
    return row


async def stored_approval(db: AsyncSession, approval_id: str) -> ApprovalRequest:
    approval = (
        await db.execute(
            select(ApprovalRequest).where(ApprovalRequest.id == uuid.UUID(approval_id))
        )
    ).scalar_one()
    await db.refresh(approval)
    return approval


async def audit_events_of(db: AsyncSession, version: int) -> list[SkillAuditEvent]:
    return list(
        (
            await db.scalars(
                select(SkillAuditEvent).where(SkillAuditEvent.version == version)
            )
        ).all()
    )


async def publication_activities(db: AsyncSession) -> list[Activity]:
    return list(
        (
            await db.scalars(
                select(Activity)
                .where(Activity.message_key == PUBLISHED_MESSAGE_KEY)
                .order_by(Activity.seq)
            )
        ).all()
    )
