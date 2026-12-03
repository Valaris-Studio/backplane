# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-5: the library list never loads file bodies.

How "no bodies loaded" is observed, without knowing how it is implemented:

1. Driver boundary. Every file body in these tests carries a sentinel string.
   The engine's JSON deserializer is wrapped, so each JSON value the driver
   hands back is recorded as raw text. If the sentinel shows up while the list
   request runs, a body crossed the database boundary. This holds whether the
   fix defers the `files` column, selects a mirrored frontmatter column, or
   selects bare columns instead of ORM rows: only the bytes actually fetched
   count, not the SQL text (a fallback query for old rows may name `files`
   and still fetch nothing).
2. ORM load options. A `load` listener on `SkillVersion` records, for every
   row the list request materialises, whether `files` came with it. Zero
   instances satisfies it too (a column-only select).

A control test proves the probe sees bodies when a route does read them.
"""

import json

import pytest
from httpx import AsyncClient
from sqlalchemy import event, inspect, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.skills.skill import Skill, SkillVersion
from app.models.user import User
from app.models.workspace import Workspace
from tests.routers.skills.skx5_support import (
    SKILLS_URL,
    canonical_hash,
    create_skill,
    get_version,
    manifest,
)

BODY_SENTINEL = "SKX5-FILE-BODY-SENTINEL"

LIST_ITEM_KEYS = {
    "id",
    "slug",
    "name",
    "description",
    "latest_published_version",
    "origin",
    "updated_at",
    "archived_at",
    "toolsets",
    "latest_version_status",
    "has_pending_proposal",
}

# `skill_versions` columns that exist before SKX-5. Anything else on the table
# is new, so a row with those columns NULL is a row written before the change.
PRE_SKX5_VERSION_COLUMNS = {
    "id",
    "created_at",
    "updated_at",
    "skill_id",
    "version",
    "files",
    "status",
    "created_by_user_id",
    "created_by_agent_id",
    "approval_id",
    "content_hash",
    "base_version",
    "reason",
    "provenance",
    "source_board_id",
    "source_card_id",
    "source_execution_id",
    "delegation_id",
}


def bundle_with_sentinel(name: str, toolsets: str, revision: str = "one") -> list[dict]:
    frontmatter = f"name: {name}\ndescription: Listed without its bodies.\ntoolsets: {toolsets}"
    return [
        {
            "path": "SKILL.md",
            "content": manifest(frontmatter, body=f"{BODY_SENTINEL} manifest body {revision}\n"),
        },
        {"path": "references/guide.md", "content": f"{BODY_SENTINEL} guide {revision}\n" * 200},
    ]


@pytest.fixture
def json_values_read_from_db(db_engine: AsyncEngine) -> list[str]:
    """Raw text of every JSON value the driver returns from here on.

    Installed before the first skill query so the column's result processor
    is built around the recording deserializer.
    """
    raw_values: list[str] = []

    def recording_deserializer(raw):
        raw_values.append(raw if isinstance(raw, str) else str(raw))
        return json.loads(raw)

    db_engine.sync_engine.dialect._json_deserializer = recording_deserializer
    return raw_values


async def _seed_library(client: AsyncClient) -> None:
    await create_skill(client, "alpha", bundle_with_sentinel("alpha", "[cards]"))
    await create_skill(client, "beta", bundle_with_sentinel("beta", "[notes]"))
    published = await client.post(f"{SKILLS_URL}/beta/versions/1/publish")
    assert published.status_code == 200, published.text
    drafted = await client.post(
        f"{SKILLS_URL}/beta/versions",
        json={"files": bundle_with_sentinel("beta", "[cards, notes]", revision="two")},
    )
    assert drafted.status_code == 201, drafted.text


async def _list_as_a_fresh_request(client: AsyncClient, db_session: AsyncSession) -> dict:
    # The test client shares one session with every request; without this the
    # rows written above would still sit, fully loaded, in its identity map.
    await db_session.flush()
    db_session.expunge_all()
    response = await client.get(SKILLS_URL)
    assert response.status_code == 200, response.text
    return response.json()


async def test_list_skills_fetches_no_file_body_from_the_database(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    json_values_read_from_db: list[str],
):
    await _seed_library(client)
    json_values_read_from_db.clear()

    listing = await _list_as_a_fresh_request(client, db_session)

    assert listing["count"] == 2
    bodies_fetched = [raw for raw in json_values_read_from_db if BODY_SENTINEL in raw]
    assert not bodies_fetched, (
        f"the list fetched {len(bodies_fetched)} file bundle(s), "
        f"{sum(len(raw) for raw in bodies_fetched)} characters of bodies"
    )


async def test_list_skills_loads_no_version_row_with_its_files(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await _seed_library(client)
    files_came_with_the_row: list[bool] = []

    def record_load(version: SkillVersion, _context) -> None:
        files_came_with_the_row.append("files" not in inspect(version).unloaded)

    event.listen(SkillVersion, "load", record_load)
    try:
        await _list_as_a_fresh_request(client, db_session)
    finally:
        event.remove(SkillVersion, "load", record_load)

    assert not any(files_came_with_the_row), (
        f"{sum(files_came_with_the_row)} of {len(files_came_with_the_row)} "
        "version row(s) were loaded with their files"
    )


async def test_list_skills_without_bodies_keeps_contract_and_resolving_toolsets(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await _seed_library(client)

    listing = await _list_as_a_fresh_request(client, db_session)

    items = {item["slug"]: item for item in listing["skills"]}
    assert [item["slug"] for item in listing["skills"]] == ["alpha", "beta"]
    for item in items.values():
        assert set(item) == LIST_ITEM_KEYS
    # alpha: draft only, so its newest version speaks. beta: version 1 is
    # published and wins over the newer draft.
    assert items["alpha"]["toolsets"] == ["cards"]
    assert items["beta"]["toolsets"] == ["notes"]
    assert items["beta"]["latest_published_version"] == 1
    assert items["alpha"]["description"] == "Listed without its bodies."
    assert BODY_SENTINEL not in json.dumps(listing)


async def test_get_skill_version_does_fetch_file_bodies_probe_control(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    json_values_read_from_db: list[str],
):
    await _seed_library(client)
    await db_session.flush()
    db_session.expunge_all()
    json_values_read_from_db.clear()

    await get_version(client, "alpha")

    assert any(BODY_SENTINEL in raw for raw in json_values_read_from_db)


# --- rows written before the mirror column ------------------------------------


async def _insert_version_written_before_skx5(
    db: AsyncSession,
    workspace: Workspace,
    author: User,
    slug: str,
    files: list[dict],
    *,
    name: str,
    description: str,
) -> None:
    skill = Skill(
        workspace_id=workspace.id,
        slug=slug,
        name=name,
        description=description,
        created_by=author.id,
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
            created_by_user_id=author.id,
            content_hash=canonical_hash(files),
        )
    )
    await db.flush()
    columns_added_since = [
        column.name
        for column in SkillVersion.__table__.columns
        if column.name not in PRE_SKX5_VERSION_COLUMNS
    ]
    for column_name in columns_added_since:
        await db.execute(text(f'UPDATE skill_versions SET "{column_name}" = NULL'))
    db.expunge_all()


async def test_list_skills_falls_back_to_files_for_version_written_before_mirror_column(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    await _insert_version_written_before_skx5(
        db_session,
        test_workspace,
        test_user,
        "legacy-ritual",
        bundle_with_sentinel("Legacy Ritual", "[cards, notes]"),
        name="Legacy Ritual",
        description="Listed without its bodies.",
    )

    listing = (await client.get(SKILLS_URL)).json()

    assert listing["count"] == 1
    item = listing["skills"][0]
    assert set(item) == LIST_ITEM_KEYS
    assert item["slug"] == "legacy-ritual"
    assert item["name"] == "Legacy Ritual"
    assert item["toolsets"] == ["cards", "notes"]


async def test_list_skills_mixes_old_and_new_version_rows(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    await _insert_version_written_before_skx5(
        db_session,
        test_workspace,
        test_user,
        "legacy-ritual",
        bundle_with_sentinel("Legacy Ritual", "[notes]"),
        name="Legacy Ritual",
        description="Listed without its bodies.",
    )
    await create_skill(client, "alpha", bundle_with_sentinel("alpha", "[cards]"))

    listing = await _list_as_a_fresh_request(client, db_session)

    assert {item["slug"]: item["toolsets"] for item in listing["skills"]} == {
        "alpha": ["cards"],
        "legacy-ritual": ["notes"],
    }


async def test_list_skills_keeps_stored_description_of_version_written_before_skx5(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    # No backfill: a description mirrored as the literal `>` stays as stored
    # until the skill's next version is published.
    frontmatter = "name: legacy-ritual\ndescription: >\n  Folded text the old reader never saw."
    files = [{"path": "SKILL.md", "content": manifest(frontmatter)}]
    await _insert_version_written_before_skx5(
        db_session, test_workspace, test_user, "legacy-ritual", files,
        name="legacy-ritual", description=">",
    )

    before = (await client.get(SKILLS_URL)).json()["skills"][0]
    assert before["description"] == ">"

    rewritten = await client.post(f"{SKILLS_URL}/legacy-ritual/versions", json={"files": files})
    assert rewritten.status_code == 201, rewritten.text
    published = await client.post(
        f"{SKILLS_URL}/legacy-ritual/versions/{rewritten.json()['version']}/publish"
    )
    assert published.status_code == 200, published.text

    after = (await client.get(SKILLS_URL)).json()["skills"][0]
    assert after["description"].rstrip("\n") == "Folded text the old reader never saw."
