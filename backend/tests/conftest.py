# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import hashlib
import os
import secrets
import sqlite3
import uuid
from contextlib import closing
from functools import partial

import pytest
import pytest_asyncio
from httpx import ASGITransport, AsyncClient
from sqlalchemy import URL
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool

from app import database
from app.core.auth import current_agent_id, get_current_user
from app.database import get_db
from app.models.agents.agent import Agent, AgentType  # noqa: F401
from app.models.agents.execution import AgentExecution  # noqa: F401
from app.models.agents.prompt_config import AgentPromptConfig  # noqa: F401
from app.models.agents.merge_queue import MergeQueueEntry  # noqa: F401
from app.models.agents.reservation import AgentReservation  # noqa: F401
from app.models.agents.tool_invocation import ToolInvocation  # noqa: F401
from app.models.agents.team import AgentTeam, AgentTeamMember  # noqa: F401
from app.models.approvals.approval import ApprovalRequest  # noqa: F401
from app.models.webhooks.webhook import Webhook  # noqa: F401
from app.models.alerts.alert_threshold import AlertThreshold  # noqa: F401
from app.models.api_key import ApiKey
from app.models.base import Base
from app.models.channels.channel import Channel, ChannelType
from app.models.companion import CompanionInstallation
from app.models.git.git_repo import GitProvider, GitRepo
from app.models.definitions.definition import Definition
from app.models.kanban.board import Board
from app.models.kanban.card import Card
from app.models.kanban.column import Column
from app.models.notes.note import Note
from app.models.notifications.notification import Notification  # noqa: F401
from app.models.notifications.preference import NotificationPreference  # noqa: F401
from app.models.resources.resource import Resource, ResourceType
from app.models.user import User
from app.models.workspace import Workspace, WorkspaceMember, WorkspaceRole
from app.models.workspace_config import WorkspaceConfig  # noqa: F401
from tests.http_app_pool import HttpAppPool

TEST_DB_URL = "sqlite+aiosqlite:///:memory:"


@pytest.fixture(autouse=True)
def _empty_iap_claims_cache():
    # Process-wide cache: a token verified (or mocked) in one test must not
    # skip verification in the next.
    from app.core.iap_claims_cache import clear_verified_iap_claims_cache

    clear_verified_iap_claims_cache()
    yield
    clear_verified_iap_claims_cache()


@pytest.fixture(scope="session", autouse=True)
def _integrations_token_key():
    # Generate a fresh Fernet key per test session so FernetTokenVault can
    # encrypt/decrypt without us hardcoding a key (security smell). Autouse +
    # session scope guarantees this runs before any test body reads settings.
    from cryptography.fernet import Fernet

    os.environ["INTEGRATIONS_TOKEN_KEY"] = Fernet.generate_key().decode()
    # OAuth state cookie signing — tests need a stable key so itsdangerous
    # can round-trip the cookie. GitHub OAuth client credentials are also
    # set so the start endpoint doesn't 503 in test runs that exercise it.
    os.environ.setdefault(
        "OAUTH_STATE_SIGNING_KEY", "test-oauth-state-key-deadbeef-xyz"
    )
    os.environ.setdefault("GITHUB_OAUTH_CLIENT_ID", "test-client-id")
    os.environ.setdefault("GITHUB_OAUTH_CLIENT_SECRET", "test-client-secret")
    # Off by default in code; the suite exercises the companion surfaces, and
    # tests of the off state flip it back per test.
    os.environ.setdefault("COMPANION_ENABLED", "true")
    # Like COMPANION_ENABLED: the rich-capture tests run with it on and flip
    # it off per test for the off state.
    os.environ.setdefault("RICH_CAPTURE_ENABLED", "true")
    # Re-read settings so the new env vars are picked up by anything that
    # imported settings before they were set. Mutate the EXISTING singleton
    # in place instead of rebinding `config_module.settings`: test/app modules
    # are imported at collection time (before this fixture runs) and many hold
    # a `from app.config import settings` reference — rebinding would leave two
    # divergent Settings objects alive (split-brain), an order-dependent hazard
    # under pytest-xdist.
    from app.config import Settings
    import app.config as config_module

    config_module.settings.__dict__.update(Settings().__dict__)
    yield


@pytest.fixture(scope="session")
def anyio_backend():
    return "asyncio"


def _connect_schema_copy(template_uri, *args, **kwargs):
    # sqlite3 calls its connection factory on aiosqlite's writer thread,
    # before SQLAlchemy can check out the new private connection.
    with closing(sqlite3.connect(template_uri, uri=True)) as template:
        connection = sqlite3.Connection(*args, **kwargs)
        try:
            template.backup(connection)
            # Foreign-key enforcement belongs to the connection, not the image.
            connection.execute("PRAGMA foreign_keys=ON").close()
        except BaseException:
            connection.close()
            raise
        return connection


