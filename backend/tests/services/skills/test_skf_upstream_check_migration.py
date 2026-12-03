# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF R2: the `skills.upstream_check` column and migration 138 that adds it.

RED phase. The column holds the last upstream check of an imported skill as
JSON and is NULL until one ran. The migration is pinned by reading its text
because it runs on container start under a rolling deploy: old code must keep
working against the new schema, so it may only add one nullable column.
"""

import re

import sqlalchemy as sa

import app.models  # noqa: F401, registers every table on Base.metadata
from app.models.base import Base

from tests.services.skills.test_skx9_blob_table_and_migration import (
    VERSIONS,
    function_source,
    literal_assignment,
)

COLUMN = "upstream_check"


def migration_138():
    matches = sorted(VERSIONS.glob("138_*.py"))
    assert len(matches) == 1, (
        f"expected exactly one alembic/versions/138_*.py, found "
        f"{[path.name for path in matches]}"
    )
    return matches[0]


def test_migration_138_follows_137():
    path = migration_138()

    assert literal_assignment(path, "revision") == "138"
    assert literal_assignment(path, "down_revision") == "137"


def test_migration_138_adds_the_nullable_upstream_check_column_to_skills():
    upgrade = function_source(migration_138(), "upgrade")

    assert re.search(r"op\.add_column\(\s*[\"']skills[\"']", upgrade), upgrade
    assert f'"{COLUMN}"' in upgrade or f"'{COLUMN}'" in upgrade
    assert "JSON" in upgrade
    assert "nullable=True" in upgrade
    assert "nullable=False" not in upgrade


def test_migration_138_only_adds_the_column():
    upgrade = function_source(migration_138(), "upgrade")

    for forbidden in (
        "alter_column",
        "drop_column",
        "create_table",
        "drop_table",
        "rename_table",
        "op.execute",
    ):
        assert forbidden not in upgrade, forbidden
    assert upgrade.count("add_column") == 1


def test_migration_138_downgrade_drops_only_that_column():
    downgrade = function_source(migration_138(), "downgrade")

    assert re.search(
        rf"drop_column\(\s*(?:[\"']skills[\"']\s*,\s*)?[\"']{COLUMN}[\"']", downgrade
    ), downgrade
    assert downgrade.count("drop_column") == 1
    assert "drop_table" not in downgrade


def test_skill_model_maps_upstream_check_as_nullable_json():
    column = Base.metadata.tables["skills"].columns.get(COLUMN)

    assert column is not None, "Skill maps no upstream_check column"
    assert isinstance(column.type, sa.JSON)
    assert column.nullable is True
    assert column.default is None and column.server_default is None
