# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""get_server_info reports the update check, when the process started and the
toolsets environment it started with, so an agent can tell "the client launched
a different definition" apart from "startup ignored my config"."""
from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from unittest.mock import AsyncMock

import anyio
import pytest

import valaris_mcp.server as server_module
from valaris_mcp.allowlist import ALLOWLIST_ENV
from valaris_mcp.hand import HandState
from valaris_mcp.server import AppContext, app_lifespan
from valaris_mcp.tools.server_info import enable_toolsets, get_server_info
from valaris_mcp.toolsets import TOOLSETS_ENV, StartupToolsets, read_startup_toolsets, resolve_hand
from valaris_mcp.update_check import HOSTED_SKIP_REASON, UpdateCheck

from .conftest import make_ctx
from .test_update_notice import UPDATE, _me_client, _settled_check, _status_error

pytestmark = pytest.mark.anyio

DASHES = ("\u2014", "\u2013")


async def _server_info(ctx) -> dict:
    return json.loads(await get_server_info(ctx=ctx))


def _app(ctx) -> AppContext:
    return ctx.request_context.lifespan_context


# ---------- update ----------


async def test_get_server_info_reports_an_available_update(ctx):
    async with _settled_check() as check:
        _app(ctx).update_check = check
        info = await _server_info(ctx)
    assert info["update"] == {"status": "available", **UPDATE}


async def test_get_server_info_reports_a_current_install(ctx):
    async with _settled_check({"id": "u-1", "mcp_update": None}) as check:
        _app(ctx).update_check = check
        info = await _server_info(ctx)
    assert info["update"] == {"status": "current"}


async def test_get_server_info_reports_a_failed_check_as_unknown_with_its_reason(ctx):
    check = UpdateCheck(_me_client(failure=_status_error(401)))
    async with check.running():
        _app(ctx).update_check = check
        info = await _server_info(ctx)
    assert info["update"]["status"] == "unknown"
    assert "401" in info["update"]["reason"]
    assert set(info["update"]) == {"status", "reason"}


async def test_get_server_info_reports_a_hosted_server_as_unknown(ctx):
    check = UpdateCheck(_me_client(), skip_reason=HOSTED_SKIP_REASON)
    async with check.running():
        _app(ctx).update_check = check
        info = await _server_info(ctx)
    assert info["update"] == {"status": "unknown", "reason": HOSTED_SKIP_REASON}


async def test_get_server_info_as_the_first_call_waits_briefly_for_the_check(ctx):
    client = AsyncMock()

    async def slow_me(_path, **_kwargs):
        await anyio.sleep(0.05)
        return {"id": "u-1", "mcp_update": UPDATE}

    client.get.side_effect = slow_me
    check = UpdateCheck(client)
    async with check.running():
        _app(ctx).update_check = check
        info = await _server_info(ctx)
    assert info["update"]["status"] == "available"


async def test_get_server_info_outside_a_session_reports_unknown_at_once(ctx):
    with anyio.fail_after(1):
        info = await _server_info(ctx)
    assert info["update"]["status"] == "unknown"
    assert info["update"]["reason"]


# ---------- process start ----------


async def test_get_server_info_reports_the_process_start_in_utc(ctx):
    first, second = await _server_info(ctx), await _server_info(ctx)
    started = datetime.fromisoformat(first["process_started_at"])
    assert started.utcoffset() == timedelta(0)
    assert started <= datetime.now(UTC)
    assert first["process_started_at"] == second["process_started_at"]
    assert started == server_module.PROCESS_STARTED_AT.replace(microsecond=0)


# ---------- toolsets.startup ----------


async def test_get_server_info_reports_the_startup_toolsets_env_verbatim(ctx):
    _app(ctx).startup_toolsets = StartupToolsets(" default , cards ", False)
    info = await _server_info(ctx)
    assert info["toolsets"]["startup"] == {
        "env_var": "VALARIS_MCP_TOOLSETS",
        "value": " default , cards ",
        "allowlist_set": False,
    }


async def test_get_server_info_reports_an_unset_startup_toolsets_as_null(ctx):
    _app(ctx).startup_toolsets = StartupToolsets(None, True)
    info = await _server_info(ctx)
    assert info["toolsets"]["startup"] == {
        "env_var": TOOLSETS_ENV,
        "value": None,
        "allowlist_set": True,
    }


def test_read_startup_toolsets_keeps_the_raw_value_and_any_allowlist_presence(monkeypatch):
    monkeypatch.setenv(TOOLSETS_ENV, " default , cards ")
    monkeypatch.setenv(ALLOWLIST_ENV, "")
    assert read_startup_toolsets() == StartupToolsets(" default , cards ", True)

    monkeypatch.delenv(TOOLSETS_ENV)
    monkeypatch.delenv(ALLOWLIST_ENV)
    assert read_startup_toolsets() == StartupToolsets(None, False)


def test_the_startup_snapshot_is_taken_once_and_not_reread(monkeypatch):
    snapshot = server_module.STARTUP_TOOLSETS
    monkeypatch.setenv(TOOLSETS_ENV, "a-value-set-after-start")
    assert server_module.STARTUP_TOOLSETS is snapshot
    assert AppContext(client=AsyncMock(), recorder=AsyncMock()).startup_toolsets is snapshot


async def test_the_lifespan_hands_every_session_the_process_snapshot(monkeypatch):
    snapshot = StartupToolsets("cards", False)
    monkeypatch.setattr(server_module, "STARTUP_TOOLSETS", snapshot)
    monkeypatch.setattr(server_module, "ValarisClient", lambda: AsyncMock())
    monkeypatch.setenv(TOOLSETS_ENV, "default")
    monkeypatch.delenv(ALLOWLIST_ENV, raising=False)
    from mcp.server.fastmcp import FastMCP

    async with app_lifespan(FastMCP("startup-snapshot-test")) as app:
        assert app.startup_toolsets is snapshot


async def test_enable_toolsets_widening_leaves_the_startup_value_unchanged(mock_client):
    ctx = make_ctx(mock_client, HandState(["cards"], resolve_hand(["cards"]), None))
    _app(ctx).startup_toolsets = StartupToolsets("cards", False)

    await enable_toolsets(["skills"], ctx=ctx)
    info = await _server_info(ctx)

    assert "skills" in info["toolsets"]["loaded"]
    assert info["toolsets"]["startup"]["value"] == "cards"


# ---------- hints ----------


async def test_the_toolsets_hint_explains_a_startup_value_that_differs_from_the_config(ctx):
    hint = (await _server_info(ctx))["toolsets"]["hint"]
    for phrase in (
        "toolsets.startup.value",
        "not launched from that file",
        "same server name",
        "local-scope",
        "`claude mcp get <name>`",
        "started before the edit",
        "restart",
    ):
        assert phrase in hint, phrase
    assert not any(dash in hint for dash in DASHES)


async def test_the_enable_toolsets_hint_puts_restart_env_into_the_definition_in_use(mock_client):
    ctx = make_ctx(mock_client, HandState(["cards"], resolve_hand(["cards"]), None))
    hint = json.loads(await enable_toolsets(["skills"], ctx=ctx))["_hint"]
    for phrase in ("definition that launches this server", "same server name", "`claude mcp get <name>`"):
        assert phrase in hint, phrase
    assert not any(dash in hint for dash in DASHES)
