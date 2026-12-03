# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Shared helpers for the SKX-6 tests: POST /skills/import.

The import service reaches GitHub through one injectable client, the FastAPI
dependency `app.services.skills.import_service.get_skill_import_http_client`.
`FakeGitHub` stands behind it on an `httpx.MockTransport`: it serves the
commit, repository, recursive tree and raw file responses of synthetic
repositories defined in the tests, with real git blob and tree ids, and keeps
every request it saw. Nothing here touches the network, and every file is
made up in the tests.
"""

import hashlib
import json
from collections import defaultdict
from collections.abc import Mapping
from dataclasses import dataclass, field
from datetime import datetime, timezone

import httpx
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient, Response
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.main import create_app
from app.models.activity import Activity
from app.models.skills.skill import BoardSkill

from tests.routers.skills.conftest import skill_md
from tests.routers.skills.skx4_support import (  # noqa: F401  (re-exported)
    AGENT_KEY,
    HUMAN_CREDENTIALS,
    PLAIN_KEY,
    POLICIES,
    REVIEWED,
    SESSION,
    SKILLS_URL,
    TRUSTED_TEAM,
    Credential,
    credential_for,
    owner,
    people,
    session_of,
    stored_skill,
    stored_version,
    switch_policy,
    written_rows,
)

IMPORT_URL = f"{SKILLS_URL}/import"
SEAM = "app.services.skills.import_service.get_skill_import_http_client"

API_HOST = "api.github.com"
RAW_HOST = "raw.githubusercontent.com"
ALLOWED_HOSTS = {API_HOST, RAW_HOST}

KIB = 1024
MAX_FILES = 128
MAX_FILE_BYTES = 512 * KIB
MAX_BUNDLE_BYTES = 8 * KIB * KIB

MODE_FILE = "100644"
MODE_EXECUTABLE = "100755"
MODE_SYMLINK = "120000"
MODE_SUBMODULE = "160000"
MODE_TREE = "40000"

EMPTY_TREE_SHA = "4b825dc642cb6eb9a060e54bf8d69288fbee4904"
LFS_POINTER_PREFIX = b"version https://git-lfs.github.com/spec/v1\n"

IMPORTED_MESSAGE_KEY = "activity.skill.imported"

RECEIPT_KEYS = {
    "status",
    "skill",
    "version",
    "commit",
    "tree_sha",
    "files",
    "bytes",
    "binary_files",
    "incomplete",
    "excluded",
    "license",
    "warnings",
    "outbound_urls",
    "outbound_urls_total",
    "shell_commands",
    "shell_commands_total",
    "diff_from_version",
}
SOURCE_KEYS = {
    "source_type",
    "source",
    "source_url",
    "ref",
    "commit",
    "skill_path",
    "skill_name",
    "tree_sha",
    "license",
    "imported_at",
    "incomplete",
    "excluded",
}

STANDARD_OWNER = "Acme-Labs"
STANDARD_REPO = "Skill-Kit"
STANDARD_SOURCE = f"{STANDARD_OWNER}/{STANDARD_REPO}"
STANDARD_PATH = "skills/pdf-forms"
STANDARD_SLUG = "pdf-forms"
STANDARD_ORIGIN = "github:acme-labs/skill-kit/skills/pdf-forms"
STANDARD_SPDX = "MIT"
STANDARD_DECLARED_LICENSE = "Apache-2.0"


# --- git object ids -----------------------------------------------------------


@dataclass(frozen=True)
class RepoFile:
    """One tree entry. A symlink's data is its target; a submodule's data is
    the 40-hex commit it points at."""

    data: bytes
    mode: str = MODE_FILE


def executable(data: bytes) -> RepoFile:
    return RepoFile(data, MODE_EXECUTABLE)


def symlink(target: str) -> RepoFile:
    return RepoFile(target.encode(), MODE_SYMLINK)


def submodule(commit_sha: str) -> RepoFile:
    return RepoFile(commit_sha.encode(), MODE_SUBMODULE)


def lfs_pointer(size: int = 4_194_304) -> bytes:
    oid = hashlib.sha256(str(size).encode()).hexdigest()
    return LFS_POINTER_PREFIX + f"oid sha256:{oid}\nsize {size}\n".encode()


def _as_repo_file(entry: "RepoFile | bytes") -> RepoFile:
    return entry if isinstance(entry, RepoFile) else RepoFile(entry)


def git_blob_sha(data: bytes) -> str:
    return hashlib.sha1(b"blob %d\x00" % len(data) + data).hexdigest()


def _entry_sha(entry: RepoFile) -> str:
    if entry.mode == MODE_SUBMODULE:
        return entry.data.decode()
    return git_blob_sha(entry.data)


def git_tree_objects(files: Mapping[str, "RepoFile | bytes"]) -> dict[str, str]:
    """The git tree id of every directory in `files`, keyed by its path; the
    root is `"."`."""
    tree_ids: dict[str, str] = {}

    def build(directory: str, relative: dict[str, RepoFile]) -> str:
        leaves: dict[str, RepoFile] = {}
        children: dict[str, dict[str, RepoFile]] = defaultdict(dict)
        for path, entry in relative.items():
            head, _, rest = path.partition("/")
            if rest:
                children[head][rest] = entry
            else:
                leaves[head] = entry
        # Git sorts a directory as if its name ended in "/": `a-b` < `a.txt` < `a/`.
        records = [
            (name.encode(), entry.mode.encode(), name.encode(), _entry_sha(entry))
            for name, entry in leaves.items()
        ]
        for name, nested in children.items():
            child_directory = name if directory == "." else f"{directory}/{name}"
            records.append(
                (
                    f"{name}/".encode(),
                    MODE_TREE.encode(),
                    name.encode(),
                    build(child_directory, nested),
                )
            )
        body = b"".join(
            mode + b" " + name + b"\x00" + bytes.fromhex(sha)
            for _sort_key, mode, name, sha in sorted(records)
        )
        tree_id = hashlib.sha1(b"tree %d\x00" % len(body) + body).hexdigest()
        tree_ids[directory] = tree_id
        return tree_id

    build(".", {path: _as_repo_file(entry) for path, entry in files.items()})
    return tree_ids


def git_tree_sha(files: Mapping[str, "RepoFile | bytes"]) -> str:
    return git_tree_objects(files)["."]


# --- synthetic content --------------------------------------------------------


def manifest_bytes(
    name: str = STANDARD_SLUG,
    description: str = "Fills PDF forms from structured data.",
    extra_frontmatter: str = "",
    body: str = "## Steps\n\n1. Read the form fields.\n",
) -> bytes:
    return skill_md(name, description, extra_frontmatter, body).encode("utf-8")


def text_filler(size: int, seed: int = 0) -> bytes:
    line = f"filler line {seed:04d} for size probes\n".encode()
    return (line * (size // len(line) + 1))[:size]


def binary_filler(size: int, seed: int = 0) -> bytes:
    """`size` bytes that are never text: a NUL and an invalid UTF-8 byte lead."""
    head = b"\x00\xff" + seed.to_bytes(4, "big")
    pattern = bytes(range(256))
    return (head + pattern * (size // len(pattern) + 1))[:size]


def under(directory: str, files: Mapping[str, "RepoFile | bytes"]) -> dict:
    return {f"{directory}/{path}": entry for path, entry in files.items()}


STANDARD_GUIDE = b"# Guide\n\nMap each field by its label.\n"
STANDARD_SCRIPT = b"#!/bin/sh\necho filling\n"
STANDARD_LICENSE_TEXT = b"Synthetic licence text for tests.\n"


def standard_skill_files(guide: bytes = STANDARD_GUIDE) -> dict:
    return {
        "SKILL.md": manifest_bytes(
            extra_frontmatter=f"license: {STANDARD_DECLARED_LICENSE}"
        ),
        "references/guide.md": guide,
        "scripts/fill.sh": executable(STANDARD_SCRIPT),
        "LICENSE.txt": STANDARD_LICENSE_TEXT,
    }


def standard_repo_files(guide: bytes = STANDARD_GUIDE) -> dict:
    return {
        "README.md": b"# Skill kit\n",
        **under(STANDARD_PATH, standard_skill_files(guide)),
    }


# --- the fake GitHub ----------------------------------------------------------


@dataclass(frozen=True)
class RecordedRequest:
    method: str
    scheme: str
    host: str
    path: str
    query: str
    headers: dict[str, str]

    @property
    def url(self) -> str:
        return f"{self.scheme}://{self.host}{self.path}"


class FakeRepo:
    def __init__(
        self,
        owner_name: str,
        name: str,
        files: Mapping[str, "RepoFile | bytes"],
        default_branch: str = "main",
        spdx_id: str | None = STANDARD_SPDX,
    ):
        self.owner = owner_name
        self.name = name
        self.default_branch = default_branch
        self.spdx_id = spdx_id
        self.truncated = False
        self.commits: dict[str, dict[str, RepoFile]] = {}
        self.refs: dict[str, str] = {}
        self.commit(files)

    @property
    def full_name(self) -> str:
        return f"{self.owner}/{self.name}"

    @property
    def key(self) -> str:
        return self.full_name.lower()

    @property
    def head(self) -> str:
        return self.refs[self.default_branch]

    def commit(self, files: Mapping[str, "RepoFile | bytes"]) -> str:
        """A new snapshot on the default branch. The id is 40 hex and stable
        for the test, not a real commit object id."""
        snapshot = {path: _as_repo_file(entry) for path, entry in files.items()}
        seed = f"{self.key} {len(self.commits)} {git_tree_sha(snapshot)}"
        commit_sha = hashlib.sha1(seed.encode()).hexdigest()
        self.commits[commit_sha] = snapshot
        self.refs[self.default_branch] = commit_sha
        return commit_sha

    def tag(self, name: str, commit_sha: str) -> None:
        self.refs[name] = commit_sha

    def resolve(self, ref: str) -> str | None:
        if ref == "HEAD":
            return self.head
        if ref in self.refs:
            return self.refs[ref]
        return ref if ref in self.commits else None

    def bundle(self, directory: str = ".", commit: str | None = None) -> dict[str, RepoFile]:
        snapshot = self.commits[commit or self.head]
        if directory == ".":
            return dict(snapshot)
        prefix = f"{directory}/"
        return {
            path[len(prefix):]: entry
            for path, entry in snapshot.items()
            if path.startswith(prefix)
        }

    def tree_sha(self, directory: str = ".", commit: str | None = None) -> str:
        return git_tree_objects(self.commits[commit or self.head])[directory]

    def tree_listing(self, commit: str) -> list[dict]:
        snapshot = self.commits[commit]
        api = f"https://{API_HOST}/repos/{self.full_name}/git"
        entries = [
            {
                "path": directory,
                "mode": "040000",
                "type": "tree",
                "sha": tree_id,
                "url": f"{api}/trees/{tree_id}",
            }
            for directory, tree_id in git_tree_objects(snapshot).items()
            if directory != "."
        ]
        for path, entry in snapshot.items():
            if entry.mode == MODE_SUBMODULE:
                entries.append(
                    {"path": path, "mode": entry.mode, "type": "commit", "sha": _entry_sha(entry)}
                )
                continue
            blob_id = _entry_sha(entry)
            entries.append(
                {
                    "path": path,
                    "mode": entry.mode,
                    "type": "blob",
                    "sha": blob_id,
                    "size": len(entry.data),
                    "url": f"{api}/blobs/{blob_id}",
                }
            )
        return sorted(entries, key=lambda item: item["path"])


class _CountedBody(httpx.AsyncByteStream):
    """A raw file served in chunks, counting what the reader actually pulled."""

    CHUNK = 16 * KIB

    def __init__(self, data: bytes, pulled: dict[str, int], path: str):
        self._data = data
        self._pulled = pulled
        self._path = path

    async def __aiter__(self):
        for start in range(0, len(self._data), self.CHUNK):
            chunk = self._data[start : start + self.CHUNK]
            self._pulled[self._path] = self._pulled.get(self._path, 0) + len(chunk)
            yield chunk


@dataclass
class FakeGitHub:
    repos: dict[str, FakeRepo] = field(default_factory=dict)
    requests: list[RecordedRequest] = field(default_factory=list)
    # Anything that is not an https GET to one of the two allowed hosts. The
    # `github` fixture fails the test at teardown when this is not empty.
    forbidden_requests: list[RecordedRequest] = field(default_factory=list)
    # Raw requests whose ref segment is not a known 40-hex commit.
    unpinned_raw_requests: list[RecordedRequest] = field(default_factory=list)
    # (status, reset epoch): every api.github.com call answers rate limited.
    rate_limit: tuple[int, int] | None = None
    # (host, lower-case path prefix) -> Location base; the rest of the path is
    # appended, as GitHub does for a renamed repository.
    redirect_prefixes: dict[tuple[str, str], str] = field(default_factory=dict)
    # (repo key, path) -> bytes the raw host serves instead of the committed
    # ones, for a body that outgrows what the tree announced.
    raw_overrides: dict[tuple[str, str], bytes] = field(default_factory=dict)
    raw_bytes_pulled: dict[str, int] = field(default_factory=dict)
    # A client that would follow redirects unless each call says otherwise.
    client_follows_redirects: bool = False
    seam_installed: bool = False
    seam_error: str = ""

    def add_repo(
        self,
        owner_name: str,
        name: str,
        files: Mapping[str, "RepoFile | bytes"],
        **repo_fields,
    ) -> FakeRepo:
        repo = FakeRepo(owner_name, name, files, **repo_fields)
        self.repos[repo.key] = repo
        return repo

    def install(self, app) -> None:
        try:
            from app.services.skills import import_service

            dependency = import_service.get_skill_import_http_client
        except (ImportError, AttributeError) as missing:
            self.seam_error = f"{SEAM} is missing: {missing}"
            return

        async def fake_http_client():
            async with httpx.AsyncClient(
                transport=httpx.MockTransport(self.handler),
                follow_redirects=self.client_follows_redirects,
            ) as http_client:
                yield http_client

        app.dependency_overrides[dependency] = fake_http_client
        self.seam_installed = True

    def requests_to(self, host: str) -> list[RecordedRequest]:
        return [request for request in self.requests if request.host == host]

    @property
    def api_requests(self) -> list[RecordedRequest]:
        return self.requests_to(API_HOST)

    @property
    def raw_requests(self) -> list[RecordedRequest]:
        return self.requests_to(RAW_HOST)

    def handler(self, request: httpx.Request) -> httpx.Response:
        recorded = RecordedRequest(
            method=request.method,
            scheme=request.url.scheme,
            host=request.url.host,
            path=request.url.path,
            query=request.url.query.decode(),
            headers={name.lower(): value for name, value in request.headers.items()},
        )
        self.requests.append(recorded)
        if (
            recorded.method != "GET"
            or recorded.scheme != "https"
            or recorded.host not in ALLOWED_HOSTS
        ):
            self.forbidden_requests.append(recorded)
            raise httpx.ConnectError(
                f"request outside the import allowlist: {recorded.method} {recorded.url}",
                request=request,
            )
        for (host, prefix), location_base in self.redirect_prefixes.items():
            if recorded.host == host and recorded.path.lower().startswith(prefix):
                rest = recorded.path[len(prefix):]
                return httpx.Response(301, headers={"Location": location_base + rest})
        if recorded.host == API_HOST:
            return self._api_response(recorded)
        return self._raw_response(recorded)

    def _not_found(self) -> httpx.Response:
        return httpx.Response(404, json={"message": "Not Found", "status": "404"})

    def _api_response(self, recorded: RecordedRequest) -> httpx.Response:
        if self.rate_limit is not None:
            status_code, reset_epoch = self.rate_limit
            return httpx.Response(
                status_code,
                headers={
                    "x-ratelimit-limit": "60",
                    "x-ratelimit-remaining": "0",
                    "x-ratelimit-reset": str(reset_epoch),
                    "x-ratelimit-resource": "core",
                },
                json={"message": "API rate limit exceeded for 203.0.113.7."},
            )
        segments = recorded.path.strip("/").split("/")
        if len(segments) < 3 or segments[0] != "repos":
            return self._not_found()
        repo = self.repos.get(f"{segments[1]}/{segments[2]}".lower())
        if repo is None:
            return self._not_found()
        rest = segments[3:]
        if not rest:
            return httpx.Response(
                200,
                json={
                    "full_name": repo.full_name,
                    "private": False,
                    "default_branch": repo.default_branch,
                    "html_url": f"https://github.com/{repo.full_name}",
                    "license": (
                        {"key": repo.spdx_id.lower(), "spdx_id": repo.spdx_id}
                        if repo.spdx_id
                        else None
                    ),
                },
            )
        if rest[0] == "commits" and len(rest) >= 2:
            ref = "/".join(rest[1:])
            commit = repo.resolve(ref)
            if commit is None:
                return httpx.Response(422, json={"message": f"No commit found for SHA: {ref}"})
            return httpx.Response(
                200,
                json={
                    "sha": commit,
                    "html_url": f"https://github.com/{repo.full_name}/commit/{commit}",
                    "commit": {"tree": {"sha": repo.tree_sha(".", commit)}},
                },
            )
        if rest[:2] == ["git", "trees"] and len(rest) == 3:
            commit = self._commit_for_tree_request(repo, rest[2])
            if commit is None:
                return self._not_found()
            entries = repo.tree_listing(commit)
            if "recursive=" not in recorded.query:
                entries = [entry for entry in entries if "/" not in entry["path"]]
            if repo.truncated:
                entries = entries[: len(entries) // 2]
            return httpx.Response(
                200,
                json={
                    "sha": repo.tree_sha(".", commit),
                    "tree": entries,
                    "truncated": repo.truncated,
                },
            )
        if rest[0] == "compare" and rest[-1].rpartition("...")[2] in repo.commits:
            return httpx.Response(200, json={"status": "behind"})
        return self._not_found()

    @staticmethod
    def _commit_for_tree_request(repo: FakeRepo, tree_ish: str) -> str | None:
        if tree_ish in repo.commits:
            return tree_ish
        for commit in repo.commits:
            if repo.tree_sha(".", commit) == tree_ish:
                return commit
        return None

    def _raw_response(self, recorded: RecordedRequest) -> httpx.Response:
        segments = recorded.path.lstrip("/").split("/", 3)
        if len(segments) < 4:
            return httpx.Response(404, text="404: Not Found")
        repo = self.repos.get(f"{segments[0]}/{segments[1]}".lower())
        if repo is None:
            return httpx.Response(404, text="404: Not Found")
        commit, file_path = segments[2], segments[3]
        if commit not in repo.commits:
            self.unpinned_raw_requests.append(recorded)
            return httpx.Response(404, text="404: Not Found")
        entry = repo.commits[commit].get(file_path)
        if entry is None or entry.mode == MODE_SUBMODULE:
            return httpx.Response(404, text="404: Not Found")
        data = self.raw_overrides.get((repo.key, file_path), entry.data)
        return httpx.Response(
            200,
            headers={"content-type": "application/octet-stream"},
            stream=_CountedBody(data, self.raw_bytes_pulled, file_path),
        )


@pytest.fixture
def github():
    fake = FakeGitHub()
    yield fake
    assert not fake.forbidden_requests, (
        "the import reached outside https GETs to api.github.com and "
        f"raw.githubusercontent.com: {[r.url for r in fake.forbidden_requests]}"
    )


@pytest.fixture
def standard_repo(github: FakeGitHub) -> FakeRepo:
    return github.add_repo(STANDARD_OWNER, STANDARD_REPO, standard_repo_files())


@pytest_asyncio.fixture
async def import_client(db_session: AsyncSession, github: FakeGitHub) -> AsyncClient:
    """Real auth (no `get_current_user` override) and the fake GitHub behind
    the import seam."""
    app = create_app()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    github.install(app)
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        ac.github = github
        yield ac


def set_setting(monkeypatch, name: str, value) -> None:
    """Works before the setting exists as a field: pydantic keeps field values
    in the instance `__dict__`, which is where attribute lookup finds them."""
    from app.config import settings

    monkeypatch.setitem(settings.__dict__, name, value)
    monkeypatch.setenv(name, str(value))


# --- calling the route --------------------------------------------------------


async def post_import(client: AsyncClient, credential: Credential, **body) -> Response:
    github: FakeGitHub = client.github
    # Without the seam the route could only reach the real GitHub.
    assert github.seam_installed, github.seam_error
    return await client.post(IMPORT_URL, json=body, headers=credential.headers)


async def import_skill(client: AsyncClient, credential: Credential, **body) -> dict:
    response = await post_import(client, credential, **body)
    assert response.status_code in (200, 201), response.text[:2000]
    receipt = response.json()
    assert RECEIPT_KEYS <= set(receipt), sorted(RECEIPT_KEYS - set(receipt))
    return receipt


async def import_standard(client: AsyncClient, credential: Credential, **body) -> dict:
    body.setdefault("source", STANDARD_SOURCE)
    body.setdefault("path", STANDARD_PATH)
    return await import_skill(client, credential, **body)


def error_code(response: Response) -> str | None:
    return response.json().get("error_code")


def error_context(response: Response) -> dict:
    context = response.json().get("context")
    assert isinstance(context, dict), f"error carries no context: {response.text[:1000]}"
    return context


def error_text(response: Response) -> str:
    """Detail and context together: where a refusal names files and rules."""
    body = response.json()
    return json.dumps(
        {"detail": body.get("detail"), "context": body.get("context")}, ensure_ascii=False
    )


def assert_refused_before_any_fetch(response: Response, github: FakeGitHub, status: int) -> None:
    assert response.status_code == status, response.text[:1000]
    assert github.requests == [], [request.url for request in github.requests]


def candidate_paths(listing: list) -> list[str]:
    """Paths of a candidate list given as objects or as plain strings."""
    return [item["path"] if isinstance(item, dict) else item for item in listing]


def as_epoch(value) -> int:
    """A reset time given as epoch seconds or as an ISO-8601 instant."""
    if isinstance(value, (int, float)):
        return int(value)
    parsed = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=timezone.utc)
    return int(parsed.timestamp())


# --- reading back what landed -------------------------------------------------


async def import_source(db: AsyncSession, slug: str, version: int = 1) -> dict:
    row = await stored_version(db, version, slug)
    assert isinstance(row.provenance, dict), row.provenance
    source = row.provenance.get("source")
    assert isinstance(source, dict), f"provenance has no source: {row.provenance}"
    return source


async def version_files(
    client: AsyncClient, credential: Credential, slug: str, version: int = 1
) -> dict[str, dict]:
    response = await client.get(
        f"{SKILLS_URL}/{slug}/versions/{version}",
        params={"binary": "manifest"},
        headers=credential.headers,
    )
    assert response.status_code == 200, response.text[:2000]
    return {entry["path"]: entry for entry in response.json()["files"]}


async def stored_file_bytes(
    client: AsyncClient, credential: Credential, slug: str, path: str, version: int = 1
) -> bytes:
    response = await client.get(
        f"{SKILLS_URL}/{slug}/versions/{version}/files/{path}", headers=credential.headers
    )
    assert response.status_code == 200, f"{path}: {response.status_code} {response.text[:500]}"
    return response.content


async def imported_activities(db: AsyncSession) -> list[Activity]:
    return list(
        (
            await db.scalars(
                select(Activity)
                .where(Activity.message_key == IMPORTED_MESSAGE_KEY)
                .order_by(Activity.seq)
            )
        ).all()
    )


async def binding_count(db: AsyncSession) -> int:
    return await db.scalar(select(func.count()).select_from(BoardSkill))
