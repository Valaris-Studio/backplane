# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 — re-import, the receipt, and the round trip through export.

RED phase. Importing the same origin again writes nothing while the skill
directory's tree id and the exclusions are what the newest imported version
has; otherwise it adds a draft and says which version to diff against.
Nothing is ever published or re-pointed by an import. The receipt reports
what landed, plus the outbound URLs and shell commands found in the text as
a reading aid. Importing and then exporting gives back the same git tree.
"""

import io
import stat
import zipfile

import pytest
from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession

from app.main import create_app

from tests.routers.skills.skx6_support import (  # noqa: F401  (fixtures)
    KIB,
    MAX_FILE_BYTES,
    RECEIPT_KEYS,
    SKILLS_URL,
    STANDARD_DECLARED_LICENSE,
    STANDARD_GUIDE,
    STANDARD_PATH,
    STANDARD_SLUG,
    STANDARD_SOURCE,
    STANDARD_SPDX,
    Credential,
    FakeGitHub,
    FakeRepo,
    RepoFile,
    binary_filler,
    executable,
    git_tree_sha,
    github,
    import_client,
    import_source,
    import_standard,
    imported_activities,
    manifest_bytes,
    owner,
    people,
    post_import,
    session_of,
    standard_repo,
    standard_repo_files,
    stored_file_bytes,
    stored_skill,
    stored_version,
    under,
    written_rows,
)

NEW_GUIDE = b"# Guide\n\nMap each field by its label, then validate.\n"
EXPORT_ROUTE_SUFFIX = "/skills/{skill_slug}/versions/{version}/export"


async def _publish(client: AsyncClient, credential: Credential, version: int) -> None:
    published = await client.post(
        f"{SKILLS_URL}/{STANDARD_SLUG}/versions/{version}/publish", headers=credential.headers
    )
    assert published.status_code == 200, published.text[:1000]


# --- re-import, nothing changed -----------------------------------------------


async def test_reimport_skill_unchanged_is_200_and_writes_nothing(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    first = await import_standard(import_client, owner)
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 200, response.text[:2000]
    again = response.json()
    assert RECEIPT_KEYS <= set(again)
    assert again["status"] == "unchanged"
    assert again["version"] == first["version"] == 1
    assert again["skill"] == first["skill"]
    assert again["tree_sha"] == first["tree_sha"]
    assert again["diff_from_version"] is None
    assert await written_rows(db_session) == before
    assert len(await imported_activities(db_session)) == 1


async def test_reimport_skill_is_unchanged_when_only_the_rest_of_the_repository_moved(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    first = await import_standard(import_client, owner)
    standard_repo.commit({**standard_repo_files(), "README.md": b"# Skill kit, second edition\n"})
    assert standard_repo.head != first["commit"]
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 200, response.text[:2000]
    assert response.json()["status"] == "unchanged"
    assert response.json()["version"] == 1
    assert await written_rows(db_session) == before


async def test_reimport_skill_unchanged_by_another_member_writes_nothing(
    import_client: AsyncClient,
    db_session: AsyncSession,
    people: dict,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    before = await written_rows(db_session)

    response = await post_import(
        import_client,
        session_of(people["member"]),
        source=STANDARD_SOURCE,
        path=STANDARD_PATH,
    )

    assert response.status_code == 200, response.text[:2000]
    assert response.json()["status"] == "unchanged"
    assert await written_rows(db_session) == before
    version = await stored_version(db_session, 1, STANDARD_SLUG)
    assert version.created_by_user_id == people["owner"].id


async def test_reimport_skill_published_and_unchanged_returns_that_version(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await _publish(import_client, owner, 1)
    before = await written_rows(db_session)

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 200, response.text[:2000]
    assert response.json()["status"] == "unchanged"
    assert response.json()["version"] == 1
    assert await written_rows(db_session) == before


# --- re-import, upstream changed ----------------------------------------------


async def test_reimport_skill_changed_upstream_adds_a_draft_with_diff_from_version(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    first = await import_standard(import_client, owner)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 201, response.text[:2000]
    receipt = response.json()
    assert receipt["status"] == "new_version"
    assert receipt["version"] == 2
    assert receipt["diff_from_version"] == 1
    assert receipt["commit"] == standard_repo.head
    assert receipt["tree_sha"] == standard_repo.tree_sha(STANDARD_PATH) != first["tree_sha"]
    version = await stored_version(db_session, 2, STANDARD_SLUG)
    assert version.status == "draft"
    # Nothing was published, so there is no published version to build on.
    assert version.base_version is None
    assert (await stored_version(db_session, 1, STANDARD_SLUG)).status == "draft"
    skill = await stored_skill(db_session, STANDARD_SLUG)
    assert skill.latest_published_version is None
    assert (await written_rows(db_session)).skills == 1
    assert (await import_source(db_session, STANDARD_SLUG, 2))["tree_sha"] == receipt["tree_sha"]
    assert (
        await stored_file_bytes(import_client, owner, STANDARD_SLUG, "references/guide.md", 2)
        == NEW_GUIDE
    )
    assert (
        await stored_file_bytes(import_client, owner, STANDARD_SLUG, "references/guide.md", 1)
        == STANDARD_GUIDE
    )
    activities = await imported_activities(db_session)
    assert [a.message_params["skill_version"] for a in activities] == [1, 2]


async def test_reimport_skill_changed_after_publish_leaves_the_published_version_in_force(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await _publish(import_client, owner, 1)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))

    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 201, response.text[:2000]
    receipt = response.json()
    assert receipt["status"] == "new_version"
    assert receipt["version"] == 2
    assert receipt["diff_from_version"] == 1
    version = await stored_version(db_session, 2, STANDARD_SLUG)
    assert version.status == "draft"
    assert version.base_version == 1
    skill = await stored_skill(db_session, STANDARD_SLUG)
    assert skill.latest_published_version == 1
    assert (await stored_version(db_session, 1, STANDARD_SLUG)).status == "published"


async def test_reimport_skill_diff_from_version_feeds_the_existing_diff_endpoint(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await _publish(import_client, owner, 1)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    receipt = await import_standard(import_client, owner)

    diff = await import_client.get(
        f"{SKILLS_URL}/{STANDARD_SLUG}/diff",
        params={"from_version": receipt["diff_from_version"], "to_version": receipt["version"]},
        headers=owner.headers,
    )

    assert diff.status_code == 200, diff.text[:1000]
    changed = {entry["path"]: entry for entry in diff.json()["files"]}
    assert set(changed) == {"references/guide.md"}
    assert changed["references/guide.md"]["before"] == STANDARD_GUIDE.decode()
    assert changed["references/guide.md"]["after"] == NEW_GUIDE.decode()


async def test_reimport_skill_diffs_against_the_latest_published_not_a_newer_draft(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)
    await _publish(import_client, owner, 1)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))
    second = await import_standard(import_client, owner)
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE + b"\nA third edition.\n"))

    third = await import_standard(import_client, owner)

    assert (second["version"], second["diff_from_version"]) == (2, 1)
    assert third["status"] == "new_version"
    assert (third["version"], third["diff_from_version"]) == (3, 1)
    assert (await stored_version(db_session, 3, STANDARD_SLUG)).base_version == 1


async def test_reimport_skill_same_tree_with_different_exclusions_adds_a_draft(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner)

    narrowed = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, exclude=["LICENSE.txt"]
    )
    assert narrowed.status_code == 201, narrowed.text[:2000]
    assert narrowed.json()["status"] == "new_version"
    assert narrowed.json()["version"] == 2
    assert narrowed.json()["incomplete"] is True
    before = await written_rows(db_session)

    same_again = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH, exclude=["LICENSE.txt"]
    )
    assert same_again.status_code == 200, same_again.text[:2000]
    assert same_again.json()["status"] == "unchanged"
    assert same_again.json()["version"] == 2
    assert await written_rows(db_session) == before


async def test_reimport_skill_under_a_chosen_slug_follows_that_skill(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    standard_repo: FakeRepo,
):
    await import_standard(import_client, owner, slug="forms-from-acme")
    standard_repo.commit(standard_repo_files(guide=NEW_GUIDE))

    receipt = await import_standard(import_client, owner, slug="forms-from-acme")

    assert receipt["status"] == "new_version"
    assert receipt["skill"]["slug"] == "forms-from-acme"
    assert receipt["version"] == 2
    assert (await written_rows(db_session)).skills == 1


# --- receipt ------------------------------------------------------------------


async def test_import_skill_receipt_reports_what_landed(
    import_client: AsyncClient,
    owner: Credential,
    standard_repo: FakeRepo,
):
    response = await post_import(
        import_client, owner, source=STANDARD_SOURCE, path=STANDARD_PATH
    )

    assert response.status_code == 201, response.text[:2000]
    receipt = response.json()
    assert RECEIPT_KEYS <= set(receipt), sorted(RECEIPT_KEYS - set(receipt))
    bundle = standard_repo.bundle(STANDARD_PATH)
    assert receipt["status"] == "created"
    assert receipt["skill"] == {"slug": STANDARD_SLUG, "name": STANDARD_SLUG}
    assert receipt["version"] == 1
    assert receipt["commit"] == standard_repo.head
    assert receipt["tree_sha"] == standard_repo.tree_sha(STANDARD_PATH)
    assert receipt["files"] == len(bundle) == 4
    assert receipt["bytes"] == sum(len(entry.data) for entry in bundle.values())
    assert receipt["binary_files"] == 0
    assert receipt["incomplete"] is False
    assert receipt["excluded"] == []
    assert receipt["license"] == {
        "declared": STANDARD_DECLARED_LICENSE,
        "files": ["LICENSE.txt"],
        "repo_spdx": STANDARD_SPDX,
    }
    assert isinstance(receipt["warnings"], list)
    assert receipt["outbound_urls"] == []
    assert receipt["outbound_urls_total"] == 0
    assert receipt["shell_commands"] == []
    assert receipt["shell_commands_total"] == 0
    assert receipt["diff_from_version"] is None


async def test_import_skill_receipt_lists_outbound_urls_and_shell_commands_from_the_text(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    manifest = manifest_bytes(
        body=(
            "## Setup\n\n"
            "Read https://docs.example.com/forms first.\n\n"
            "```bash\n"
            "# install the helper\n"
            "$ pip install formfiller\n"
            "\n"
            "formfiller --check\n"
            "```\n\n"
            "```python\n"
            "print('not a shell command')\n"
            "```\n"
        )
    )
    github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        under(
            STANDARD_PATH,
            {
                "SKILL.md": manifest,
                "scripts/fetch.sh": executable(
                    b"#!/bin/sh\ncurl -s http://mirror.example.org/schema.json\n"
                ),
                "references/links.md": (
                    b"Again https://docs.example.com/forms and https://api.example.net/v1/fields\n"
                    b"\n```sh\nformfiller --fill data.json\n```\n"
                ),
                # A URL inside a binary file is not text to read.
                "assets/blob.bin": b"\x00\xffhttps://binary.example.com/never\x00",
            },
        ),
    )

    receipt = await import_standard(import_client, owner)

    assert receipt["outbound_urls"] == [
        "http://mirror.example.org/schema.json",
        "https://api.example.net/v1/fields",
        "https://docs.example.com/forms",
    ]
    assert receipt["outbound_urls_total"] == 3
    assert receipt["shell_commands_total"] == 3
    assert sorted(receipt["shell_commands"]) == [
        "formfiller --check",
        "formfiller --fill data.json",
        "pip install formfiller",
    ]
    assert receipt["binary_files"] == 1


async def test_import_skill_receipt_caps_both_lists_at_50_and_keeps_the_totals(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    urls = [f"https://host-{index:03d}.example.com/page" for index in range(60)]
    commands = [f"make target-{index:03d}" for index in range(70)]
    body = (
        "## Links\n\n" + "\n".join(urls) + "\n\n```console\n" + "\n".join(commands) + "\n```\n"
    )
    github.add_repo(
        "Acme-Labs", "Skill-Kit", under(STANDARD_PATH, {"SKILL.md": manifest_bytes(body=body)})
    )

    receipt = await import_standard(import_client, owner)

    assert receipt["outbound_urls"] == urls[:50]
    assert receipt["outbound_urls_total"] == 60
    assert receipt["shell_commands"] == commands[:50]
    assert receipt["shell_commands_total"] == 70


async def test_reimport_skill_unchanged_receipt_describes_the_existing_version(
    import_client: AsyncClient,
    owner: Credential,
    github: FakeGitHub,
):
    body = "See https://docs.example.com/forms\n\n```bash\nformfiller --check\n```\n"
    github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        under(
            STANDARD_PATH,
            {
                "SKILL.md": manifest_bytes(body=body),
                "assets/big.bin": binary_filler(MAX_FILE_BYTES + 1),
                "assets/small.bin": binary_filler(KIB),
            },
        ),
    )
    first = await import_standard(import_client, owner)

    again = await import_standard(import_client, owner)

    assert again["status"] == "unchanged"
    for key in RECEIPT_KEYS - {"status", "warnings"}:
        assert again[key] == first[key], key
    assert again["incomplete"] is True
    assert again["outbound_urls"] == ["https://docs.example.com/forms"]
    assert again["shell_commands"] == ["formfiller --check"]


# --- round trip through export (SKX-7) ----------------------------------------


def _export_route_exists() -> bool:
    return any(
        getattr(route, "path", "").endswith(EXPORT_ROUTE_SUFFIX) for route in create_app().routes
    )


def _tree_sha_of_zip(payload: bytes, root: str) -> str:
    """The git tree id of the folder a zip holds under `root/`, taking the
    exec bit from each entry's Unix mode."""
    files: dict[str, RepoFile] = {}
    with zipfile.ZipFile(io.BytesIO(payload)) as archive:
        for info in archive.infolist():
            if info.is_dir():
                continue
            assert info.filename.startswith(f"{root}/"), info.filename
            data = archive.read(info)
            unix_mode = info.external_attr >> 16
            files[info.filename[len(root) + 1 :]] = (
                executable(data) if unix_mode & stat.S_IXUSR else RepoFile(data)
            )
    return git_tree_sha(files)


