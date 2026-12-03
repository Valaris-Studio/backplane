# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""SKX-6 — the fake GitHub is itself correct.

These pass before any import code exists, on purpose: every other SKX-6 test
compares against ids and responses this fake produces. The tree vector below
was produced once with real git (`hash-object`, `update-index --cacheinfo`,
`write-tree`) and is pinned as literals; nothing here shells out.
"""

import httpx
import pytest

from tests.routers.skills.skx6_support import (
    API_HOST,
    EMPTY_TREE_SHA,
    RAW_HOST,
    FakeGitHub,
    executable,
    git_blob_sha,
    git_tree_objects,
    git_tree_sha,
    standard_repo_files,
    submodule,
    symlink,
)

GIT_VECTOR = {
    "SKILL.md": b"---\nname: v\n---\n",
    "a.txt": b"hello\n",
    "a/inner.bin": b"\x00\xff",
    "a-b": b"",
    "scripts/run.sh": executable(b"#!/bin/sh\n"),
    "link": symlink("a.txt"),
    "vendor/dep": submodule("1" * 40),
}


def _client(fake: FakeGitHub, **client_fields) -> httpx.AsyncClient:
    return httpx.AsyncClient(transport=httpx.MockTransport(fake.handler), **client_fields)


def test_git_tree_sha_of_no_files_is_gits_empty_tree():
    assert git_tree_sha({}) == EMPTY_TREE_SHA


def test_git_blob_sha_matches_git_for_known_blobs():
    assert git_blob_sha(b"") == "e69de29bb2d1d6434b8b29ae775ad8c2e48c5391"
    assert git_blob_sha(b"hello\n") == "ce013625030ba8dba906f756967f9e9ca394464a"
    assert git_blob_sha(b"\x00\xff") == "ba01f6b05bdbb386b35f4d086e268c5d422cafb9"


def test_git_tree_objects_match_git_for_modes_and_directory_sort_order():
    assert git_tree_objects(GIT_VECTOR) == {
        ".": "70a2e2786c229595faa36335f16e1209aa0274c0",
        "a": "f75b29bdd04e2514d262177107c3c7bf615f471a",
        "scripts": "4d30b2ddd4dbd82d6ad7ee4d2a4ea360f5d65b61",
        "vendor": "7698d86f2d002e54903eb9bd83fcce18dfe8a031",
    }


def test_git_tree_sha_changes_with_the_exec_bit_alone():
    plain = {"run.sh": b"#!/bin/sh\n"}
    marked = {"run.sh": executable(b"#!/bin/sh\n")}
    assert git_tree_sha(plain) != git_tree_sha(marked)


async def test_fake_github_serves_commit_repo_tree_and_raw_for_one_commit():
    fake = FakeGitHub()
    repo = fake.add_repo("Acme-Labs", "Skill-Kit", GIT_VECTOR)

    async with _client(fake) as http:
        commit = await http.get(f"https://{API_HOST}/repos/acme-labs/skill-kit/commits/main")
        head = await http.get(f"https://{API_HOST}/repos/Acme-Labs/Skill-Kit/commits/HEAD")
        meta = await http.get(f"https://{API_HOST}/repos/Acme-Labs/Skill-Kit")
        tree = await http.get(
            f"https://{API_HOST}/repos/Acme-Labs/Skill-Kit/git/trees/{repo.head}",
            params={"recursive": "1"},
        )
        raw = await http.get(f"https://{RAW_HOST}/Acme-Labs/Skill-Kit/{repo.head}/a/inner.bin")

    assert commit.json()["sha"] == head.json()["sha"] == repo.head
    assert len(repo.head) == 40
    assert meta.json()["license"]["spdx_id"] == "MIT"
    assert meta.json()["default_branch"] == "main"
    listing = tree.json()
    assert listing["sha"] == "70a2e2786c229595faa36335f16e1209aa0274c0"
    assert listing["truncated"] is False
    by_path = {entry["path"]: entry for entry in listing["tree"]}
    assert by_path["a"] == {
        "path": "a",
        "mode": "040000",
        "type": "tree",
        "sha": "f75b29bdd04e2514d262177107c3c7bf615f471a",
        "url": by_path["a"]["url"],
    }
    assert by_path["scripts/run.sh"]["mode"] == "100755"
    assert by_path["scripts/run.sh"]["size"] == len(b"#!/bin/sh\n")
    assert by_path["link"]["mode"] == "120000"
    assert by_path["vendor/dep"] == {
        "path": "vendor/dep",
        "mode": "160000",
        "type": "commit",
        "sha": "1" * 40,
    }
    assert raw.content == b"\x00\xff"
    assert fake.raw_bytes_pulled == {"a/inner.bin": 2}
    assert [request.host for request in fake.requests] == [API_HOST] * 4 + [RAW_HOST]


async def test_fake_github_records_headers_and_keeps_a_branch_named_raw_fetch_apart():
    fake = FakeGitHub()
    fake.add_repo("Acme-Labs", "Skill-Kit", standard_repo_files())

    async with _client(fake) as http:
        by_branch = await http.get(
            f"https://{RAW_HOST}/Acme-Labs/Skill-Kit/main/README.md",
            headers={"Authorization": "Bearer probe"},
        )

    assert by_branch.status_code == 404
    assert [request.path for request in fake.unpinned_raw_requests] == [
        "/Acme-Labs/Skill-Kit/main/README.md"
    ]
    assert fake.requests[0].headers["authorization"] == "Bearer probe"


async def test_fake_github_simulates_unknown_repo_truncation_rate_limit_and_redirect():
    fake = FakeGitHub()
    repo = fake.add_repo("Acme-Labs", "Skill-Kit", standard_repo_files())

    async with _client(fake) as http:
        unknown = await http.get(f"https://{API_HOST}/repos/acme-labs/missing/commits/HEAD")
        unknown_ref = await http.get(f"https://{API_HOST}/repos/acme-labs/skill-kit/commits/nope")

        repo.truncated = True
        truncated = await http.get(
            f"https://{API_HOST}/repos/acme-labs/skill-kit/git/trees/{repo.head}?recursive=1"
        )
        repo.truncated = False

        fake.rate_limit = (403, 1_900_000_000)
        limited = await http.get(f"https://{API_HOST}/repos/acme-labs/skill-kit")
        fake.rate_limit = None

        fake.redirect_prefixes[(API_HOST, "/repos/acme-labs/skill-kit")] = (
            f"https://{API_HOST}/repositories/4242"
        )
        moved = await http.get(f"https://{API_HOST}/repos/Acme-Labs/Skill-Kit/commits/HEAD")

    assert unknown.status_code == 404
    assert unknown_ref.status_code == 422
    assert truncated.json()["truncated"] is True
    assert limited.status_code == 403
    assert limited.headers["x-ratelimit-remaining"] == "0"
    assert limited.headers["x-ratelimit-reset"] == "1900000000"
    assert moved.status_code == 301
    assert moved.headers["location"] == f"https://{API_HOST}/repositories/4242/commits/HEAD"


async def test_fake_github_refuses_and_records_any_other_host_scheme_or_method():
    fake = FakeGitHub()
    fake.add_repo("Acme-Labs", "Skill-Kit", standard_repo_files())

    async with _client(fake) as http:
        for method, url in [
            ("GET", "https://github.com/Acme-Labs/Skill-Kit"),
            ("GET", "https://codeload.github.com/Acme-Labs/Skill-Kit/zip/main"),
            ("GET", f"http://{API_HOST}/repos/Acme-Labs/Skill-Kit"),
            ("POST", f"https://{API_HOST}/repos/Acme-Labs/Skill-Kit"),
        ]:
            with pytest.raises(httpx.ConnectError):
                await http.request(method, url)

    assert len(fake.forbidden_requests) == 4
