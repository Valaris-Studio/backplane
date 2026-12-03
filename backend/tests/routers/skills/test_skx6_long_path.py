# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 — two refusals the first round left open.

A file whose bundle path is longer than a stored path may be is a 422 naming
it, decided from the tree before any file is fetched. Importing again onto a
skill that was archived is the 422 save and restore give: unarchive it first.
"""

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    SKILLS_URL,
    STANDARD_PATH,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    Credential,
    FakeGitHub,
    FakeRepo,
    error_text,
    github,
    import_client,
    import_standard,
    manifest_bytes,
    owner,
    people,
    post_import,
    standard_repo,
    standard_repo_files,
    under,
    version_files,
    written_rows,
)

MAX_PATH_CHARS = 1024
NEW_GUIDE = b"# Guide\n\nA later edition.\n"


def _path_of_length(length: int) -> str:
    segment = "d" * 100
    directories = "/".join([segment] * 12)
    path = f"{directories}/notes.md"
    return path[len(path) - length :].lstrip("/").rjust(length, "p")


async def test_import_skill_file_path_over_1024_characters_is_unprocessable_naming_it(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    too_long = _path_of_length(MAX_PATH_CHARS + 1)
    assert len(too_long) == MAX_PATH_CHARS + 1
    github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        under(STANDARD_PATH, {"SKILL.md": manifest_bytes(), too_long: b"deep\n"}),
    )
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 422, response.text[:1000]
    assert too_long in error_text(response)
    assert github.raw_requests == []
    assert await written_rows(db_session) == before


async def test_import_skill_file_path_of_exactly_1024_characters_is_stored(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    at_the_limit = _path_of_length(MAX_PATH_CHARS)
    assert len(at_the_limit) == MAX_PATH_CHARS
    github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        under(STANDARD_PATH, {"SKILL.md": manifest_bytes(), at_the_limit: b"deep\n"}),
    )

    await import_standard(import_client, owner)

    assert at_the_limit in await version_files(import_client, owner, STANDARD_SLUG)


async def test_import_skill_over_long_path_can_be_left_out_with_exclude(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    too_long = _path_of_length(MAX_PATH_CHARS + 1)
    github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        under(STANDARD_PATH, {"SKILL.md": manifest_bytes(), too_long: b"deep\n"}),
    )

    receipt = await import_standard(
        import_client, owner, exclude=[too_long.split("/", 1)[0] + "/"]
    )

    assert receipt["files"] == 1
    assert receipt["incomplete"] is True


async def _archive(client: AsyncClient, credential: Credential) -> None:
    archived = await client.post(
        f"{SKILLS_URL}/{STANDARD_SLUG}/archive", headers=credential.headers
    )
    assert archived.status_code == 200, archived.text[:1000]


async def test_reimport_skill_onto_an_archived_skill_is_unprocessable(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await _archive(import_client, owner)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 422, response.text[:1000]
    assert f"Skill {STANDARD_SLUG} is archived; unarchive it before" in response.json()["detail"]
    assert response.json()["error_code"] == "skill_archived"
    assert await written_rows(db_session) == before


async def test_reimport_skill_unchanged_onto_an_archived_skill_is_unprocessable_too(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await _archive(import_client, owner)
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 422, response.text[:1000]
    assert "is archived; unarchive it before" in response.json()["detail"]
    assert response.json()["error_code"] == "skill_archived"
    assert await written_rows(db_session) == before


async def test_reimport_skill_after_unarchiving_adds_the_draft(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await _archive(import_client, owner)
    unarchived = await import_client.post(
        f"{SKILLS_URL}/{STANDARD_SLUG}/unarchive", headers=owner.headers
    )
    assert unarchived.status_code == 200, unarchived.text[:1000]
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))

    receipt = await import_standard(import_client, owner)

    assert (receipt["status"], receipt["version"]) == ("new_version", 2)
