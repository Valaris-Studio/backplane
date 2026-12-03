# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-3 — a restore brings the skill's mirrored identity back with the bytes.

RED phase. `name` and `description` on the skill row mirror the manifest of
the version that speaks for it, so after a restore they are the RESTORED
version's, in detail and in the listing.

A version stored before the parser tightened may carry a SKILL.md today's
parser refuses. Restoring it is still an undo of bytes boards already ran, so
it succeeds; the mirror keeps its current values and a WARNING names the slug
and the version.
"""

import logging
import re

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.exceptions import ValidationError
from app.models.skills.skill import Skill, SkillVersion
from app.models.user import User
from app.models.workspace import Workspace
from app.services.skills.manifest import parse_manifest
from app.services.skills.skill_service import compute_content_hash

from tests.routers.skills.conftest import skill_md
from tests.routers.skills.skx3_support import (
    SKILLS_URL,
    SLUG,
    restore,
    skill_detail,
    version_detail,
    written_rows,
)

ORIGINAL = ("Release Checklist", "Use before tagging a release.")
RENAMED = ("Ship It Fast", "Use when nobody is looking.")

# Unquoted `: ` inside a plain scalar: accepted by the reader that stored it,
# refused as invalid YAML by today's.
LEGACY_MANIFEST = (
    "---\nname: Legacy Checklist\ndescription: Use when: reviewing\n---\n\n"
    "## Steps\n\n1. The legacy way.\n"
)


@pytest.fixture
def owner_headers(test_workspace: Workspace, test_user: User) -> dict[str, str]:
    return {"X-User-Email": test_user.email}


def _manifest_bundle(identity: tuple[str, str], body: str) -> list[dict]:
    name, description = identity
    return [
        {
            "path": "SKILL.md",
            "content": skill_md(name=name, description=description, body=body),
        }
    ]


async def _publish_versions(
    client: AsyncClient, headers: dict, bundles: list[list[dict]]
) -> None:
    created = await client.post(
        SKILLS_URL, json={"slug": SLUG, "files": bundles[0]}, headers=headers
    )
    assert created.status_code == 201, created.text
    for number, files in enumerate(bundles, start=1):
        if number > 1:
            added = await client.post(
                f"{SKILLS_URL}/{SLUG}/versions", json={"files": files}, headers=headers
            )
            assert added.status_code == 201, added.text
        published = await client.post(
            f"{SKILLS_URL}/{SLUG}/versions/{number}/publish", headers=headers
        )
        assert published.status_code == 200, published.text


async def _listed_identity(client: AsyncClient, headers: dict) -> tuple[str, str]:
    response = await client.get(SKILLS_URL, headers=headers)
    assert response.status_code == 200, response.text
    (item,) = [s for s in response.json()["skills"] if s["slug"] == SLUG]
    return item["name"], item["description"]


async def _detail_identity(client: AsyncClient, headers: dict) -> tuple[str, str]:
    detail = await skill_detail(client, headers)
    return detail["name"], detail["description"]


async def _seed_legacy_published_v1_under_a_current_v2(
    client: AsyncClient, db: AsyncSession, workspace: Workspace, headers: dict
) -> None:
    """v1 goes straight onto the models: no endpoint accepts its manifest."""
    with pytest.raises(ValidationError):
        parse_manifest(LEGACY_MANIFEST)
    files = [{"path": "SKILL.md", "content": LEGACY_MANIFEST}]
    skill = Skill(
        workspace_id=workspace.id,
        slug=SLUG,
        name="Legacy Checklist",
        description="Use when: reviewing",
        latest_published_version=1,
    )
    db.add(skill)
    await db.flush()
    db.add(
        SkillVersion(
            skill_id=skill.id,
            version=1,
            files=files,
            status="published",
            content_hash=compute_content_hash(files),
        )
    )
    await db.flush()
    added = await client.post(
        f"{SKILLS_URL}/{SLUG}/versions",
        json={"files": _manifest_bundle(RENAMED, "v2 body\n")},
        headers=headers,
    )
    assert added.status_code == 201, added.text
    published = await client.post(
        f"{SKILLS_URL}/{SLUG}/versions/2/publish", headers=headers
    )
    assert published.status_code == 200, published.text


# --- the mirror follows the restored manifest -----------------------------------


async def test_restore_version_mirrors_restored_name_and_description_in_detail_and_list(
    role_client: AsyncClient, owner_headers: dict
):
    await _publish_versions(
        role_client,
        owner_headers,
        [
            _manifest_bundle(ORIGINAL, "v1 body\n"),
            _manifest_bundle(RENAMED, "v2 body\n"),
        ],
    )
    assert await _detail_identity(role_client, owner_headers) == RENAMED

    response = await restore(role_client, owner_headers, 1, reason="undo the rename")

    assert response.status_code == 201, response.text
    assert await _detail_identity(role_client, owner_headers) == ORIGINAL
    assert await _listed_identity(role_client, owner_headers) == ORIGINAL


async def test_restore_version_mirrors_description_when_only_it_changed(
    role_client: AsyncClient, owner_headers: dict
):
    reworded = (ORIGINAL[0], "Use whenever.")
    await _publish_versions(
        role_client,
        owner_headers,
        [
            _manifest_bundle(ORIGINAL, "same body\n"),
            _manifest_bundle(reworded, "same body\n"),
        ],
    )
    assert await _detail_identity(role_client, owner_headers) == reworded

    response = await restore(role_client, owner_headers, 1)

    assert response.status_code == 201, response.text
    assert await _detail_identity(role_client, owner_headers) == ORIGINAL
    assert await _listed_identity(role_client, owner_headers) == ORIGINAL


async def test_restore_noop_leaves_the_mirror_alone(
    role_client: AsyncClient, owner_headers: dict
):
    await _publish_versions(
        role_client,
        owner_headers,
        [
            _manifest_bundle(ORIGINAL, "v1 body\n"),
            _manifest_bundle(RENAMED, "v2 body\n"),
        ],
    )

    response = await restore(role_client, owner_headers, 2)

    assert response.status_code == 200, response.text
    assert await _detail_identity(role_client, owner_headers) == RENAMED


async def test_restore_version_across_unchanged_metadata_changes_nothing_in_the_mirror(
    role_client: AsyncClient, owner_headers: dict
):
    await _publish_versions(
        role_client,
        owner_headers,
        [
            _manifest_bundle(ORIGINAL, "v1 body\n"),
            _manifest_bundle(ORIGINAL, "v2 body\n"),
        ],
    )

    response = await restore(role_client, owner_headers, 1)

    assert response.status_code == 201, response.text
    assert await _detail_identity(role_client, owner_headers) == ORIGINAL
    assert await _listed_identity(role_client, owner_headers) == ORIGINAL


# --- a stored manifest today's parser refuses --------------------------------------


async def test_restore_version_with_legacy_unparseable_manifest_succeeds_with_exact_bytes(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    owner_headers: dict,
):
    await _seed_legacy_published_v1_under_a_current_v2(
        role_client, db_session, test_workspace, owner_headers
    )
    before = await written_rows(db_session)

    response = await restore(role_client, owner_headers, 1, reason="back to legacy")

    assert response.status_code == 201, response.text
    assert response.json()["version"] == 3
    assert response.json()["status"] == "published"
    restored = await version_detail(role_client, owner_headers, 3)
    assert [(f["path"], f["content"]) for f in restored["files"]] == [
        ("SKILL.md", LEGACY_MANIFEST)
    ]
    assert restored["content_hash"] == compute_content_hash(
        [{"path": "SKILL.md", "content": LEGACY_MANIFEST}]
    )
    assert (await written_rows(db_session)).versions == before.versions + 1
    assert (await skill_detail(role_client, owner_headers))[
        "latest_published_version"
    ] == 3


async def test_restore_version_with_legacy_unparseable_manifest_keeps_current_mirror_and_warns(
    role_client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    owner_headers: dict,
    caplog,
):
    await _seed_legacy_published_v1_under_a_current_v2(
        role_client, db_session, test_workspace, owner_headers
    )
    assert await _detail_identity(role_client, owner_headers) == RENAMED
    caplog.clear()

    with caplog.at_level(logging.WARNING, logger="app.services.skills"):
        response = await restore(role_client, owner_headers, 1)

    assert response.status_code == 201, response.text
    assert await _detail_identity(role_client, owner_headers) == RENAMED
    assert await _listed_identity(role_client, owner_headers) == RENAMED
    # Either number identifies the event: the version restored from, or the
    # new version that now carries its bytes.
    warnings_naming_the_restore = [
        record.getMessage()
        for record in caplog.records
        if record.levelno == logging.WARNING
        and record.name.startswith("app.services.skills")
        and SLUG in record.getMessage()
        and re.search(r"\b(1|3)\b", record.getMessage())
    ]
    assert warnings_naming_the_restore, [
        (record.name, record.levelname, record.getMessage())
        for record in caplog.records
    ]
