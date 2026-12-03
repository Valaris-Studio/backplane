# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-5 round 2: bundles written to hurt, and reads that must stay cheap.

Covers the review findings: YAML resource bombs and an uncapped frontmatter
block, text the database or JSON cannot carry (lone surrogates, control
characters), warning floods, reads that load every version's file bodies,
stored manifests the YAML reader now refuses, paths that collide on a real
filesystem, and a diff that is blind to the executable bit.

The body-loading probes are the two from test_skx5_list_without_file_bodies:
a recording JSON deserializer at the driver boundary, and an ORM `load`
listener on `SkillVersion`.
"""

import json
import logging
import re
import subprocess
import sys
import time
from pathlib import Path

import pytest
from httpx import AsyncClient, Response
from sqlalchemy import event, inspect, text
from sqlalchemy.ext.asyncio import AsyncEngine, AsyncSession

from app.models.kanban.board import Board
from app.models.skills.skill import BoardSkill, Skill, SkillVersion
from app.models.user import User
from app.models.workspace import Workspace
from tests.routers.skills.skx5_support import (
    KIB,
    SKILLS_URL,
    canonical_hash,
    create_skill,
    error_detail,
    get_version,
    manifest,
    manifest_bundle,
    utf8_size,
    warnings_of,
)

BACKEND_ROOT = Path(__file__).resolve().parents[3]
BOARDS_URL = "/api/workspaces/default/boards"

MAX_FRONTMATTER_BYTES = 64 * KIB


async def post_and_expect_a_response(client: AsyncClient, slug: str, files: list[dict]) -> Response:
    """An unhandled server error surfaces from the test client as a raised
    exception, not a 500; either way it is the failure under test."""
    try:
        response = await client.post(SKILLS_URL, json={"slug": slug, "files": files})
    except Exception as error:  # noqa: BLE001
        pytest.fail(f"the request crashed the server: {type(error).__name__}: {str(error)[:300]}")
    assert response.status_code != 500, response.text[:500]
    return response


# --- C1: anchors, aliases and merge keys ---------------------------------------


def merge_key_bomb(levels: int, fan_out: int = 10) -> str:
    """Each level merges the previous one `fan_out` times: work grows as
    fan_out ** levels while the document stays a few hundred bytes."""
    lines = ["a0: &a0 {" + ", ".join(f"k{i}: 1" for i in range(fan_out)) + "}"]
    for level in range(1, levels + 1):
        aliases = ", ".join([f"*a{level - 1}"] * fan_out)
        lines.append(f"a{level}: &a{level}\n  <<: [{aliases}]")
    return "name: bomb\ndescription: Expands when merged.\n" + "\n".join(lines)


def alias_list_bomb(levels: int, fan_out: int = 10) -> str:
    lines = ["a0: &a0 [" + ",".join(["lol"] * fan_out) + "]"]
    for level in range(1, levels + 1):
        lines.append(f"a{level}: &a{level} [" + ",".join([f"*a{level - 1}"] * fan_out) + "]")
    return "name: bomb\ndescription: Expands when walked.\n" + "\n".join(lines)


def assert_refused_for_anchors_and_aliases(response: Response) -> None:
    assert response.status_code == 422, response.text[:500]
    detail = error_detail(response)
    assert "anchor" in detail and "alias" in detail, detail
    assert "not supported" in detail, detail


@pytest.mark.parametrize(
    "frontmatter",
    [
        pytest.param(
            "name: review-ritual\ndescription: &text Reviews.\nlicense: *text",
            id="anchor_and_alias",
        ),
        pytest.param("name: review-ritual\ndescription: &unused Reviews.", id="anchor_never_used"),
        pytest.param(
            "name: review-ritual\ndescription: Reviews.\n"
            "metadata: &base\n  author: someone\ncompatibility:\n  <<: *base",
            id="merge_key",
        ),
        pytest.param("name: &n review-ritual\ndescription: *n", id="alias_as_required_field"),
        pytest.param(alias_list_bomb(levels=3), id="alias_list_bomb_small"),
        pytest.param(merge_key_bomb(levels=2), id="merge_key_bomb_small"),
    ],
)
async def test_create_skill_rejects_yaml_anchors_aliases_and_merge_keys(
    client: AsyncClient, test_workspace: Workspace, frontmatter: str
):
    response = await post_and_expect_a_response(client, "review-ritual", manifest_bundle(frontmatter))

    assert_refused_for_anchors_and_aliases(response)
    assert (await client.get(f"{SKILLS_URL}/review-ritual")).status_code == 404


async def test_create_skill_rejects_level_5_merge_key_bomb_quickly(
    client: AsyncClient, test_workspace: Workspace
):
    # Level 5 costs about 0.3 s when it is expanded, so it cannot hang the run.
    files = manifest_bundle(merge_key_bomb(levels=5))

    started = time.perf_counter()
    response = await post_and_expect_a_response(client, "bomb", files)
    elapsed = time.perf_counter() - started

    assert_refused_for_anchors_and_aliases(response)
    assert elapsed < 0.25, f"refusing a 400-byte document took {elapsed:.2f} s"


def test_parse_manifest_refuses_level_7_merge_key_bomb_in_under_a_second():
    # 570 bytes that take about 30 s and 1.8 GB when expanded. Parsed in a
    # child process with a hard timeout, so a regression costs seconds here
    # instead of hanging the suite or exhausting its memory.
    document = manifest(merge_key_bomb(levels=7))
    assert len(document.encode("utf-8")) < 700
    child_program = (
        "import json, sys, time\n"
        "from app.exceptions import ValidationError\n"
        "from app.services.skills.manifest import parse_manifest\n"
        "document = sys.stdin.read()\n"
        "started = time.perf_counter()\n"
        "try:\n"
        "    parse_manifest(document)\n"
        "    outcome = 'accepted'\n"
        "except ValidationError as error:\n"
        "    outcome = 'refused: ' + str(error.detail)\n"
        "print(json.dumps({'outcome': outcome, 'seconds': time.perf_counter() - started}))\n"
    )

    try:
        child = subprocess.run(
            [sys.executable, "-c", child_program],
            input=document,
            capture_output=True,
            text=True,
            cwd=BACKEND_ROOT,
            timeout=6,
        )
    except subprocess.TimeoutExpired:
        pytest.fail("parsing a 570-byte frontmatter block was still running after 6 s")

    assert child.returncode == 0, child.stderr[-800:]
    result = json.loads(child.stdout.strip().splitlines()[-1])
    assert result["outcome"].startswith("refused: "), result
    assert "anchor" in result["outcome"].lower() and "alias" in result["outcome"].lower(), result
    assert result["seconds"] < 1.0, result


@pytest.mark.parametrize(
    ("description_line", "expected"),
    [
        pytest.param(
            "description: Notes for R&D, *not* for sales & marketing.",
            "Notes for R&D, *not* for sales & marketing.",
            id="plain_scalar",
        ),
        pytest.param(
            'description: "&anchor and *alias and <<: are only text here"',
            "&anchor and *alias and <<: are only text here",
            id="double_quoted",
        ),
        pytest.param(
            "description: |\n  &first line\n  *second line\n  <<: third line",
            "&first line\n*second line\n<<: third line",
            id="literal_block",
        ),
    ],
)
async def test_create_skill_accepts_ampersand_and_asterisk_as_ordinary_text(
    client: AsyncClient, test_workspace: Workspace, description_line: str, expected: str
):
    data = await create_skill(
        client, "review-ritual", manifest_bundle(f"name: review-ritual\n{description_line}")
    )

    assert data["description"].rstrip("\n") == expected


# --- C1: the frontmatter block is capped at 64 KiB ------------------------------


def frontmatter_of_exactly(byte_count: int) -> str:
    """Frontmatter whose block (every byte after the opening `---` line and
    before the closing `---` line, final newline included) has this size."""
    head = "name: review-ritual\ndescription: Reviews.\nlicense: "
    padding = "x" * (byte_count - utf8_size(head) - 1)
    block = f"{head}{padding}\n"
    assert utf8_size(block) == byte_count
    return block


async def test_create_skill_accepts_frontmatter_block_of_exactly_64_kib(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(
        client, "review-ritual", manifest_bundle(frontmatter_of_exactly(MAX_FRONTMATTER_BYTES))
    )

    assert data["description"] == "Reviews."
    # Anchor: this test must not be green merely because no cap exists yet.
    over = await post_and_expect_a_response(
        client, "over-cap", manifest_bundle(frontmatter_of_exactly(MAX_FRONTMATTER_BYTES + 1))
    )
    assert over.status_code == 413, over.text[:300]


async def test_create_skill_rejects_frontmatter_block_one_byte_over_64_kib_naming_the_limit(
    client: AsyncClient, test_workspace: Workspace
):
    response = await post_and_expect_a_response(
        client, "review-ritual", manifest_bundle(frontmatter_of_exactly(MAX_FRONTMATTER_BYTES + 1))
    )

    assert response.status_code == 413, response.text[:300]
    detail = error_detail(response)
    assert "frontmatter" in detail
    assert str(MAX_FRONTMATTER_BYTES) in detail


async def test_create_skill_frontmatter_cap_does_not_count_the_body(
    client: AsyncClient, test_workspace: Workspace
):
    files = manifest_bundle(
        "name: review-ritual\ndescription: Reviews.", body="x" * (3 * MAX_FRONTMATTER_BYTES)
    )

    data = await create_skill(client, "review-ritual", files)

    assert data["description"] == "Reviews."


# --- M1: lone surrogates -------------------------------------------------------

# The YAML source holds the six characters backslash-u-d-8-0-0; the YAML
# reader turns them into a lone surrogate, which neither the database driver
# nor a JSON response can encode.
LONE_SURROGATE_ESCAPE = "\\ud800"


@pytest.mark.parametrize(
    "frontmatter",
    [
        pytest.param(
            f'name: "review{LONE_SURROGATE_ESCAPE}ritual"\ndescription: Reviews.', id="in_name"
        ),
        pytest.param(
            f'name: review-ritual\ndescription: "Reviews{LONE_SURROGATE_ESCAPE} carefully."',
            id="in_description",
        ),
        pytest.param(
            f'name: review-ritual\ndescription: Reviews.\n"owner{LONE_SURROGATE_ESCAPE}team": platform',
            id="in_unknown_key",
        ),
    ],
)
async def test_create_skill_rejects_lone_surrogate_without_crashing(
    client: AsyncClient, test_workspace: Workspace, frontmatter: str
):
    response = await post_and_expect_a_response(client, "review-ritual", manifest_bundle(frontmatter))

    assert response.status_code == 422, response.text[:300]
    assert (await client.get(f"{SKILLS_URL}/review-ritual")).status_code == 404


async def test_create_skill_accepts_astral_character_written_as_a_surrogate_pair_escape(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(
        client,
        "review-ritual",
        manifest_bundle('name: review-ritual\ndescription: "Reviews \\U0001F600 gladly."'),
    )

    assert data["description"] == "Reviews \U0001f600 gladly."


# --- M2: C0 control characters -------------------------------------------------


@pytest.mark.parametrize(
    "yaml_escape",
    [
        pytest.param("\\0", id="nul"),
        pytest.param("\\x01", id="start_of_heading"),
        pytest.param("\\a", id="bell"),
        pytest.param("\\b", id="backspace"),
        pytest.param("\\v", id="vertical_tab"),
        pytest.param("\\f", id="form_feed"),
        pytest.param("\\e", id="escape"),
        pytest.param("\\x1f", id="unit_separator"),
    ],
)
@pytest.mark.parametrize("field", ["name", "description"])
async def test_create_skill_rejects_c0_control_character_in_name_or_description(
    client: AsyncClient, test_workspace: Workspace, field: str, yaml_escape: str
):
    values = {"name": "review-ritual", "description": "Reviews."}
    values[field] = f'"review{yaml_escape}ritual"'
    frontmatter = f"name: {values['name']}\ndescription: {values['description']}"

    response = await post_and_expect_a_response(client, "review-ritual", manifest_bundle(frontmatter))

    assert response.status_code == 422, response.text[:300]
    detail = error_detail(response)
    assert field in detail
    assert "control" in detail


async def test_create_skill_accepts_tab_and_line_breaks_in_description(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(
        client,
        "review-ritual",
        manifest_bundle('name: review-ritual\ndescription: "Step one.\\tThen:\\nstep two.\\r\\nDone."'),
    )

    assert data["description"] == "Step one.\tThen:\nstep two.\r\nDone."


# --- M3: unknown keys are one bounded warning ----------------------------------


def unknown_key_names(count: int) -> list[str]:
    return [f"x-custom-{index:05d}" for index in range(count)]


def frontmatter_with_unknown_keys(keys: list[str]) -> str:
    return "name: review-ritual\ndescription: Reviews.\n" + "\n".join(f"{key}: 1" for key in keys)


async def test_create_skill_lists_three_unknown_keys_in_one_warning(
    client: AsyncClient, test_workspace: Workspace
):
    keys = unknown_key_names(3)

    data = await create_skill(
        client, "review-ritual", manifest_bundle(frontmatter_with_unknown_keys(keys))
    )

    warnings = warnings_of(data)
    assert len(warnings) == 1, warnings
    assert all(key in warnings[0] for key in keys), warnings


async def test_create_skill_names_at_most_ten_unknown_keys_and_counts_the_rest(
    client: AsyncClient, test_workspace: Workspace
):
    keys = unknown_key_names(12)

    data = await create_skill(
        client, "review-ritual", manifest_bundle(frontmatter_with_unknown_keys(keys))
    )

    warnings = warnings_of(data)
    assert len(warnings) == 1, warnings
    assert sum(key in warnings[0] for key in keys) == 10, warnings
    assert re.search(r"\b2\b", warnings[0]), warnings


async def test_create_skill_with_thousands_of_unknown_keys_answers_quickly_and_briefly(
    client: AsyncClient, test_workspace: Workspace
):
    # As many keys as the 64 KiB frontmatter cap leaves room for.
    keys = unknown_key_names(3500)
    frontmatter = frontmatter_with_unknown_keys(keys) + "\n"
    assert 56 * KIB < utf8_size(frontmatter) <= MAX_FRONTMATTER_BYTES

    started = time.perf_counter()
    response = await post_and_expect_a_response(client, "review-ritual", manifest_bundle(frontmatter))
    elapsed = time.perf_counter() - started

    assert response.status_code == 201, response.text[:300]
    warnings = warnings_of(response.json())
    assert len(warnings) == 1, len(warnings)
    assert utf8_size(json.dumps(warnings)) < 4 * KIB
    assert len(response.content) < 8 * KIB
    assert re.search(r"\b3,?490\b", warnings[0]), warnings
    assert elapsed < 3.0, f"{elapsed:.2f} s"


# --- M4: detail and version history do not load every version's bodies ---------

VERSION_COUNT = 4
PUBLISHED_VERSION = 2


def body_sentinel(version: int) -> str:
    return f"SKX5-HOSTILE-BODY-V{version}-SENTINEL"


def sentinel_bundle(version: int) -> list[dict]:
    # `get_card` sits outside the `notes` toolset, so every version has a lint
    # warning that can only be computed from its prose.
    frontmatter = "name: bodies\ndescription: Read without its bodies.\ntoolsets: [notes]"
    return [
        {
            "path": "SKILL.md",
            "content": manifest(frontmatter, body=f"{body_sentinel(version)} call get_card first\n"),
        },
        {"path": "references/guide.md", "content": f"{body_sentinel(version)} guide\n" * 300},
    ]


@pytest.fixture
def json_values_read_from_db(db_engine: AsyncEngine) -> list[str]:
    raw_values: list[str] = []

    def recording_deserializer(raw):
        raw_values.append(raw if isinstance(raw, str) else str(raw))
        return json.loads(raw)

    db_engine.sync_engine.dialect._json_deserializer = recording_deserializer
    return raw_values


async def _seed_versions(client: AsyncClient, db_session: AsyncSession) -> None:
    await create_skill(client, "bodies", sentinel_bundle(1))
    for version in range(2, VERSION_COUNT + 1):
        response = await client.post(
            f"{SKILLS_URL}/bodies/versions", json={"files": sentinel_bundle(version)}
        )
        assert response.status_code == 201, response.text
    published = await client.post(f"{SKILLS_URL}/bodies/versions/{PUBLISHED_VERSION}/publish")
    assert published.status_code == 200, published.text
    # Requests share one session; drop what the writes left loaded in it.
    await db_session.flush()
    db_session.expunge_all()


def versions_whose_bodies_were_fetched(raw_values: list[str]) -> set[int]:
    return {
        version
        for version in range(1, VERSION_COUNT + 1)
        if any(body_sentinel(version) in raw for raw in raw_values)
    }


class VersionLoadRecorder:
    """Which `SkillVersion` rows a request materialised with `files` loaded."""

    def __init__(self) -> None:
        self.versions_loaded_with_files: set[int] = set()

    def _record(self, version: SkillVersion, *_args) -> None:
        if "files" not in inspect(version).unloaded:
            self.versions_loaded_with_files.add(version.version)

    def __enter__(self) -> "VersionLoadRecorder":
        event.listen(SkillVersion, "load", self._record)
        event.listen(SkillVersion, "refresh", self._record)
        return self

    def __exit__(self, *_exc) -> None:
        event.remove(SkillVersion, "load", self._record)
        event.remove(SkillVersion, "refresh", self._record)


async def test_get_skill_detail_fetches_bodies_of_the_resolving_version_at_most(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    json_values_read_from_db: list[str],
):
    await _seed_versions(client, db_session)
    json_values_read_from_db.clear()

    response = await client.get(f"{SKILLS_URL}/bodies")

    assert response.status_code == 200, response.text
    assert len(response.json()["versions"]) == VERSION_COUNT
    fetched = versions_whose_bodies_were_fetched(json_values_read_from_db)
    assert fetched <= {PUBLISHED_VERSION}, f"bodies fetched for versions {sorted(fetched)}"


async def test_get_skill_detail_loads_files_on_the_resolving_version_row_at_most(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await _seed_versions(client, db_session)

    with VersionLoadRecorder() as recorder:
        response = await client.get(f"{SKILLS_URL}/bodies")

    assert response.status_code == 200, response.text
    assert recorder.versions_loaded_with_files <= {PUBLISHED_VERSION}, sorted(
        recorder.versions_loaded_with_files
    )


async def test_get_skill_detail_keeps_skill_level_toolsets_and_lint_warnings(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await _seed_versions(client, db_session)

    data = (await client.get(f"{SKILLS_URL}/bodies")).json()

    assert data["latest_published_version"] == PUBLISHED_VERSION
    assert data["toolsets"] == ["notes"]
    assert data["lint_warnings"] == ["get_card"]
    assert [v["version"] for v in data["versions"]] == [1, 2, 3, 4]
    assert all("files" not in v for v in data["versions"])


async def test_get_skill_detail_per_version_lint_warnings_are_null_not_an_empty_list(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await _seed_versions(client, db_session)

    data = (await client.get(f"{SKILLS_URL}/bodies")).json()

    # Every seeded version does have a lint warning; a listing cannot know it
    # without the bodies, and `[]` would claim the prose is clean.
    assert {v["version"]: v.get("lint_warnings", None) for v in data["versions"]} == {
        1: None,
        2: None,
        3: None,
        4: None,
    }
    assert data["lint_warnings"] == ["get_card"]


async def test_list_skill_versions_per_version_lint_warnings_are_null_not_an_empty_list(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await _seed_versions(client, db_session)

    items = (await client.get(f"{SKILLS_URL}/bodies/versions")).json()["items"]

    assert {item["version"]: item.get("lint_warnings", None) for item in items} == {
        4: None,
        3: None,
        2: None,
        1: None,
    }


async def test_get_skill_version_returns_real_lint_warnings_empty_and_non_empty(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, "linted", sentinel_bundle(1))
    clean = manifest_bundle(
        "name: bodies\ndescription: Read without its bodies.\ntoolsets: [notes]",
        body="Nothing outside the declared hand.\n",
    )
    drafted = await client.post(f"{SKILLS_URL}/linted/versions", json={"files": clean})
    assert drafted.status_code == 201, drafted.text

    assert (await get_version(client, "linted", version=1))["lint_warnings"] == ["get_card"]
    assert (await get_version(client, "linted", version=2))["lint_warnings"] == []


async def test_list_skill_versions_fetches_no_file_body(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    json_values_read_from_db: list[str],
):
    await _seed_versions(client, db_session)
    json_values_read_from_db.clear()

    response = await client.get(f"{SKILLS_URL}/bodies/versions")

    assert response.status_code == 200, response.text
    assert [item["version"] for item in response.json()["items"]] == [4, 3, 2, 1]
    fetched = versions_whose_bodies_were_fetched(json_values_read_from_db)
    assert not fetched, f"bodies fetched for versions {sorted(fetched)}"


async def test_list_skill_versions_loads_no_version_row_with_its_files(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    await _seed_versions(client, db_session)

    with VersionLoadRecorder() as recorder:
        response = await client.get(f"{SKILLS_URL}/bodies/versions")

    assert response.status_code == 200, response.text
    assert not recorder.versions_loaded_with_files, sorted(recorder.versions_loaded_with_files)


async def test_get_skill_version_still_returns_its_files_and_only_its_own(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    json_values_read_from_db: list[str],
):
    await _seed_versions(client, db_session)
    json_values_read_from_db.clear()

    data = await get_version(client, "bodies", version=3)

    assert [{"path": f["path"], "content": f["content"]} for f in data["files"]] == sentinel_bundle(3)
    assert data["lint_warnings"] == ["get_card"]
    assert versions_whose_bodies_were_fetched(json_values_read_from_db) == {3}


# --- M5: a stored manifest the YAML reader refuses still reads -----------------

LEGACY_SLUG = "legacy-colon-ritual"
LEGACY_VERSION = 7

# The hand-written reader accepted this; under YAML `when: reviewing` inside a
# plain scalar is a syntax error.
REFUSED_BY_YAML = (
    "---\nname: Legacy Colon Ritual\ndescription: Use when: reviewing\ntoolsets: [cards]\n---\n\nbody\n"
)

PRE_SKX5_VERSION_COLUMNS = {
    "id", "created_at", "updated_at", "skill_id", "version", "files", "status",
    "created_by_user_id", "created_by_agent_id", "approval_id", "content_hash",
    "base_version", "reason", "provenance", "source_board_id", "source_card_id",
    "source_execution_id", "delegation_id",
}


async def _insert_legacy_skill_bound_to_board(
    db: AsyncSession, workspace: Workspace, author: User, board: Board
) -> None:
    files = [{"path": "SKILL.md", "content": REFUSED_BY_YAML}]
    skill = Skill(
        workspace_id=workspace.id,
        slug=LEGACY_SLUG,
        name="Legacy Colon Ritual",
        description="Use when: reviewing",
        created_by=author.id,
        latest_published_version=LEGACY_VERSION,
    )
    db.add(skill)
    await db.flush()
    db.add(
        SkillVersion(
            skill_id=skill.id,
            version=LEGACY_VERSION,
            files=files,
            status="published",
            created_by_user_id=author.id,
            content_hash=canonical_hash(files),
        )
    )
    db.add(BoardSkill(board_id=board.id, skill_id=skill.id, enabled=True, bound_by=author.id))
    await db.flush()
    # Written before SKX-5: every column added since is NULL on this row.
    for column in SkillVersion.__table__.columns:
        if column.name not in PRE_SKX5_VERSION_COLUMNS:
            await db.execute(text(f'UPDATE skill_versions SET "{column.name}" = NULL'))
    db.expunge_all()


def _read_paths(board: Board) -> dict[str, str]:
    return {
        "list": SKILLS_URL,
        "detail": f"{SKILLS_URL}/{LEGACY_SLUG}",
        "bindings": f"{BOARDS_URL}/{board.id}/skills/bindings",
        "effective_set": f"{BOARDS_URL}/{board.id}/skills",
    }


READS = ["list", "detail", "bindings", "effective_set"]


@pytest.mark.parametrize("read", READS)
async def test_read_of_stored_manifest_refused_by_yaml_still_succeeds(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
    test_board: Board,
    read: str,
):
    await _insert_legacy_skill_bound_to_board(db_session, test_workspace, test_user, test_board)

    response = await client.get(_read_paths(test_board)[read])

    assert response.status_code == 200, response.text
    payload = response.json()
    entry = payload if read == "detail" else next(iter(payload.values()))[0]
    assert entry["slug"] == LEGACY_SLUG
    assert entry["name"] == "Legacy Colon Ritual"
    assert entry["toolsets"] == []


@pytest.mark.parametrize("read", READS)
async def test_read_of_stored_manifest_refused_by_yaml_logs_one_warning_naming_skill_and_version(
    client: AsyncClient,
    db_session: AsyncSession,
    test_workspace: Workspace,
    test_user: User,
    test_board: Board,
    caplog: pytest.LogCaptureFixture,
    read: str,
):
    await _insert_legacy_skill_bound_to_board(db_session, test_workspace, test_user, test_board)
    caplog.clear()

    with caplog.at_level(logging.WARNING):
        response = await client.get(_read_paths(test_board)[read])

    assert response.status_code == 200, response.text
    about_this_skill = [
        record.getMessage()
        for record in caplog.records
        if record.levelno == logging.WARNING and LEGACY_SLUG in record.getMessage()
    ]
    assert len(about_this_skill) == 1, about_this_skill
    assert re.search(rf"\b{LEGACY_VERSION}\b", about_this_skill[0]), about_this_skill


async def test_read_of_healthy_skill_logs_no_fallback_warning(
    client: AsyncClient,
    test_workspace: Workspace,
    caplog: pytest.LogCaptureFixture,
):
    await create_skill(
        client, "healthy", manifest_bundle("name: healthy\ndescription: Reviews.\ntoolsets: [cards]")
    )
    caplog.clear()

    with caplog.at_level(logging.WARNING):
        listing = await client.get(SKILLS_URL)
        detail = await client.get(f"{SKILLS_URL}/healthy")

    assert listing.status_code == detail.status_code == 200
    assert not [r.getMessage() for r in caplog.records if "healthy" in r.getMessage()]


# --- paths that collide once written to a filesystem ---------------------------

SKILL_MD_FILE = {"path": "SKILL.md", "content": manifest("name: paths\ndescription: Path probe.")}


@pytest.mark.parametrize(
    ("first", "second"),
    [
        pytest.param("A.md", "a.md", id="file_names_differ_by_case"),
        pytest.param("SKILL.md", "skill.md", id="lowercase_skill_md_beside_manifest"),
        pytest.param("docs/Guide.md", "docs/guide.md", id="nested_names_differ_by_case"),
        pytest.param("Docs/guide.md", "docs/guide.md", id="directories_differ_by_case"),
    ],
)
async def test_create_skill_rejects_paths_that_differ_only_by_case(
    client: AsyncClient, test_workspace: Workspace, first: str, second: str
):
    files = [SKILL_MD_FILE] + [
        {"path": path, "content": "x"} for path in (first, second) if path != "SKILL.md"
    ]

    response = await post_and_expect_a_response(client, "paths", files)

    assert response.status_code == 422, response.text[:300]
    detail = json.dumps(response.json()["detail"])
    assert first in detail and second in detail, detail


@pytest.mark.parametrize(
    ("file_path", "path_beneath_it"),
    [
        pytest.param("a", "a/b", id="file_and_child"),
        pytest.param("docs/guide", "docs/guide/part-one.md", id="nested_file_and_child"),
        pytest.param("a", "a/b/c/d.md", id="file_and_deep_descendant"),
        pytest.param("SKILL.md", "SKILL.md/notes.md", id="manifest_as_directory"),
    ],
)
async def test_create_skill_rejects_path_that_is_a_directory_of_another(
    client: AsyncClient, test_workspace: Workspace, file_path: str, path_beneath_it: str
):
    files = [SKILL_MD_FILE] + [
        {"path": path, "content": "x"} for path in (path_beneath_it, file_path) if path != "SKILL.md"
    ]

    response = await post_and_expect_a_response(client, "paths", files)

    assert response.status_code == 422, response.text[:300]
    detail = json.dumps(response.json()["detail"])
    assert f"{file_path}" in detail and path_beneath_it in detail, detail


async def test_create_skill_version_rejects_colliding_paths(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, "paths", [SKILL_MD_FILE])

    response = await client.post(
        f"{SKILLS_URL}/paths/versions",
        json={"files": [SKILL_MD_FILE, {"path": "A.md", "content": "x"}, {"path": "a.md", "content": "y"}]},
    )

    assert response.status_code == 422, response.text[:300]
    detail = json.dumps(response.json()["detail"])
    assert "A.md" in detail and "a.md" in detail, detail


async def test_create_skill_accepts_similar_paths_that_do_not_collide(
    client: AsyncClient, test_workspace: Workspace
):
    paths = ["a", "a.md", "ab", "abc/c.md", "docs/a", "docs/a.md", "Docs-old/a.md", "b/a"]
    files = [SKILL_MD_FILE] + [{"path": path, "content": "x"} for path in paths]

    await create_skill(client, "paths", files)

    stored = {f["path"] for f in (await get_version(client, "paths"))["files"]}
    assert stored == {"SKILL.md", *paths}


# --- diff sees the executable bit ----------------------------------------------

SCRIPT = {"path": "scripts/run.sh", "content": "#!/bin/sh\necho ok\n"}
README = {"path": "README.md", "content": "Unchanged between versions.\n"}


async def _diff(client: AsyncClient, slug: str, from_version: int, to_version: int) -> dict:
    response = await client.get(
        f"{SKILLS_URL}/{slug}/diff", params={"from_version": from_version, "to_version": to_version}
    )
    assert response.status_code == 200, response.text
    return response.json()


async def _two_versions(client: AsyncClient, first: list[dict], second: list[dict]) -> None:
    await create_skill(client, "bits", [SKILL_MD_FILE, README, *first])
    response = await client.post(
        f"{SKILLS_URL}/bits/versions", json={"files": [SKILL_MD_FILE, README, *second]}
    )
    assert response.status_code == 201, response.text


async def test_diff_skill_versions_reports_file_whose_executable_bit_was_set(
    client: AsyncClient, test_workspace: Workspace
):
    await _two_versions(client, [SCRIPT], [{**SCRIPT, "executable": True}])

    diff = await _diff(client, "bits", 1, 2)

    assert [f["path"] for f in diff["files"]] == ["scripts/run.sh"]
    entry = diff["files"][0]
    assert entry["change"] == "modified"
    assert entry["before"] == entry["after"] == SCRIPT["content"]
    assert entry["before_executable"] is False
    assert entry["after_executable"] is True


async def test_diff_skill_versions_reports_file_whose_executable_bit_was_cleared(
    client: AsyncClient, test_workspace: Workspace
):
    await _two_versions(client, [{**SCRIPT, "executable": True}], [SCRIPT])

    diff = await _diff(client, "bits", 1, 2)

    assert [f["path"] for f in diff["files"]] == ["scripts/run.sh"]
    entry = diff["files"][0]
    assert entry["change"] == "modified"
    assert entry["before_executable"] is True
    assert entry["after_executable"] is False


async def test_diff_skill_versions_carries_executable_bit_on_added_and_deleted_files(
    client: AsyncClient, test_workspace: Workspace
):
    await _two_versions(
        client,
        [{"path": "scripts/old.sh", "content": "#!/bin/sh\n", "executable": True}],
        [{**SCRIPT, "executable": True}],
    )

    entries = {f["path"]: f for f in (await _diff(client, "bits", 1, 2))["files"]}

    assert set(entries) == {"scripts/old.sh", "scripts/run.sh"}
    assert entries["scripts/run.sh"]["change"] == "added"
    assert entries["scripts/run.sh"]["before_executable"] is None
    assert entries["scripts/run.sh"]["after_executable"] is True
    assert entries["scripts/old.sh"]["change"] == "deleted"
    assert entries["scripts/old.sh"]["before_executable"] is True
    assert entries["scripts/old.sh"]["after_executable"] is None


async def test_diff_skill_versions_content_change_still_reported_with_unchanged_bit(
    client: AsyncClient, test_workspace: Workspace
):
    await _two_versions(
        client,
        [{**SCRIPT, "executable": True}],
        [{**SCRIPT, "content": "#!/bin/sh\necho changed\n", "executable": True}],
    )

    diff = await _diff(client, "bits", 1, 2)

    assert [(f["path"], f["change"]) for f in diff["files"]] == [("scripts/run.sh", "modified")]
    assert diff["files"][0]["before"] == SCRIPT["content"]
    assert diff["files"][0]["after"] == "#!/bin/sh\necho changed\n"
