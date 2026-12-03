# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF: the `skills.version_high_water` column and migration 139 that adds it.

RED phase. The column holds the highest version number a skill ever issued,
so a discarded draft's number is not handed out again. The migration runs on
container start under a rolling deploy: it adds one column with a server
default, which the previous release's inserts never name, and sets it for the
skills that exist to their highest version, 0 for a skill with none.

Review 2: a skill that already has no version reads as gone once 139 is in
(emptied: unarchived, no version), so the migration also does what emptying
does to it: clears its `origin` and deletes its board bindings. An archived
skill without versions is left exactly as it was: it stays readable, and
unarchiving it is what empties it.
"""

import importlib.util
import re

import pytest
import sqlalchemy as sa
from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine

import app.models  # noqa: F401, registers every table on Base.metadata
from app.models.base import Base

from tests.services.skills.test_skx9_blob_table_and_migration import (
    VERSIONS,
    function_source,
    literal_assignment,
)

COLUMN = "version_high_water"

SKILLS_BEFORE_139 = (
    "CREATE TABLE skills (id CHAR(32) PRIMARY KEY, workspace_id CHAR(32) NOT NULL, "
    "slug VARCHAR(255) NOT NULL, name VARCHAR(255) NOT NULL, "
    "origin VARCHAR(255), archived_at DATETIME)"
)
SKILL_VERSIONS_BEFORE_139 = (
    "CREATE TABLE skill_versions (id CHAR(32) PRIMARY KEY, "
    "skill_id CHAR(32) NOT NULL REFERENCES skills (id), version INTEGER NOT NULL, "
    "status VARCHAR(16) NOT NULL)"
)
BOARD_SKILLS_BEFORE_139 = (
    "CREATE TABLE board_skills (board_id CHAR(32) NOT NULL, "
    "skill_id CHAR(32) NOT NULL REFERENCES skills (id), "
    "PRIMARY KEY (board_id, skill_id))"
)
# skill id -> (version number, status) rows it has before the migration.
VERSIONS_BEFORE_139 = {
    "three-in-a-row": [(1, "published"), (2, "published"), (3, "draft")],
    "with-a-gap": [(2, "rejected"), (5, "draft")],
    "only-a-draft": [(1, "draft")],
    "no-version": [],
    "archived-no-version": [],
}
HIGH_WATER_AFTER_139 = {
    "three-in-a-row": 3,
    "with-a-gap": 5,
    "only-a-draft": 1,
    "no-version": 0,
    "archived-no-version": 0,
}
ARCHIVED_BEFORE_139 = {"archived-no-version"}
EMPTIED_BY_139 = {"no-version"}
# Every skill has an origin and is bound to both boards before the migration.
BOARDS = ("board-a", "board-b")


def _origin_of(skill_id: str) -> str:
    return f"github:acme/kit/{skill_id}"


def migration_139():
    matches = sorted(VERSIONS.glob("139_*.py"))
    assert len(matches) == 1, (
        f"expected exactly one alembic/versions/139_*.py, found "
        f"{[path.name for path in matches]}"
    )
    return matches[0]


def _loaded_migration_139():
    path = migration_139()
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


@pytest.fixture
def upgraded(tmp_path):
    """A database as migration 138 left it, holding skills, after 139 ran."""
    migration = _loaded_migration_139()
    engine = create_engine(f"sqlite:///{tmp_path / 'high-water.db'}")
    with engine.begin() as connection:
        connection.exec_driver_sql(SKILLS_BEFORE_139)
        connection.exec_driver_sql(SKILL_VERSIONS_BEFORE_139)
        connection.exec_driver_sql(BOARD_SKILLS_BEFORE_139)
        for skill_id, versions in VERSIONS_BEFORE_139.items():
            connection.execute(
                sa.text(
                    "INSERT INTO skills (id, workspace_id, slug, name, origin, archived_at) "
                    "VALUES (:id, 'w', :id, :id, :origin, :archived_at)"
                ),
                {
                    "id": skill_id,
                    "origin": _origin_of(skill_id),
                    "archived_at": (
                        "2026-10-01 12:00:00" if skill_id in ARCHIVED_BEFORE_139 else None
                    ),
                },
            )
            for board_id in BOARDS:
                connection.execute(
                    sa.text(
                        "INSERT INTO board_skills (board_id, skill_id) "
                        "VALUES (:board_id, :skill_id)"
                    ),
                    {"board_id": board_id, "skill_id": skill_id},
                )
            for number, status in versions:
                connection.execute(
                    sa.text(
                        "INSERT INTO skill_versions (id, skill_id, version, status) "
                        "VALUES (:id, :skill_id, :version, :status)"
                    ),
                    {
                        "id": f"{skill_id}-{number}",
                        "skill_id": skill_id,
                        "version": number,
                        "status": status,
                    },
                )
        migration.op = Operations(MigrationContext.configure(connection))
        migration.upgrade()
        yield connection
    engine.dispose()


def _high_water_by_skill(connection) -> dict[str, int]:
    return dict(
        connection.exec_driver_sql(f"SELECT id, {COLUMN} FROM skills").all()
    )


def test_migration_139_follows_138():
    path = migration_139()

    assert literal_assignment(path, "revision") == "139"
    assert literal_assignment(path, "down_revision") == "138"


def test_migration_139_adds_one_integer_column_with_a_server_default_to_skills():
    upgrade = function_source(migration_139(), "upgrade")

    assert re.search(r"op\.add_column\(\s*[\"']skills[\"']", upgrade), upgrade
    assert f'"{COLUMN}"' in upgrade or f"'{COLUMN}'" in upgrade
    assert "Integer" in upgrade
    assert "server_default" in upgrade
    assert upgrade.count("add_column") == 1


def test_migration_139_changes_nothing_else():
    """Review 2: the one DELETE allowed is of board bindings."""
    upgrade = function_source(migration_139(), "upgrade")

    for forbidden in (
        "alter_column",
        "drop_column",
        "create_table",
        "drop_table",
        "rename_table",
        "create_unique_constraint",
        "drop_constraint",
    ):
        assert forbidden not in upgrade, forbidden
    deleted_from = re.findall(r"DELETE\s+FROM\s+(\w+)", upgrade, re.IGNORECASE)
    assert set(deleted_from) <= {"board_skills"}, deleted_from


def test_migration_139_downgrade_drops_only_that_column():
    downgrade = function_source(migration_139(), "downgrade")

    assert re.search(
        rf"drop_column\(\s*(?:[\"']skills[\"']\s*,\s*)?[\"']{COLUMN}[\"']", downgrade
    ), downgrade
    assert downgrade.count("drop_column") == 1
    assert "drop_table" not in downgrade


def test_migration_139_sets_each_skill_to_its_highest_version_and_zero_for_none(
    upgraded,
):
    assert _high_water_by_skill(upgraded) == HIGH_WATER_AFTER_139


def test_migration_139_leaves_the_versions_as_they_were(upgraded):
    rows = upgraded.exec_driver_sql(
        "SELECT skill_id, version, status FROM skill_versions"
    ).all()

    assert sorted(rows) == sorted(
        (skill_id, number, status)
        for skill_id, versions in VERSIONS_BEFORE_139.items()
        for number, status in versions
    )


def test_migration_139_lets_the_previous_release_insert_a_skill_without_the_column(
    upgraded,
):
    upgraded.exec_driver_sql(
        "INSERT INTO skills (id, workspace_id, slug, name) "
        "VALUES ('by-old-code', 'w', 'by-old-code', 'By old code')"
    )

    assert _high_water_by_skill(upgraded)["by-old-code"] == 0


def test_skill_model_maps_version_high_water_as_a_required_integer_from_zero():
    column = Base.metadata.tables["skills"].columns.get(COLUMN)

    assert column is not None, f"Skill maps no {COLUMN} column"
    assert isinstance(column.type, sa.Integer)
    assert column.nullable is False
    assert column.server_default is not None
    assert str(column.server_default.arg) == "0"


# --- review 2: skills that already have no version -------------------------------


def _skills_by_id(connection) -> dict[str, tuple[str | None, object]]:
    return {
        skill_id: (origin, archived_at)
        for skill_id, origin, archived_at in connection.exec_driver_sql(
            "SELECT id, origin, archived_at FROM skills"
        ).all()
    }


def _bound_skills(connection) -> set[tuple[str, str]]:
    return set(
        connection.exec_driver_sql("SELECT board_id, skill_id FROM board_skills").all()
    )


def test_migration_139_clears_the_origin_of_unarchived_skills_without_versions(upgraded):
    skills = _skills_by_id(upgraded)

    for skill_id in EMPTIED_BY_139:
        assert skills[skill_id][0] is None, skill_id


def test_migration_139_unbinds_unarchived_skills_without_versions_from_every_board(
    upgraded,
):
    bound = _bound_skills(upgraded)

    assert not {skill_id for _, skill_id in bound} & EMPTIED_BY_139, sorted(bound)


def test_migration_139_leaves_archived_skills_without_versions_as_they_were(upgraded):
    skills = _skills_by_id(upgraded)
    bound = _bound_skills(upgraded)

    for skill_id in ARCHIVED_BEFORE_139:
        origin, archived_at = skills[skill_id]
        assert origin == _origin_of(skill_id)
        assert archived_at is not None
        assert {(board_id, skill_id) for board_id in BOARDS} <= bound


def test_migration_139_leaves_skills_with_versions_bound_and_with_their_origin(upgraded):
    skills = _skills_by_id(upgraded)
    bound = _bound_skills(upgraded)

    for skill_id, versions in VERSIONS_BEFORE_139.items():
        if not versions:
            continue
        assert skills[skill_id] == (_origin_of(skill_id), None), skill_id
        assert {(board_id, skill_id) for board_id in BOARDS} <= bound, skill_id


def test_migration_139_keeps_every_skill_row(upgraded):
    assert set(_skills_by_id(upgraded)) == set(VERSIONS_BEFORE_139)
