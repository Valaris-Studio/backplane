# Copyright (c) 2026 Valaris Studio
# SPDX-License-Identifier: AGPL-3.0-or-later

WEBHOOK_TOOLS = frozenset({
    "create_webhook", "get_webhook", "list_webhooks", "update_webhook", "delete_webhook",
})


def is_webhook_tool(name: str) -> bool:
    # MCP uses the bare name; execution reporters also use the product server aliases.
    server, separator, tool = name.rpartition("__")
    if separator and server not in {"mcp__valaris", "mcp__backplane"}:
        return False
    return tool in WEBHOOK_TOOLS


def is_webhook_mcp_session(action: str, input_summary: str, tools_used: list[str] | None) -> bool:
    if action != "mcp_session":
        return False
    if tools_used and len(tools_used) == 1 and is_webhook_tool(tools_used[0]):
        return True
    # The legacy MCP recorder identifies its tool at start, before PATCH sets tools_used.
    prefix = "MCP tool call '"
    if not input_summary.startswith(prefix):
        return False
    tool, separator, _ = input_summary[len(prefix):].partition("' in workspace '")
    return bool(separator) and is_webhook_tool(tool)