@pytest_asyncio.fixture(scope="session", loop_scope="session")
async def sqlite_engine_factory(tmp_path_factory):
    path = tmp_path_factory.mktemp("sqlite-schema") / "template.sqlite"
    builder = create_async_engine(URL.create("sqlite+aiosqlite", database=str(path)))
    try:
        async with builder.begin() as connection:
            await connection.exec_driver_sql("PRAGMA foreign_keys=ON")
            await connection.run_sync(Base.metadata.create_all)
    finally:
        await builder.dispose()

    connection_factory = partial(_connect_schema_copy, path.as_uri() + "?mode=ro")
    return partial(
        create_async_engine,
        TEST_DB_URL,
        poolclass=StaticPool,
        connect_args={"check_same_thread": False, "factory": connection_factory},
    )


@pytest_asyncio.fixture
async def db_engine(monkeypatch, sqlite_engine_factory):
    # An earlier worker-wide StaticPool let late writes from one event loop
    # land in the next test. Each test owns its engine, connection and thread.
    engine = sqlite_engine_factory()
    try:
        # Materialize the private database during fixture setup. StaticPool
        # keeps this connection for all request and post-commit sessions.
        connection = await engine.connect()
        await connection.close()
        monkeypatch.setattr(
            database,
            "async_session",
            async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False),
        )
        yield engine
    finally:
        await engine.dispose()


