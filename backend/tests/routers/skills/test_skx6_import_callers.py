# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 — who may call POST /skills/import, and what leaves the server.

RED phase. Members, admins and owners import by session or by their own API
key at BOTH policy levels, because the result is an unbound draft. Viewers,
non-members and agent-linked keys are refused before anything is fetched.
`SKILLS_IMPORT_ENABLED=false` turns the route off. `SKILLS_IMPORT_GITHUB_TOKEN`
goes to api.github.com only.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User

from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    AGENT_KEY,
    API_HOST,
    HUMAN_CREDENTIALS,
    PLAIN_KEY,
    POLICIES,
    RAW_HOST,
    SESSION,
    STANDARD_PATH,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    Credential,
    FakeGitHub,
    FakeRepo,
    assert_refused_before_any_fetch,
    credential_for,
    error_code,
    github,
    import_client,
    import_standard,
    owner,
    people,
    post_import,
    session_of,
    set_setting,
    standard_repo,
    stored_skill,
    stored_version,
    switch_policy,
    written_rows,
)

SERVER_TOKEN = "ghp_syntheticServerTokenForSkx6Tests"


@pytest.mark.parametrize("policy", POLICIES)
@pytest.mark.parametrize("role", ["owner", "admin", "member"])
@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
async def test_import_skill_allowed_for_writing_roles_by_session_and_plain_key(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
    policy: str,
    role: str,
    kind: str,
):
    await switch_policy(import_client, people["owner"], policy)
    credential = await credential_for(db_session, people[role], kind)

    receipt = await import_standard(import_client, credential)

    assert receipt["status"] == "created"
    assert receipt["skill"]["slug"] == STANDARD_SLUG
    version = await stored_version(db_session, 1, STANDARD_SLUG)
    assert version.status == "draft"
    assert version.created_by_user_id == people[role].id
    assert version.created_by_agent_id is None


@pytest.mark.parametrize("policy", POLICIES)
@pytest.mark.parametrize("kind", HUMAN_CREDENTIALS)
async def test_import_skill_viewer_is_forbidden(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
    github: FakeGitHub,
    policy: str,
    kind: str,
):
    await switch_policy(import_client, people["owner"], policy)
    credential = await credential_for(db_session, people["viewer"], kind)
    before = await written_rows(db_session)

    response = await post_import(
        import_client, credential, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert_refused_before_any_fetch(response, github, 403)
    assert await written_rows(db_session) == before


async def test_import_skill_viewer_cannot_list_candidates_either(
    import_client: AsyncClient,
    people: dict[str, User],
    standard_repo: FakeRepo,
    github: FakeGitHub,
):
    response = await post_import(
        import_client, session_of(people["viewer"]), source=STANDARD_SOURCE
    )

    assert_refused_before_any_fetch(response, github, 403)


@pytest.mark.parametrize("policy", POLICIES)
async def test_import_skill_agent_linked_key_is_refused(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
    github: FakeGitHub,
    policy: str,
):
    # The key belongs to the workspace OWNER: only the agent link can refuse it.
    await switch_policy(import_client, people["owner"], policy)
    runner_key = await credential_for(db_session, people["owner"], AGENT_KEY)
    before = await written_rows(db_session)

    response = await post_import(
        import_client, runner_key, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert_refused_before_any_fetch(response, github, 403)
    assert await written_rows(db_session) == before


async def test_import_skill_agent_linked_key_cannot_list_candidates_either(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
    github: FakeGitHub,
):
    runner_key = await credential_for(db_session, people["owner"], AGENT_KEY)

    response = await post_import(import_client, runner_key, source=STANDARD_SOURCE)

    assert_refused_before_any_fetch(response, github, 403)


@pytest.mark.parametrize("policy", POLICIES)
async def test_import_skill_non_member_is_forbidden(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
    github: FakeGitHub,
    policy: str,
):
    await switch_policy(import_client, people["owner"], policy)
    outsider = User(email="outsider-skx6@valaris.dev", name="outsider")
    db_session.add(outsider)
    await db_session.flush()
    before = await written_rows(db_session)

    response = await post_import(
        import_client, session_of(outsider), source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert_refused_before_any_fetch(response, github, 403)
    assert await written_rows(db_session) == before


# --- the off switch -----------------------------------------------------------


@pytest.mark.parametrize("body", [{"path": STANDARD_PATH}, {}], ids=["import", "discovery"])
async def test_import_skill_disabled_by_config_is_forbidden_with_code(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
    monkeypatch,
    body: dict,
):
    set_setting(monkeypatch, "SKILLS_IMPORT_ENABLED", False)
    before = await written_rows(db_session)

    response = await post_import(import_client, owner, source=STANDARD_SOURCE, **body)

    assert_refused_before_any_fetch(response, github, 403)
    assert error_code(response) == "skills_import_disabled"
    assert await written_rows(db_session) == before


async def test_import_skill_enabled_explicitly_imports(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    monkeypatch,
):
    set_setting(monkeypatch, "SKILLS_IMPORT_ENABLED", True)

    receipt = await import_standard(import_client, owner)

    assert receipt["status"] == "created"
    assert (await stored_skill(db_session, STANDARD_SLUG)).slug == STANDARD_SLUG


# --- the server token ---------------------------------------------------------


async def test_import_skill_sends_configured_token_to_the_api_host_only(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
    monkeypatch,
):
    set_setting(monkeypatch, "SKILLS_IMPORT_GITHUB_TOKEN", SERVER_TOKEN)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 201, response.text[:2000]
    assert github.api_requests and github.raw_requests
    for request in github.api_requests:
        assert SERVER_TOKEN in request.headers.get("authorization", ""), request.url
    for request in github.raw_requests:
        assert "authorization" not in request.headers, request.url
        assert SERVER_TOKEN not in str(request.headers), request.url
        assert SERVER_TOKEN not in request.query
    assert SERVER_TOKEN not in response.text


async def test_import_skill_token_is_absent_from_candidate_list_and_refusals(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
    monkeypatch,
):
    set_setting(monkeypatch, "SKILLS_IMPORT_GITHUB_TOKEN", SERVER_TOKEN)

    listing = await post_import(import_client, owner, source=STANDARD_SOURCE)
    missing = await post_import(
        import_client, owner, source="Acme-Labs/No-Such-Repo", path=STANDARD_PATH
    )

    assert listing.status_code == 200, listing.text[:2000]
    assert missing.status_code == 404, missing.text[:2000]
    assert SERVER_TOKEN not in listing.text
    assert SERVER_TOKEN not in missing.text
    for request in github.raw_requests:
        assert "authorization" not in request.headers, request.url


async def test_import_skill_without_token_sends_no_authorization_anywhere(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: FakeGitHub,
    monkeypatch,
):
    set_setting(monkeypatch, "SKILLS_IMPORT_GITHUB_TOKEN", "")

    await import_standard(import_client, owner)

    assert github.requests
    for request in github.requests:
        assert "authorization" not in request.headers, request.url


async def test_import_skill_never_forwards_the_callers_own_credential(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    standard_repo: FakeRepo,
    github: FakeGitHub,
):
    credential = await credential_for(db_session, people["member"], PLAIN_KEY)
    caller_key = credential.headers["Authorization"].removeprefix("Bearer ")

    await import_standard(import_client, credential)

    assert github.requests
    for request in github.requests:
        assert caller_key not in str(request.headers), request.url
        assert "cookie" not in request.headers, request.url
        assert "x-user-email" not in request.headers, request.url
    assert {request.host for request in github.requests} == {API_HOST, RAW_HOST}
