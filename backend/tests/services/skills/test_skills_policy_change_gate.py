# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-2 round 2 — changing `skills_policy` is an allow-list, not a deny-list.

The route can only ever present `api_key` or one of the interactive methods,
so the cases that matter here are unreachable over HTTP: a caller that reaches
`WorkspaceConfigService.update_config` with no authentication method at all
(a background job, a future internal path) or with one nobody has vetted yet.
Both must be refused when the value would change; refusing only `api_key`
would wave every new credential kind through by default.
"""

from contextlib import contextmanager

import pytest

from app.core.auth import (
    current_agent_id,
    current_api_key_id,
    current_api_key_name,
    current_authentication_method,
)
from app.exceptions import ForbiddenError
from app.schemas.workspace_config import WorkspaceConfigUpdate
from app.services.workspace_config import WorkspaceConfigService

REVIEWED = "reviewed"
TRUSTED_TEAM = "trusted_team"

INTERACTIVE_METHODS = ["session", "dev", "iap", "trusted_proxy"]
UNVETTED_METHODS = [
    None,
    "",
    "api_key",
    "device_token",
    "companion",
    "service_account",
    # Near misses of the allowed names must not match.
    "SESSION",
    "session ",
    "dev_mode",
]


@contextmanager
def authenticated_by(method: str | None):
    values = (
        (current_agent_id, None),
        (current_api_key_id, None),
        (current_api_key_name, None),
        (current_authentication_method, method),
    )
    tokens = [(variable, variable.set(value)) for variable, value in values]
    try:
        yield
    finally:
        for variable, token in reversed(tokens):
            variable.reset(token)


async def _update(db_session, workspace, actor, **fields) -> dict:
    return await WorkspaceConfigService(db_session).update_config(
        workspace.id, WorkspaceConfigUpdate(**fields), actor_id=actor.id
    )


async def _stored_policy(db_session, workspace) -> str:
    return (await WorkspaceConfigService(db_session).get_config(workspace.id))[
        "skills_policy"
    ]


async def _start_from(db_session, workspace, actor, policy: str) -> None:
    if policy == REVIEWED:
        return
    with authenticated_by("session"):
        await _update(db_session, workspace, actor, skills_policy=policy)
    assert await _stored_policy(db_session, workspace) == policy


def _other_policy(policy: str) -> str:
    return REVIEWED if policy == TRUSTED_TEAM else TRUSTED_TEAM


@pytest.mark.parametrize("method", UNVETTED_METHODS, ids=repr)
@pytest.mark.parametrize("stored_policy", [REVIEWED, TRUSTED_TEAM])
async def test_update_skills_policy_non_interactive_method_forbidden(
    db_session, test_workspace, test_user, stored_policy, method
):
    await _start_from(db_session, test_workspace, test_user, stored_policy)

    with authenticated_by(method), pytest.raises(ForbiddenError):
        await _update(
            db_session,
            test_workspace,
            test_user,
            skills_policy=_other_policy(stored_policy),
        )

    assert await _stored_policy(db_session, test_workspace) == stored_policy


@pytest.mark.parametrize("method", [None, "device_token"], ids=repr)
async def test_update_skills_policy_non_interactive_method_applies_no_other_field(
    db_session, test_workspace, test_user, method
):
    before = await WorkspaceConfigService(db_session).get_config(test_workspace.id)

    with authenticated_by(method), pytest.raises(ForbiddenError):
        await _update(
            db_session,
            test_workspace,
            test_user,
            skills_policy=TRUSTED_TEAM,
            max_rework_attempts=9,
        )

    after = await WorkspaceConfigService(db_session).get_config(test_workspace.id)
    assert after["max_rework_attempts"] == before["max_rework_attempts"]
    assert after["skills_policy"] == REVIEWED


@pytest.mark.parametrize("method", INTERACTIVE_METHODS)
@pytest.mark.parametrize("stored_policy", [REVIEWED, TRUSTED_TEAM])
async def test_update_skills_policy_interactive_method_accepted(
    db_session, test_workspace, test_user, stored_policy, method
):
    await _start_from(db_session, test_workspace, test_user, stored_policy)
    requested = _other_policy(stored_policy)

    with authenticated_by(method):
        updated = await _update(
            db_session, test_workspace, test_user, skills_policy=requested
        )

    assert updated["skills_policy"] == requested
    assert await _stored_policy(db_session, test_workspace) == requested


@pytest.mark.parametrize("method", UNVETTED_METHODS, ids=repr)
@pytest.mark.parametrize("stored_policy", [REVIEWED, TRUSTED_TEAM])
async def test_update_skills_policy_resending_stored_value_is_a_no_op_for_any_method(
    db_session, test_workspace, test_user, stored_policy, method
):
    await _start_from(db_session, test_workspace, test_user, stored_policy)
    before = await WorkspaceConfigService(db_session).get_config(test_workspace.id)

    with authenticated_by(method):
        updated = await _update(
            db_session, test_workspace, test_user, skills_policy=stored_policy
        )

    assert updated["skills_policy"] == stored_policy
    assert updated["version"] == before["version"]


@pytest.mark.parametrize("method", [None, "api_key", "device_token"], ids=repr)
async def test_update_config_without_skills_policy_ignores_the_authentication_method(
    db_session, test_workspace, test_user, method
):
    """The allow-list guards one field. Internal writers (default seeding,
    upstream-authorized service calls) carry no method and must keep working."""
    with authenticated_by(method):
        updated = await _update(
            db_session, test_workspace, test_user, max_rework_attempts=9
        )

    assert updated["max_rework_attempts"] == 9
    assert updated["skills_policy"] == REVIEWED
