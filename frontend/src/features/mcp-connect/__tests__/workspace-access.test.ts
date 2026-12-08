// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api-error";
import {
  accessibleWorkspace,
  refusedWriteScope,
  selectionFromConnection,
  selectionGap,
  workspaceChoices,
  type AccessibleWorkspace,
} from "../workspace-access";

const ALPHA: AccessibleWorkspace = {
  id: "ws-alpha",
  name: "Alpha",
  canWrite: true,
  boards: [
    { id: "board-a1", name: "A1" },
    { id: "board-a2", name: "A2" },
  ],
};
const BETA: AccessibleWorkspace = { id: "ws-beta", name: "Beta", canWrite: false, boards: [{ id: "board-b1", name: "B1" }] };

describe("selectionGap", () => {
  it("asks for a workspace when none is ticked", () => {
    expect(selectionGap([ALPHA, BETA], new Map())).toEqual({ kind: "noWorkspace" });
  });

  it("names the first ticked workspace that has neither All boards nor a board", () => {
    const selection = new Map([
      ["ws-alpha", { allBoards: false, boardIds: new Set(["board-a1"]) }],
      ["ws-beta", { allBoards: false, boardIds: new Set<string>() }],
    ]);
    expect(selectionGap([ALPHA, BETA], selection)).toEqual({ kind: "noBoards", workspace: BETA });
  });

  it("ignores ticked boards that no longer exist", () => {
    const selection = new Map([["ws-alpha", { allBoards: false, boardIds: new Set(["board-gone"]) }]]);
    expect(selectionGap([ALPHA], selection)).toEqual({ kind: "noBoards", workspace: ALPHA });
  });

  it("is complete when every ticked workspace has All boards or a board", () => {
    const selection = new Map([
      ["ws-alpha", { allBoards: true, boardIds: new Set<string>() }],
      ["ws-beta", { allBoards: false, boardIds: new Set(["board-b1"]) }],
    ]);
    expect(selectionGap([ALPHA, BETA], selection)).toBeNull();
  });
});

describe("workspaceChoices", () => {
  it("sends each ticked workspace once, in list order, with existing boards only", () => {
    const selection = new Map([
      ["ws-beta", { allBoards: true, boardIds: new Set(["board-b1"]) }],
      ["ws-alpha", { allBoards: false, boardIds: new Set(["board-a2", "board-gone", "board-a1"]) }],
      ["ws-unknown", { allBoards: true, boardIds: new Set<string>() }],
    ]);
    expect(workspaceChoices([ALPHA, BETA], selection)).toEqual([
      { workspace_id: "ws-alpha", all_boards: false, board_ids: ["board-a1", "board-a2"] },
      { workspace_id: "ws-beta", all_boards: true, board_ids: [] },
    ]);
  });

  it("puts the given first workspace first, so the connection keeps it as its main one", () => {
    const selection = new Map([
      ["ws-alpha", { allBoards: true, boardIds: new Set<string>() }],
      ["ws-beta", { allBoards: true, boardIds: new Set<string>() }],
    ]);
    expect(workspaceChoices([ALPHA, BETA], selection, "ws-beta").map(({ workspace_id }) => workspace_id)).toEqual([
      "ws-beta",
      "ws-alpha",
    ]);
    expect(workspaceChoices([ALPHA, BETA], selection, "ws-unticked").map(({ workspace_id }) => workspace_id)).toEqual([
      "ws-alpha",
      "ws-beta",
    ]);
  });
});

describe("reading what the server sends", () => {
  it("reads can_write, and can_write_notes from a server that predates it", () => {
    const workspace = { id: "w", slug: "w", name: "W", role: "member", can_write_notes: false, boards: [] };
    expect(accessibleWorkspace(workspace).canWrite).toBe(false);
    expect(accessibleWorkspace({ ...workspace, can_write: true }).canWrite).toBe(true);
  });

  it("turns a connection's workspaces into a selection", () => {
    expect(
      selectionFromConnection([
        { id: "ws-alpha", slug: "alpha", name: "Alpha", all_boards: false, boards: [{ id: "board-a1", name: "A1" }], can_write: true },
        { id: "ws-beta", slug: "beta", name: "Beta", all_boards: true, boards: [], can_write: false },
      ]),
    ).toEqual(
      new Map([
        ["ws-alpha", { allBoards: false, boardIds: new Set(["board-a1"]) }],
        ["ws-beta", { allBoards: true, boardIds: new Set() }],
      ]),
    );
  });
});

describe("refusedWriteScope", () => {
  const refusal = (params: Record<string, unknown> = {}) =>
    new ApiError("refused", 403, null, { errorCode: "mcp_scope_not_allowed_for_role", errorParams: params });

  it("uses the scope the server names", () => {
    expect(refusedWriteScope(refusal({ scope: "notes:write" }), ["boards:read", "notes:write", "cards:write"])).toBe(
      "notes:write",
    );
    expect(refusedWriteScope(refusal({ scope: "cards:write" }), ["boards:read", "notes:write", "cards:write"])).toBe(
      "cards:write",
    );
  });

  it("otherwise blames card changes when they were asked for, and notes when they were not", () => {
    expect(refusedWriteScope(refusal(), ["boards:read", "notes:write", "cards:write"])).toBe("cards:write");
    expect(refusedWriteScope(refusal(), ["boards:read", "notes:write"])).toBe("notes:write");
  });
});
