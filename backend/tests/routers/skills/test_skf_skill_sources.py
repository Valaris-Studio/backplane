# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKF R0: GET /api/workspaces/{slug}/skill-sources, the curated list of
places to import skills from.

RED phase.

The list belongs to the instance, not to a workspace: defaults ship in code,
and a self-hoster replaces them with the JSON file `SKILLS_IMPORT_SOURCES_FILE`
names. The file is `{"sources": [...]}`, each entry shaped as the route
returns it; an empty list is a valid choice. A file that is missing, is not
that shape, repeats an id, or names something the import route would not take
as a github.com repository is refused at read time: falling back to the
defaults would show a self-hoster sources they removed.

A file that cannot be used answers 503 `import_sources_misconfigured` with one
fixed sentence. Why it cannot be used, and where it is, is the operator's to
read in the server log: the answer names neither the path nor the parse
error. The same answer covers a file over 256 KiB and an entry whose `url` is
not an `https://github.com/` address, since the frontend renders it as a link.

Every workspace member reads it, viewers too: what exists is not a secret,
and importing stays gated on its own route. With `SKILLS_IMPORT_ENABLED` off
the answer says so and lists nothing.
"""

import json
import logging
import re
from pathlib import Path

import pytest
from httpx import AsyncClient, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.user import User
from app.services.skills.import_service import parse_import_source

from tests.routers.skills.skf_support import (
    SOURCES_MISCONFIGURED_ERROR_CODE,
    SOURCES_URL,
)
from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    AGENT_KEY,
    MAX_BUNDLE_BYTES,
    MAX_FILE_BYTES,
    MAX_FILES,
    PLAIN_KEY,
    Credential,
    credential_for,
    github,
    import_client,
    owner,
    people,
    session_of,
    set_setting,
)

SOURCES_FILE_SETTING = "SKILLS_IMPORT_SOURCES_FILE"
SOURCE_KEYS = {
    "id",
    "source",
    "ref",
    "name",
    "publisher",
    "description",
    "url",
    "license_spdx",
    "tags",
    "skills_count",
    "highlights",
    "note",
}
HIGHLIGHT_KEYS = {"path", "name", "description"}
URL_SAFE_ID = re.compile(r"[a-z0-9]+(-[a-z0-9]+)*")
MAX_TAGS = 5
MAX_HIGHLIGHTS = 10
MAX_SOURCES_FILE_BYTES = 256 * 1024
SOURCES_MISCONFIGURED_DETAIL = (
    "The suggested import sources are misconfigured on this server"
)

HOUSE_SOURCE = {
    "id": "house-skills",
    "source": "example-org/house-skills",
    "ref": "stable",
    "name": "House skills",
    "publisher": "Example Org",
    "description": "What this company's teams share.",
    "url": "https://github.com/example-org/house-skills",
    "license_spdx": None,
    "tags": ["internal"],
    "skills_count": None,
    "highlights": [
        {"path": "skills/release", "name": "release", "description": "Cuts a release."}
    ],
    "note": "Skills here run shell scripts",
}


def _entry(**changes) -> dict:
    return {**HOUSE_SOURCE, **changes}


def _sources_file(tmp_path: Path, monkeypatch, content) -> Path:
    path = tmp_path / "skill-sources.json"
    path.write_text(content if isinstance(content, str) else json.dumps(content))
    set_setting(monkeypatch, SOURCES_FILE_SETTING, str(path))
    return path


async def _read(client: AsyncClient, credential: Credential) -> Response:
    return await client.get(SOURCES_URL, headers=credential.headers)


async def _sources(client: AsyncClient, credential: Credential) -> dict:
    response = await _read(client, credential)
    assert response.status_code == 200, response.text[:1000]
    return response.json()


def _padded_sources_file(tmp_path: Path, monkeypatch, size: int) -> Path:
    """A valid file of exactly `size` bytes: JSON ignores trailing spaces."""
    content = json.dumps({"sources": [HOUSE_SOURCE]})
    return _sources_file(tmp_path, monkeypatch, content.ljust(size))


async def _assert_misconfigured(
    client: AsyncClient, credential: Credential, sources_file: Path, caplog
) -> None:
    """503 with the fixed answer, which says nothing of the file; the path is
    in the server log."""
    caplog.clear()
    with caplog.at_level(logging.WARNING):
        response = await _read(client, credential)

    assert response.status_code == 503, (
        f"{response.status_code} {response.text[:500]}"
    )
    body = response.json()
    assert body["error_code"] == SOURCES_MISCONFIGURED_ERROR_CODE
    assert body["detail"] == SOURCES_MISCONFIGURED_DETAIL
    assert not body.get("context")
    assert "sources" not in body
    for file_detail in (str(sources_file), sources_file.name, str(sources_file.parent)):
        assert file_detail not in response.text
    assert any(
        str(sources_file) in record.getMessage() and record.levelno >= logging.WARNING
        for record in caplog.records
    ), [record.getMessage() for record in caplog.records]


# --- the defaults ------------------------------------------------------------------


async def test_list_skill_sources_default_answer_has_the_agreed_shape(
    import_client: AsyncClient, owner: Credential
):
    listing = await _sources(import_client, owner)

    assert set(listing) == {"import_enabled", "limits", "sources"}
    assert listing["import_enabled"] is True
    assert listing["sources"], "the shipped defaults are empty"
    for source in listing["sources"]:
        assert set(source) == SOURCE_KEYS, source.get("id")


async def test_list_skill_sources_limits_are_the_import_caps(
    import_client: AsyncClient, owner: Credential
):
    listing = await _sources(import_client, owner)

    assert listing["limits"] == {
        "max_files": MAX_FILES,
        "max_bundle_bytes": MAX_BUNDLE_BYTES,
        "max_file_bytes": MAX_FILE_BYTES,
    }


async def test_list_skill_sources_default_list_opens_with_anthropic_skills(
    import_client: AsyncClient, owner: Credential
):
    first = (await _sources(import_client, owner))["sources"][0]

    assert first["source"] == "anthropics/skills"
    assert first["url"] == "https://github.com/anthropics/skills"


async def test_list_skill_sources_default_entries_are_importable_github_repositories(
    import_client: AsyncClient, owner: Credential
):
    sources = (await _sources(import_client, owner))["sources"]

    for source in sources:
        parsed = parse_import_source(source["source"], None, source["ref"])
        assert source["url"].lower() == (
            f"https://github.com/{parsed.owner}/{parsed.repo}".lower()
        ), source["id"]


async def test_list_skill_sources_default_ids_are_unique_and_url_safe(
    import_client: AsyncClient, owner: Credential
):
    ids = [source["id"] for source in (await _sources(import_client, owner))["sources"]]

    assert len(set(ids)) == len(ids), ids
    for source_id in ids:
        assert URL_SAFE_ID.fullmatch(source_id), source_id


async def test_list_skill_sources_default_entries_carry_display_text_and_bounded_hints(
    import_client: AsyncClient, owner: Credential
):
    sources = (await _sources(import_client, owner))["sources"]

    for source in sources:
        for text_field in ("name", "publisher", "description"):
            assert isinstance(source[text_field], str) and source[text_field].strip(), (
                source["id"],
                text_field,
            )
        assert len(source["tags"]) <= MAX_TAGS, source["id"]
        assert all(tag == tag.lower() and tag.strip() for tag in source["tags"])
        assert source["skills_count"] is None or source["skills_count"] >= 0
        assert len(source["highlights"]) <= MAX_HIGHLIGHTS, source["id"]
        for highlight in source["highlights"]:
            assert set(highlight) == HIGHLIGHT_KEYS, source["id"]


async def test_list_skill_sources_empty_setting_means_the_defaults(
    import_client: AsyncClient, owner: Credential, monkeypatch
):
    set_setting(monkeypatch, SOURCES_FILE_SETTING, "")

    sources = (await _sources(import_client, owner))["sources"]

    assert sources[0]["source"] == "anthropics/skills"


# --- who reads -----------------------------------------------------------------------


@pytest.mark.parametrize("role", ["owner", "admin", "member", "viewer"])
async def test_list_skill_sources_every_workspace_role_reads_the_same_list(
    import_client: AsyncClient, owner: Credential, people: dict[str, User], role: str
):
    as_owner = await _sources(import_client, owner)

    as_role = await _sources(import_client, session_of(people[role]))

    assert as_role == as_owner


@pytest.mark.parametrize("kind", [PLAIN_KEY, AGENT_KEY])
async def test_list_skill_sources_is_readable_with_a_key_like_the_other_skill_reads(
    import_client: AsyncClient, db_session: AsyncSession, people: dict[str, User], kind: str
):
    key = await credential_for(db_session, people["member"], kind)

    listing = await _sources(import_client, key)

    assert listing["sources"]


async def test_list_skill_sources_non_member_of_the_workspace_is_refused(
    import_client: AsyncClient, db_session: AsyncSession, owner: Credential
):
    stranger = User(email="stranger-skf-sources@valaris.dev", name="stranger")
    db_session.add(stranger)
    await db_session.flush()

    response = await _read(import_client, session_of(stranger))

    assert response.status_code == 403, response.text[:1000]


# --- import switched off ---------------------------------------------------------------


async def test_list_skill_sources_import_disabled_says_so_and_lists_nothing(
    import_client: AsyncClient, owner: Credential, monkeypatch
):
    set_setting(monkeypatch, "SKILLS_IMPORT_ENABLED", False)

    listing = await _sources(import_client, owner)

    assert listing["import_enabled"] is False
    assert listing["sources"] == []
    assert listing["limits"]["max_files"] == MAX_FILES


async def test_list_skill_sources_import_disabled_lists_nothing_from_a_file_either(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path
):
    _sources_file(tmp_path, monkeypatch, {"sources": [HOUSE_SOURCE]})
    set_setting(monkeypatch, "SKILLS_IMPORT_ENABLED", False)

    listing = await _sources(import_client, owner)

    assert (listing["import_enabled"], listing["sources"]) == (False, [])


# --- the self-hoster's file --------------------------------------------------------------


async def test_list_skill_sources_file_replaces_the_defaults(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path
):
    _sources_file(tmp_path, monkeypatch, {"sources": [HOUSE_SOURCE]})

    listing = await _sources(import_client, owner)

    assert listing["import_enabled"] is True
    assert listing["sources"] == [HOUSE_SOURCE]


async def test_list_skill_sources_file_order_is_display_order(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path
):
    second = _entry(
        id="zeta-skills",
        source="zeta/skills",
        url="https://github.com/zeta/skills",
        ref=None,
    )
    first = _entry(
        id="alpha-skills",
        source="alpha/skills",
        url="https://github.com/alpha/skills",
        ref=None,
    )
    _sources_file(tmp_path, monkeypatch, {"sources": [second, first]})

    sources = (await _sources(import_client, owner))["sources"]

    assert [source["id"] for source in sources] == ["zeta-skills", "alpha-skills"]


async def test_list_skill_sources_file_entry_may_leave_the_optional_fields_out(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path
):
    required_only = {
        key: HOUSE_SOURCE[key]
        for key in ("id", "source", "name", "publisher", "description", "url")
    }
    _sources_file(tmp_path, monkeypatch, {"sources": [required_only]})

    sources = (await _sources(import_client, owner))["sources"]

    assert sources == [
        {
            **required_only,
            "ref": None,
            "license_spdx": None,
            "tags": [],
            "skills_count": None,
            "highlights": [],
            "note": None,
        }
    ]


async def test_list_skill_sources_file_with_an_empty_list_hides_every_source(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path
):
    _sources_file(tmp_path, monkeypatch, {"sources": []})

    listing = await _sources(import_client, owner)

    assert (listing["import_enabled"], listing["sources"]) == (True, [])


async def test_list_skill_sources_missing_file_is_503_instead_of_showing_the_defaults(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path, caplog
):
    missing = tmp_path / "not-there.json"
    set_setting(monkeypatch, SOURCES_FILE_SETTING, str(missing))

    await _assert_misconfigured(import_client, owner, missing, caplog)


async def test_list_skill_sources_path_that_is_not_a_file_is_503(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path, caplog
):
    directory = tmp_path / "skill-sources.d"
    directory.mkdir()
    set_setting(monkeypatch, SOURCES_FILE_SETTING, str(directory))

    await _assert_misconfigured(import_client, owner, directory, caplog)


async def test_list_skill_sources_file_that_is_not_utf8_is_503(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path, caplog
):
    sources_file = tmp_path / "skill-sources.json"
    sources_file.write_bytes(b'{"sources": []}\xff\xfe')
    set_setting(monkeypatch, SOURCES_FILE_SETTING, str(sources_file))

    await _assert_misconfigured(import_client, owner, sources_file, caplog)


async def test_list_skill_sources_file_over_256_kib_is_503(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path, caplog
):
    sources_file = _padded_sources_file(
        tmp_path, monkeypatch, MAX_SOURCES_FILE_BYTES + 1
    )

    await _assert_misconfigured(import_client, owner, sources_file, caplog)


async def test_list_skill_sources_file_of_exactly_256_kib_is_read(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path
):
    sources_file = _padded_sources_file(tmp_path, monkeypatch, MAX_SOURCES_FILE_BYTES)
    assert sources_file.stat().st_size == MAX_SOURCES_FILE_BYTES

    listing = await _sources(import_client, owner)

    assert listing["sources"] == [HOUSE_SOURCE]


async def test_list_skill_sources_far_oversized_file_is_503_without_being_parsed(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path, caplog
):
    """Sixteen times the cap of text that is not JSON: answered about its
    size, so the log does not carry a parse error for a file never parsed."""
    sources_file = _sources_file(
        tmp_path, monkeypatch, "{ not json " * (16 * MAX_SOURCES_FILE_BYTES // 11)
    )

    await _assert_misconfigured(import_client, owner, sources_file, caplog)

    assert "Expecting" not in caplog.text


async def test_list_skill_sources_bad_file_answers_nothing_of_what_is_wrong_with_it(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path
):
    _sources_file(
        tmp_path, monkeypatch, {"sources": [_entry(tags="internal-only-marker")]}
    )

    response = await _read(import_client, owner)

    assert response.status_code == 503, response.text[:500]
    for leaked in ("internal-only-marker", "tags", "house-skills", SOURCES_FILE_SETTING):
        assert leaked not in response.text


@pytest.mark.parametrize(
    "url",
    [
        "http://github.com/example-org/house-skills",
        "javascript:alert(document.domain)",
        "https://gitlab.com/example-org/house-skills",
        "https://github.com.evil.example/example-org/house-skills",
        "https://github.com@evil.example/example-org/house-skills",
        "https://evil.example/https://github.com/example-org/house-skills",
        "//github.com/example-org/house-skills",
        "HTTPS://GITHUB.COM/example-org/house-skills",
        " https://github.com/example-org/house-skills",
        "https://github.com",
        "",
    ],
    ids=[
        "plain-http",
        "javascript",
        "another-host",
        "github-as-a-subdomain",
        "github-as-userinfo",
        "github-in-the-path",
        "scheme-relative",
        "upper-case",
        "leading-space",
        "no-path",
        "empty",
    ],
)
async def test_list_skill_sources_file_entry_url_outside_https_github_is_503(
    import_client: AsyncClient,
    owner: Credential,
    monkeypatch,
    tmp_path: Path,
    caplog,
    url: str,
):
    sources_file = _sources_file(tmp_path, monkeypatch, {"sources": [_entry(url=url)]})

    await _assert_misconfigured(import_client, owner, sources_file, caplog)


async def test_list_skill_sources_import_disabled_does_not_read_a_bad_file(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path
):
    set_setting(monkeypatch, SOURCES_FILE_SETTING, str(tmp_path / "not-there.json"))
    set_setting(monkeypatch, "SKILLS_IMPORT_ENABLED", False)

    listing = await _sources(import_client, owner)

    assert (listing["import_enabled"], listing["sources"]) == (False, [])


@pytest.mark.parametrize(
    "content",
    [
        "{ not json",
        json.dumps([HOUSE_SOURCE]),
        json.dumps({"sources": "anthropics/skills"}),
        json.dumps({"sources": [{"id": "house-skills"}]}),
        json.dumps({"sources": [_entry(tags="internal")]}),
    ],
    ids=[
        "not-json",
        "a-bare-list",
        "sources-not-a-list",
        "entry-without-its-source",
        "tags-not-a-list",
    ],
)
async def test_list_skill_sources_file_of_another_shape_is_503(
    import_client: AsyncClient,
    owner: Credential,
    monkeypatch,
    tmp_path: Path,
    caplog,
    content: str,
):
    sources_file = _sources_file(tmp_path, monkeypatch, content)

    await _assert_misconfigured(import_client, owner, sources_file, caplog)


@pytest.mark.parametrize(
    "source",
    [
        "just-a-name",
        "https://gitlab.com/example-org/house-skills",
        "https://github.com/example-org/house-skills?tab=readme",
        "example-org/house-skills@",
    ],
    ids=["no-repository", "another-host", "url-with-a-query", "dangling-ref"],
)
async def test_list_skill_sources_file_entry_the_import_would_refuse_is_503(
    import_client: AsyncClient,
    owner: Credential,
    monkeypatch,
    tmp_path: Path,
    caplog,
    source: str,
):
    sources_file = _sources_file(
        tmp_path, monkeypatch, {"sources": [_entry(source=source)]}
    )

    await _assert_misconfigured(import_client, owner, sources_file, caplog)


async def test_list_skill_sources_file_repeating_an_id_is_503(
    import_client: AsyncClient, owner: Credential, monkeypatch, tmp_path: Path, caplog
):
    twin = _entry(
        source="example-org/other-skills",
        url="https://github.com/example-org/other-skills",
    )
    sources_file = _sources_file(
        tmp_path, monkeypatch, {"sources": [HOUSE_SOURCE, twin]}
    )

    await _assert_misconfigured(import_client, owner, sources_file, caplog)
