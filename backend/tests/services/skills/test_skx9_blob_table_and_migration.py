# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-9: the `skill_blobs` table and migration 137 that adds it.

RED phase. Blobs are content-addressed per workspace: primary key
(workspace_id, sha256), a size CHECK that makes the 512 KiB cap a property of
the table, and no other schema change. The migration is pinned by reading its
text because it runs on container start under a rolling deploy: it may only
add the table.
"""

import ast
import re
from pathlib import Path

import pytest
import sqlalchemy as sa

import app.models  # noqa: F401, registers every table on Base.metadata
from app.models.base import Base

VERSIONS = Path(__file__).resolve().parents[3] / "alembic" / "versions"
MAX_FILE_BYTES = 512 * 1024


def migration_137() -> Path:
    matches = sorted(VERSIONS.glob("137_*.py"))
    assert len(matches) == 1, (
        f"expected exactly one alembic/versions/137_*.py, found "
        f"{[path.name for path in matches]}"
    )
    return matches[0]


def literal_assignment(path: Path, name: str):
    for node in ast.parse(path.read_text()).body:
        if isinstance(node, ast.Assign) and any(
            isinstance(target, ast.Name) and target.id == name
            for target in node.targets
        ):
            return ast.literal_eval(node.value)
    raise AssertionError(f"{path.name} does not assign {name}")


def function_source(path: Path, name: str) -> str:
    source = path.read_text()
    for node in ast.parse(source).body:
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return ast.get_source_segment(source, node)
    raise AssertionError(f"{path.name} does not define {name}()")


def blob_table() -> sa.Table:
    table = Base.metadata.tables.get("skill_blobs")
    assert table is not None, "no model maps the skill_blobs table"
    return table


# --- migration 137 --------------------------------------------------------------


def test_migration_137_follows_136():
    path = migration_137()

    assert literal_assignment(path, "revision") == "137"
    assert literal_assignment(path, "down_revision") == "136"


def test_migration_137_creates_skill_blobs_keyed_by_workspace_and_digest():
    upgrade = function_source(migration_137(), "upgrade")

    assert re.search(r"op\.create_table\(\s*[\"']skill_blobs[\"']", upgrade), upgrade
    for column in ("workspace_id", "sha256", "size", "payload", "created_at"):
        assert f'"{column}"' in upgrade or f"'{column}'" in upgrade, column
    assert "LargeBinary" in upgrade
    assert "workspaces.id" in upgrade
    assert "CASCADE" in upgrade
    assert str(MAX_FILE_BYTES) in upgrade
    assert re.search(
        r"PrimaryKeyConstraint\(\s*[\"']workspace_id[\"']\s*,\s*[\"']sha256[\"']",
        upgrade,
    ) or upgrade.count("primary_key=True") == 2, upgrade


def test_migration_137_only_adds_the_table():
    upgrade = function_source(migration_137(), "upgrade")

    for forbidden in (
        "alter_column",
        "drop_column",
        "add_column",
        "drop_table",
        "rename_table",
        "batch_alter_table",
        "op.execute",
    ):
        assert forbidden not in upgrade, forbidden
    assert upgrade.count("create_table") == 1


def test_migration_137_downgrade_drops_only_skill_blobs():
    downgrade = function_source(migration_137(), "downgrade")

    assert re.search(r"op\.drop_table\(\s*[\"']skill_blobs[\"']", downgrade), downgrade
    assert "drop_column" not in downgrade
    assert "alter_column" not in downgrade


# --- the mapped table -----------------------------------------------------------


def test_skill_blobs_primary_key_is_workspace_and_digest():
    table = blob_table()

    assert {column.name for column in table.primary_key.columns} == {
        "workspace_id",
        "sha256",
    }


def test_skill_blobs_columns_match_the_design():
    table = blob_table()

    assert set(table.columns.keys()) == {
        "workspace_id",
        "sha256",
        "size",
        "payload",
        "created_at",
    }
    assert isinstance(table.c.payload.type, sa.LargeBinary)
    assert table.c.payload.nullable is False
    assert isinstance(table.c.size.type, sa.Integer)
    assert table.c.sha256.type.length == 64


def test_skill_blobs_follow_their_workspace_on_delete():
    (foreign_key,) = blob_table().c.workspace_id.foreign_keys

    assert foreign_key.target_fullname == "workspaces.id"
    assert foreign_key.ondelete == "CASCADE"


def test_skill_blobs_size_check_holds_the_per_file_cap():
    checks = [
        str(constraint.sqltext)
        for constraint in blob_table().constraints
        if isinstance(constraint, sa.CheckConstraint)
    ]

    assert any(
        "size" in check and str(MAX_FILE_BYTES) in check and "> 0" in check
        for check in checks
    ), checks


@pytest.mark.parametrize("size", [0, MAX_FILE_BYTES + 1])
async def test_insert_skill_blob_outside_the_size_check_is_refused(
    db_session, test_workspace, size: int
):
    table = blob_table()

    with pytest.raises(sa.exc.IntegrityError):
        await db_session.execute(
            sa.insert(table).values(
                workspace_id=test_workspace.id,
                sha256="a" * 64,
                size=size,
                payload=b"\x00",
            )
        )


def test_skill_versions_table_is_unchanged_by_skx9():
    columns = set(Base.metadata.tables["skill_versions"].columns.keys())

    assert columns == {
        "id",
        "created_at",
        "updated_at",
        "skill_id",
        "version",
        "files",
        "declared_toolsets",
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
