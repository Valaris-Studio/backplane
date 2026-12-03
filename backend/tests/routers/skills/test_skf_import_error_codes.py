# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF R5: the import refusal for a skill whose name and directory give no
slug carries its own code, `slug_not_derivable`, so the import dialog can ask
for a slug in the reader's language instead of showing the English detail.

RED phase unless a test says PIN. The sibling codes are pinned where their
refusals already are: `skill_archived` in `test_skx6_long_path.py` and
`test_skx6_security_landing.py`, and `suggested_slug` on the landing's
`slug_taken` in the latter.
"""

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    Credential,
    FakeGitHub,
    error_code,
    github,
    import_client,
    import_skill,
    manifest_bytes,
    owner,
    people,
    post_import,
    under,
    written_rows,
)

SLUG_NOT_DERIVABLE = "slug_not_derivable"
UNSLUGGABLE_OWNER = "Acme-Labs"
UNSLUGGABLE_REPO = "Odd-Names"
UNSLUGGABLE_SOURCE = f"{UNSLUGGABLE_OWNER}/{UNSLUGGABLE_REPO}"
# Neither the directory (an underscore) nor the name (no ASCII letter or digit
# survives slugifying) is or becomes a slug.
UNSLUGGABLE_DIRECTORY = "skills/Odd_Dir"
UNSLUGGABLE_NAMES = ["日本語", '"!!!"']


def _add_unsluggable_skill(github: FakeGitHub, name: str) -> None:
    github.add_repo(
        UNSLUGGABLE_OWNER,
        UNSLUGGABLE_REPO,
        under(UNSLUGGABLE_DIRECTORY, {"SKILL.md": manifest_bytes(name=name)}),
    )


@pytest.mark.parametrize("name", UNSLUGGABLE_NAMES, ids=["non-latin", "punctuation"])
async def test_import_skill_without_a_derivable_slug_is_422_slug_not_derivable(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
    name: str,
):
    _add_unsluggable_skill(github, name)
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=UNSLUGGABLE_SOURCE, path=UNSLUGGABLE_DIRECTORY
    )

    assert response.status_code == 422, response.text[:1000]
    assert error_code(response) == SLUG_NOT_DERIVABLE
    assert "No slug can be made from the name" in response.json()["detail"]
    assert await written_rows(db_session) == before


async def test_import_skill_without_a_derivable_slug_lands_once_a_slug_is_given(
    import_client: AsyncClient, owner: Credential, github: FakeGitHub
):
    # PIN: the way out the refusal points at already works.
    _add_unsluggable_skill(github, UNSLUGGABLE_NAMES[0])

    receipt = await import_skill(
        import_client,
        owner,
        source=UNSLUGGABLE_SOURCE,
        path=UNSLUGGABLE_DIRECTORY,
        slug="odd-skill",
    )

    assert (receipt["status"], receipt["skill"]["slug"]) == ("created", "odd-skill")
