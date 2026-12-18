// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Routes, Route } from "react-router-dom";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { RunnerLayout } from "../RunnerLayout";

const inflightRows = vi.fn();
// By default the in-flight query has answered with whatever `inflightRows` returns.
const inflightState = vi.fn(() => ({ isLoading: false, isError: false }));
const refetchInflight = vi.fn();

vi.mock("@/features/agents/hooks/useAgentMetrics", async (importOriginal) => {
  const actual = await importOriginal<object>();
  return {
    ...actual,
    useInFlightExecutions: () => ({ data: inflightRows(), refetch: refetchInflight, ...inflightState() }),
  };
});

function renderConsole() {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug/runner" element={<RunnerLayout />}>
        <Route path="overview" element={<div>overview-tab-body</div>} />
      </Route>
    </Routes>,
    { routerProps: { initialEntries: ["/acme/runner/overview"] } },
  );
}

beforeEach(() => {
  inflightRows.mockReset();
  inflightState.mockReset();
  inflightState.mockReturnValue({ isLoading: false, isError: false });
  refetchInflight.mockReset();
});

// The head says what is true now. A cumulative failure count never goes back to zero, so it
// belongs to the overview's totals line (with its window named), not to this sentence.
describe("RunnerLayout status sentence", () => {
  it("titles the console without an eyebrow above it or a descriptive subtitle under it", () => {
    inflightRows.mockReturnValue([]);
    renderConsole();

    const title = screen.getByRole("heading", { level: 1, name: "Runner console" });
    expect(title.previousElementSibling).toBeNull();
    expect(screen.queryByText(/Configure the autonomous pipeline/)).toBeNull();
  });

  it("links executions in progress to the activity list filtered to exactly them", () => {
    inflightRows.mockReturnValue([{ agent_id: "a1" }, { agent_id: "a1" }, { agent_id: "a2" }]);
    renderConsole();

    const sentence = screen.getByRole("navigation", { name: "Runner console status" });
    expect(
      within(sentence).getByRole("link", { name: "3 executions in progress" }),
    ).toHaveAttribute("href", "/acme/runner/activity?status=inflight");
  });

  // In-flight rows can come from runners outside this workspace's registry, so the sentence must
  // not count "runners" that the Runners list then says do not exist.
  it("never counts runners from in-flight rows", () => {
    inflightRows.mockReturnValue([{ agent_id: "a1" }, { agent_id: "a2" }]);
    renderConsole();

    const sentence = screen.getByRole("navigation", { name: "Runner console status" });
    expect(sentence).not.toHaveTextContent(/runner/i);
  });

  it("counts every in-flight row the API returns, past a 50-row page", () => {
    // status=inflight is served unpaged (backend test_workspace_executions_inflight_unpaged.py).
    inflightRows.mockReturnValue(Array.from({ length: 120 }, (_, index) => ({ agent_id: `a${index % 3}` })));
    renderConsole();

    const sentence = screen.getByRole("navigation", { name: "Runner console status" });
    expect(
      within(sentence).getByRole("link", { name: "120 executions in progress" }),
    ).toBeInTheDocument();
  });

  it("never states a cumulative failure count", () => {
    inflightRows.mockReturnValue([{ agent_id: "a1" }]);
    renderConsole();

    const sentence = screen.getByRole("navigation", { name: "Runner console status" });
    expect(within(sentence).queryByText(/failed/i)).toBeNull();
    expect(sentence.querySelector('[data-lamp="failure"]')).toBeNull();
  });

  it("says nothing about executions while the figure is still loading", () => {
    inflightRows.mockReturnValue(undefined);
    inflightState.mockReturnValue({ isLoading: true, isError: false });
    renderConsole();

    expect(screen.queryByText("No execution in progress.")).toBeNull();
    expect(screen.queryByRole("navigation", { name: "Runner console status" })).toBeNull();
  });

  it("says the figure could not be checked when its request failed, and offers to try again", async () => {
    inflightRows.mockReturnValue(undefined);
    inflightState.mockReturnValue({ isLoading: false, isError: true });
    renderConsole();

    expect(screen.queryByText("No execution in progress.")).toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("Could not check executions in progress.");
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetchInflight).toHaveBeenCalledTimes(1);
  });

  it("is calm when nothing runs", () => {
    inflightRows.mockReturnValue([]);
    renderConsole();

    expect(screen.queryByRole("navigation", { name: "Runner console status" })).toBeNull();
    expect(screen.getByText("No execution in progress.")).toBeInTheDocument();
  });
});
