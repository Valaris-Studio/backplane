// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import { renderWithProviders, screen, stubReducedMotion, within } from "@/test/test-utils";
import type { DashboardSummary } from "@/types/dashboard";
import type { AgentMetric } from "@/features/agents/api/agents";

vi.mock("@/features/dashboard/api/use-dashboard", () => ({
  useDashboardSummary: () => ({
    data: {
      board_count: 3,
      card_count: 12,
      note_count: 5,
      channel_count: 2,
      recent_activity: [],
    } satisfies DashboardSummary,
    isLoading: false,
  }),
}));

const agents = [
  {
    agent_id: "a1",
    name: "alpha",
    total_executions: 40,
    completed_executions: 30,
    failed_executions: 10,
  },
] as unknown as AgentMetric[];

vi.mock("@/features/agents/hooks/useAgentMetrics", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/features/agents/hooks/useAgentMetrics")
  >()),
  useAgentMetrics: () => ({ data: agents }),
  useExecutions: () => ({ data: [] }),
}));

import { Dashboard } from "../Dashboard";

function renderDashboard() {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug" element={<Dashboard />} />
    </Routes>,
    { routerProps: { initialEntries: ["/acme"] } },
  );
}

// Nothing counts up any more: every figure is drawn at its final value on the
// first render, with motion allowed, so no number ever passes through a wrong one.
describe("Dashboard — figures show their final value at once", () => {
  beforeEach(() => stubReducedMotion(false));
  afterEach(() => stubReducedMotion(false));

  it("draws the four workspace totals at their final values", () => {
    renderDashboard();

    expect(screen.getByRole("link", { name: "3 boards" }).closest("p")).toHaveTextContent(
      "3 boards · 12 cards · 5 workspace notes · 2 channels",
    );
  });

  it("draws the runner totals (executions, success share, failures) at their final values", () => {
    renderDashboard();

    const facts = screen.getByTestId("runner-facts");
    expect(facts).toHaveTextContent("40 executions to date");
    expect(facts).toHaveTextContent("75% succeeded to date");
    expect(facts).toHaveTextContent("10 failed to date");
  });

  it("keeps figures in tabular numerals so digits do not jitter", () => {
    renderDashboard();

    const figures = [screen.getByText("12"), within(screen.getByTestId("runner-facts")).getByText("40")];
    for (const figure of figures) expect(figure.className).toContain("tabular-nums");
    expect(document.querySelector('[data-slot="count-up"]')).toBeNull();
  });
});
