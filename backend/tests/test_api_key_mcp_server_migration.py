# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Migration 149 only adds two nullable columns, so code from 148 keeps running
on the new schema during a rolling update."""

import importlib.util
from pathlib import Path
from unittest.mock import Mock

from alembic.migration import MigrationContext
from alembic.operations import Operations
from sqlalchemy import DateTime, String, create_engine, inspect

from app.models.api_key import ApiKey

MIGRATION = (
    Path(__file__).resolve().parents[1]
    / "alembic/versions/149_api_key_mcp_server_version.py"
)
NEW_COLUMNS = {"mcp_server_version", "mcp_server_seen_at"}


def _load_migration():
    spec = importlib.util.spec_from_file_location(MIGRATION.stem, MIGRATION)
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    return migration


def test_migration_149_follows_148_and_only_adds_nullable_api_key_columns():
    migration = _load_migration()
    migration.op = Mock()

    migration.upgrade()

    assert (migration.revision, migration.down_revision) == ("149", "148")
    assert {call[0] for call in migration.op.method_calls} == {"add_column"}
    added = {
        call.args[1].name: call.args[1]
        for call in migration.op.add_column.call_args_list
        if call.args[0] == "api_keys"
    }
    assert set(added) == NEW_COLUMNS
    assert all(column.nullable for column in added.values())
    assert isinstance(added["mcp_server_version"].type, String)
    assert added["mcp_server_version"].type.length == 32
    assert isinstance(added["mcp_server_seen_at"].type, DateTime)
    assert added["mcp_server_seen_at"].type.timezone is True


def test_migration_149_upgrade_matches_the_model_on_sqlite(tmp_path):
    migration = _load_migration()
    engine = create_engine("sqlite:///" + str(tmp_path / "migration.db"))
    with engine.begin() as connection:
        connection.exec_driver_sql(
            "CREATE TABLE api_keys (id CHAR(32) PRIMARY KEY, name VARCHAR(255))"
        )
        connection.exec_driver_sql(
            "INSERT INTO api_keys (id, name) VALUES ('k1', 'old')"
        )
        migration.op = Operations(MigrationContext.configure(connection))

        migration.upgrade()

        columns = {
            column["name"]: column["nullable"]
            for column in inspect(connection).get_columns("api_keys")
        }
        assert {name: columns[name] for name in NEW_COLUMNS} == {
            name: True for name in NEW_COLUMNS
        }
        assert connection.exec_driver_sql(
            "SELECT mcp_server_version, mcp_server_seen_at FROM api_keys"
        ).all() == [(None, None)]
    engine.dispose()

    assert NEW_COLUMNS <= set(ApiKey.__table__.columns.keys())
    for name in NEW_COLUMNS:
        assert ApiKey.__table__.columns[name].nullable is True
