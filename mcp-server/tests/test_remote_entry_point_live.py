# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""The remote MCP as it is actually started: the installed
`backplane-mcp-remote` console script, on a loopback port.

In-process tests import the local server before the remote module, which hides
import-order faults that only a cold start of the real entry point shows. The
backend here is a closed port: nothing is ever authorized, which is exactly
what a client with no credential should see.
"""
from __future__ import annotations

import os
import shutil
import subprocess
import sys
from pathlib import Path

import httpx
import pytest

from tests.test_server_transport_live import (
    HOST,
    MCP_SERVER_DIR,
    _free_port,
    _log_tail,
    _stop,
    _wait_until_listening,
)

ENTRY_POINT = Path(sys.executable).with_name("backplane-mcp-remote")
if not ENTRY_POINT.exists():
    ENTRY_POINT = Path(shutil.which("backplane-mcp-remote") or ENTRY_POINT)

SERVICE_SECRET = "live-entry-point-service-secret-0123456789abcdef"
REQUEST_TIMEOUT_S = 10


def _spawn(port: int, log_path: Path, **environment: str) -> subprocess.Popen:
    env = {
        "PATH": os.environ["PATH"],
        "MCP_HOST": HOST,
        "MCP_PORT": str(port),
        "BACKPLANE_URL": f"http://localhost:{port}",
        "VALARIS_API_URL": "http://127.0.0.1:9",  # closed port: backend unreachable on purpose
        "REMOTE_MCP_SERVICE_SECRET": SERVICE_SECRET,
        **environment,
    }
    log = log_path.open("wb")
    try:
        return subprocess.Popen(
            [str(ENTRY_POINT)],
            env=env,
            cwd=str(MCP_SERVER_DIR),
            stdout=log,
            stderr=subprocess.STDOUT,
        )
    finally:
        log.close()


def test_remote_entry_point_starts_cold_and_challenges_a_client_without_a_token(tmp_path):
    assert ENTRY_POINT.exists(), f"console script not installed next to {sys.executable}"
    port = _free_port()
    log_path = tmp_path / "backplane-mcp-remote.log"
    proc = _spawn(port, log_path)
    try:
        _wait_until_listening(proc, port, log_path)
        initialize = {
            "jsonrpc": "2.0",
            "id": 1,
            "method": "initialize",
            "params": {
                "protocolVersion": "2025-06-18",
                "capabilities": {},
                "clientInfo": {"name": "live-fixture", "version": "1"},
            },
        }
        headers = {"Accept": "application/json, text/event-stream"}

        anonymous = httpx.post(
            f"http://{HOST}:{port}/mcp", json=initialize, headers=headers, timeout=REQUEST_TIMEOUT_S
        )
        with_a_token_that_cannot_be_ours = httpx.post(
            f"http://{HOST}:{port}/mcp",
            json=initialize,
            headers={**headers, "Authorization": "Bearer bpm_at_not-a-real-token"},
            timeout=REQUEST_TIMEOUT_S,
        )
        with_a_well_formed_token = httpx.post(
            f"http://{HOST}:{port}/mcp",
            json=initialize,
            headers={**headers, "Authorization": "Bearer bpm_at_" + "0" * 43},
            timeout=REQUEST_TIMEOUT_S,
        )
        metadata = httpx.get(
            f"http://{HOST}:{port}/.well-known/oauth-protected-resource/mcp",
            timeout=REQUEST_TIMEOUT_S,
        )

        assert anonymous.status_code == 401, _log_tail(log_path)
        assert (
            f'resource_metadata="http://localhost:{port}/.well-known/oauth-protected-resource/mcp"'
            in anonymous.headers["www-authenticate"]
        )
        assert with_a_token_that_cannot_be_ours.status_code == 401
        # The backend is unreachable: the token is refused, never waved through,
        # and not called invalid either, so the client keeps it and retries.
        assert with_a_well_formed_token.status_code == 503, _log_tail(log_path)
        assert with_a_well_formed_token.headers["retry-after"]
        assert "invalid_token" not in with_a_well_formed_token.headers.get("www-authenticate", "")
        assert metadata.status_code == 404
        assert SERVICE_SECRET not in _log_tail(log_path, lines=200)
    finally:
        _stop(proc)


@pytest.mark.parametrize(
    ("environment", "named_in_diagnostic"),
    [
        ({"REMOTE_MCP_SERVICE_SECRET": ""}, "REMOTE_MCP_SERVICE_SECRET"),
        ({"BACKPLANE_URL": "http://backplane.example"}, "BACKPLANE_URL"),
        ({"VALARIS_API_URL": ""}, "VALARIS_API_URL"),
    ],
)
def test_remote_entry_point_refuses_an_incomplete_environment_in_one_line(
    tmp_path, environment, named_in_diagnostic
):
    log_path = tmp_path / "backplane-mcp-remote.log"
    proc = _spawn(_free_port(), log_path, **environment)
    try:
        assert proc.wait(timeout=20) == 2
    finally:
        _stop(proc)

    output = log_path.read_text(errors="replace")
    assert output.startswith("backplane-mcp-remote: ")
    assert named_in_diagnostic in output
    assert "Traceback" not in output
    assert SERVICE_SECRET not in output
