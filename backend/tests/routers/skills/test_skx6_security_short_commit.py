# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 security ruling S4, abbreviated commit ids.

GitHub resolves an abbreviated commit id like a full one, fork commits
included, and only a full id is checked against the default branch. A ref
that is all hex and 7 to 39 characters long is therefore refused before any
request, asking for the full id or a branch or tag name.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    SecurityFakeGitHub,
    fresh_import_budget,
    github,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    STANDARD_OWNER,
    STANDARD_PATH,
    STANDARD_REPO,
    STANDARD_SOURCE,
    Credential,
    FakeRepo,
    error_code,
    error_text,
    import_client,
    import_standard,
    owner,
    people,
    post_import,
    standard_repo,
    standard_repo_files,
    written_rows,
)

REPO_URL = f"https://github.com/{STANDARD_SOURCE}"


def _body_naming_ref(form: str, ref: str) -> dict:
    return {
        "ref-field": {"source": STANDARD_SOURCE, "path": STANDARD_PATH, "ref": ref},
        "owner-repo-at-ref": {"source": f"{STANDARD_SOURCE}@{ref}", "path": STANDARD_PATH},
        "tree-url": {"source": f"{REPO_URL}/tree/{ref}/{STANDARD_PATH}"},
    }[form]


@pytest.mark.parametrize("form", ["ref-field", "owner-repo-at-ref", "tree-url"])
@pytest.mark.parametrize("length", [7, 12, 39])
async def test_import_skill_abbreviated_commit_id_is_refused_before_any_request(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
    form: str,
    length: int,
):
    abbreviated = standard_repo.head[:length]
    # GitHub would resolve it: the fake is taught to, so only the import's
    # own refusal can answer.
    standard_repo.tag(abbreviated, standard_repo.head)
    before = await written_rows(db_session)

    response = await post_import(import_client, owner, **_body_naming_ref(form, abbreviated))

    assert response.status_code == 422, response.text[:1000]
    assert error_code(response) == "invalid_import_source"
    told = error_text(response).lower()
    assert "40" in told and "branch" in told and "tag" in told, told
    assert github.requests == [], [request.url for request in github.requests]
    assert await written_rows(db_session) == before


async def test_import_skill_abbreviated_commit_id_in_upper_case_is_refused(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
    github: SecurityFakeGitHub,
):
    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, ref="ABCDEF1"
    )

    assert response.status_code == 422, response.text[:1000]
    assert error_code(response) == "invalid_import_source"
    assert github.requests == []


async def test_import_skill_full_commit_id_is_still_accepted(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
):
    """PIN."""
    receipt = await import_standard(import_client, owner, ref=standard_repo.head)

    assert receipt["commit"] == standard_repo.head


@pytest.mark.parametrize("ref", ["main", "v1.2.3", "feature/x", "beef12", "release-abc1234"])
async def test_import_skill_ref_that_is_a_name_is_still_accepted(
    import_client: AsyncClient,
    owner: Credential,
    github: SecurityFakeGitHub,
    ref: str,
):
    """PIN: six hex characters are too few for an abbreviated id, and a name
    with anything but hex in it is a name."""
    repo = github.add_repo(STANDARD_OWNER, STANDARD_REPO, standard_repo_files())
    repo.tag(ref, repo.head)

    receipt = await import_standard(import_client, owner, ref=ref)

    assert receipt["commit"] == repo.head
    assert github.compare_requests == []
