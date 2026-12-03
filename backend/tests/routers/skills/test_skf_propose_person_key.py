# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""POST /skills/proposals refused on a person's credential names the tool to use.

A person asked their own agent session to create a skill; the agent picked
`propose_skill` and the refusal named no tool, so it gave up. Proposals stay
the runner path, but a person's session or plain API key is now told, in
words and in a stable `error_code` with `context`, to use `save_skill`, which
publishes for people with skill rights. An MCP client branches on the code,
never on the sentence.
"""

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.approvals.approval import ApprovalRequest, ApprovalStatus
from app.models.skills.skill import Skill, SkillVersion
from app.models.user import User

from tests.routers.skills.skx4_support import (
    AGENT_KEY,
    HUMAN_CREDENTIALS,
    POLICIES,
    PROPOSALS_URL,
    SLUG,
    Credential,
    credential_for,
    manifest_file,
    people,  # noqa: F401
    save,
    switch_policy,
    written_rows,
)

USE_SAVE_SKILL_ERROR_CODE = "use_save_skill"
USE_SAVE_SKILL_DETAIL = (
    "Proposals are for runners. In your own agent session use save_skill, "
    "which publishes for people with skill rights. It needs backplane-mcp "
    "0.10.0 or newer."
)
USE_SAVE_SKILL_CONTEXT = {"tool": "save_skill", "min_mcp_version": "0.10.0"}
NO_SKILL_RIGHTS_MESSAGE = "You do not have skill rights in this workspace"
EM_DASH = "—"
PEOPLE_WHO_MAY_BE_TOLD_TO_SAVE = ["owner", "admin", "member"]


async def _propose(client: AsyncClient, credential: Credential) -> Response:
    return await client.post(
        PROPOSALS_URL,
        json={"slug": SLUG, "files": [manifest_file()]},
        headers=credential.headers,
    )


def _assert_told_to_use_save_skill(response: Response) -> None:
    assert response.status_code == 403, response.text
    body = response.json()
    assert body["error_code"] == USE_SAVE_SKILL_ERROR_CODE, body
    assert body["detail"] == USE_SAVE_SKILL_DETAIL
    assert body["context"] == USE_SAVE_SKILL_CONTEXT
    assert EM_DASH not in body["detail"]


@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
@pytest.mark.parametrize("role", PEOPLE_WHO_MAY_BE_TOLD_TO_SAVE)
@pytest.mark.parametrize("policy", POLICIES)
async def test_propose_skill_person_credential_is_told_to_use_save_skill(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    policy: str,
    role: str,
    kind: str,
):
    await switch_policy(role_client, people["owner"], policy)
    credential = await credential_for(db_session, people[role], kind)
    before = await written_rows(db_session)

    response = await _propose(role_client, credential)

    _assert_told_to_use_save_skill(response)
    # No skill, version, audit event, approval or activity half-written.
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
@pytest.mark.parametrize("policy", POLICIES)
async def test_propose_skill_viewer_is_pointed_at_save_skill_which_refuses_them(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    policy: str,
    kind: str,
):
    # Viewers pass the route's membership gate (get_workspace has no role
    # floor) and are refused in the service like any person: the same 403
    # with the same pointer. Following it, save_skill refuses a viewer for
    # lacking skill rights, which is where the MCP fallback lands them.
    await switch_policy(role_client, people["owner"], policy)
    credential = await credential_for(db_session, people["viewer"], kind)
    before = await written_rows(db_session)

    proposed = await _propose(role_client, credential)
    saved = await save(role_client, credential, files=[manifest_file()])

    _assert_told_to_use_save_skill(proposed)
    assert saved.status_code == 403, saved.text
    assert saved.json()["error_code"] == "forbidden"
    assert saved.json()["detail"] == NO_SKILL_RIGHTS_MESSAGE
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("policy", POLICIES)
async def test_propose_skill_agent_linked_key_still_files_a_pending_proposal(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    policy: str,
):
    await switch_policy(role_client, people["owner"], policy)
    runner = await credential_for(db_session, people["owner"], AGENT_KEY)

    response = await _propose(role_client, runner)

    assert response.status_code == 201, response.text
    data = response.json()
    assert data["skill_slug"] == SLUG
    assert data["version"] == 1
    assert data["status"] == "proposed"
    approval = (
        await db_session.execute(select(ApprovalRequest))
    ).scalar_one()
    assert str(approval.id) == data["approval_id"]
    assert approval.status == ApprovalStatus.pending
    skill = (await db_session.execute(select(Skill))).scalar_one()
    version = (await db_session.execute(select(SkillVersion))).scalar_one()
    assert version.status == "proposed"
    assert skill.latest_published_version is None
