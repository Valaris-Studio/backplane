# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-3 — restore sits behind exactly the skill write gate.

RED phase. The same cell of the SKX-2 writes table as publish, at both policy
levels:

                      reviewed            trusted_team
      owner / admin   session, own key    session, own key
      member          refused             session, own key
      viewer          refused             refused
      agent-linked    refused             refused          (whoever owns the key)

A restore publishes directly: no approval is opened for anyone, and a refusal
leaves no version, audit event or activity behind.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User

from tests.routers.skills.skx3_support import (
    BAD_BODY,
    GOOD_BODY,
    restore,
    seed_published_versions,
    skill_detail,
    written_rows,
)
from tests.routers.skills.test_skills_policy import (  # noqa: F401 — `people` is a fixture
    AGENT_KEY,
    CREDENTIALS,
    HUMAN_CREDENTIALS,
    POLICIES,
    REVIEWED,
    ROLES,
    TRUSTED_TEAM,
    _credential,
    _may_write,
    _session_of,
    _switch_policy,
    people,
)


@pytest.mark.parametrize("kind", CREDENTIALS)
@pytest.mark.parametrize("role", ROLES)
@pytest.mark.parametrize("policy", POLICIES)
async def test_restore_version_role_credential_policy_matrix(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],  # noqa: F811
    policy: str,
    role: str,
    kind: str,
):
    owner_headers = _session_of(people["owner"]).headers
    await _switch_policy(role_client, people["owner"], policy)
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    credential = await _credential(db_session, people[role], kind)
    before = await written_rows(db_session)

    response = await restore(role_client, credential.headers, 1, reason="bad edit")

    after = await written_rows(db_session)
    latest = (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ]
    if _may_write(policy, role, kind):
        assert response.status_code == 201, (
            f"restore as {role}/{kind} under {policy}: "
            f"{response.status_code} {response.text}"
        )
        assert response.json()["created_by_user_id"] == str(people[role].id)
        assert latest == 3
        assert after.versions == before.versions + 1
        assert after.approvals == 0
    else:
        assert response.status_code == 403, (
            f"restore as {role}/{kind} under {policy}: "
            f"{response.status_code} {response.text}"
        )
        assert latest == 2
        assert after == before


@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
async def test_member_restores_a_bad_edit_without_an_admin_under_trusted_team(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],  # noqa: F811
    kind: str,
):
    owner_headers = _session_of(people["owner"]).headers
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    member = await _credential(db_session, people["member"], kind)

    response = await restore(role_client, member.headers, 1, reason="bad edit")

    assert response.status_code == 201, response.text
    restored = response.json()
    assert restored["status"] == "published"
    assert restored["provenance"]["user_id"] == str(people["member"].id)
    assert restored["provenance"]["restored_from_version"] == 1
    if member.api_key_id is not None:
        assert restored["provenance"]["credential_id"] == str(member.api_key_id)
        assert restored["provenance"]["authentication_method"] == "api_key"


async def test_member_loses_restore_when_policy_returns_to_reviewed(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],  # noqa: F811
):
    owner_headers = _session_of(people["owner"]).headers
    member_headers = _session_of(people["member"]).headers
    await _switch_policy(role_client, people["owner"], TRUSTED_TEAM)
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    allowed = await restore(role_client, member_headers, 1)
    assert allowed.status_code == 201, allowed.text
    back = await role_client.patch(
        "/api/workspaces/default/config",
        json={"skills_policy": REVIEWED},
        headers=owner_headers,
    )
    assert back.status_code == 200, back.text
    before = await written_rows(db_session)

    response = await restore(role_client, member_headers, 2)

    assert response.status_code == 403, response.text
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("key_owner_role", ["owner", "member"])
@pytest.mark.parametrize("policy", POLICIES)
async def test_restore_version_agent_key_refused_even_for_a_noop_target(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],  # noqa: F811
    policy: str,
    key_owner_role: str,
):
    """The gate answers before the bytes are compared: an agent key gets no
    200 for the idempotent case either."""
    owner_headers = _session_of(people["owner"]).headers
    await _switch_policy(role_client, people["owner"], policy)
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    runner = await _credential(db_session, people[key_owner_role], AGENT_KEY)
    before = await written_rows(db_session)

    response = await restore(role_client, runner.headers, 2)

    assert response.status_code == 403, response.text
    assert await written_rows(db_session) == before


async def test_restore_version_non_member_of_workspace_refused(
    role_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],  # noqa: F811
):
    owner_headers = _session_of(people["owner"]).headers
    await seed_published_versions(role_client, owner_headers, [GOOD_BODY, BAD_BODY])
    before = await written_rows(db_session)

    response = await restore(
        role_client, {"X-User-Email": "stranger@valaris.dev"}, 1
    )

    assert response.status_code == 403, response.text
    assert await written_rows(db_session) == before
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 2
