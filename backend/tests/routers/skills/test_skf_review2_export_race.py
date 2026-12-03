# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF review 2, finding 3: an export a discard empties the skill under.

RED phase unless a test says PIN.

The export looked the skill up, read the version, then looked the skill up by
its slug a second time. A discard committing between the reads emptied the
skill, the second lookup found nothing, and the export answered 500. It looks
the skill up once: what it read is one answer, and a skill that is emptied or
missing when it is looked up answers 404.

The interleaving is made certain, not hoped for: the discard is a real
request, run to its end right after the export's read has its answer
(`after_first_read_of`), on the pooled harness where each request holds its
own connection. The same race on Postgres is in
test_skf_discard_race_postgres.py.
"""

import io
import zipfile

from httpx import AsyncClient, Response

from app.models.skills.skill import Skill, SkillVersion

from tests.routers.skills.skf_review2_support import after_first_read_of
from tests.routers.skills.skf_support import discard, version_url
from tests.routers.skills.skx4_support import FIRST_BODY, SKILLS_URL, SLUG, manifest_file
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    SecurityFakeGitHub,
    fresh_import_budget,
    github,
    pooled_client,
    pooled_engine,
    pooled_people,
)
from tests.routers.skills.skx6_support import Credential


async def _only_draft(client: AsyncClient, owner: Credential) -> None:
    created = await client.post(
        SKILLS_URL,
        json={"slug": SLUG, "files": [manifest_file(FIRST_BODY)]},
        headers=owner.headers,
    )
    assert created.status_code == 201, created.text[:1000]


async def _export_meeting_a_discard(
    client: AsyncClient, owner: Credential, after_reading: type
) -> tuple[Response, list[Response]]:
    """The export, with the discard of the skill's only version committed
    right after the export's first read of `after_reading` rows."""
    discards: list[Response] = []

    async def discard_elsewhere() -> None:
        discards.append(await discard(client, owner, SLUG, 1))

    with after_first_read_of(after_reading, discard_elsewhere) as fired:
        exported = await client.get(f"{version_url(SLUG, 1)}/export", headers=owner.headers)

    assert fired, f"the export never read a {after_reading.__name__} row"
    return exported, discards


async def test_export_skill_version_emptied_after_the_version_was_read_never_answers_500(
    pooled_client: AsyncClient, pooled_people: dict[str, Credential]
):
    owner = pooled_people["owner"]
    await _only_draft(pooled_client, owner)

    exported, discards = await _export_meeting_a_discard(pooled_client, owner, SkillVersion)

    assert [answer.status_code for answer in discards] == [204]
    assert exported.status_code in (200, 404), exported.text[:1000]
    if exported.status_code == 200:
        names = zipfile.ZipFile(io.BytesIO(exported.content)).namelist()
        assert names == [f"{SLUG}/SKILL.md"]
        assert exported.headers["content-disposition"] == (
            f'attachment; filename="{SLUG}-v1.zip"'
        )
    gone = await pooled_client.get(f"{SKILLS_URL}/{SLUG}", headers=owner.headers)
    assert gone.status_code == 404, gone.text[:1000]


async def test_export_skill_version_emptied_after_the_skill_was_found_is_404(
    pooled_client: AsyncClient, pooled_people: dict[str, Credential]
):
    """PIN: the version is read after the discard committed, so there is
    nothing to export."""
    owner = pooled_people["owner"]
    await _only_draft(pooled_client, owner)

    exported, discards = await _export_meeting_a_discard(pooled_client, owner, Skill)

    assert [answer.status_code for answer in discards] == [204]
    assert exported.status_code == 404, exported.text[:1000]
