// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Commands are technical identifiers: shown and copied exactly, never
// translated. The URL is always the one the server publishes.

export const REMOTE_SERVER_NAME = "backplane";

export const REMOTE_AGENTS = ["codex-cli", "codex-app", "claude-code", "claude-apps", "claude-mobile"] as const;
export type RemoteAgent = (typeof REMOTE_AGENTS)[number];
export const DEFAULT_REMOTE_AGENT: RemoteAgent = "codex-cli";

export function codexAddCommand(remoteMcpUrl: string): string {
  return `codex mcp add ${REMOTE_SERVER_NAME} --url ${remoteMcpUrl}`;
}

export const CODEX_LOGIN_COMMAND = `codex mcp login ${REMOTE_SERVER_NAME}`;

export function claudeCodeAddCommand(remoteMcpUrl: string): string {
  return `claude mcp add --transport http ${REMOTE_SERVER_NAME} ${remoteMcpUrl}`;
}

export const CLAUDE_CODE_MCP_COMMAND = "/mcp";
