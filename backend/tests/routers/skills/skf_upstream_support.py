# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Shared helpers for the SKF R1 tests: POST /skills/{skill_slug}/upstream-check.

The check reads GitHub through the import seam, so the fake GitHub of the
SKX-6 tests stands behind it unchanged. What is added here is the route's
wire names, kept in one place, and ways to change a synthetic repository
after a skill was imported from it.
"""

from httpx import AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skx6_support import (
    SKILLS_URL,
    STANDARD_PATH,
    STANDARD_SLUG,
    Credential,
    FakeGitHub,
    FakeRepo,
    standard_repo_files,
    stored_skill,
)

UP_TO_DATE = "up_to_date"
UPDATE_AVAILABLE = "update_available"
SOURCE_GONE = "source_gone"
RESULTS = {UP_TO_DATE, UPDATE_AVAILABLE, SOURCE_GONE}

GONE_NOT_FOUND_OR_PRIVATE = "source_not_found_or_private"
GONE_REF_NOT_FOUND = "source_ref_not_found"
GONE_PATH_NOT_FOUND = "skill_not_found_at_path"
GONE_REASONS = {GONE_NOT_FOUND_OR_PRIVATE, GONE_REF_NOT_FOUND, GONE_PATH_NOT_FOUND}

# The answer of the route and the value stored in `skills.upstream_check`
# are the same object: every key is always present.
CHECK_KEYS = {
    "result",
    "checked_at",
    "checked_by",
    "imported",
    "upstream",
    "gone_reason",
    "candidates",
}
CHECKED_BY_KEYS = {"user_id", "user_name"}
IMPORTED_KEYS = {"commit", "tree_sha", "version"}
UPSTREAM_KEYS = {"commit", "tree_sha"}
CHECK_SCHEMA_NAME = "SkillUpstreamCheckRead"

NOT_IMPORTED = (422, "not_imported")
FIXED_COMMIT = (422, "fixed_commit")
SKILL_ARCHIVED = (422, "skill_archived")

NEW_GUIDE = b"# Guide\n\nMap each field by its label, then validate.\n"
NEWER_GUIDE = b"# Guide\n\nMap each field by its label, validate, then sign.\n"


def check_url(slug: str = STANDARD_SLUG) -> str:
    return f"{SKILLS_URL}/{slug}/upstream-check"


async def post_check(
    client: AsyncClient, credential: Credential, slug: str = STANDARD_SLUG
) -> Response:
    github: FakeGitHub = client.github
    # Without the seam the route could only reach the real GitHub.
    assert github.seam_installed, github.seam_error
    return await client.post(check_url(slug), headers=credential.headers)


async def check_upstream(
    client: AsyncClient, credential: Credential, slug: str = STANDARD_SLUG
) -> dict:
    response = await post_check(client, credential, slug)
    assert response.status_code == 200, response.text[:2000]
    answer = response.json()
    assert set(answer) == CHECK_KEYS, sorted(set(answer) ^ CHECK_KEYS)
    assert answer["result"] in RESULTS, answer["result"]
    return answer


async def stored_check(db: AsyncSession, slug: str = STANDARD_SLUG) -> dict | None:
    return (await stored_skill(db, slug)).upstream_check


def change_skill_upstream(repo: FakeRepo, guide: bytes = NEW_GUIDE) -> str:
    """A new commit on the default branch that changes the skill directory."""
    return repo.commit(standard_repo_files(guide=guide))


def change_repository_outside_the_skill(repo: FakeRepo) -> str:
    """A new commit on the default branch that leaves the skill directory as
    it was: the commit moves, the skill's tree does not."""
    return repo.commit({**standard_repo_files(), "README.md": b"# Skill kit, revised\n"})


def skill_tree_at(repo: FakeRepo, commit: str) -> str:
    return repo.tree_sha(STANDARD_PATH, commit)
