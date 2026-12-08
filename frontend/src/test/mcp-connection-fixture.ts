// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { server, http, HttpResponse } from "@/test/msw-server";
import type { McpConnection } from "@/types/mcp-connection";

export const REMOTE_MCP_URL = "https://backplane.example.com/mcp";

// The server sends both shapes: `workspaces`, and the primary workspace in the
// older `workspace`/`boards`/`can_write_notes` fields. Unless a test passes
// `workspaces`, it mirrors those older fields, as the server does for a
// single-workspace connection.
export function mcpConnection(overrides: Partial<McpConnection> = {}): McpConnection {
  const connection: McpConnection = {
    id: "conn-1",
    client: {
      client_id: "https://chatgpt.com/oauth/codex/client.json",
      name: "Codex",
      uri: "https://chatgpt.com/codex",
    },
    workspace: { id: "ws-1", slug: "acme", name: "Acme" },
    boards: [{ id: "board-1", name: "Pilot Board" }],
    scopes: ["boards:read", "offline_access"],
    can_write_notes: true,
    status: "connected",
    created_at: "2026-12-01T10:00:00Z",
    last_used_at: "2026-12-02T10:00:00Z",
    first_board_read_at: "2026-12-01T10:05:00Z",
    revoked_at: null,
    ...overrides,
  };
  return {
    ...connection,
    workspaces: overrides.workspaces ?? [
      {
        ...connection.workspace,
        all_boards: false,
        boards: connection.boards,
        can_write: connection.can_write_notes,
      },
    ],
  };
}

// A connection as a server from before several-workspace connections sends it.
export function legacyMcpConnection(overrides: Partial<McpConnection> = {}): McpConnection {
  const legacy = mcpConnection(overrides);
  delete legacy.workspaces;
  return legacy;
}

export function mockMcpConnections(connections: McpConnection[]) {
  server.use(http.get("/api/me/mcp-connections", () => HttpResponse.json(connections)));
}

export function mockAuthModes(overrides: Record<string, unknown> = {}) {
  server.use(
    http.get("/api/auth/modes", () =>
      HttpResponse.json({
        oidc_enabled: false,
        password_enabled: false,
        dev_mode: true,
        login_path: "/login",
        logout_path: "/logout",
        companion_enabled: false,
        remote_mcp_enabled: false,
        remote_mcp_url: null,
        ...overrides,
      }),
    ),
  );
}

export function mockRemoteMcpOn(url = REMOTE_MCP_URL) {
  mockAuthModes({ remote_mcp_enabled: true, remote_mcp_url: url });
}
