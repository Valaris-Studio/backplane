// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface ApiKey {
  id: string;
  name: string;
  key_prefix: string;
  created_at: string;
  // Null until the key's first authenticated call. The MCP connection wizard
  // reads this to decide whether a user still needs to be walked through the
  // connection or has already made it.
  last_used_at: string | null;
  // Optional because an older backend omits them. A seen_at with a null
  // version means an MCP server too old to report its version.
  mcp_server_version?: string | null;
  mcp_server_seen_at?: string | null;
  // Set only for a personal key whose MCP server is behind the recommendation.
  mcp_update?: McpUpdateNotice | null;
}

export interface McpUpdateNotice {
  running_version: string | null;
  recommended_version: string;
  // English and agent-facing; the UI composes its own copy.
  message: string;
}

export interface ApiKeyCreated extends ApiKey {
  raw_key: string;
}
