// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Ported from BoardView.agentStatusBar.slugRoute.test.tsx: the runner status
// moved from a bar above the columns into the board head's status line, and
// it must still be scoped by the board's UUID, never the raw route param.

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import { renderWithProviders } from "@/test/test-utils";
import type { BoardDetail } from "@/types/kanban";

const SLUG = "acme";
const ROUTE_PARAM = "board2";
const BOARD_UUID = "3d2c1b0a-9e8f-4765-a4b3-c2d1e0f9a8b7";

const agentStatusBarProps = vi.fn();
vi.mock("@/features/kanban/components/AgentStatusBar", () => ({
  AgentStatusBar: (props: { slug: string; boardId: string }) => {
    agentStatusBarProps(props);
    return null;
  },
}));

const boardState = { current: null as BoardDetail | null };
vi.mock("@/features/kanban/api/use-boards", async (importOriginal) => {
  const actual = await importOriginal<object>();
  return {
    ...actual,
    useBoard: () => ({ data: boardState.current, isLoading: false }),
  };
});
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({ role: "member", isAdmin: false, isLoading: false, isError: false }),
}));
vi.mock("@/features/kanban/api/use-board-health", () => ({
  useBoardHealth: () => ({ data: undefined }),
}));
vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useAgentMetrics: () => ({ data: [] }),
  useInFlightExecutions: () => ({ data: [] }),
}));
vi.mock("@/features/kanban/components/BoardSettingsDialog", () => ({
  BoardSettingsDialog: () => null,
}));

import { BoardLayout } from "../BoardLayout";

function makeBoard(): BoardDetail {
  return {
    id: BOARD_UUID,
    slug: ROUTE_PARAM,
    name: "Ops Board",
    description: "",
    tags: [],
    workspace_id: "ws-1",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    columns: [],
  } as BoardDetail;
}

beforeEach(() => {
  vi.clearAllMocks();
  boardState.current = makeBoard();
});

describe("BoardLayout: runner status scoped by the board's UUID on a slug route", () => {
  it("passes the board's UUID to AgentStatusBar, not the raw route param", () => {
    renderWithProviders(
      <Routes>
        <Route path="/:slug/boards/:boardId/*" element={<BoardLayout />} />
      </Routes>,
      { routerProps: { initialEntries: [`/${SLUG}/boards/${ROUTE_PARAM}/kanban`] } },
    );

    expect(agentStatusBarProps).toHaveBeenCalledWith(
      expect.objectContaining({ slug: SLUG, boardId: BOARD_UUID }),
    );
  });
});
