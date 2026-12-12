# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The update check and its one-time notice.

The Backplane instance, not PyPI, says which backplane-mcp it recommends: GET
/me carries `mcp_update` when this install is behind. The server asks once per
session, in the background, after the first tool call; it never delays or fails
a call. The first successful result after the answer arrives carries one extra
text block, once, unless a runner launched the server, the tool is private, or
the tool's own body already carries the notice (whoami, get_server_info).
"""
from __future__ import annotations

import contextlib
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import anyio
import httpx
import pytest
from anyio import wait_all_tasks_blocked
from mcp.server.fastmcp import FastMCP
from mcp.shared.context import RequestContext
from mcp.shared.memory import create_connected_server_and_client_session
from mcp.types import CallToolResult, TextContent

import valaris_mcp.server as server_module
from valaris_mcp.allowlist import ALLOWLIST_ENV
from valaris_mcp.catalog import TOOL_META
from valaris_mcp.client import MCP_VERSION_HEADER, current_invocation_id
from valaris_mcp.remote import RemoteSettings, build_remote_server
from valaris_mcp.results import result_text
from valaris_mcp.server import app_lifespan, install_tracking
from valaris_mcp.toolsets import TOOLSETS_ENV, StartupToolsets
from valaris_mcp.update_check import (
    HOSTED_SKIP_REASON,
    NOTICE_PREFIX,
    UpdateCheck,
    install_update_notice,
)

from .test_remote_resource import (
    ADA_TOKEN,
    API_URL,
    HEADERS,
    PUBLIC_URL,
    SERVICE_SECRET,
    FakeBackend,
)
from .test_remote_resource import (
    call_tool as remote_call_tool,
)

pytestmark = pytest.mark.anyio

UPDATE = {
    "running_version": "0.10.4",
    "recommended_version": "0.10.6",
    "message": (
        "Backplane MCP 0.10.4 is running; this Backplane recommends 0.10.6. "
        "Tell the person about this update."
    ),
}
PROFILE = {"id": "u-1", "email": "person@example.test", "name": "Person", "mcp_update": UPDATE}
NOTICE = f"{NOTICE_PREFIX} {UPDATE['message']}"
TOOL_TEXT = '{"ok": true}'
PRIVATE_TOOLS = sorted(name for name, meta in TOOL_META.items() if meta.private)


def _me_client(profile=PROFILE, *, failure: BaseException | None = None, hang: bool = False):
    client = AsyncMock()

    async def get(path, **_kwargs):
        assert path == "/me"
        if hang:
            await anyio.sleep_forever()
        if failure is not None:
            raise failure
        return profile

    client.get.side_effect = get
    return client


def _status_error(code: int) -> httpx.HTTPStatusError:
    request = httpx.Request("GET", "http://backend/api/me")
    return httpx.HTTPStatusError(
        f"{code}", request=request, response=httpx.Response(code, request=request)
    )


@contextlib.asynccontextmanager
async def _settled_check(profile=PROFILE, **kwargs):
    check = UpdateCheck(_me_client(profile), **kwargs)
    async with check.running():
        await check.report(wait=1)
        yield check


def _content(text: str = TOOL_TEXT) -> list[TextContent]:
    return [TextContent(type="text", text=text)]


def _texts(result) -> list[str]:
    if isinstance(result, CallToolResult):
        result = result.content
    if isinstance(result, tuple):
        result = result[0]
    return [block.text for block in result]


class _FakeToolManager:
    def __init__(self, call_tool):
        self.call_tool = call_tool


class _FakeServer:
    def __init__(self, call_tool):
        self._tool_manager = _FakeToolManager(call_tool)


@contextlib.contextmanager
def _request_carrying(**lifespan_fields):
    from mcp.server.lowlevel.server import request_ctx

    token = request_ctx.set(
        RequestContext(
            request_id=1,
            meta=None,
            session=AsyncMock(),
            lifespan_context=SimpleNamespace(**lifespan_fields),
        )
    )
    try:
        yield
    finally:
        request_ctx.reset(token)


# ---------- the check: when it runs and what it concludes ----------


async def test_the_check_never_fetches_before_a_tool_call_asks_for_it():
    client = _me_client()
    check = UpdateCheck(client)
    async with check.running():
        await wait_all_tasks_blocked()
    client.get.assert_not_awaited()


async def test_the_check_fetches_me_once_however_often_it_is_asked():
    client = _me_client()
    check = UpdateCheck(client)
    async with check.running():
        for _ in range(3):
            check.request()
        await check.report(wait=1)
        check.request()
        await wait_all_tasks_blocked()
        await check.report(wait=1)
    client.get.assert_awaited_once_with("/me")


async def test_a_profile_carrying_a_notice_means_an_update_is_available():
    async with _settled_check() as check:
        assert await check.report(wait=0) == {"status": "available", **UPDATE}


async def test_an_older_server_that_could_not_report_keeps_a_null_running_version():
    profile = {**PROFILE, "mcp_update": {**UPDATE, "running_version": None}}
    async with _settled_check(profile) as check:
        report = await check.report(wait=0)
    assert report["status"] == "available"
    assert report["running_version"] is None


@pytest.mark.parametrize(
    "profile",
    [{"id": "u-1"}, {"id": "u-1", "mcp_update": None}],
    ids=["backend-predates-the-field", "null-notice"],
)
async def test_a_profile_without_a_notice_means_current(profile):
    async with _settled_check(profile) as check:
        assert await check.report(wait=0) == {"status": "current"}


@pytest.mark.parametrize(
    "failure,words",
    [
        (_status_error(401), "401"),
        (_status_error(403), "403"),
        (_status_error(503), "503"),
        (httpx.ConnectError("connection refused"), "could not be reached"),
        (RuntimeError("anything else"), "failed"),
    ],
)
async def test_a_failed_check_is_unknown_with_a_short_reason(failure, words):
    check = UpdateCheck(_me_client(failure=failure))
    async with check.running():
        report = await check.report(wait=1)
    assert report["status"] == "unknown"
    assert words in report["reason"]
    assert len(report["reason"]) <= 120


@pytest.mark.parametrize(
    "profile",
    [["not", "a", "profile"], {"mcp_update": "text"}, {"mcp_update": {"recommended_version": "0.10.6"}}],
    ids=["not-an-object", "notice-not-an-object", "notice-without-message"],
)
async def test_an_unreadable_answer_is_unknown(profile):
    async with _settled_check(profile) as check:
        report = await check.report(wait=0)
    assert report["status"] == "unknown"
    assert report["reason"]


async def test_a_check_that_outlasts_its_timeout_is_unknown():
    check = UpdateCheck(_me_client(hang=True), check_timeout=0.05)
    with anyio.fail_after(2):
        async with check.running():
            check.request()
            report = await check.report(wait=1)
    assert report["status"] == "unknown"
    assert "in time" in report["reason"]


async def test_report_waits_only_briefly_for_a_check_still_in_flight():
    check = UpdateCheck(_me_client(hang=True))
    with anyio.fail_after(2):
        async with check.running():
            report = await check.report(wait=0.05)
    assert report["status"] == "unknown"
    assert "not finished" in report["reason"]


async def test_report_outside_a_running_session_answers_at_once_without_fetching():
    client = _me_client()
    check = UpdateCheck(client)
    with anyio.fail_after(0.5):
        report = await check.report(wait=5)
    assert report["status"] == "unknown"
    client.get.assert_not_awaited()


async def test_a_hosted_server_never_checks_and_says_its_operator_updates_it():
    client = _me_client()
    check = UpdateCheck(client, skip_reason=HOSTED_SKIP_REASON)
    async with check.running():
        check.request()
        await wait_all_tasks_blocked()
        report = await check.report(wait=0.5)
    assert report == {"status": "unknown", "reason": HOSTED_SKIP_REASON}
    assert "operator" in HOSTED_SKIP_REASON
    client.get.assert_not_awaited()


async def test_ending_the_session_mid_check_leaves_no_task_behind():
    started, cancelled = anyio.Event(), []

    async def get(_path, **_kwargs):
        started.set()
        try:
            await anyio.sleep_forever()
        finally:
            cancelled.append(True)

    client = AsyncMock()
    client.get.side_effect = get
    check = UpdateCheck(client)
    with anyio.fail_after(1):
        async with check.running():
            check.request()
            await started.wait()
    assert cancelled == [True]


async def test_the_sessions_own_exception_leaves_running_unwrapped():
    check = UpdateCheck(_me_client())
    with pytest.raises(RuntimeError, match="session failed"):
        async with check.running():
            raise RuntimeError("session failed")


async def test_the_check_is_not_attributed_to_the_tool_call_that_woke_it():
    seen: list[str | None] = []

    async def get(_path, **_kwargs):
        seen.append(current_invocation_id.get())
        return PROFILE

    client = AsyncMock()
    client.get.side_effect = get
    check = UpdateCheck(client)
    async with check.running():
        token = current_invocation_id.set("invocation-of-the-tool-call")
        try:
            check.request()
            await check.report(wait=1)
        finally:
            current_invocation_id.reset(token)
    assert seen == [None]


async def test_the_notice_is_taken_once():
    async with _settled_check() as check:
        assert check.take_notice() == NOTICE
        assert check.take_notice() is None
        # get_server_info keeps reporting it after delivery.
        assert (await check.report(wait=0))["status"] == "available"


@pytest.mark.parametrize("profile", [{"id": "u-1"}, ["unreadable"]])
async def test_there_is_no_notice_unless_an_update_is_available(profile):
    async with _settled_check(profile) as check:
        assert check.take_notice() is None


def test_no_text_of_the_check_uses_an_em_or_en_dash():
    import valaris_mcp.update_check as update_check_module

    texts = [value for value in vars(update_check_module).values() if isinstance(value, str)]
    assert HOSTED_SKIP_REASON in texts and NOTICE_PREFIX in texts
    for text in texts:
        assert "\u2014" not in text and "\u2013" not in text, text


# ---------- the notice on tool results ----------


async def test_the_notice_follows_the_tools_own_content_once_per_session():
    original = AsyncMock(return_value=_content())
    server = _FakeServer(original)
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            first = await server._tool_manager.call_tool("get_board", {})
            second = await server._tool_manager.call_tool("get_board", {})
    assert _texts(first) == [TOOL_TEXT, NOTICE]
    assert _texts(second) == [TOOL_TEXT]
    assert _texts(original.return_value) == [TOOL_TEXT]


async def test_the_notice_keeps_structured_content_untouched():
    structured = {"ok": True}
    server = _FakeServer(AsyncMock(return_value=(_content(), structured)))
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            content, returned_structured = await server._tool_manager.call_tool("get_board", {})
    assert [block.text for block in content] == [TOOL_TEXT, NOTICE]
    assert returned_structured is structured


async def test_the_notice_rides_on_a_successful_call_tool_result_without_changing_it():
    native = CallToolResult(content=_content(), structuredContent={"ok": True}, isError=False)
    server = _FakeServer(AsyncMock(return_value=native))
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            result = await server._tool_manager.call_tool("get_board", {})
    assert _texts(result) == [TOOL_TEXT, NOTICE]
    assert result.isError is False
    assert result.structuredContent == {"ok": True}


@pytest.mark.parametrize(
    "failed",
    [
        CallToolResult(content=_content("Permission denied"), isError=True),
        _content('{"error": true, "status": 404, "message": "Board not found"}'),
    ],
    ids=["protocol-error", "json-error-payload"],
)
async def test_a_failed_result_never_carries_the_notice_and_the_next_success_does(failed):
    server = _FakeServer(AsyncMock(side_effect=[failed, _content()]))
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            failure = await server._tool_manager.call_tool("get_board", {})
            success = await server._tool_manager.call_tool("get_board", {})
    assert failure is failed
    assert _texts(success) == [TOOL_TEXT, NOTICE]


async def test_a_raised_call_propagates_and_leaves_the_notice_for_later():
    server = _FakeServer(AsyncMock(side_effect=[PermissionError("denied"), _content()]))
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            with pytest.raises(PermissionError):
                await server._tool_manager.call_tool("get_board", {})
            success = await server._tool_manager.call_tool("get_board", {})
    assert _texts(success) == [TOOL_TEXT, NOTICE]


@pytest.mark.parametrize("tool", PRIVATE_TOOLS)
async def test_a_private_tool_never_carries_the_notice(tool):
    server = _FakeServer(AsyncMock(return_value=_content()))
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            private = await server._tool_manager.call_tool(tool, {})
            public = await server._tool_manager.call_tool("get_board", {})
    assert _texts(private) == [TOOL_TEXT]
    assert _texts(public) == [TOOL_TEXT, NOTICE]


async def test_a_runner_launch_never_appends_the_notice_but_still_reports_it():
    server = _FakeServer(AsyncMock(return_value=_content()))
    async with _settled_check(append_notices=False) as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            results = [await server._tool_manager.call_tool("get_board", {}) for _ in range(2)]
        report = await check.report(wait=0)
    assert [_texts(result) for result in results] == [[TOOL_TEXT], [TOOL_TEXT]]
    assert report["status"] == "available"


async def test_whoami_carrying_the_notice_in_its_body_counts_as_delivered():
    whoami_body = json.dumps(PROFILE)
    server = _FakeServer(AsyncMock(side_effect=[_content(whoami_body), _content()]))
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            identity = await server._tool_manager.call_tool("whoami", {})
            following = await server._tool_manager.call_tool("get_board", {})
    assert _texts(identity) == [whoami_body]
    assert _texts(following) == [TOOL_TEXT]


async def test_whoami_without_the_notice_leaves_it_for_the_next_result():
    whoami_body = json.dumps({**PROFILE, "mcp_update": None})
    server = _FakeServer(AsyncMock(side_effect=[_content(whoami_body), _content()]))
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            identity = await server._tool_manager.call_tool("whoami", {})
            following = await server._tool_manager.call_tool("get_board", {})
    assert _texts(identity) == [whoami_body]
    assert _texts(following) == [TOOL_TEXT, NOTICE]


async def test_get_server_info_reporting_the_update_counts_as_delivered():
    info_body = json.dumps({"version": "0.10.5", "update": {"status": "available", **UPDATE}})
    server = _FakeServer(AsyncMock(side_effect=[_content(info_body), _content()]))
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            info = await server._tool_manager.call_tool("get_server_info", {})
            following = await server._tool_manager.call_tool("get_board", {})
    assert _texts(info) == [info_body]
    assert _texts(following) == [TOOL_TEXT]


async def test_get_server_info_still_waiting_on_the_check_leaves_the_notice_for_later():
    info_body = json.dumps({"update": {"status": "unknown", "reason": "not finished"}})
    server = _FakeServer(AsyncMock(side_effect=[_content(info_body), _content()]))
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            info = await server._tool_manager.call_tool("get_server_info", {})
            following = await server._tool_manager.call_tool("get_board", {})
    assert _texts(info) == [info_body]
    assert _texts(following) == [TOOL_TEXT, NOTICE]


async def test_the_recorder_summarises_the_tools_own_result_not_the_notice():
    server = _FakeServer(AsyncMock(return_value=_content()))
    recorder = MagicMock()
    recorder.begin.return_value = SimpleNamespace(id="invocation")
    async with _settled_check() as check:
        install_tracking(server, recorder)
        install_update_notice(server, check)
        with _request_carrying(recorder=recorder, update_check=check):
            result = await server._tool_manager.call_tool("get_board", {})
    recorder.finish.assert_called_once()
    assert result_text(recorder.finish.call_args.args[1]) == TOOL_TEXT
    assert _texts(result) == [TOOL_TEXT, NOTICE]


async def test_a_failing_notice_step_never_fails_the_tool_call(monkeypatch):
    def broken(self):
        raise RuntimeError("notice bookkeeping broke")

    monkeypatch.setattr(UpdateCheck, "take_notice", broken)
    original_content = _content()
    server = _FakeServer(AsyncMock(return_value=original_content))
    async with _settled_check() as check:
        install_update_notice(server, check)
        with _request_carrying(update_check=check):
            result = await server._tool_manager.call_tool("get_board", {})
    assert result is original_content


async def test_the_first_call_wakes_the_check_and_never_waits_for_it():
    started = anyio.Event()

    async def get(_path, **_kwargs):
        started.set()
        await anyio.sleep_forever()

    client = AsyncMock()
    client.get.side_effect = get
    check = UpdateCheck(client)
    server = _FakeServer(AsyncMock(return_value=_content()))
    install_update_notice(server, check)
    with anyio.fail_after(1):
        async with check.running():
            with _request_carrying(update_check=check):
                result = await server._tool_manager.call_tool("get_board", {})
            assert _texts(result) == [TOOL_TEXT]
            await started.wait()
    client.get.assert_awaited_once_with("/me")


async def test_each_session_keeps_its_own_notice_state():
    server = _FakeServer(AsyncMock(return_value=_content()))
    async with _settled_check() as session_a, _settled_check() as session_b:
        install_update_notice(server, session_a)
        with _request_carrying(update_check=session_a):
            a_first = await server._tool_manager.call_tool("get_board", {})
            a_second = await server._tool_manager.call_tool("get_board", {})
        with _request_carrying(update_check=session_b):
            b_first = await server._tool_manager.call_tool("get_board", {})
    assert _texts(a_first) == [TOOL_TEXT, NOTICE]
    assert _texts(a_second) == [TOOL_TEXT]
    assert _texts(b_first) == [TOOL_TEXT, NOTICE]


async def test_a_request_whose_session_has_no_update_check_passes_through():
    original_content = _content()
    server = _FakeServer(AsyncMock(return_value=original_content))
    async with _settled_check() as installed:
        install_update_notice(server, installed)
        with _request_carrying(recorder=MagicMock()):
            result = await server._tool_manager.call_tool("get_board", {})
        assert installed.take_notice() == NOTICE
    assert result is original_content


async def test_a_call_outside_any_request_uses_the_install_time_check():
    server = _FakeServer(AsyncMock(return_value=_content()))
    async with _settled_check() as installed:
        install_update_notice(server, installed)
        result = await server._tool_manager.call_tool("get_board", {})
    assert _texts(result) == [TOOL_TEXT, NOTICE]


async def test_install_update_notice_installs_once_per_manager():
    original = AsyncMock(return_value=_content())
    server = _FakeServer(original)
    install_update_notice(server, UpdateCheck(None))
    wrapped = server._tool_manager.call_tool
    assert wrapped is not original
    install_update_notice(server, UpdateCheck(None))
    assert server._tool_manager.call_tool is wrapped


# ---------- the production lifespan ----------


@pytest.fixture
def me_backend(monkeypatch):
    client = _me_client()
    monkeypatch.setattr(server_module, "ValarisClient", lambda: client)
    monkeypatch.delenv(TOOLSETS_ENV, raising=False)
    monkeypatch.delenv(ALLOWLIST_ENV, raising=False)
    monkeypatch.delenv("MCP_TRANSPORT", raising=False)
    monkeypatch.setattr(server_module, "STARTUP_TOOLSETS", StartupToolsets(None, False))
    return client


def _fresh_server() -> FastMCP:
    instance = FastMCP("update-notice-test", lifespan=app_lifespan)

    async def echo(text: str) -> str:
        return text

    instance.add_tool(echo)
    return instance


async def test_the_lifespan_never_fetches_me_at_process_start(me_backend):
    async with app_lifespan(_fresh_server()) as app:
        await wait_all_tasks_blocked()
        assert isinstance(app.update_check, UpdateCheck)
    me_backend.get.assert_not_awaited()


async def test_the_lifespan_skips_the_check_under_streamable_http(monkeypatch, me_backend):
    monkeypatch.setenv("MCP_TRANSPORT", "streamable-http")
    async with app_lifespan(_fresh_server()) as app:
        app.update_check.request()
        await wait_all_tasks_blocked()
        report = await app.update_check.report(wait=0.5)
    assert report == {"status": "unknown", "reason": HOSTED_SKIP_REASON}
    me_backend.get.assert_not_awaited()


async def test_a_runner_launch_reports_the_update_but_never_appends_it(monkeypatch, me_backend):
    monkeypatch.setattr(server_module, "STARTUP_TOOLSETS", StartupToolsets(None, True))
    async with app_lifespan(_fresh_server()) as app:
        assert app.update_check.append_notices is False
        report = await app.update_check.report(wait=1)
    assert report["status"] == "available"


async def test_an_interactive_launch_appends_notices(me_backend):
    async with app_lifespan(_fresh_server()) as app:
        assert app.update_check.append_notices is True


async def test_over_the_protocol_exactly_one_result_carries_the_notice_last(monkeypatch, me_backend):
    # The default hand would deny the test's own `echo` tool.
    monkeypatch.setenv(TOOLSETS_ENV, "all")
    instance = _fresh_server()
    results = []
    with anyio.fail_after(5):
        async with create_connected_server_and_client_session(instance) as session:
            results.append(await session.call_tool("echo", {"text": "call 0"}))
            await anyio.sleep(0.05)
            for index in (1, 2):
                results.append(await session.call_tool("echo", {"text": f"call {index}"}))
    carrying = [result for result in results if NOTICE in _texts(result)]
    assert len(carrying) == 1
    for index, result in enumerate(results):
        assert result.isError is False
        texts = _texts(result)
        assert texts[0] == f"call {index}"
        assert texts.count(NOTICE) <= 1
        if NOTICE in texts:
            assert texts[-1] == NOTICE
    assert [call.args for call in me_backend.get.await_args_list] == [("/me",)]


# ---------- the hosted OAuth path shows none of it ----------


class _BackendSayingUpdate(FakeBackend):
    """A backend that (wrongly) puts a notice on the delegated profile."""

    def __call__(self, request: httpx.Request) -> httpx.Response:
        response = super().__call__(request)
        if request.url.path == "/api/delegated/me" and response.status_code == 200:
            return httpx.Response(200, json={**response.json(), "mcp_update": UPDATE})
        return response


@pytest.fixture
async def remote_saying_update():
    backend = _BackendSayingUpdate()
    server = build_remote_server(
        RemoteSettings(public_url=PUBLIC_URL, api_url=API_URL, service_secret=SERVICE_SECRET),
        backend_transport=httpx.MockTransport(backend),
    )
    app = server.streamable_http_app()
    with anyio.fail_after(10):
        async with server.session_manager.run():
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app), base_url=PUBLIC_URL, headers=HEADERS
            ) as http:
                yield http, backend


async def test_the_remote_path_never_checks_never_appends_and_sends_no_version_header(
    remote_saying_update,
):
    http, backend = remote_saying_update
    results = [await remote_call_tool(http, ADA_TOKEN, "whoami", request_id) for request_id in (2, 3, 4)]
    await wait_all_tasks_blocked()

    for result in results:
        texts = [block["text"] for block in result["content"]]
        assert len(texts) == 1
        assert not texts[0].startswith(NOTICE_PREFIX)
    profile_reads = [request for request in backend.requests if request.url.path == "/api/delegated/me"]
    assert len(profile_reads) == len(results)
    assert backend.requests
    for request in backend.requests:
        assert MCP_VERSION_HEADER.lower() not in request.headers
