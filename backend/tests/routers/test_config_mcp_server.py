# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

import json
from pathlib import Path

from app.config import settings
from app.core.api_surfaces import surface_for_path

RELEASE_FILE = Path(__file__).resolve().parents[2] / "app" / "data" / "mcp_release.json"


async def test_get_mcp_server_config_defaults_to_the_release_file(client, monkeypatch):
    monkeypatch.setattr(settings, "MCP_RECOMMENDED_VERSION", "")
    shipped = json.loads(RELEASE_FILE.read_text())["recommended_version"]

    response = await client.get("/api/config/mcp-server")

    assert response.status_code == 200
    assert response.json() == {"recommended_version": shipped}


async def test_get_mcp_server_config_follows_the_setting(client, monkeypatch):
    monkeypatch.setattr(settings, "MCP_RECOMMENDED_VERSION", "0.10.5")

    response = await client.get("/api/config/mcp-server")

    assert response.json() == {"recommended_version": "0.10.5"}


async def test_get_mcp_server_config_off_recommends_nothing(client, monkeypatch):
    monkeypatch.setattr(settings, "MCP_RECOMMENDED_VERSION", "off")

    response = await client.get("/api/config/mcp-server")

    assert response.json() == {"recommended_version": None}


def test_get_mcp_server_config_is_an_internal_surface():
    assert surface_for_path("GET", "/api/config/mcp-server") == "internal"
