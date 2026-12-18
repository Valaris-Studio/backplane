// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// The English-only text a person pastes to their coding agent to update the
// Backplane MCP server behind one of their keys. Deliberately NOT translated,
// like the connection handoff in agent-handoff.ts: the reader is the agent.

// The first backplane-mcp release that reports its version; anything running
// without a reported version is older than this.
const FIRST_VERSION_REPORTING_RELEASE = "0.10.5";

interface McpUpdatePromptInput {
  keyName: string;
  keyPrefix: string;
  runningVersion: string | null;
  recommendedVersion: string;
}

export function composeMcpUpdatePrompt({
  keyName,
  keyPrefix,
  runningVersion,
  recommendedVersion,
}: McpUpdatePromptInput): string {
  // Built directly, never through the wizard's unpinned fallback: this text
  // exists to move an install to a pin. Callers only offer it for a release.
  const packageSpec = `backplane-mcp==${recommendedVersion}`;
  const running = runningVersion
    ? `backplane-mcp ${runningVersion}`
    : `a backplane-mcp older than ${FIRST_VERSION_REPORTING_RELEASE}`;
  return [
    "Update the Backplane MCP server for me.",
    "",
    `The MCP server that uses my Backplane API key "${keyName}" runs ${running}. This Backplane recommends ${recommendedVersion}.`,
    "",
    `1. Find the MCP client configuration that launches that server: the entry whose VALARIS_API_KEY starts with ${keyPrefix}. When two definitions share a server name, the client launches only one of them, so change the one in use: \`claude mcp get <name>\` (Claude Code) or \`codex mcp get <name>\` (Codex) shows it.`,
    `2. In that entry, replace only the backplane-mcp package argument (with or without a version) with ${packageSpec} and keep any other arguments. A plain uvx entry's args become ${JSON.stringify([packageSpec])}. For an installed package, install ${packageSpec}.`,
    "3. Change nothing else: keep every environment variable, VALARIS_MCP_TOOLSETS and any allowlist exactly as they are.",
    "",
    `Then tell me to restart or reconnect the MCP server, start a new session, and ask the agent there to call \`get_server_info\` and confirm that its version is ${recommendedVersion}.`,
  ].join("\n");
}
