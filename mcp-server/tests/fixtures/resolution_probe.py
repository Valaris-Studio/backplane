# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

"""Run one fresh stdio client using the installed MCP entry point and synthetic key."""

import asyncio
import json
import sys
from pathlib import Path
from urllib.parse import urlparse

from mcp import ClientSession, StdioServerParameters
from mcp.client.stdio import stdio_client


async def main():
    fixture = json.load(sys.stdin)
    assert urlparse(fixture["url"]).hostname == "127.0.0.1"
    params = StdioServerParameters(
        command=str(Path(sys.executable).with_name("backplane-mcp")),
        env={"VALARIS_API_KEY": fixture["key"], "VALARIS_API_URL": fixture["url"]},
    )
    async with stdio_client(params) as streams, ClientSession(*streams) as session:
        await session.initialize()
        catalog = {tool.name for tool in (await session.list_tools()).tools}
        replies = []
        for name, arguments in fixture["calls"]:
            assert name in catalog, f"Default personal tool missing: {name}"
            result = await session.call_tool(name, arguments)
            reply = json.loads(result.content[0].text)
            assert not result.isError or reply.get("error") is True
            replies.append(reply)
        print(json.dumps(replies))


asyncio.run(main())
