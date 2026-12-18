// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { AnalyticsDashboard } from "../AnalyticsDashboard";
import type { ExecutionAnalytics } from "../../api/agents";

const SLUG = "test-workspace";

// role_distribution is a server-side GROUP BY role over the FULL window, so the
// legend must reflect these exact counts even when their sum EXCEEDS the 50-row
// executions list cap (the old, undercounting source).
const ANALYTICS: ExecutionAnalytics = {
  daily_metrics: [],
  total_executions: 175,
  total_completed: 160,
  total_failed: 15,
  total_cost_usd: 4.2,
  success_rate: 0.91,
  rework_rate: 0.08,
  avg_duration_seconds: 95,
  avg_cost_per_card: 0.12,
  role_distribution: [
    { role: "implementer", count: 80 },
    { role: "reviewer", count: 60 },
    { role: "ui_validator", count: 25 },
    { role: "unknown", count: 10 },
  ],
};

function setupHandlers(analytics: ExecutionAnalytics) {
  server.use(
    http.get(`/api/workspaces/${SLUG}/metrics/execution-analytics`, () =>
      HttpResponse.json(analytics),
    ),
    http.get(`/api/workspaces/${SLUG}/config`, () =>
      HttpResponse.json({
        max_rework_attempts: 3,
        card_cooldown_hours: 1,
        commit_message_template: "",
        pr_description_template: "",
        pipeline_config: {
          version: 1,
          stages: [
            { role: "implementer", lifecycle: [] },
            { role: "reviewer", lifecycle: [] },
            { role: "ui_validator", lifecycle: [] },
          ],
        },
        version: 1,
      }),
    ),
    // The executions list is the OLD source — it must NOT be consulted for the
    // role chart. Return rows whose roles would skew the chart if (wrongly) used.
    http.get(`/api/workspaces/${SLUG}/executions`, () =>
      HttpResponse.json([
        {
          id: "exec-bogus",
          agent_id: "a1",
          workspace_id: "ws",
          board_id: null,
          session_id: null,
          action: "ship",
          status: "completed",
          started_at: "2026-04-18T10:00:00Z",
          completed_at: null,
          input_summary: "x",
          output_summary: null,
          tools_used: null,
          cards_affected: null,
          error_message: null,
          tool_calls_count: 0,
          tokens_used: null,
          cost_usd: null,
          duration_seconds: null,
          parent_execution_id: null,
          role: "implementer",
          input_prompt: null,
          ship_warnings: null,
          tool_invocations: [],
        },
      ]),
    ),
  );
}

