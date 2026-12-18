// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import { renderWithProviders, screen } from "@/test/test-utils";
import type { BoardDetail } from "@/types/kanban";

const BOARD_UUID = "6b1f0c2e-1d2a-4c3b-9e8f-7a6b5c4d3e2f";

const boardState = { current: null as BoardDetail | null };
vi.mock("@/features/kanban/api/use-boards", async (importOriginal) => {
  const actual = await importOriginal<object>();
  return { ...actual, useBoard: () => ({ data: boardState.current, isLoading: false }) };
});
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({ role: "member", isAdmin: false, isLoading: false, isError: false }),
}));
vi.mock("@/features/kanban/api/use-board-health", () => ({
  useBoardHealth: () => ({ data: undefined }),
}));
const useAgentMetrics = vi.fn(() => ({ data: [] }));
vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useAgentMetrics: () => useAgentMetrics(),
  useInFlightExecutions: () => ({
    data: [{ agent_id: "agent-1", board_id: BOARD_UUID, status: "running" }],
  }),
}));
vi.mock("@/features/kanban/components/BoardSettingsDialog", () => ({
  BoardSettingsDialog: () => null,
}));

import { BoardLayout } from "../BoardLayout";

function renderLayout(tab: string) {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug/boards/:boardId/*" element={<BoardLayout />} />
    </Routes>,
    { routerProps: { initialEntries: [`/acme/boards/${BOARD_UUID}/${tab}`] } },
  );
}

beforeEach(() => {
  useAgentMetrics.mockClear();
  boardState.current = {
    id: BOARD_UUID,
    slug: null,
    name: "Ops",
    description: "",
    tags: [],
    workspace_id: "ws-1",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    columns: [],
  } as BoardDetail;
});

describe("BoardLayout: runner liveness is read only where it is shown in full", () => {
  it("on another tab, says how many runners work this board without reading runner metrics", () => {
    renderLayout("notes");
    expect(screen.getByRole("heading", { level: 1, name: "Ops" })).toBeInTheDocument();
    expect(screen.getByTestId("agent-bar-working")).toHaveTextContent(/^1\s+runner working$/);
    expect(useAgentMetrics).not.toHaveBeenCalled();
  });

  it("on the kanban tab, shows every runner's liveness from the metrics", () => {
    renderLayout("kanban");
    expect(useAgentMetrics).toHaveBeenCalled();
  });
});
