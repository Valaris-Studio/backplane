# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""One fresh default MCP connection to the caller's local briefing fixture."""

import asyncio
import json
import sys
from pathlib import Path

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def main():
    fixture = json.load(sys.stdin)
    params = StdioServerParameters(
        command=str(Path(sys.executable).with_name("backplane-mcp")),
        env={"VALARIS_API_URL": fixture["url"], "VALARIS_API_KEY": fixture["key"]},
    )
    async with stdio_client(params) as streams, ClientSession(*streams) as session:
        await session.initialize()
        listed = {tool.name for tool in (await session.list_tools()).tools}
        assert "get_my_briefing" in listed, "briefing missing from the fresh default hand"

        async def call(tool, arguments):
            reply = await session.call_tool(tool, arguments)
            return json.loads(reply.content[0].text)

        window = {"start": "2026-12-07T00:00:00Z", "end": "2026-12-08T00:00:00Z"}
        result = {"briefing": await call("get_my_briefing", window)}
        if fixture["drill"]:
            result["note"] = await call("get_note", fixture["note"])
            first = await call(
                "get_my_briefing",
                {**window, "workspace": "default", "section": "changes", "limit": 1},
            )
            result["first"] = first["changes"]
            result["second"] = (
                await call(
                    "get_my_briefing",
                    {
                        **window,
                        "workspace": "default",
                        "section": "changes",
                        "limit": 1,
                        "cursor": first["changes"]["next_cursor"],
                    },
                )
            )["changes"]
            result["empty"] = (
                await call(
                    "get_my_briefing",
                    {
                        "start": "2000-01-01T00:00:00Z",
                        "end": "2000-01-02T00:00:00Z",
                        "section": "changes",
                    },
                )
            )["changes"]
        print(json.dumps(result))


asyncio.run(main())
