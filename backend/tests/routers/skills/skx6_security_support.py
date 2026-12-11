# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Helpers for the SKX-6 security rulings (spec section 7, S1 to S8).

`SecurityFakeGitHub` extends the SKX-6 fake with what the rulings need to be
observed: the compare endpoint, repository answers that can be patched or
replaced, stalls, and counters of what is in flight. The pooled harness runs
the app on a real connection pool (a SQLite file, one session per request, the
real `get_db`), which the shared-session harness cannot show: whether a
connection is checked out while GitHub is being read, and what several
requests do at once.
"""

import asyncio
from collections import Counter
from collections.abc import Callable
from dataclasses import dataclass, field

import httpx
import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import event
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import AsyncAdaptedQueuePool

from app import database
from app.main import create_app
from app.models.base import Base
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole

from tests.routers.skills.skx6_support import (
    API_HOST,
    RAW_HOST,
    Credential,
    FakeGitHub,
    FakeRepo,
    RecordedRequest,
    session_of,
)

REPOSITORY = "repository"
COMMIT = "commit"
TREE = "tree"
COMPARE = "compare"
RAW = "raw"
OTHER = "other"

# Removes a key from the repository answer when used as a patch value.
OMITTED = object()

# The name the tests assume for the total deadline of the GitHub phase. It is
# read from the module at call time, so a test can shorten it.
DEADLINE_CONSTANT = "GITHUB_PHASE_DEADLINE_SECONDS"
# Optional hook: when `import_service` keeps the per-caller budget in module
# state, it exposes this function to empty it. A budget kept on the app
# instance needs no hook, each test builds its own app.
BUDGET_RESET_HOOK = "reset_import_budget"


def request_kind(host: str, path: str) -> str:
    if host == RAW_HOST:
        return RAW
    if host != API_HOST:
        return OTHER
    segments = path.strip("/").split("/")
    if len(segments) < 3 or segments[0] != "repos":
        return OTHER
    rest = segments[3:]
    if not rest:
        return REPOSITORY
    if rest[0] == "commits":
        return COMMIT
    if rest[:2] == ["git", "trees"]:
        return TREE
    if rest[0] == "compare":
        return COMPARE
    return OTHER


def kinds_of(requests: list[RecordedRequest]) -> list[str]:
    return [request_kind(request.host, request.path) for request in requests]


def _repo_key(host: str, path: str) -> str:
    segments = path.strip("/").split("/")
    owner_and_repo = segments[1:3] if host == API_HOST else segments[0:2]
    return "/".join(owner_and_repo).lower()


def commit_off_the_default_branch(repo: FakeRepo, files: dict) -> str:
    """A commit the repository's URLs serve although no branch of it holds
    it, as GitHub does for the commits of a fork."""
    branch_head = repo.head
    commit_sha = repo.commit(files)
    repo.refs[repo.default_branch] = branch_head
    return commit_sha


def json_answer(body, status_code: int = 200) -> Callable[[], httpx.Response]:
    return lambda: httpx.Response(status_code, json=body)


def text_answer(text: str, status_code: int = 200) -> Callable[[], httpx.Response]:
    return lambda: httpx.Response(
        status_code, text=text, headers={"content-type": "text/html"}
    )


@dataclass
class SecurityFakeGitHub(FakeGitHub):
    # repo key -> keys merged over the repository answer (OMITTED removes one).
    repository_patches: dict[str, dict] = field(default_factory=dict)
    # request kind -> the whole answer, whatever the repository holds.
    answers: dict[str, Callable[[], httpx.Response]] = field(default_factory=dict)
    # head commit -> the compare `status`, or an HTTP status for a refusal.
    # Without an entry the answer follows the order the commits were made in.
    compare_answers: dict[str, str | int] = field(default_factory=dict)
    # Seconds every request of a kind takes to answer.
    delays: dict[str, float] = field(default_factory=dict)
    # The first request of each kind named here hangs for `stall_seconds`.
    stall_kinds: set[str] = field(default_factory=set)
    stall_seconds: float = 0.0
    # Called with the request kind while a request is being served.
    probes: list[Callable[[str], None]] = field(default_factory=list)
    # repo key -> raw files one import of it reads: with it an import counts
    # as in its GitHub phase from its first request to its last raw answer,
    # gaps between requests included.
    expected_raw_files: dict[str, int] = field(default_factory=dict)

    raw_in_flight: int = 0
    raw_in_flight_high_water: int = 0
    imports_in_phase_high_water: int = 0
    _stalled: set[str] = field(default_factory=set)
    _in_flight_by_repo: Counter = field(default_factory=Counter)
    _raw_served_by_repo: Counter = field(default_factory=Counter)
    _in_phase: set[str] = field(default_factory=set)

    @property
    def compare_requests(self) -> list[RecordedRequest]:
        return [
            request
            for request in self.api_requests
            if request_kind(request.host, request.path) == COMPARE
        ]

    async def handler(self, request: httpx.Request) -> httpx.Response:
        host, path = request.url.host, request.url.path
        kind = request_kind(host, path)
        repo_key = _repo_key(host, path)
        self._enter(kind, repo_key)
        try:
            for probe in self.probes:
                probe(kind)
            if kind in self.stall_kinds and kind not in self._stalled:
                self._stalled.add(kind)
                await asyncio.sleep(self.stall_seconds)
            if self.delays.get(kind):
                await asyncio.sleep(self.delays[kind])
            return self._answer(request, kind, repo_key)
        finally:
            self._leave(kind, repo_key)

    def _enter(self, kind: str, repo_key: str) -> None:
        self._in_flight_by_repo[repo_key] += 1
        self._in_phase.add(repo_key)
        self.imports_in_phase_high_water = max(
            self.imports_in_phase_high_water, len(self._in_phase)
        )
        if kind == RAW:
            self.raw_in_flight += 1
            self.raw_in_flight_high_water = max(
                self.raw_in_flight_high_water, self.raw_in_flight
            )

    def _leave(self, kind: str, repo_key: str) -> None:
        self._in_flight_by_repo[repo_key] -= 1
        if kind == RAW:
            self.raw_in_flight -= 1
            self._raw_served_by_repo[repo_key] += 1
        expected = self.expected_raw_files.get(repo_key)
        if expected is None:
            phase_over = self._in_flight_by_repo[repo_key] == 0
        else:
            phase_over = self._raw_served_by_repo[repo_key] >= expected
        if phase_over:
            self._in_phase.discard(repo_key)

    def _answer(self, request: httpx.Request, kind: str, repo_key: str) -> httpx.Response:
        # The base records the request and refuses anything off the allowlist.
        response = super().handler(request)
        if kind in self.answers:
            return self.answers[kind]()
        repo = self.repos.get(repo_key)
        if repo is None or self.rate_limit is not None:
            return response
        if kind == COMPARE:
            return self._compare_response(repo, request.url.path.split("/compare/", 1)[1])
        if kind == REPOSITORY and repo_key in self.repository_patches:
            body = response.json()
            for key, value in self.repository_patches[repo_key].items():
                if value is OMITTED:
                    body.pop(key, None)
                else:
                    body[key] = value
            return httpx.Response(200, json=body)
        return response

    def _compare_response(self, repo: FakeRepo, basehead: str) -> httpx.Response:
        base, separator, head = basehead.partition("...")
        base_commit = repo.resolve(base)
        if not separator or base_commit is None or head not in repo.commits:
            return self._not_found()
        answer = self.compare_answers.get(head)
        if isinstance(answer, int):
            return httpx.Response(answer, json={"message": "Not Found"})
        if answer is None:
            order = list(repo.commits)
            distance = order.index(head) - order.index(base_commit)
            answer = "identical" if distance == 0 else "behind" if distance < 0 else "ahead"
        return httpx.Response(
            200,
            json={
                "status": answer,
                "base_commit": {"sha": base_commit},
                "ahead_by": 1 if answer in ("ahead", "diverged") else 0,
                "behind_by": 1 if answer in ("behind", "diverged") else 0,
                "commits": [],
                "files": [],
            },
        )


@pytest.fixture
def github():
    fake = SecurityFakeGitHub()
    yield fake
    assert not fake.forbidden_requests, (
        "the import reached outside https GETs to api.github.com and "
        f"raw.githubusercontent.com: {[r.url for r in fake.forbidden_requests]}"
    )


@pytest.fixture(autouse=True)
def fresh_import_budget():
    """No test spends another test's import budget."""
    from app.services.skills import import_service

    reset = getattr(import_service, BUDGET_RESET_HOOK, None)
    if reset is not None:
        reset()
    yield
    if reset is not None:
        reset()


