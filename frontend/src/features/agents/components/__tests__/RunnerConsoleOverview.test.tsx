// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { RunnerConsoleOverview } from "../RunnerConsoleOverview";

// The console Overview is a CURATED, HEALTH-FIRST at-a-glance view: headline
// metric cards (each linking into its owning tab), pending approvals, and the
// analytics dashboard. It DROPS what the dedicated tabs now own: the inline
// runners table + create CTA (Runners), the team panel (folded into Runners),
// and the full execution feed (Activity tab). We mock the data hooks to a
// resolved-empty state — keeping every other export (children import mutation
// hooks) — so the component renders without a backend.
let inflightRows: { agent_id: string }[] = [];

vi.mock("@/features/agents/hooks/useAgentMetrics", async (importOriginal) => {
  const actual = await importOriginal<object>();
  return {
    ...actual,
    useAgentMetrics: () => ({ data: [], isLoading: false }),
    useInFlightExecutions: () => ({ data: inflightRows }),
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

describe("RunnerConsoleOverview", () => {
  it("states an empty registry as an empty state that leads to the Runners tab, and keeps pending approvals", () => {
    inflightRows = [];
    renderWithProviders(<RunnerConsoleOverview slug="acme" />, {
      routerProps: { initialEntries: ["/acme/runner/overview"] },
    });

    expect(
      screen.getByRole("heading", { name: "No runners registered in this workspace" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Open runners" })).toHaveAttribute("href", "/acme/runner/runners");
    expect(screen.queryByRole("link", { name: /in progress/ })).toBeNull();
    expect(screen.getByRole("heading", { name: "Pending approvals" })).toBeInTheDocument();
  });

  it("does not deny work that is running when no runner is registered here", () => {
    inflightRows = [{ agent_id: "elsewhere-1" }, { agent_id: "elsewhere-2" }];
    renderWithProviders(<RunnerConsoleOverview slug="acme" />, {
      routerProps: { initialEntries: ["/acme/runner/overview"] },
    });

    expect(
      screen.getByRole("heading", { name: "No runners registered in this workspace" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "2 executions in progress" })).toHaveAttribute(
      "href",
      "/acme/runner/activity?status=inflight",
    );
  });

  it("does NOT own the full execution feed (that moved to the Activity tab)", () => {
    renderWithProviders(<RunnerConsoleOverview slug="acme" />, {
      routerProps: { initialEntries: ["/acme/runner/overview"] },
    });

    // The full ExecutionTimeline (titled "Execution Timeline") is now the
    // Activity tab's job — the overview must not duplicate it.
    expect(screen.queryByText("Execution Timeline")).not.toBeInTheDocument();
  });

  it("does NOT duplicate the Runners-tab create CTA", () => {
    renderWithProviders(<RunnerConsoleOverview slug="acme" />, {
      routerProps: { initialEntries: ["/acme/runner/overview"] },
    });

    expect(
      screen.queryByText(/create your first runner/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^create runner$/i }),
    ).not.toBeInTheDocument();
  });

  it("does NOT duplicate the Teams-tab panel", () => {
    renderWithProviders(<RunnerConsoleOverview slug="acme" />, {
      routerProps: { initialEntries: ["/acme/runner/overview"] },
    });

    // TeamPanel renders a "Teams" CardTitle — it must not appear here.
    expect(screen.queryByText("Teams")).not.toBeInTheDocument();
  });
});
