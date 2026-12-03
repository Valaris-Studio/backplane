# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF review 2, finding 2: an upstream check that GitHub answers after the
skill it was asked about changed.

RED phase unless a test says PIN.

The check gives its database connection back while GitHub is read, so the
skill can change before the answer comes. It used to store that answer on
whatever held the slug by then: on a hand-written skill that took the slug
over (which then claimed `up_to_date` against a source it never had), or over
the clear an update import had just made (`update_available` for the version
the import replaced).

The prepared check carries the skill's id and the imported version it
compared. The answer is stored only if, with the row locked by that id, the
skill is not emptied, still holds the slug, and its newest imported version
is still the one compared. Otherwise nothing is stored and the route answers
409 `upstream_check_superseded`, with no part of the result.

The check is held at its tree read (the last request it makes of GitHub)
until the test has changed the skill, on the pooled harness where every
request has its own connection, as in production.
"""

import asyncio

from httpx import AsyncClient, Response

from tests.routers.skills.skf_review2_support import (
    HOLD_DEADLINE_SECONDS,
    SUPERSEDED_CHECK_ERROR_CODE,
    HeldRequest,
    hold_first_request_of,
)
from tests.routers.skills.skf_support import discard
from tests.routers.skills.skf_upstream_support import (
    UPDATE_AVAILABLE,
    change_skill_upstream,
    post_check,
)
from tests.routers.skills.skx4_support import (
    FIRST_BODY,
    SECOND_BODY,
    add_draft,
    manifest_file,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    TREE,
    SecurityFakeGitHub,
    fresh_import_budget,
    github,
    pooled_client,
    pooled_engine,
    pooled_people,
)
from tests.routers.skills.skx6_support import (
    SKILLS_URL,
    STANDARD_PATH,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    Credential,
    FakeRepo,
    error_code,
    post_import,
    standard_repo_files,
)

CHECK_RESULT_KEYS = {"result", "checked_at", "checked_by", "imported", "upstream"}


async def _imported(
    client: AsyncClient, owner: Credential, github: SecurityFakeGitHub
) -> FakeRepo:
    repo = github.add_repo(*STANDARD_SOURCE.split("/"), standard_repo_files())
    imported = await post_import(client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH)
    assert imported.status_code == 201, imported.text[:1000]
    return repo


async def _check_held_at_its_tree_read(
    client: AsyncClient, checker: Credential, github: SecurityFakeGitHub
) -> tuple[asyncio.Task, HeldRequest]:
    held = hold_first_request_of(github, TREE)
    check = asyncio.create_task(post_check(client, checker))
    await asyncio.wait_for(held.reached.wait(), HOLD_DEADLINE_SECONDS)
    return check, held


async def _answer_of(check: asyncio.Task, held: HeldRequest) -> Response:
    held.release.set()
    return await check


async def _skill(client: AsyncClient, credential: Credential) -> dict:
    response = await client.get(f"{SKILLS_URL}/{STANDARD_SLUG}", headers=credential.headers)
    assert response.status_code == 200, response.text[:1000]
    return response.json()


def _assert_superseded(response: Response) -> None:
    assert response.status_code == 409, response.text[:1000]
    assert error_code(response) == SUPERSEDED_CHECK_ERROR_CODE
    leaked = CHECK_RESULT_KEYS & set(response.json())
    assert not leaked, f"a superseded check answered part of its result: {sorted(leaked)}"


async def test_check_upstream_answered_after_a_takeover_of_the_slug_is_409_and_stores_nothing(
    pooled_client: AsyncClient,
    pooled_people: dict[str, Credential],
    github: SecurityFakeGitHub,
):
    owner = pooled_people["owner"]
    await _imported(pooled_client, owner, github)
    check, held = await _check_held_at_its_tree_read(
        pooled_client, pooled_people["member"], github
    )

    discarded = await discard(pooled_client, owner, STANDARD_SLUG, 1)
    assert discarded.status_code == 204, discarded.text[:1000]
    taken_over = await pooled_client.post(
        SKILLS_URL,
        json={"slug": STANDARD_SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert taken_over.status_code == 201, taken_over.text[:1000]
    answer = await _answer_of(check, held)

    _assert_superseded(answer)
    skill = await _skill(pooled_client, owner)
    assert (skill["source"], skill["origin"]) == (None, None)
    assert skill["upstream_check"] is None


async def test_check_upstream_answered_after_the_update_was_imported_is_409_and_stores_nothing(
    pooled_client: AsyncClient,
    pooled_people: dict[str, Credential],
    github: SecurityFakeGitHub,
):
    owner = pooled_people["owner"]
    repo = await _imported(pooled_client, owner, github)
    change_skill_upstream(repo)
    check, held = await _check_held_at_its_tree_read(
        pooled_client, pooled_people["member"], github
    )

    updated = await post_import(
        pooled_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )
    assert updated.status_code == 201, updated.text[:1000]
    assert updated.json()["version"] == 2
    answer = await _answer_of(check, held)

    _assert_superseded(answer)
    skill = await _skill(pooled_client, owner)
    assert skill["source"]["version"] == 2
    assert skill["upstream_check"] is None


async def test_check_upstream_answered_after_its_skill_was_emptied_is_409(
    pooled_client: AsyncClient,
    pooled_people: dict[str, Credential],
    github: SecurityFakeGitHub,
):
    owner = pooled_people["owner"]
    await _imported(pooled_client, owner, github)
    check, held = await _check_held_at_its_tree_read(
        pooled_client, pooled_people["member"], github
    )

    discarded = await discard(pooled_client, owner, STANDARD_SLUG, 1)
    assert discarded.status_code == 204, discarded.text[:1000]
    answer = await _answer_of(check, held)

    _assert_superseded(answer)
    gone = await pooled_client.get(f"{SKILLS_URL}/{STANDARD_SLUG}", headers=owner.headers)
    assert gone.status_code == 404, gone.text[:1000]


async def test_check_upstream_answered_after_a_hand_written_draft_is_stored(
    pooled_client: AsyncClient,
    pooled_people: dict[str, Credential],
    github: SecurityFakeGitHub,
):
    """PIN: a version written by hand on top is not a new import, so what
    was compared is still the newest imported version."""
    owner = pooled_people["owner"]
    repo = await _imported(pooled_client, owner, github)
    change_skill_upstream(repo)
    check, held = await _check_held_at_its_tree_read(
        pooled_client, pooled_people["member"], github
    )

    await add_draft(
        pooled_client,
        owner,
        [manifest_file(SECOND_BODY, name=STANDARD_SLUG)],
        STANDARD_SLUG,
    )
    answer = await _answer_of(check, held)

    assert answer.status_code == 200, answer.text[:1000]
    assert answer.json()["result"] == UPDATE_AVAILABLE
    assert answer.json()["imported"]["version"] == 1
    assert (await _skill(pooled_client, owner))["upstream_check"] == answer.json()