@pytest_asyncio.fixture
async def db_session(db_engine):
    session_factory = async_sessionmaker(db_engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        yield session


@pytest_asyncio.fixture
async def test_user(db_session: AsyncSession) -> User:
    user = User(email="dev@valaris.dev", name="Dev User")
    db_session.add(user)
    await db_session.flush()
    return user


@pytest_asyncio.fixture
async def second_user(db_session: AsyncSession) -> User:
    user = User(email="other@valaris.dev", name="Other User")
    db_session.add(user)
    await db_session.flush()
    return user


@pytest_asyncio.fixture
async def test_workspace(db_session: AsyncSession, test_user: User) -> Workspace:
    workspace = Workspace(name="Default", slug="default", created_by=test_user.id)
    db_session.add(workspace)
    await db_session.flush()
    member = WorkspaceMember(
        workspace_id=workspace.id, user_id=test_user.id, role=WorkspaceRole.owner
    )
    db_session.add(member)
    await db_session.flush()
    return workspace


@pytest_asyncio.fixture
async def test_board(db_session: AsyncSession, test_workspace: Workspace, test_user: User) -> Board:
    board = Board(
        workspace_id=test_workspace.id,
        name="Test Board",
        slug="test-board",
        description="A test board",
        created_by=test_user.id,
    )
    db_session.add(board)
    await db_session.flush()
    return board


@pytest_asyncio.fixture
async def test_column(db_session: AsyncSession, test_board: Board) -> Column:
    column = Column(board_id=test_board.id, name="To Do", position=1024.0, color="#6b7280")
    db_session.add(column)
    await db_session.flush()
    return column


@pytest_asyncio.fixture
async def test_card(
    db_session: AsyncSession, test_board: Board, test_column: Column, test_user: User
) -> Card:
    card = Card(
        board_id=test_board.id,
        column_id=test_column.id,
        title="Test Card",
        description="A test card",
        position=1024.0,
        created_by=test_user.id,
    )
    db_session.add(card)
    await db_session.flush()
    return card


@pytest.fixture(scope="session")
def _http_app_pool():
    return HttpAppPool()


@pytest.fixture
def http_app_factory(_http_app_pool):
    """Lease distinct apps for this test's HTTP clients. Lifespan tests use create_app."""
    factory = _http_app_pool.new_test()
    try:
        yield factory
    finally:
        factory.close()


@pytest_asyncio.fixture
async def client(http_app_factory, db_session: AsyncSession, test_user: User) -> AsyncClient:
    app = http_app_factory()

    async def override_get_db():
        yield db_session

    async def override_get_current_user():
        return test_user

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_get_current_user

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


@pytest_asyncio.fixture
async def test_note(
    db_session: AsyncSession, test_workspace: Workspace, test_board: Board, test_user: User
) -> Note:
    note = Note(
        workspace_id=test_workspace.id,
        board_id=test_board.id,
        title="Test Note",
        content="Test content",
        created_by=test_user.id,
    )
    db_session.add(note)
    await db_session.flush()
    return note


@pytest_asyncio.fixture
async def test_definition(
    db_session: AsyncSession, test_workspace: Workspace, test_board: Board, test_user: User
) -> Definition:
    definition = Definition(
        board_id=test_board.id,
        workspace_id=test_workspace.id,
        scope="Build the MVP",
        content={"tech_stack": ["Python"]},
        updated_by=test_user.id,
    )
    db_session.add(definition)
    await db_session.flush()
    return definition


@pytest_asyncio.fixture
async def test_channel(
    db_session: AsyncSession, test_workspace: Workspace, test_user: User
) -> Channel:
    channel = Channel(
        workspace_id=test_workspace.id,
        name="Test Channel",
        channel_type=ChannelType.email,
        contact_value="test@valaris.dev",
        description="A test channel",
        created_by=test_user.id,
    )
    db_session.add(channel)
    await db_session.flush()
    return channel


@pytest_asyncio.fixture
async def test_git_repo(
    db_session: AsyncSession, test_workspace: Workspace, test_board: Board, test_user: User
) -> GitRepo:
    git_repo = GitRepo(
        board_id=test_board.id,
        workspace_id=test_workspace.id,
        name="Test Repo",
        slug="test-repo",
        url="https://github.com/valaris/test-repo",
        provider=GitProvider.github,
        default_branch="main",
        description="A test repository",
        added_by=test_user.id,
    )
    db_session.add(git_repo)
    await db_session.flush()
    return git_repo


@pytest_asyncio.fixture
async def test_resource(
    db_session: AsyncSession, test_workspace: Workspace, test_user: User
) -> Resource:
    resource = Resource(
        workspace_id=test_workspace.id,
        name="test-file.txt",
        resource_type=ResourceType.file,
        mime_type="text/plain",
        size_bytes=1024,
        uploaded_by=test_user.id,
        meta={},
    )
    db_session.add(resource)
    await db_session.flush()
    return resource


@pytest_asyncio.fixture
async def test_agent(db_session: AsyncSession, test_user: User) -> Agent:
    agent = Agent(
        name="test-agent",
        agent_type=AgentType.coding,
        description="A test agent",
        created_by_id=test_user.id,
        is_active=True,
    )
    db_session.add(agent)
    await db_session.flush()
    return agent


@pytest_asyncio.fixture
async def agent_client(
    http_app_factory, db_session: AsyncSession, test_user: User, test_agent: Agent
) -> AsyncClient:
    app = http_app_factory()

    async def override_get_db():
        yield db_session

    async def override_get_current_user():
        current_agent_id.set(test_agent.id)
        return test_user

    app.dependency_overrides[get_db] = override_get_db
    app.dependency_overrides[get_current_user] = override_get_current_user

    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


async def _api_key_client(http_app_factory, db_session: AsyncSession, key: ApiKey, raw_key: str):
    """No get_current_user override — the Bearer vlr_ verifier runs for real."""
    db_session.add(key)
    await db_session.flush()
    app = http_app_factory()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    transport = ASGITransport(app=app)
    return AsyncClient(
        transport=transport,
        base_url="http://test",
        headers={"Authorization": f"Bearer {raw_key}"},
    )


def _raw_api_key(user: User, name: str, installation_id: uuid.UUID | None = None):
    raw_key = "vlr_" + secrets.token_urlsafe(32)
    key = ApiKey(
        user_id=user.id,
        name=name,
        key_hash=hashlib.sha256(raw_key.encode()).hexdigest(),
        key_prefix=raw_key[:8],
        installation_id=installation_id,
    )
    return key, raw_key


@pytest_asyncio.fixture
async def installation_key_client(
    http_app_factory, db_session: AsyncSession, test_user: User
) -> AsyncClient:
    """The key a companion installation hands the agents it launches: no linked
    Agent row. Its person's full reach, except managing credentials."""
    installation = CompanionInstallation(
        owner_id=test_user.id,
        name="Laptop",
        platform="darwin",
        token_hash=hashlib.sha256(secrets.token_bytes(16)).hexdigest(),
        token_prefix="bpc_test",
    )
    db_session.add(installation)
    await db_session.flush()
    key, raw_key = _raw_api_key(test_user, "Companion · Laptop · agents", installation.id)
    async with await _api_key_client(http_app_factory, db_session, key, raw_key) as ac:
        yield ac


@pytest_asyncio.fixture
async def plain_key_client(
    http_app_factory, db_session: AsyncSession, test_user: User
) -> AsyncClient:
    """A person's own API key: no Agent, no installation — a human caller."""
    key, raw_key = _raw_api_key(test_user, "personal")
    async with await _api_key_client(http_app_factory, db_session, key, raw_key) as ac:
        yield ac


@pytest_asyncio.fixture
async def device_client(http_app_factory, db_session: AsyncSession) -> AsyncClient:
    """No credential override: device tokens and API keys are checked for real."""
    app = http_app_factory()

    async def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as ac:
        yield ac


@pytest.fixture
def content_storage(tmp_path, monkeypatch):
    """Session content bodies in a private local directory: no bucket, no
    cloud credentials."""
    from app.config import settings

    monkeypatch.setattr(settings, "LOCAL_STORAGE_DIR", str(tmp_path / "storage"))
    monkeypatch.setattr(settings, "GCS_BUCKET", "")
    return tmp_path / "storage"