describe("AnalyticsDashboard — role distribution", () => {
  it("renders role legend counts from analytics.role_distribution (not the 50-capped executions list)", async () => {
    setupHandlers(ANALYTICS);

    renderWithProviders(<AnalyticsDashboard slug={SLUG} />);

    const roles = await screen.findByRole("list", { name: "Role distribution" });

    // Exact counts from role_distribution: their sum (175) exceeds the 50 cap,
    // proving the list no longer derives from the executions list.
    expect(within(roles).getByText("80")).toBeInTheDocument();
    expect(within(roles).getByText("60")).toBeInTheDocument();
    expect(within(roles).getByText("25")).toBeInTheDocument();
    expect(within(roles).getByText("10")).toBeInTheDocument();

    // The null-role bucket ("unknown") maps to the existing "Unassigned" label.
    expect(within(roles).getByText("Unassigned")).toBeInTheDocument();
  });

  it("shows every role by its identifier in the data voice, never translating some and not others", async () => {
    setupHandlers(ANALYTICS);

    renderWithProviders(<AnalyticsDashboard slug={SLUG} />);

    const roles = await screen.findByRole("list", { name: "Role distribution" });
    for (const role of ["implementer", "reviewer", "ui_validator"]) {
      expect(within(roles).getByText(role)).toHaveClass("font-data");
    }
    expect(within(roles).queryByText("Reviewer")).toBeNull();
  });

  it("draws each role's share as a bar on the share ramp, with no hardcoded color", async () => {
    setupHandlers(ANALYTICS);

    const { container } = renderWithProviders(<AnalyticsDashboard slug={SLUG} />);

    const roles = await screen.findByRole("list", { name: "Role distribution" });
    const bars = roles.querySelectorAll("[data-share]");
    expect(bars).toHaveLength(4);
    expect(bars[0]).toHaveClass("bg-share-review");
    expect(container.querySelector(".recharts-pie")).toBeNull();
    expect(container.innerHTML).not.toMatch(/#[0-9a-f]{6}|rgb\(/i);
  });
});

describe("AnalyticsDashboard daily activity", () => {
  it("draws daily activity with the product's stacked bars, dates in words", async () => {
    setupHandlers({
      ...ANALYTICS,
      daily_metrics: [
        { date: "2026-11-13", executions: 6, cards_completed: 4, failures: 2, cost_usd: 0.1 },
        { date: "2026-11-14", executions: 3, cards_completed: 3, failures: 0, cost_usd: 0.05 },
      ],
    } as ExecutionAnalytics);

    const { container } = renderWithProviders(<AnalyticsDashboard slug={SLUG} />);

    const chart = await screen.findByRole("group", { name: /daily activity/i });
    expect(within(chart).getAllByRole("img")).toHaveLength(2);
    expect(within(chart).getByRole("img", { name: /Nov 13.*successes 4.*failures 2/ })).toBeInTheDocument();
    expect(container.querySelector(".recharts-area")).toBeNull();
  });

  it("labels the axis a week apart counting back from the last day, so the last two never collide", async () => {
    const days = Array.from({ length: 30 }, (_, index) => {
      const date = new Date(2026, 10, 13 + index);
      const iso = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
      return { date: iso, executions: 1, cards_completed: 1, failures: 0, cost_usd: 0 };
    });
    setupHandlers({ ...ANALYTICS, daily_metrics: days } as ExecutionAnalytics);

    renderWithProviders(<AnalyticsDashboard slug={SLUG} />);

    await screen.findByRole("group", { name: /daily activity/i });
    const section = screen.getByRole("heading", { name: "Daily activity" }).closest("section")!;
    // The x-axis labels hang from the top of their slot; the y-axis ticks do not.
    const axisLabels = Array.from(section.querySelectorAll("span.top-0.whitespace-nowrap")).map(
      (label) => label.textContent,
    );
    expect(axisLabels).toEqual(["Nov 14", "Nov 21", "Nov 28", "Dec 5", "Dec 12"]);
  });
});

describe("AnalyticsDashboard totals", () => {
  it("states the analytics figures as one totals line instead of tiles", async () => {
    setupHandlers(ANALYTICS);

    renderWithProviders(<AnalyticsDashboard slug={SLUG} />);

    const heading = await screen.findByRole("heading", { name: "Analytics" });
    const section = heading.closest("section")!;
    expect(section).toHaveTextContent("91% success rate in 30 days");
    expect(section).toHaveTextContent("8% rework rate in 30 days");
    expect(section).toHaveTextContent("175 executions in 30 days");
    expect(section).toHaveTextContent("160 completed in 30 days");
    expect(section).toHaveTextContent("15 failed in 30 days");
    expect(section).toHaveTextContent("$4.20 total cost in 30 days");
    expect(section.querySelector("[data-status]")).toBeNull();
  });

  it("says when the success or rework rate crosses its old threshold", async () => {
    setupHandlers({ ...ANALYTICS, success_rate: 0.7, rework_rate: 0.2 });

    renderWithProviders(<AnalyticsDashboard slug={SLUG} />);

    const heading = await screen.findByRole("heading", { name: "Analytics" });
    const section = heading.closest("section")!;
    const flagged = Array.from(section.querySelectorAll('[data-status="waiting"]')).map(
      (element) => element.textContent,
    );
    expect(flagged).toEqual(["below 80%", "above 15%"]);
  });
});
