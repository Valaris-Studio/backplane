# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF review 2, finding 8: the small things the review pinned.

RED phase unless a test says PIN.

    candidates      the paths an upstream check offers when the skill moved
                    come from a repository anyone controls and are stored for
                    every reader. Each is held to the path validation the
                    importer applies to file paths (no control or bidi
                    characters, no BOM, no backslash), the repository root `.`
                    still counts, none is longer than 512 characters, and
                    there are at most 20.
    stored check    `SkillRead.upstream_check` is read leniently: a stored
                    value that no longer validates reads as null and is logged
                    at WARNING (the message names `upstream_check`), never a
                    500.
    sources file    a deeply nested file (RecursionError) or one whose text
                    cannot be written back out (a lone surrogate) answers the
                    same 503 `import_sources_misconfigured` as any other file
                    that cannot be used.
"""

import json
import logging
from pathlib import Path

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skf_upstream_support import (
    GONE_PATH_NOT_FOUND,
    SOURCE_GONE,
    check_upstream,
)
from tests.routers.skills.skx6_security_support import (  # noqa: F401  (fixtures)
    SecurityFakeGitHub,
    fresh_import_budget,
    github,
    quiet_import_client,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    SKILLS_URL,
    STANDARD_SLUG,
    Credential,
    FakeRepo,
    import_client,
    import_standard,
    owner,
    people,
    standard_repo,
    standard_skill_files,
    stored_skill,
    under,
)
from tests.routers.skills.test_skf_skill_sources import (
    HOUSE_SOURCE,
    _assert_misconfigured,
    _sources_file,
)

MOVED_PATH = "skills/pdf-form-filler"
MAX_CANDIDATE_CHARS = 512
MAX_CANDIDATES = 20

HOSTILE_DIRECTORIES = {
    "bidi-override": "skills/pdf-forms‮fdp",
    "bidi-isolate": "skills/pdf⁦-forms",
    "byte-order-mark": "skills/﻿pdf-forms",
    "newline": "skills/pdf-forms\nnotes",
    "tab": "skills/pdf-forms\tcopy",
    "delete": "skills/pdf-forms\x7f",
    "nul": "skills/pdf\x00forms",
    "backslash": "skills\\pdf-forms",
}


def _moved_away(repo: FakeRepo, *skill_directories: str) -> None:
    """A new commit where the imported skill's directory is gone and a skill
    sits in each of `skill_directories`."""
    files = {"README.md": b"# Skill kit\n"}
    for directory in skill_directories:
        files.update(under(directory, standard_skill_files()))
    repo.commit(files)


async def _gone_with_candidates(client: AsyncClient, owner: Credential) -> list[str]:
    answer = await check_upstream(client, owner)
    assert (answer["result"], answer["gone_reason"]) == (SOURCE_GONE, GONE_PATH_NOT_FOUND)
    detail = await client.get(f"{SKILLS_URL}/{STANDARD_SLUG}", headers=owner.headers)
    assert detail.json()["upstream_check"]["candidates"] == answer["candidates"]
    return answer["candidates"]


# --- candidates -------------------------------------------------------------------


@pytest.mark.parametrize("hostile", list(HOSTILE_DIRECTORIES))
async def test_check_upstream_candidates_leave_out_a_path_the_importer_would_refuse(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo, hostile: str
):
    await import_standard(import_client, owner)
    _moved_away(standard_repo, MOVED_PATH, HOSTILE_DIRECTORIES[hostile])

    candidates = await _gone_with_candidates(import_client, owner)

    assert candidates == [MOVED_PATH]


async def test_check_upstream_candidates_are_at_most_512_characters_long(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    longest_kept = "skills/" + "a" * (MAX_CANDIDATE_CHARS - len("skills/"))
    too_long = "skills/" + "b" * 600
    await import_standard(import_client, owner)
    _moved_away(standard_repo, MOVED_PATH, longest_kept, too_long)

    candidates = await _gone_with_candidates(import_client, owner)

    assert all(len(candidate) <= MAX_CANDIDATE_CHARS for candidate in candidates), [
        len(candidate) for candidate in candidates
    ]
    assert MOVED_PATH in candidates
    assert longest_kept in candidates


async def test_check_upstream_candidates_keep_a_skill_at_the_repository_root(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    """PIN: `.` names the root, it is no `.` segment to refuse."""
    await import_standard(import_client, owner)
    standard_repo.commit({"README.md": b"# Skill kit\n", **standard_skill_files()})

    candidates = await _gone_with_candidates(import_client, owner)

    assert candidates == ["."]


async def test_check_upstream_candidates_are_at_most_20(
    import_client: AsyncClient, owner: Credential, standard_repo: FakeRepo
):
    """PIN."""
    await import_standard(import_client, owner)
    _moved_away(standard_repo, *(f"skills/form-{number:02d}" for number in range(25)))

    candidates = await _gone_with_candidates(import_client, owner)

    assert len(candidates) == MAX_CANDIDATES


# --- the stored check, read leniently -----------------------------------------------


UNREADABLE_CHECKS = {
    "an-older-shape": {"status": "behind", "checked_at": "2026-11-01T00:00:00Z"},
    "an-unknown-result": {
        "result": "renamed",
        "checked_at": "2026-11-01T00:00:00Z",
        "checked_by": {
            "user_id": "8b0f3c1e-3f5c-4c55-9d7a-2a1b6f0e9c11",
            "user_name": "owner",
        },
        "imported": {"commit": "a" * 40, "tree_sha": "b" * 40, "version": 1},
        "upstream": None,
        "gone_reason": None,
        "candidates": [],
    },
    "not-an-object": "up_to_date",
    "a-list": ["up_to_date"],
}


def _warned_about_the_stored_check(caplog) -> bool:
    return any(
        record.levelno == logging.WARNING and "upstream_check" in record.getMessage()
        for record in caplog.records
    )


@pytest.mark.parametrize("stored", list(UNREADABLE_CHECKS))
async def test_get_skill_with_a_stored_check_that_no_longer_validates_reads_it_as_null(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
    caplog,
    stored: str,
):
    await import_standard(quiet_import_client, owner)
    skill = await stored_skill(db_session, STANDARD_SLUG)
    skill.upstream_check = UNREADABLE_CHECKS[stored]
    await db_session.flush()
    caplog.clear()

    with caplog.at_level(logging.WARNING):
        detail = await quiet_import_client.get(
            f"{SKILLS_URL}/{STANDARD_SLUG}", headers=owner.headers
        )

    assert detail.status_code == 200, detail.text[:1000]
    assert detail.json()["upstream_check"] is None
    assert _warned_about_the_stored_check(caplog), [
        (record.levelname, record.getMessage()) for record in caplog.records
    ]


async def test_archive_skill_with_a_stored_check_that_no_longer_validates_answers_200(
    quiet_import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    """Every answer built as `SkillRead` reads it the same way."""
    await import_standard(quiet_import_client, owner)
    skill = await stored_skill(db_session, STANDARD_SLUG)
    skill.upstream_check = UNREADABLE_CHECKS["an-older-shape"]
    await db_session.flush()

    archived = await quiet_import_client.post(
        f"{SKILLS_URL}/{STANDARD_SLUG}/archive", headers=owner.headers
    )

    assert archived.status_code == 200, archived.text[:1000]
    assert archived.json()["upstream_check"] is None


# --- a pathological sources file --------------------------------------------------------


# Far past the interpreter's recursion limit, and still under the 256 KiB
# cap so the file is parsed rather than refused for its size.
LIST_NESTING_DEPTH = 100_000
OBJECT_NESTING_DEPTH = 30_000
PATHOLOGICAL_SOURCES_FILES = {
    "deeply-nested-lists": (
        '{"sources": [' + "[" * LIST_NESTING_DEPTH + "]" * LIST_NESTING_DEPTH + "]}"
    ),
    "deeply-nested-objects": (
        '{"sources": [{"id": '
        + '{"a": ' * OBJECT_NESTING_DEPTH
        + "1"
        + "}" * OBJECT_NESTING_DEPTH
        + "}]}"
    ),
    "a-lone-surrogate": json.dumps({"sources": [{**HOUSE_SOURCE, "name": "\ud800"}]}),
}


@pytest.mark.parametrize("content", list(PATHOLOGICAL_SOURCES_FILES))
async def test_list_skill_sources_pathological_file_is_503_like_any_unusable_file(
    quiet_import_client: AsyncClient,
    owner: Credential,
    monkeypatch,
    tmp_path: Path,
    caplog,
    content: str,
):
    sources_file = _sources_file(
        tmp_path, monkeypatch, PATHOLOGICAL_SOURCES_FILES[content]
    )

    await _assert_misconfigured(quiet_import_client, owner, sources_file, caplog)
