// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import i18n from "@/i18n/config";
import type { AgentMetric } from "../../api/agents";
import { RunnerConsoleOverview } from "../RunnerConsoleOverview";

// The headline figures used to be five counting tiles. They now read as one
// still totals line (nothing animates on data), each figure linked to the tab
// that owns it, in the data voice and without thousands separators.
const agents = [
  {
    agent_id: "a1",
    name: "alpha",
    total_executions: 40,
    completed_executions: 30,
    failed_executions: 10,
    avg_duration_seconds: 12.3,
    total_tokens_used: 4567,
    total_cost_usd: 1.5,
    health_config_errors: [],
  },
] as unknown as AgentMetric[];
let shownAgents = agents;

vi.mock("@/features/agents/hooks/useAgentMetrics", async (importOriginal) => {
  const actual = await importOriginal<object>();
  return {
    ...actual,
    useAgentMetrics: () => ({ data: shownAgents, isLoading: false }),
    useExecutions: () => ({ data: [], isLoading: false }),
    useExecutionAnalytics: () => ({ data: null, isLoading: false }),
  };
});
vi.mock("@/features/approvals/hooks/useApprovals", async (importOriginal) => {
  const actual = await importOriginal<object>();
  return {
    ...actual,
    useApprovals: () => ({ data: [], isLoading: false }),
  };
});

beforeEach(async () => {
  await i18n.changeLanguage("en");
});
afterEach(async () => {
  shownAgents = agents;
  await i18n.changeLanguage("en");
});

function renderOverview() {
  return renderWithProviders(<RunnerConsoleOverview slug="acme" />, {
    routerProps: { initialEntries: ["/acme/runner/overview"] },
  });
}

describe("RunnerConsoleOverview totals line", () => {
  it("states every cumulative figure once, naming its window in words", () => {
    renderOverview();

    expect(screen.getByRole("link", { name: "1 runner" })).toHaveAttribute("href", "/acme/runner/runners");
    const totals = screen.getByRole("link", { name: "1 runner" }).closest("p")!;
    expect(totals).toHaveTextContent("40 executions to date");
    expect(totals).toHaveTextContent("75.0% succeeded to date");
    expect(totals).toHaveTextContent("10 failed to date");
    expect(totals).toHaveTextContent("12.3s average duration to date");
    expect(totals).toHaveTextContent("4567 tokens to date");
    expect(totals).toHaveTextContent("$1.50 total cost to date");
  });

  it("links to the failed executions without a figure, since that list is not windowed", () => {
    renderOverview();

    const link = screen.getByRole("link", { name: "View failed executions" });
    expect(link).toHaveAttribute("href", "/acme/runner/activity?status=failed");
    expect(link.textContent).not.toMatch(/\d/);
    expect(screen.queryByRole("link", { name: /executions to date/ })).toBeNull();
  });

  it("draws no counting tiles", () => {
    const { container } = renderOverview();

    expect(container.querySelector('[data-slot="count-up"]')).toBeNull();
  });

  it("names runners reporting config errors as a failure that leads to the Runners tab", () => {
    shownAgents = [
      ...agents,
      {
        ...agents[0],
        agent_id: "a2",
        health_config_errors: [{ code: "missing_prompt", message: "A role has no prompt" }],
      },
    ] as unknown as AgentMetric[];
    renderOverview();

    const notice = screen.getByRole("link", { name: /1 runner reporting config errors/ });
    expect(notice).toHaveAttribute("href", "/acme/runner/runners");
    expect(notice.querySelector('[data-status="failure"]')).not.toBeNull();
  });

  it("formats rates and money for the reader's locale", async () => {
    await i18n.changeLanguage("pt-BR");
    renderOverview();

    const totals = screen.getByRole("link", { name: /^1 runner/ }).closest("p")!;
    expect(totals).toHaveTextContent(/75,0%/);
    // Intl separates the pt-BR currency symbol from the figure with a no-break space.
    expect(totals).toHaveTextContent(/US\$\s1,50/);
  });
});
