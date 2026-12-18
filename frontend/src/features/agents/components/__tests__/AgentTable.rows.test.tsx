// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { act } from "@testing-library/react";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { AgentTable } from "../AgentTable";
import type { AgentMetric } from "../../api/agents";

const SLUG = "test-workspace";

function makeAgent(overrides: Partial<AgentMetric> = {}): AgentMetric {
  return {
    agent_id: "agent-1",
    name: "coder-bot",
    agent_type: "coding",
    is_active: true,
    total_executions: 10,
    completed_executions: 9,
    failed_executions: 1,
    avg_duration_seconds: 5,
    total_tokens_used: 12345,
    total_cost_usd: 0,
    last_seen_at: new Date().toISOString(),
    liveness: "alive",
    health_status: "idle",
    health_version: null,
    health_uptime_seconds: null,
    health_cards_processed: null,
    health_cards_failed: null,
    health_current_card_id: null,
    health_current_board_id: null,
    health_last_error: null,
    health_last_error_at: null,
    last_key_rotated_at: null,
    ...overrides,
  };
}

function rowOf(name: string) {
  return screen.getByRole("link", { name }).closest("tr")!;
}

describe("AgentTable rows", () => {
  // A <tr> is not a reliable containing block in WebKit (ENCARGO 29.1): the row is laid out as a grid
  // item instead, with the table roles stated explicitly so the display change does not drop them.
  it("lays each row out as a grid item that contains its stretched link, keeping table roles", () => {
    renderWithProviders(<AgentTable agents={[makeAgent(), makeAgent({ agent_id: "b", name: "other-bot" })]} slug={SLUG} />);

    const table = screen.getByRole("table");
    const rows = within(table).getAllByRole("row");
    expect(rows).toHaveLength(3);
    for (const row of rows.slice(1)) {
      expect(row).toHaveClass("relative", "grid", "grid-cols-subgrid");
      expect(row.className).not.toContain("translate(0)");
      expect(within(row).getAllByRole("cell").length).toBeGreaterThan(2);
    }
    expect(within(rows[0]!).getAllByRole("columnheader").length).toBeGreaterThan(2);
  });

  it("makes each runner's name a real link to its detail page", () => {
    renderWithProviders(<AgentTable agents={[makeAgent()]} slug={SLUG} />);

    expect(screen.getByRole("link", { name: "coder-bot" })).toHaveAttribute(
      "href",
      `/${SLUG}/runner/runners/agent-1`,
    );
  });

  it("states the connection as a lamp and its word, coloring only live and failing runners", () => {
    renderWithProviders(
      <AgentTable
        agents={[
          makeAgent({ agent_id: "w", name: "working-bot", health_status: "working" }),
          makeAgent({ agent_id: "s", name: "stale-bot", liveness: "stale" }),
          makeAgent({ agent_id: "o", name: "offline-bot", liveness: "offline" }),
          makeAgent({ agent_id: "i", name: "idle-bot" }),
        ]}
        slug={SLUG}
      />,
    );

    expect(rowOf("working-bot").querySelector('[data-status="live"]')).toHaveTextContent(/working/i);
    expect(rowOf("stale-bot").querySelector('[data-status="overdue"]')).not.toBeNull();
    expect(rowOf("offline-bot").querySelector('[data-status="idle"]')).toHaveTextContent(/offline/i);
    expect(rowOf("idle-bot").querySelector('[data-status="idle"]')).toHaveTextContent(/idle/i);
  });

  it("marks a paused runner as waiting on a person and a config error as a failure", () => {
    renderWithProviders(
      <AgentTable
        agents={[
          makeAgent({ agent_id: "p", name: "paused-bot", is_paused: true }),
          makeAgent({
            agent_id: "c",
            name: "broken-bot",
            health_config_errors: [{ code: "missing_prompt", message: "No prompt for a role" }],
          } as Partial<AgentMetric>),
        ]}
        slug={SLUG}
      />,
    );

    expect(rowOf("paused-bot").querySelector('[data-status="waiting"]')).toHaveTextContent(/paused/i);
    expect(rowOf("broken-bot").querySelector('[data-status="failure"]')).toBeInTheDocument();
  });

  it("shows figures in the data voice without thousands separators", () => {
    renderWithProviders(<AgentTable agents={[makeAgent()]} slug={SLUG} />);

    // Once in the tokens column and once in the facts line shown below 768px.
    for (const figure of within(rowOf("coder-bot")).getAllByText("12345")) {
      expect(figure).toHaveClass("font-data");
    }
  });

  it("names the row actions after the runner", () => {
    renderWithProviders(<AgentTable agents={[makeAgent()]} slug={SLUG} />);

    expect(screen.getByRole("button", { name: /export runner config.*coder-bot/i })).toBeInTheDocument();
  });

  it("keeps every figure of a runner in its row where the numeric columns are hidden (below 768px)", () => {
    renderWithProviders(<AgentTable agents={[makeAgent()]} slug={SLUG} />);

    const facts = within(rowOf("coder-bot")).getByTestId("runner-facts-agent-1");
    expect(facts).toHaveClass("xl:hidden");
    expect(facts).toHaveTextContent(/10 executions/);
    expect(facts).toHaveTextContent(/9 completed/);
    expect(facts).toHaveTextContent(/1 failed/);
    expect(facts).toHaveTextContent(/90\.0% succeeded/);
    expect(facts).toHaveTextContent(/5\.0s average duration/);
    expect(facts).toHaveTextContent(/12345 tokens/);
  });

  it("lets the config error messages be read from the keyboard, above the row link", async () => {
    renderWithProviders(
      <AgentTable
        agents={[
          makeAgent({
            agent_id: "c",
            name: "broken-bot",
            health_config_errors: [{ code: "missing_prompt", message: "No prompt for a role" }],
          } as Partial<AgentMetric>),
        ]}
        slug={SLUG}
      />,
    );

    // The tip adds no control of its own (ENCARGO 29.2): around plain words the trigger is the
    // focusable element holding them, whatever its role.
    const trigger = within(rowOf("broken-bot")).getByText(/config error/i).closest<HTMLElement>("[tabindex='0'], button");
    expect(trigger).not.toBeNull();
    expect(trigger!.closest(".z-10")).not.toBeNull();
    act(() => trigger!.focus());
    expect(await screen.findByText("No prompt for a role")).toBeInTheDocument();
  });

  it("says when a runner's success rate crosses the old thresholds, and nothing otherwise", () => {
    renderWithProviders(
      <AgentTable
        agents={[
          makeAgent({ agent_id: "ok", name: "steady-bot", total_executions: 10, completed_executions: 9 }),
          makeAgent({ agent_id: "mid", name: "shaky-bot", total_executions: 10, completed_executions: 6 }),
          makeAgent({ agent_id: "low", name: "failing-bot", total_executions: 10, completed_executions: 3 }),
          makeAgent({ agent_id: "new", name: "new-bot", total_executions: 0, completed_executions: 0 }),
        ]}
        slug={SLUG}
      />,
    );

    const successCell = (name: string) => within(rowOf(name)).getByTestId(/^runner-success-/);
    expect(successCell("steady-bot").querySelector("[data-status]")).toBeNull();
    expect(successCell("shaky-bot").querySelector('[data-status="waiting"]')).toHaveTextContent(/below 90%/);
    expect(successCell("failing-bot").querySelector('[data-status="failure"]')).toHaveTextContent(/below 50%/);
    expect(successCell("new-bot").querySelector("[data-status]")).toBeNull();
  });
});
