# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF review 2, finding 6: every version number a read takes is bounded.

RED phase unless a test says PIN.

Version numbers live in a Postgres INTEGER, so past 2^31 - 1 a lookup is a
database error (500 on Postgres), not a missing version. The routes that
write already hold their number to 1..2^31 - 1 (`SkillVersionNumber`); these
reads now do too and answer 422 outside it:

    GET .../versions/{version}
    GET .../diff?from_version=&to_version=
    GET .../versions?before_version=

SQLite stores the large number without complaint, which is why the bound is
checked on the request and not left to the database.
"""

import pytest
import pytest_asyncio
from httpx import AsyncClient

from tests.routers.skills.skx4_support import (  # noqa: F401  (fixtures)
    SKILLS_URL,
    SLUG,
    base_bundle,
    seed_published,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    fresh_import_budget,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    Credential,
    github,
    import_client,
    owner,
    people,
)

POSTGRES_INTEGER_MAX = 2**31 - 1
PAST_POSTGRES_INTEGER = 2**31
OUT_OF_RANGE = [0, -1, PAST_POSTGRES_INTEGER]


@pytest_asyncio.fixture
async def published(import_client: AsyncClient, owner: Credential) -> None:
    await seed_published(import_client, owner, [base_bundle()])


@pytest.mark.parametrize("version", OUT_OF_RANGE)
async def test_get_skill_version_out_of_range_is_422(
    import_client: AsyncClient, owner: Credential, published, version: int
):
    response = await import_client.get(
        f"{SKILLS_URL}/{SLUG}/versions/{version}", headers=owner.headers
    )

    assert response.status_code == 422, response.text[:1000]


async def test_get_skill_version_at_the_largest_number_is_404(
    import_client: AsyncClient, owner: Credential, published
):
    """PIN: the bound is the INTEGER range, not something narrower."""
    response = await import_client.get(
        f"{SKILLS_URL}/{SLUG}/versions/{POSTGRES_INTEGER_MAX}", headers=owner.headers
    )

    assert response.status_code == 404, response.text[:1000]


@pytest.mark.parametrize("side", ["from_version", "to_version"])
@pytest.mark.parametrize("version", OUT_OF_RANGE)
async def test_diff_skill_versions_out_of_range_is_422(
    import_client: AsyncClient, owner: Credential, published, side: str, version: int
):
    """0 and -1 are refused today already (PIN); 2^31 is the RED case."""
    params = {"from_version": 1, "to_version": 1, side: version}

    response = await import_client.get(
        f"{SKILLS_URL}/{SLUG}/diff", params=params, headers=owner.headers
    )

    assert response.status_code == 422, response.text[:1000]


async def test_diff_skill_versions_at_the_largest_number_is_404(
    import_client: AsyncClient, owner: Credential, published
):
    """PIN."""
    response = await import_client.get(
        f"{SKILLS_URL}/{SLUG}/diff",
        params={"from_version": 1, "to_version": POSTGRES_INTEGER_MAX},
        headers=owner.headers,
    )

    assert response.status_code == 404, response.text[:1000]


@pytest.mark.parametrize("before_version", OUT_OF_RANGE)
async def test_list_skill_versions_before_a_version_out_of_range_is_422(
    import_client: AsyncClient, owner: Credential, published, before_version: int
):
    """0 and -1 are refused today already (PIN); 2^31 is the RED case."""
    response = await import_client.get(
        f"{SKILLS_URL}/{SLUG}/versions",
        params={"before_version": before_version},
        headers=owner.headers,
    )

    assert response.status_code == 422, response.text[:1000]


async def test_list_skill_versions_before_the_largest_number_lists_them(
    import_client: AsyncClient, owner: Credential, published
):
    """PIN."""
    response = await import_client.get(
        f"{SKILLS_URL}/{SLUG}/versions",
        params={"before_version": POSTGRES_INTEGER_MAX},
        headers=owner.headers,
    )

    assert response.status_code == 200, response.text[:1000]
    assert [item["version"] for item in response.json()["items"]] == [1]
