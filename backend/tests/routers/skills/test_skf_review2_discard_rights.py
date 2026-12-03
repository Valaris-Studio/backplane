# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF review 2, finding 7: a discard tells nobody without rights what a slug
once held.

RED phase unless a test says PIN.

The discard answered 204 for a version that is not there before it looked at
who was asking, so a member without skill rights could tell an emptied slug
(204) from one never used (404). Now:

    no rights      someone who may not write skills here and has no draft of
                   their own at the skill gets the same 404 for a missing
                   version of an existing skill, for any version of an emptied
                   one, and for a slug never used. That holds for the author
                   retrying the discard of their own last draft there too
                   (the emptied case is pinned in test_skf_discard_draft.py).
    own draft      someone who has a draft of their own at the skill could be
                   the author of the missing number: their retry stays 204.
    writers        keep the idempotent 204 on an existing skill, emptied or
                   not. A slug never used is 404 for them as well.

Under `reviewed` a member may import but not write skills; under
`trusted_team` a member is a writer.
"""

import pytest
from httpx import AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User

from tests.routers.skills.skf_support import discard, publish
from tests.routers.skills.skx4_support import (  # noqa: F401  (fixtures)
    FIRST_BODY,
    SKILLS_URL,
    SLUG,
    base_bundle,
    manifest_file,
    seed_published,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    REVIEWED,
    STANDARD_SLUG,
    TRUSTED_TEAM,
    Credential,
    FakeRepo,
    github,
    import_client,
    import_standard,
    owner,
    people,
    session_of,
    standard_repo,
    standard_repo_files,
    switch_policy,
    written_rows,
)

NEW_GUIDE = b"# Guide\n\nMap each field by its label, then validate.\n"
NEVER_USED_SLUG = "no-such-skill"
EMPTIED_SLUG = "emptied-checklist"
MISSING_VERSION = 7


async def _emptied(client: AsyncClient, owner: Credential, slug: str = EMPTIED_SLUG) -> None:
    created = await client.post(
        SKILLS_URL,
        json={"slug": slug, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert created.status_code == 201, created.text[:1000]
    discarded = await discard(client, owner, slug, 1)
    assert discarded.status_code == 204, discarded.text[:1000]


def _answer(response: Response) -> tuple[int, dict | None]:
    return response.status_code, response.json() if response.content else None


async def test_discard_draft_by_a_member_without_rights_answers_every_missing_version_404_alike(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
):
    await seed_published(import_client, owner, [base_bundle()])
    await _emptied(import_client, owner)
    member = session_of(people["member"])
    before = await written_rows(db_session)

    never_used = await discard(import_client, member, NEVER_USED_SLUG, 1)
    existing = await discard(import_client, member, SLUG, MISSING_VERSION)
    emptied = await discard(import_client, member, EMPTIED_SLUG, 1)

    assert never_used.status_code == 404, never_used.text[:1000]
    assert _answer(existing) == _answer(never_used), existing.text[:1000]
    assert _answer(emptied) == _answer(never_used), emptied.text[:1000]
    assert await written_rows(db_session) == before


async def test_discard_draft_again_by_a_member_whose_reimport_was_discarded_is_404(
    import_client: AsyncClient,
    people: dict[str, User],
    owner: Credential,
    standard_repo: FakeRepo,
):
    """The skill still reads as there, published by the owner: the member
    holds no draft at it any more."""
    await import_standard(import_client, owner)
    await publish(import_client, owner, STANDARD_SLUG, 1)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    member = session_of(people["member"])
    reimported = await import_standard(import_client, member)
    first = await discard(import_client, member, STANDARD_SLUG, reimported["version"])
    assert first.status_code == 204, first.text[:1000]

    again = await discard(import_client, member, STANDARD_SLUG, reimported["version"])

    assert again.status_code == 404, again.text[:1000]


async def test_discard_draft_by_a_member_with_a_draft_of_their_own_there_stays_204(
    import_client: AsyncClient, people: dict[str, User], standard_repo: FakeRepo
):
    """PIN: they could be the author of the number they name."""
    member = session_of(people["member"])
    await import_standard(import_client, member)

    response = await discard(import_client, member, STANDARD_SLUG, MISSING_VERSION)

    assert response.status_code == 204, response.text[:1000]


@pytest.mark.parametrize(
    "role,policy",
    [("owner", REVIEWED), ("admin", REVIEWED), ("member", TRUSTED_TEAM)],
)
async def test_discard_draft_missing_version_by_a_writer_is_204_on_an_existing_or_emptied_skill(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict[str, User],
    owner: Credential,
    role: str,
    policy: str,
):
    """PIN: the writer's retry stays idempotent."""
    await switch_policy(import_client, people["owner"], policy)
    await seed_published(import_client, owner, [base_bundle()])
    await _emptied(import_client, owner)
    writer = session_of(people[role])
    before = await written_rows(db_session)

    existing = await discard(import_client, writer, SLUG, MISSING_VERSION)
    emptied = await discard(import_client, writer, EMPTIED_SLUG, 1)
    never_used = await discard(import_client, writer, NEVER_USED_SLUG, 1)

    assert existing.status_code == 204, existing.text[:1000]
    assert emptied.status_code == 204, emptied.text[:1000]
    assert never_used.status_code == 404, never_used.text[:1000]
    assert await written_rows(db_session) == before
