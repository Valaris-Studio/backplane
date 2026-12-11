// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// authorized: the person consented and the agent has not collected its tokens
// yet. connected: the agent holds live tokens. expired: it let them lapse, so
// the person signs in again from the agent. revoked: ended.
export type McpConnectionStatus = "authorized" | "connected" | "expired" | "revoked";

export interface McpConnectionBoard {
  id: string;
  name: string;
}

// One workspace a connection reaches. all_boards: every board in it, including
// boards created later; boards is then empty.
export interface McpConnectionWorkspaceAccess {
  id: string;
  slug: string;
  name: string;
  all_boards: boolean;
  boards: McpConnectionBoard[];
  // Whether the person's CURRENT role there allows writing (notes and cards).
  can_write: boolean;
}

export interface McpConnection {
  id: string;
  // The agent's own claims: unverified, and either may be missing.
  client: { client_id: string; name: string | null; uri: string | null };
  // The connection's primary workspace, its explicit boards and whether the
  // person may write there. Kept by the server for clients that predate
  // `workspaces`; read `connectionWorkspaces()` instead.
  workspace: { id: string; slug: string; name: string };
  boards: McpConnectionBoard[];
  can_write_notes: boolean;
  // Absent from servers older than several-workspace connections.
  workspaces?: McpConnectionWorkspaceAccess[];
  // Granted for the whole connection; each workspace's role decides whether a
  // write scope is in effect there.
  scopes: string[];
  status: McpConnectionStatus;
  created_at: string;
  last_used_at: string | null;
  // Set by the connection's first successful read of a board it was granted.
  // The only evidence that the agent really works.
  first_board_read_at: string | null;
  revoked_at: string | null;
}

// all_boards and board_ids exclude each other: all_boards sends no boards.
export interface McpWorkspaceChoice {
  workspace_id: string;
  all_boards: boolean;
  board_ids: string[];
}

export interface McpConnectionChange {
  workspaces: McpWorkspaceChoice[];
  scopes: string[];
}

// A workspace the person may grant, with every board in it. Same shape on the
// consent request and on GET /me/mcp-connections/choices.
export interface McpGrantableWorkspace {
  id: string;
  slug: string;
  name: string;
  role: string;
  // Absent from servers older than card writes; can_write_notes then decides.
  can_write?: boolean;
  can_write_notes: boolean;
  boards: { id: string; name: string; slug: string }[];
}
