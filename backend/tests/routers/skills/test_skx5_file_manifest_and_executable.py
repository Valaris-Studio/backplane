# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-5: per-file `sha256` and `size` on version reads, and the `executable` bit.

Digests are checked against a sha256 computed here over the UTF-8 bytes of
exactly what was sent (CRLF and BOM preserved).

`executable` (spec section 6, the revised ruling 14): stored on a file entry
only when true, and `content_hash` is the canonical JSON of the stored
entries. So a bundle with no executable file keeps exactly the hash it has
today (the pinned literal below was computed on the code as it stood before
SKX-5), and setting the bit on the same bytes gives a different hash. Reads
return `executable` as a boolean for every file.
"""

import hashlib

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.skills.skill import Skill, SkillVersion
from app.models.user import User
from app.models.workspace import Workspace
from app.services.skills.skill_service import compute_content_hash
from tests.routers.skills.conftest import skill_md
from tests.routers.skills.skx5_support import (
    BOM,
    PROPOSALS_URL,
    SKILLS_URL,
    canonical_hash,
    create_skill,
    executable_bits,
    fixture_bundle,
    fixture_text,
    get_version,
    manifest,
    stored_entry,
    utf8_sha256,
    utf8_size,
)

SHA256_OF_EMPTY = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"

LEGACY_BUNDLE = [
    {"path": "SKILL.md", "content": skill_md()},
    {
        "path": "references/checklist.md",
        "content": "- [ ] Tests pass\r\n- [ ] Diff read twice\r\n",
    },
]
LEGACY_BUNDLE_CONTENT_HASH = (
    "138f9fd349ae504eb21452e662e0ea24a6a2c04de4a302b2e501b4fbe71ec845"
)

SKILL_READ_KEYS_BEFORE_SKX5 = {
    "id",
    "slug",
    "name",
    "description",
    "latest_published_version",
    "origin",
    "archived_at",
    "created_at",
    "updated_at",
    "versions",
    "toolsets",
    "lint_warnings",
}

SCRIPT_SKILL_PATHS = [
    "SKILL.md",
    "config/defaults.yaml",
    "scripts/collect_readings.sh",
    "scripts/summarise_readings.py",
]
SCRIPT_SKILL_EXECUTABLES = {
    "scripts/collect_readings.sh",
    "scripts/summarise_readings.py",
}


def test_fixture_executable_scripts_start_with_a_shebang():
    for path in sorted(SCRIPT_SKILL_EXECUTABLES):
        assert fixture_text("synthetic-executable-scripts", path).startswith("#!/"), path


def with_executable_bits(files: list[dict], executable_paths: set[str]) -> list[dict]:
    return [
        {**f, "executable": True} if f["path"] in executable_paths else dict(f)
        for f in files
    ]


def assert_manifest_matches(read_files: list[dict], sent_files: list[dict]) -> None:
    sent = {f["path"]: f["content"] for f in sent_files}
    assert {f["path"] for f in read_files} == set(sent)
    for entry in read_files:
        content = sent[entry["path"]]
        assert entry["content"] == content, entry["path"]
        assert entry.get("sha256") == utf8_sha256(content), entry["path"]
        assert entry.get("size") == utf8_size(content), entry["path"]


# --- per-file digests ---------------------------------------------------------


async def test_get_skill_version_returns_sha256_and_size_per_file(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, "code-review-ritual", LEGACY_BUNDLE)

    files = (await get_version(client, "code-review-ritual"))["files"]

    assert_manifest_matches(files, LEGACY_BUNDLE)
    for entry in files:
        assert {"path", "content", "sha256", "size", "executable"} <= set(entry)
        assert len(entry["sha256"]) == 64
        assert entry["sha256"] == entry["sha256"].lower()
        assert isinstance(entry["size"], int) and not isinstance(entry["size"], bool)


@pytest.mark.parametrize(
    "supporting_content",
    [
        pytest.param("line one\r\nline two\r\n", id="crlf"),
        pytest.param(BOM + "starts with a byte order mark\n", id="bom"),
        pytest.param(BOM + "bom and\r\ncrlf\r\n", id="bom_and_crlf"),
        pytest.param("café — 日本語 \U0001f600\n", id="multibyte"),
        pytest.param("trailing spaces   \n\n\n", id="trailing_whitespace"),
        pytest.param("no newline at end", id="no_final_newline"),
    ],
)
async def test_get_skill_version_digest_is_over_utf8_bytes_as_sent(
    client: AsyncClient, test_workspace: Workspace, supporting_content: str
):
    sent = [
        {"path": "SKILL.md", "content": manifest("name: digests\ndescription: Digest probe.")},
        {"path": "references/Notes.TXT", "content": supporting_content},
    ]
    await create_skill(client, "digests", sent)

    files = (await get_version(client, "digests"))["files"]

    assert_manifest_matches(files, sent)
    probe = next(f for f in files if f["path"] == "references/Notes.TXT")
    assert probe.get("size") == len(supporting_content.encode("utf-8"))
    assert probe.get("sha256") == hashlib.sha256(supporting_content.encode("utf-8")).hexdigest()


async def test_get_skill_version_digest_of_empty_file(
    client: AsyncClient, test_workspace: Workspace
):
    sent = [
        {"path": "SKILL.md", "content": manifest("name: digests\ndescription: Digest probe.")},
        {"path": "scripts/__init__.py", "content": ""},
    ]
    await create_skill(client, "digests", sent)

    files = (await get_version(client, "digests"))["files"]

    empty = next(f for f in files if f["path"] == "scripts/__init__.py")
    assert empty.get("size") == 0
    assert empty.get("sha256") == SHA256_OF_EMPTY


async def test_get_skill_version_digest_of_skill_md_with_bom_and_crlf(
    client: AsyncClient, test_workspace: Workspace
):
    content = BOM + manifest("name: digests\ndescription: Digest probe.").replace("\n", "\r\n")
    await create_skill(client, "digests", [{"path": "SKILL.md", "content": content}])

    files = (await get_version(client, "digests"))["files"]

    assert_manifest_matches(files, [{"path": "SKILL.md", "content": content}])


async def test_get_skill_version_digest_of_crlf_fixture(
    client: AsyncClient, test_workspace: Workspace
):
    sent = fixture_bundle("synthetic-crlf", ["SKILL.md"])
    assert sent[0]["content"].count("\r\n") == 52
    await create_skill(client, "synthetic-crlf", sent)

    files = (await get_version(client, "synthetic-crlf"))["files"]

    assert_manifest_matches(files, sent)
    assert files[0].get("size") == 1572


@pytest.mark.parametrize(
    ("fixture_dir", "paths"),
    [
        pytest.param("synthetic-executable-scripts", SCRIPT_SKILL_PATHS, id="executable_scripts"),
        pytest.param(
            "linear",
            ["SKILL.md", "LICENSE.txt", "agents/openai.yaml", "assets/linear-small.svg"],
            id="linear",
        ),
        pytest.param(
            "docx",
            [
                "SKILL.md",
                "LICENSE.txt",
                "scripts/__init__.py",
                "scripts/office/validators/__init__.py",
                "scripts/templates/people.xml",
                "scripts/office/schemas/ISO-IEC29500-4_2016/vml-presentationDrawing.xsd",
            ],
            id="docx",
        ),
        pytest.param("claude-api", ["SKILL.md", "LICENSE.txt"], id="claude_api"),
    ],
)
async def test_get_skill_version_manifest_of_fixture(
    client: AsyncClient, test_workspace: Workspace, fixture_dir: str, paths: list[str]
):
    sent = fixture_bundle(fixture_dir, paths)
    await create_skill(client, fixture_dir, sent)

    files = (await get_version(client, fixture_dir))["files"]

    assert_manifest_matches(files, sent)


async def test_get_skill_version_written_before_skx5_gets_digests_and_executable_false(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace, test_user: User
):
    skill = Skill(
        workspace_id=test_workspace.id,
        slug="legacy-ritual",
        name="Code Review Ritual",
        description="How this workspace reviews pull requests.",
        created_by=test_user.id,
    )
    db_session.add(skill)
    await db_session.flush()
    db_session.add(
        SkillVersion(
            skill_id=skill.id,
            version=1,
            # Stored shape before SKX-5: path and content, nothing else.
            files=[dict(f) for f in LEGACY_BUNDLE],
            status="draft",
            created_by_user_id=test_user.id,
            content_hash=LEGACY_BUNDLE_CONTENT_HASH,
        )
    )
    await db_session.flush()

    data = await get_version(client, "legacy-ritual")

    assert data["content_hash"] == LEGACY_BUNDLE_CONTENT_HASH
    assert_manifest_matches(data["files"], LEGACY_BUNDLE)
    assert list(executable_bits(data["files"]).values()) == [False, False]


# --- executable bit -----------------------------------------------------------


async def test_create_skill_executable_bit_round_trips_on_script_fixture(
    client: AsyncClient, test_workspace: Workspace
):
    sent = with_executable_bits(
        fixture_bundle("synthetic-executable-scripts", SCRIPT_SKILL_PATHS), SCRIPT_SKILL_EXECUTABLES
    )
    await create_skill(client, "synthetic-executable-scripts", sent)

    files = (await get_version(client, "synthetic-executable-scripts"))["files"]

    assert executable_bits(files) == {
        "SKILL.md": False,
        "config/defaults.yaml": False,
        "scripts/collect_readings.sh": True,
        "scripts/summarise_readings.py": True,
    }


async def test_create_skill_executable_defaults_to_false_when_omitted(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, "code-review-ritual", LEGACY_BUNDLE)

    files = (await get_version(client, "code-review-ritual"))["files"]

    assert list(executable_bits(files).values()) == [False, False]


async def test_create_skill_stores_executable_key_only_on_executable_files(
    client: AsyncClient, db_session: AsyncSession, test_workspace: Workspace
):
    sent = with_executable_bits(
        fixture_bundle(
            "web-artifacts-builder",
            ["SKILL.md", "LICENSE.txt", "scripts/bundle-artifact.sh", "scripts/init-artifact.sh"],
        ),
        {"scripts/bundle-artifact.sh", "scripts/init-artifact.sh"},
    )
    # An explicit false must be stored exactly like an absent bit.
    sent[1]["executable"] = False
    await create_skill(client, "web-artifacts-builder", sent)

    stored = (await db_session.execute(select(SkillVersion.files))).scalar_one()

    assert sorted(stored, key=lambda f: f["path"]) == sorted(
        (stored_entry(f) for f in sent), key=lambda f: f["path"]
    )
    assert [f["path"] for f in stored if "executable" in f] == [
        "scripts/bundle-artifact.sh",
        "scripts/init-artifact.sh",
    ]


async def test_create_skill_version_executable_bit_round_trips(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, "code-review-ritual", LEGACY_BUNDLE)
    with_script = [*LEGACY_BUNDLE, {"path": "scripts/run.sh", "content": "#!/bin/sh\necho ok\n", "executable": True}]

    response = await client.post(
        f"{SKILLS_URL}/code-review-ritual/versions", json={"files": with_script}
    )
    assert response.status_code == 201, response.text

    assert response.json()["content_hash"] == canonical_hash(with_script)
    files = (await get_version(client, "code-review-ritual", version=2))["files"]
    assert executable_bits(files) == {
        "SKILL.md": False,
        "references/checklist.md": False,
        "scripts/run.sh": True,
    }
    # Version 1 is immutable and predates the script.
    first = await get_version(client, "code-review-ritual", version=1)
    assert list(executable_bits(first["files"]).values()) == [False, False]
    assert first["content_hash"] == LEGACY_BUNDLE_CONTENT_HASH


async def test_propose_skill_executable_bit_round_trips(
    agent_client: AsyncClient, test_workspace: Workspace
):
    sent = with_executable_bits(
        fixture_bundle("synthetic-executable-scripts", SCRIPT_SKILL_PATHS), SCRIPT_SKILL_EXECUTABLES
    )

    response = await agent_client.post(
        PROPOSALS_URL, json={"slug": "synthetic-executable-scripts", "files": sent}
    )
    assert response.status_code == 201, response.text

    data = await get_version(agent_client, "synthetic-executable-scripts")
    assert data["content_hash"] == canonical_hash(sent)
    assert {f["path"] for f in data["files"] if f.get("executable")} == SCRIPT_SKILL_EXECUTABLES


async def test_create_skill_rejects_non_boolean_executable(
    client: AsyncClient, test_workspace: Workspace
):
    # Anchor: the field exists and a real boolean is accepted.
    accepted = [{**LEGACY_BUNDLE[0], "executable": True}]
    await create_skill(client, "anchor", accepted)
    assert (await get_version(client, "anchor"))["files"][0].get("executable") is True

    response = await client.post(
        SKILLS_URL,
        json={"slug": "bad-bit", "files": [{**LEGACY_BUNDLE[0], "executable": {"mode": "0755"}}]},
    )

    assert response.status_code == 422, response.text


# --- content_hash and the executable bit ----------------------------------------


def test_compute_content_hash_of_bundle_without_executable_is_unchanged():
    assert compute_content_hash(LEGACY_BUNDLE) == LEGACY_BUNDLE_CONTENT_HASH
    assert compute_content_hash(list(reversed(LEGACY_BUNDLE))) == LEGACY_BUNDLE_CONTENT_HASH


def test_compute_content_hash_covers_executable_key_of_stored_entry():
    flagged = with_executable_bits(LEGACY_BUNDLE, {"references/checklist.md"})

    assert compute_content_hash(flagged) == canonical_hash(flagged)
    assert compute_content_hash(flagged) != LEGACY_BUNDLE_CONTENT_HASH


async def test_create_skill_content_hash_unchanged_when_executable_is_false_or_absent(
    client: AsyncClient, test_workspace: Workspace
):
    explicit_false = [{**f, "executable": False} for f in LEGACY_BUNDLE]

    absent = await create_skill(client, "bit-absent", LEGACY_BUNDLE)
    false = await create_skill(client, "bit-false", explicit_false)

    assert absent["versions"][0]["content_hash"] == LEGACY_BUNDLE_CONTENT_HASH
    assert false["versions"][0]["content_hash"] == LEGACY_BUNDLE_CONTENT_HASH
    # Anchor on the new read shape so this is not green before the bit exists.
    assert list(executable_bits((await get_version(client, "bit-false"))["files"]).values()) == [
        False,
        False,
    ]


async def test_create_skill_content_hash_changes_when_a_file_is_executable(
    client: AsyncClient, test_workspace: Workspace
):
    plain = fixture_bundle("synthetic-executable-scripts", SCRIPT_SKILL_PATHS)
    flagged = with_executable_bits(plain, SCRIPT_SKILL_EXECUTABLES)

    without_bits = await create_skill(client, "scripts-plain", plain)
    with_bits = await create_skill(client, "scripts-flagged", flagged)

    plain_hash = without_bits["versions"][0]["content_hash"]
    flagged_hash = with_bits["versions"][0]["content_hash"]
    assert plain_hash == canonical_hash(plain)
    assert flagged_hash == canonical_hash(flagged)
    assert flagged_hash != plain_hash
    assert (await get_version(client, "scripts-flagged"))["content_hash"] == flagged_hash


async def test_propose_skill_same_bytes_with_executable_bit_is_a_distinct_proposal(
    agent_client: AsyncClient, test_workspace: Workspace
):
    plain = fixture_bundle("synthetic-executable-scripts", SCRIPT_SKILL_PATHS)
    flagged = with_executable_bits(plain, SCRIPT_SKILL_EXECUTABLES)

    first = await agent_client.post(
        PROPOSALS_URL, json={"slug": "synthetic-executable-scripts", "files": plain}
    )
    assert first.status_code == 201, first.text
    second = await agent_client.post(
        PROPOSALS_URL, json={"slug": "synthetic-executable-scripts", "files": flagged}
    )

    # Idempotency is keyed on content_hash; the bit changes it.
    assert second.status_code == 201, second.text
    assert second.json()["version"] == 2
    assert second.json()["approval_id"] != first.json()["approval_id"]


# --- pins: a skill that is valid today reads back the same ---------------------


async def test_create_skill_valid_today_keeps_content_hash_and_response(
    client: AsyncClient, test_workspace: Workspace
):
    data = await create_skill(client, "code-review-ritual", LEGACY_BUNDLE)

    assert set(data) - {"warnings"} == SKILL_READ_KEYS_BEFORE_SKX5 | {
        "source",
        "upstream_check",
    }
    assert data["slug"] == "code-review-ritual"
    assert data["name"] == "Code Review Ritual"
    assert data["description"] == "How this workspace reviews pull requests."
    assert data["latest_published_version"] is None
    assert data["toolsets"] == []
    assert data["lint_warnings"] == []
    assert len(data["versions"]) == 1
    version = data["versions"][0]
    assert version["version"] == 1
    assert version["status"] == "draft"
    assert version["content_hash"] == LEGACY_BUNDLE_CONTENT_HASH
    assert "files" not in version


async def test_get_skill_version_valid_today_keeps_content_hash_and_file_contents(
    client: AsyncClient, test_workspace: Workspace
):
    await create_skill(client, "code-review-ritual", LEGACY_BUNDLE)

    data = await get_version(client, "code-review-ritual")

    assert data["content_hash"] == LEGACY_BUNDLE_CONTENT_HASH
    assert data["toolsets"] == []
    assert data["lint_warnings"] == []
    assert [{"path": f["path"], "content": f["content"]} for f in data["files"]] == LEGACY_BUNDLE


async def test_create_skill_with_toolsets_valid_today_keeps_content_hash_and_toolsets(
    client: AsyncClient, test_workspace: Workspace
):
    files = [
        {
            "path": "SKILL.md",
            "content": skill_md(extra_frontmatter="toolsets: [cards, notes, cards]"),
        }
    ]

    data = await create_skill(client, "declared", files)

    assert data["toolsets"] == ["cards", "notes"]
    assert data["versions"][0]["content_hash"] == canonical_hash(files)
    assert (await get_version(client, "declared"))["toolsets"] == ["cards", "notes"]


@pytest.mark.parametrize(
    ("fixture_dir", "paths"),
    [
        pytest.param("synthetic-executable-scripts", SCRIPT_SKILL_PATHS, id="executable_scripts"),
        pytest.param(
            "linear",
            ["SKILL.md", "LICENSE.txt", "agents/openai.yaml", "assets/linear-small.svg"],
            id="linear",
        ),
        pytest.param("canvas-design", ["SKILL.md", "LICENSE.txt"], id="canvas_design"),
        pytest.param("synthetic-crlf", ["SKILL.md"], id="crlf"),
    ],
)
async def test_create_skill_fixture_valid_today_keeps_content_hash_and_bytes(
    client: AsyncClient, test_workspace: Workspace, fixture_dir: str, paths: list[str]
):
    sent = fixture_bundle(fixture_dir, paths)

    data = await create_skill(client, fixture_dir, sent)

    assert data["versions"][0]["content_hash"] == canonical_hash(sent)
    read = (await get_version(client, fixture_dir))["files"]
    assert [{"path": f["path"], "content": f["content"]} for f in read] == sent