# --- the pooled harness -------------------------------------------------------


@pytest_asyncio.fixture
async def pooled_engine(tmp_path, monkeypatch):
    """A SQLite file behind a real queue pool: every session checks out its
    own connection, so `pool.checkedout()` says who holds one."""
    engine = create_async_engine(
        f"sqlite+aiosqlite:///{tmp_path / 'skx6-security.db'}",
        poolclass=AsyncAdaptedQueuePool,
        pool_size=8,
        max_overflow=8,
    )

    @event.listens_for(engine.sync_engine, "connect")
    def _enable_sqlite_fk(dbapi_connection, _connection_record):
        cursor = dbapi_connection.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
    # The real `get_db` opens its sessions from here: one per request,
    # committed at the end, as in production.
    monkeypatch.setattr(
        database,
        "async_session",
        async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False),
    )
    yield engine
    await engine.dispose()


def connections_checked_out(engine) -> int:
    return engine.sync_engine.pool.checkedout()


@pytest_asyncio.fixture
async def pooled_people(pooled_engine) -> dict[str, Credential]:
    """An owner and a member of workspace `default`, committed."""
    credentials = {}
    async with database.async_session() as db:
        owner_user = User(email="owner-skx6-pooled@valaris.dev", name="owner")
        member_user = User(email="member-skx6-pooled@valaris.dev", name="member")
        db.add_all([owner_user, member_user])
        await db.flush()
        workspace = Workspace(name="Default", slug="default", created_by=owner_user.id)
        db.add(workspace)
        await db.flush()
        db.add_all(
            [
                WorkspaceMember(
                    workspace_id=workspace.id, user_id=owner_user.id, role=WorkspaceRole.owner
                ),
                WorkspaceMember(
                    workspace_id=workspace.id, user_id=member_user.id, role=WorkspaceRole.member
                ),
            ]
        )
        await db.commit()
        credentials = {"owner": session_of(owner_user), "member": session_of(member_user)}
    return credentials


@pytest_asyncio.fixture
async def pooled_client(pooled_engine, github: SecurityFakeGitHub) -> AsyncClient:
    """No `get_db` override. A crash answers 500 instead of raising, so
    several requests can be gathered and then looked at one by one."""
    app = create_app()
    github.install(app)
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        ac.github = github
        yield ac


# --- the shared-session harness, answering 500 instead of raising -------------


@pytest_asyncio.fixture
async def quiet_import_client(
    http_app_factory, db_session: AsyncSession, github: SecurityFakeGitHub
) -> AsyncClient:
    """`import_client` whose crashes arrive as the 500 a caller would get, so
    a test can say which status it wanted instead."""
    from app.database import get_db

    app = http_app_factory()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    github.install(app)
    transport = ASGITransport(app=app, raise_app_exceptions=False)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        ac.github = github
        yield ac
