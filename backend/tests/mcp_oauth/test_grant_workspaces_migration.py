# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Migration 144 is additive and gives every grant that exists before it the
one explicit workspace it already had."""

import importlib.util
from pathlib import Path
from unittest.mock import Mock

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import create_engine, inspect

import app.models  # noqa: F401  (registers every table on Base.metadata)
from app.models.base import Base

MIGRATION = (
    Path(__file__).resolve().parents[2]
    / "alembic/versions/144_add_mcp_grant_workspaces.py"
)
NEW_TABLES = {"mcp_grant_workspaces", "mcp_card_receipts"}
# Just enough of what 144 builds on; the real tables carry more columns.
PARENT_TABLES = {
    "workspaces": "id CHAR(32) PRIMARY KEY",
    "boards": "id CHAR(32) PRIMARY KEY",
    "cards": "id CHAR(32) PRIMARY KEY",
    "mcp_grants": (
        "id CHAR(32) PRIMARY KEY, workspace_id CHAR(32) NOT NULL, "
        "revoked_at TIMESTAMP"
    ),
}


def _load_migration():
    spec = importlib.util.spec_from_file_location(MIGRATION.stem, MIGRATION)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    return migration


def _columns(inspector, table) -> dict[str, bool]:
    return {
        column["name"]: column["nullable"] for column in inspector.get_columns(table)
    }


def test_migration_follows_the_previous_head_and_only_adds():
    migration = _load_migration()
    migration.op = Mock()

    migration.upgrade()

    assert (migration.revision, migration.down_revision) == ("144", "143")
    assert {call[0] for call in migration.op.method_calls} <= {
        "create_table",
        "create_index",
        "execute",
    }
    created = {call.args[0] for call in migration.op.create_table.call_args_list}
    assert created == NEW_TABLES


def test_migration_gives_every_existing_grant_its_workspace_and_reverses(tmp_path):
    migration = _load_migration()
    engine = create_engine("sqlite:///" + str(tmp_path / "migration.db"))
    with engine.begin() as connection:
        for table, columns in PARENT_TABLES.items():
            connection.exec_driver_sql(f"CREATE TABLE {table} ({columns})")
        connection.exec_driver_sql(
            "INSERT INTO mcp_grants (id, workspace_id, revoked_at) VALUES "
            "('g1', 'w1', NULL), ('g2', 'w2', '2026-12-01 10:00:00'), "
            "('g3', 'w1', NULL)"
        )
        migration.op = Operations(MigrationContext.configure(connection))

        migration.upgrade()

        inspector = inspect(connection)
        assert NEW_TABLES <= set(inspector.get_table_names())
        for table in NEW_TABLES:
            assert _columns(inspector, table) == {
                column.name: column.nullable
                for column in Base.metadata.tables[table].columns
            }, table
        rows = connection.exec_driver_sql(
            "SELECT grant_id, workspace_id, all_boards, created_at IS NOT NULL "
            "FROM mcp_grant_workspaces ORDER BY grant_id"
        ).all()
        # Revoked grants too: a grant's workspaces are its history as well.
        assert rows == [("g1", "w1", 0, 1), ("g2", "w2", 0, 1), ("g3", "w1", 0, 1)]
        uniques = {
            constraint["name"]: constraint["column_names"]
            for constraint in inspector.get_unique_constraints("mcp_card_receipts")
        }
        assert uniques["uq_mcp_card_receipts_request"] == [
            "grant_id",
            "client_request_id",
        ]

        migration.downgrade()

        assert set(inspect(connection).get_table_names()) == set(PARENT_TABLES)
        assert (
            connection.exec_driver_sql("SELECT count(*) FROM mcp_grants").scalar() == 3
        )
    engine.dispose()
