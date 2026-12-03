# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: a direct save does not publish into an archived skill.

Same refusal a restore gives: the writer unarchives first.
"""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skx4_support import (
    FIRST_BODY,
    SECOND_BODY,
    SKILLS_URL,
    SLUG,
    error_text,
    manifest_file,
    owner,  # noqa: F401
    people,  # noqa: F401
    save,
    seed_published,
    stored_skill,
    written_rows,
)


async def test_save_by_writer_to_archived_skill_422_says_unarchive_first(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    archived = await role_client.post(
        f"{SKILLS_URL}/{SLUG}/archive", headers=owner.headers
    )
    assert archived.status_code == 200, archived.text
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert response.status_code == 422, response.text
    message = error_text(response)
    assert "is archived; unarchive it before" in message, message
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version == 1
