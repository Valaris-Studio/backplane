# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-4: what a save may carry, and the bundle it produces.

RED phase. Every test here saves as the workspace owner, so the outcome is
`published` wherever the content is accepted.

    skill does not exist   `files` is the whole bundle and needs SKILL.md;
                           `base_version` and `delete_paths` are refused
    skill exists           `base_version` is required; the new bundle is that
                           version's files, with `files` replacing or adding
                           by path and `delete_paths` removed
    stale base             409 `stale_base_version`, nothing written
    same bytes as latest   200 `unchanged`, nothing written

Only changed files travel, so an untouched file must come out of a save byte
for byte as it went in, `executable` flag included.
"""

import re

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from tests.routers.skills.skx4_support import (
    CRLF_PATH,
    FIRST_BODY,
    FOURTH_BODY,
    PUBLISHED,
    SCRIPT_PATH,
    SECOND_BODY,
    SKILL_NAME,
    STYLE_PATH,
    THIRD_BODY,
    UNCHANGED,
    add_draft,
    assert_save_shape,
    assert_stale_base,
    base_bundle,
    error_text,
    manifest_file,
    merged,
    owner,  # noqa: F401
    people,  # noqa: F401
    read_form,
    save,
    seed_published,
    skill_detail,
    stored_form,
    stored_skill,
    stored_version,
    version_detail,
    written_rows,
)
from tests.routers.skills.skx5_support import canonical_hash

SCRIPT_FILE = {"path": SCRIPT_PATH, "content": "#!/bin/sh\necho ok\n", "executable": True}
NEW_FILE = {"path": "references/rollback.md", "content": "Roll back with the tag.\n"}


async def _assert_published_bundle(
    client: AsyncClient, credential, response, *, version: int, expected: list[dict]
) -> dict:
    assert_save_shape(response, status=PUBLISHED, version=version)
    detail = await version_detail(client, credential, version)
    assert detail["status"] == "published"
    assert read_form(detail["files"]) == stored_form(expected)
    assert detail["content_hash"] == canonical_hash(expected)
    return detail


def _untouched_files(detail: dict) -> dict[str, tuple]:
    return {
        f["path"]: (f["sha256"], f["size"], f["executable"])
        for f in detail["files"]
        if f["path"] != "SKILL.md"
    }


# --- the skill does not exist yet ----------------------------------------------------


async def test_save_new_skill_creates_it_under_the_slug_in_the_url(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    files = [manifest_file(), SCRIPT_FILE, NEW_FILE]

    response = await save(role_client, owner, slug="rollback-drill", files=files)

    assert_save_shape(response, status=PUBLISHED, version=1, slug="rollback-drill")
    skill = await stored_skill(db_session, "rollback-drill")
    assert skill.name == SKILL_NAME
    assert skill.latest_published_version == 1
    detail = await version_detail(role_client, owner, 1, slug="rollback-drill")
    assert read_form(detail["files"]) == stored_form(files)
    assert detail["content_hash"] == canonical_hash(files)


async def test_save_new_skill_with_base_version_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    before = await written_rows(db_session)

    response = await save(role_client, owner, files=[manifest_file()], base_version=1)

    assert response.status_code == 422, response.text
    assert "base" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_new_skill_with_delete_paths_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[manifest_file()], delete_paths=[STYLE_PATH]
    )

    assert response.status_code == 422, response.text
    assert "delete" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_new_skill_without_skill_md_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    before = await written_rows(db_session)

    response = await save(role_client, owner, files=[NEW_FILE])

    assert response.status_code == 422, response.text
    assert "skill.md" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_new_skill_with_no_files_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    before = await written_rows(db_session)

    response = await save(role_client, owner, files=[])

    assert response.status_code == 422, response.text
    assert await written_rows(db_session) == before


@pytest.mark.parametrize("slug", ["Deploy_Checklist", "deploy checklist", "-deploy"])
async def test_save_new_skill_with_slug_no_read_could_resolve_422(
    role_client: AsyncClient, db_session: AsyncSession, owner, slug: str
):
    before = await written_rows(db_session)

    response = await save(role_client, owner, slug=slug, files=[manifest_file()])

    assert response.status_code == 422, response.text
    assert await written_rows(db_session) == before


async def test_save_with_reason_over_1024_characters_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    accepted = await save(
        role_client, owner, slug="long-reason", files=[manifest_file()], reason="r" * 1024
    )
    assert_save_shape(accepted, status=PUBLISHED, version=1, slug="long-reason")
    before = await written_rows(db_session)

    response = await save(role_client, owner, files=[manifest_file()], reason="r" * 1025)

    assert response.status_code == 422, response.text
    assert await written_rows(db_session) == before


# --- the skill exists: base_version ---------------------------------------------------


async def test_save_existing_skill_without_base_version_422_names_latest_published(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    """v3 is only a draft: the version to read and build on is still 2."""
    await seed_published(
        role_client, owner, [[manifest_file(FIRST_BODY)], [manifest_file(SECOND_BODY)]]
    )
    await add_draft(role_client, owner, [manifest_file(THIRD_BODY)])
    before = await written_rows(db_session)

    response = await save(role_client, owner, files=[manifest_file(FOURTH_BODY)])

    assert response.status_code == 422, response.text
    message = error_text(response)
    assert "base_version" in message
    assert re.search(r"\b2\b", message), message
    assert "read" in message
    assert await written_rows(db_session) == before


async def test_save_existing_skill_on_latest_base_publishes_the_next_version(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])

    response = await save(
        role_client, owner, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert_save_shape(response, status=PUBLISHED, version=2)
    assert (await stored_skill(db_session)).latest_published_version == 2
    detail = await skill_detail(role_client, owner)
    assert [(v["version"], v["status"]) for v in detail["versions"]] == [
        (1, "published"),
        (2, "published"),
    ]


async def test_save_existing_skill_numbers_past_a_draft_and_publishes_over_it(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    await add_draft(role_client, owner, [manifest_file(SECOND_BODY)])

    response = await save(
        role_client, owner, files=[manifest_file(THIRD_BODY)], base_version=1
    )

    assert_save_shape(response, status=PUBLISHED, version=3)
    assert (await stored_skill(db_session)).latest_published_version == 3
    assert (await stored_version(db_session, 2)).status == "draft"


async def test_save_on_stale_base_409_carries_current_version_and_writes_nothing(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(
        role_client,
        owner,
        [
            [manifest_file(FIRST_BODY)],
            [manifest_file(SECOND_BODY)],
            [manifest_file(THIRD_BODY)],
        ],
    )
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[manifest_file(FOURTH_BODY)], base_version=1
    )

    assert_stale_base(response, current_version=3)
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version == 3


async def test_save_on_stale_base_then_retried_on_current_base_publishes(
    role_client: AsyncClient, owner
):
    await seed_published(
        role_client, owner, [[manifest_file(FIRST_BODY)], [manifest_file(SECOND_BODY)]]
    )
    refused = await save(
        role_client, owner, files=[manifest_file(THIRD_BODY)], base_version=1
    )
    assert_stale_base(refused, current_version=2)

    retried = await save(
        role_client, owner, files=[manifest_file(THIRD_BODY)], base_version=2
    )

    assert_save_shape(retried, status=PUBLISHED, version=3)


async def test_save_with_base_version_that_does_not_exist_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[manifest_file(SECOND_BODY)], base_version=99
    )

    assert response.status_code == 422, response.text
    assert await written_rows(db_session) == before


# --- the skill exists: only changed files travel --------------------------------------


async def test_save_replaces_one_file_and_inherits_the_rest_byte_for_byte(
    role_client: AsyncClient, owner
):
    await seed_published(role_client, owner, [base_bundle()])
    changed = [manifest_file(SECOND_BODY)]

    response = await save(role_client, owner, files=changed, base_version=1)

    after = await _assert_published_bundle(
        role_client, owner, response, version=2, expected=merged(base_bundle(), changed)
    )
    before = await version_detail(role_client, owner, 1)
    assert _untouched_files(after) == _untouched_files(before)
    assert _untouched_files(after)[SCRIPT_PATH][2] is True
    assert "\r\n" in next(f for f in after["files"] if f["path"] == CRLF_PATH)["content"]


async def test_save_adds_a_new_file_beside_the_inherited_ones(
    role_client: AsyncClient, owner
):
    await seed_published(role_client, owner, [base_bundle()])

    response = await save(role_client, owner, files=[NEW_FILE], base_version=1)

    await _assert_published_bundle(
        role_client, owner, response, version=2, expected=merged(base_bundle(), [NEW_FILE])
    )


@pytest.mark.parametrize(
    ("path", "sent_executable", "stored_executable"),
    [
        pytest.param(STYLE_PATH, True, True, id="set_on_a_plain_file"),
        pytest.param(SCRIPT_PATH, False, False, id="cleared_on_a_script"),
        pytest.param(SCRIPT_PATH, True, True, id="kept_on_a_script"),
    ],
)
async def test_save_replaced_file_takes_the_executable_flag_it_was_sent_with(
    role_client: AsyncClient,
    owner,
    path: str,
    sent_executable: bool,
    stored_executable: bool,
):
    await seed_published(role_client, owner, [base_bundle()])
    changed = [{"path": path, "content": "echo changed\n", "executable": sent_executable}]

    response = await save(role_client, owner, files=changed, base_version=1)

    detail = await _assert_published_bundle(
        role_client, owner, response, version=2, expected=merged(base_bundle(), changed)
    )
    assert next(f for f in detail["files"] if f["path"] == path)["executable"] is (
        stored_executable
    )


@pytest.mark.parametrize(
    ("path", "stored_executable"),
    [
        pytest.param(SCRIPT_PATH, True, id="replaces_an_executable_file"),
        pytest.param(STYLE_PATH, False, id="replaces_a_plain_file"),
        pytest.param("scripts/new.sh", False, id="new_path"),
    ],
)
async def test_save_file_sent_without_executable_inherits_the_base_files_flag(
    role_client: AsyncClient,
    db_session: AsyncSession,
    owner,
    path: str,
    stored_executable: bool,
):
    """Omitting the flag says nothing about it: a replacement keeps what the
    base file had, and a path the base never held is not executable."""
    await seed_published(role_client, owner, [base_bundle()])
    sent = {"path": path, "content": "echo changed\n"}
    expected_entry = {**sent, "executable": stored_executable}

    response = await save(role_client, owner, files=[sent], base_version=1)

    detail = await _assert_published_bundle(
        role_client,
        owner,
        response,
        version=2,
        expected=merged(base_bundle(), [expected_entry]),
    )
    assert next(f for f in detail["files"] if f["path"] == path)["executable"] is (
        stored_executable
    )
    stored = next(
        f for f in (await stored_version(db_session, 2)).files if f["path"] == path
    )
    assert ("executable" in stored) is stored_executable


async def test_save_explicit_executable_false_clears_the_flag_and_drops_the_stored_key(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [base_bundle()])
    sent = {"path": SCRIPT_PATH, "content": "echo changed\n", "executable": False}

    response = await save(role_client, owner, files=[sent], base_version=1)

    await _assert_published_bundle(
        role_client, owner, response, version=2, expected=merged(base_bundle(), [sent])
    )
    stored = {f["path"]: f for f in (await stored_version(db_session, 2)).files}
    assert "executable" not in stored[SCRIPT_PATH]
    # Every stored entry, inherited ones included, carries the key only when true.
    assert {path for path, entry in stored.items() if "executable" in entry} == set()


async def test_save_inherited_and_replaced_entries_store_executable_only_when_true(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [base_bundle()])

    response = await save(
        role_client,
        owner,
        files=[{"path": STYLE_PATH, "content": "Prefer tiny diffs.\n"}],
        base_version=1,
    )

    assert_save_shape(response, status=PUBLISHED, version=2)
    stored = {f["path"]: f for f in (await stored_version(db_session, 2)).files}
    assert {path: entry.get("executable") for path, entry in stored.items()} == {
        "SKILL.md": None,
        STYLE_PATH: None,
        SCRIPT_PATH: True,
        CRLF_PATH: None,
    }


async def test_save_script_content_resent_without_its_flag_is_unchanged(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [base_bundle()])
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        files=[{"path": SCRIPT_PATH, "content": SCRIPT_FILE["content"]}],
        base_version=1,
    )

    assert_save_shape(response, status=UNCHANGED, version=1)
    assert await written_rows(db_session) == before


async def test_save_replacing_skill_md_renames_the_skill(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [base_bundle()])

    response = await save(
        role_client,
        owner,
        files=[manifest_file(FIRST_BODY, name="Deploy Runbook")],
        base_version=1,
    )

    assert_save_shape(response, status=PUBLISHED, version=2)
    assert (await stored_skill(db_session)).name == "Deploy Runbook"


async def test_save_builds_on_the_base_version_it_names_not_on_a_later_draft(
    role_client: AsyncClient, owner
):
    await seed_published(role_client, owner, [base_bundle()])
    await add_draft(
        role_client, owner, [manifest_file(SECOND_BODY), {"path": "draft-only.md", "content": "x"}]
    )

    response = await save(role_client, owner, files=[NEW_FILE], base_version=1)

    await _assert_published_bundle(
        role_client, owner, response, version=3, expected=merged(base_bundle(), [NEW_FILE])
    )


# --- the skill exists: delete_paths ---------------------------------------------------


async def test_save_delete_paths_removes_those_files_and_keeps_the_rest(
    role_client: AsyncClient, owner
):
    await seed_published(role_client, owner, [base_bundle()])

    response = await save(
        role_client, owner, files=[], delete_paths=[STYLE_PATH, CRLF_PATH], base_version=1
    )

    await _assert_published_bundle(
        role_client,
        owner,
        response,
        version=2,
        expected=merged(base_bundle(), [], delete_paths=(STYLE_PATH, CRLF_PATH)),
    )


async def test_save_can_delete_one_file_and_change_another_in_one_request(
    role_client: AsyncClient, owner
):
    await seed_published(role_client, owner, [base_bundle()])
    changed = [manifest_file(SECOND_BODY), NEW_FILE]

    response = await save(
        role_client, owner, files=changed, delete_paths=[SCRIPT_PATH], base_version=1
    )

    await _assert_published_bundle(
        role_client,
        owner,
        response,
        version=2,
        expected=merged(base_bundle(), changed, delete_paths=(SCRIPT_PATH,)),
    )


async def test_save_delete_path_not_in_the_base_422_names_the_path(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [base_bundle()])
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        files=[],
        delete_paths=[STYLE_PATH, "references/never-existed.md"],
        base_version=1,
    )

    assert response.status_code == 422, response.text
    assert "references/never-existed.md" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_deleting_skill_md_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [base_bundle()])
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=[], delete_paths=["SKILL.md"], base_version=1
    )

    assert response.status_code == 422, response.text
    assert "skill.md" in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_path_both_sent_and_deleted_422_names_the_path(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [base_bundle()])
    before = await written_rows(db_session)

    response = await save(
        role_client,
        owner,
        files=[{"path": STYLE_PATH, "content": "Prefer tiny diffs.\n"}],
        delete_paths=[STYLE_PATH],
        base_version=1,
    )

    assert response.status_code == 422, response.text
    assert STYLE_PATH in error_text(response)
    assert await written_rows(db_session) == before


async def test_save_existing_skill_with_nothing_sent_and_nothing_deleted_422(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [base_bundle()])
    before = await written_rows(db_session)

    response = await save(role_client, owner, files=[], base_version=1)

    assert response.status_code == 422, response.text
    assert await written_rows(db_session) == before


# --- unchanged ------------------------------------------------------------------------


@pytest.mark.parametrize(
    "resent",
    [
        pytest.param([manifest_file(FIRST_BODY)], id="one_identical_file"),
        pytest.param(base_bundle(), id="the_whole_identical_bundle"),
        pytest.param([SCRIPT_FILE], id="identical_script_with_its_flag"),
    ],
)
async def test_save_resulting_in_latest_published_bytes_is_unchanged_and_writes_nothing(
    role_client: AsyncClient, db_session: AsyncSession, owner, resent: list[dict]
):
    await seed_published(
        role_client, owner, [[manifest_file(FOURTH_BODY)], base_bundle()]
    )
    before = await written_rows(db_session)

    response = await save(
        role_client, owner, files=resent, base_version=2, reason="no real change"
    )

    assert_save_shape(response, status=UNCHANGED, version=2)
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version == 2


async def test_save_same_content_with_executable_flag_cleared_is_a_change(
    role_client: AsyncClient, owner
):
    await seed_published(role_client, owner, [base_bundle()])
    cleared = [{**SCRIPT_FILE, "executable": False}]

    response = await save(role_client, owner, files=cleared, base_version=1)

    await _assert_published_bundle(
        role_client, owner, response, version=2, expected=merged(base_bundle(), cleared)
    )


async def test_save_matching_an_older_version_but_not_the_latest_is_published(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    """Same rule as restore: only bytes boards already run are a no-op, or the
    undo of what was published in between would be swallowed."""
    await seed_published(
        role_client, owner, [[manifest_file(FIRST_BODY)], [manifest_file(SECOND_BODY)]]
    )

    response = await save(
        role_client, owner, files=[manifest_file(FIRST_BODY)], base_version=2
    )

    assert_save_shape(response, status=PUBLISHED, version=3)
    assert (await stored_skill(db_session)).latest_published_version == 3


async def test_save_retried_on_the_base_it_already_replaced_is_unchanged_not_a_second_version(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    """The first save moved the latest to 2, so the same request is now built
    on a stale base. Its result is already what is live, and that is checked
    before the stale base: the retry is told so and writes nothing."""
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    first = await save(
        role_client, owner, files=[manifest_file(SECOND_BODY)], base_version=1
    )
    assert_save_shape(first, status=PUBLISHED, version=2)
    before = await written_rows(db_session)

    retried = await save(
        role_client, owner, files=[manifest_file(SECOND_BODY)], base_version=1
    )

    assert_save_shape(retried, status=UNCHANGED, version=2)
    assert await written_rows(db_session) == before
    assert (await stored_skill(db_session)).latest_published_version == 2


async def test_save_retried_on_the_version_it_published_is_unchanged(
    role_client: AsyncClient, db_session: AsyncSession, owner
):
    await seed_published(role_client, owner, [[manifest_file(FIRST_BODY)]])
    first = await save(
        role_client, owner, files=[manifest_file(SECOND_BODY)], base_version=1
    )
    assert_save_shape(first, status=PUBLISHED, version=2)
    before = await written_rows(db_session)

    retried = await save(
        role_client, owner, files=[manifest_file(SECOND_BODY)], base_version=2
    )

    assert_save_shape(retried, status=UNCHANGED, version=2)
    assert await written_rows(db_session) == before