async def test_import_then_export_gives_back_the_same_git_tree(
    import_client: AsyncClient,
    db_session: AsyncSession,
    owner: Credential,
    github: FakeGitHub,
):
    repo = github.add_repo(
        "Acme-Labs",
        "Skill-Kit",
        under(
            STANDARD_PATH,
            {
                "SKILL.md": manifest_bytes(),
                "agents/openai.yaml": b'interface:\n  icon_small: "./assets/icon.png"\n',
                "assets/icon.png": binary_filler(3 * KIB),
                "assets/empty.keep": b"",
                "references/deep/nested/windows.md": b"line one\r\nline two\r\n",
                "scripts/run.sh": executable(b"#!/bin/sh\necho run\n"),
                "scripts/tool": executable(binary_filler(KIB, seed=7)),
                "sub/inner-skill/SKILL.md": manifest_bytes("inner-skill", "Nested."),
                "a-b": b"sorts before a.txt and a/\n",
                "a.txt": b"sorts between\n",
                "a/file.md": b"sorts after\n",
            },
        ),
    )
    upstream_tree = repo.tree_sha(STANDARD_PATH)

    receipt = await import_standard(import_client, owner)

    assert receipt["incomplete"] is False
    assert receipt["tree_sha"] == upstream_tree
    source = await import_source(db_session, STANDARD_SLUG)
    assert source["tree_sha"] == upstream_tree

    if not _export_route_exists():
        pytest.skip("the SKX-7 export route is not registered yet")
    exported = await import_client.get(
        f"{SKILLS_URL}/{STANDARD_SLUG}/versions/{receipt['version']}/export",
        headers=owner.headers,
    )
    assert exported.status_code == 200, exported.text[:500]
    assert _tree_sha_of_zip(exported.content, STANDARD_SLUG) == source["tree_sha"]
