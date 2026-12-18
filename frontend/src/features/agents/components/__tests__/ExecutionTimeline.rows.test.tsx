// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { useLocation, useNavigationType } from "react-router-dom";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { ExecutionTimeline } from "../ExecutionTimeline";
import type { AgentMetric, Execution } from "../../api/agents";

const SLUG = "rows-ws";

const AGENTS = [{ agent_id: "agent-1", name: "ship-bot" }] as unknown as AgentMetric[];

function buildExecution(overrides: Partial<Execution> = {}): Execution {
  return {
    id: "exec-1",
    agent_id: "agent-1",
    workspace_id: "ws-1",
    board_id: null,
    session_id: null,
    action: "implement_card",
    status: "completed",
    started_at: "2026-04-18T10:00:00Z",
    completed_at: "2026-04-18T10:01:00Z",
    input_summary: "Implement card-42",
    output_summary: "Done",
    tools_used: null,
    cards_affected: null,
    cards_affected_detail: [],
    error_message: null,
    tool_calls_count: 3,
    tokens_used: 12345,
    cost_usd: 0.25,
    duration_seconds: 60,
    parent_execution_id: null,
    role: null,
    prompt_slug: null,
    model: null,
    provider: null,
    input_prompt: null,
    ship_warnings: null,
    tool_invocations: [],
    ...overrides,
  };
}

function stubExecutions(executions: Execution[], seen: URLSearchParams[] = []) {
  server.use(
    http.get(`/api/workspaces/${SLUG}/executions`, ({ request }) => {
      seen.push(new URL(request.url).searchParams);
      return HttpResponse.json(executions);
    }),
    http.get(`/api/workspaces/${SLUG}/config`, () =>
      HttpResponse.json({ pipeline_config: { version: 1, stages: [] }, version: 1 }),
    ),
  );
  return seen;
}

describe("ExecutionTimeline rows", () => {
  it("makes every execution a real link to its detail page", async () => {
    stubExecutions([buildExecution()]);
    renderWithProviders(<ExecutionTimeline slug={SLUG} agents={AGENTS} />);

    expect(await screen.findByRole("link", { name: /implement_card/ })).toHaveAttribute(
      "href",
      `/${SLUG}/runner/executions/exec-1`,
    );
  });

  it("states each status as a lamp and its word", async () => {
    stubExecutions([
      buildExecution({ id: "failed", status: "failed", action: "failed_action" }),
      buildExecution({ id: "running", status: "running", action: "running_action" }),
    ]);
    renderWithProviders(<ExecutionTimeline slug={SLUG} agents={AGENTS} />);

    const failedRow = (await screen.findByRole("link", { name: /failed_action/ })).closest("li")!;
    const runningRow = screen.getByRole("link", { name: /running_action/ }).closest("li")!;
    expect(failedRow.querySelector('[data-status="failure"]')).toHaveTextContent(/failed/i);
    expect(runningRow.querySelector('[data-status="live"]')).toHaveTextContent(/running/i);
  });

  it("shows tokens, duration and cost as figures in the data voice", async () => {
    stubExecutions([buildExecution()]);
    renderWithProviders(<ExecutionTimeline slug={SLUG} agents={AGENTS} />);

    const row = (await screen.findByRole("link", { name: /implement_card/ })).closest("li")!;
    expect(within(row).getByText("12345")).toHaveClass("font-data");
    // Money reads as one number in the UI face with tabular numerals (ruling 4); integers stay in B612 Mono.
    expect(within(row).getByText("$0.25")).toHaveAttribute("data-figure-face", "ui");
  });

  it("says when each execution started in words, with the exact moment on hover and for screen readers", async () => {
    stubExecutions([buildExecution({ started_at: "2026-04-18T10:00:00Z" })]);
    renderWithProviders(<ExecutionTimeline slug={SLUG} agents={AGENTS} />);

    const row = (await screen.findByRole("link", { name: /implement_card/ })).closest("li")!;
    const time = row.querySelector("time")!;
    expect(time).toHaveAttribute("dateTime", "2026-04-18T10:00:00Z");
    expect(time).toHaveAttribute("title", expect.stringMatching(/Apr 18, 2026/));
    expect(time.closest(".z-10, .z-\\[1\\]")).not.toBeNull();
  });

  it("expands a row's details from a control named after the execution", async () => {
    stubExecutions([buildExecution({ output_summary: "Merged the branch" })]);
    renderWithProviders(<ExecutionTimeline slug={SLUG} agents={AGENTS} />);

    const toggle = await screen.findByRole("button", { name: /show details.*implement_card/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await userEvent.click(toggle);
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByText("Merged the branch")).toBeInTheDocument();
  });
});

describe("ExecutionTimeline status filter in the URL", () => {
  it("opens filtered to the status named in the address", async () => {
    const seen = stubExecutions([buildExecution({ status: "failed" })]);
    renderWithProviders(<ExecutionTimeline slug={SLUG} agents={AGENTS} />, {
      routerProps: { initialEntries: [`/${SLUG}/runner/activity?status=failed`] },
    });

    await waitFor(() => expect(seen.some((params) => params.get("status") === "failed")).toBe(true));
  });

  it("understands executions in progress as one filter", async () => {
    const seen = stubExecutions([buildExecution({ status: "running" })]);
    renderWithProviders(<ExecutionTimeline slug={SLUG} agents={AGENTS} />, {
      routerProps: { initialEntries: [`/${SLUG}/runner/activity?status=inflight`] },
    });

    await waitFor(() => expect(seen.some((params) => params.get("status") === "inflight")).toBe(true));
  });

  it("names each filter by its field, then the value it shows, saying that value once", async () => {
    stubExecutions([buildExecution()]);
    renderWithProviders(<ExecutionTimeline slug={SLUG} agents={AGENTS} />);

    expect(await screen.findByRole("button", { name: "Status All statuses" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Runner All runners" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Role All roles" })).toBeInTheDocument();
  });

  it("ignores a status the filter does not offer", async () => {
    const seen = stubExecutions([buildExecution()]);
    renderWithProviders(<ExecutionTimeline slug={SLUG} agents={AGENTS} />, {
      routerProps: { initialEntries: [`/${SLUG}/runner/activity?status=bogus`] },
    });

    await screen.findByRole("link", { name: /implement_card/ });
    expect(seen.every((params) => params.get("status") === null)).toBe(true);
  });

  it("writes the chosen status back to the address, replacing the entry and keeping other parameters", async () => {
    stubExecutions([buildExecution({ status: "failed" })]);
    const user = userEvent.setup();
    renderWithProviders(
      <>
        <ExecutionTimeline slug={SLUG} agents={AGENTS} />
        <LocationProbe />
      </>,
      { routerProps: { initialEntries: [`/${SLUG}/runner/activity?keep=1&status=failed`] } },
    );

    await user.click(await screen.findByLabelText("Status"));
    await user.click(screen.getByRole("option", { name: "Completed" }));

    const location = screen.getByTestId("location");
    expect(location).toHaveTextContent(`/${SLUG}/runner/activity?keep=1&status=completed`);
    expect(location).toHaveAttribute("data-navigation", "REPLACE");

    await user.click(screen.getByLabelText("Status"));
    await user.click(screen.getByRole("option", { name: "All statuses" }));
    expect(location).toHaveTextContent(`/${SLUG}/runner/activity?keep=1`);
    expect(location.textContent).not.toContain("status=");
  });
});

function LocationProbe() {
  const location = useLocation();
  const navigationType = useNavigationType();
  return (
    <output data-testid="location" data-navigation={navigationType}>
      {location.pathname + location.search}
    </output>
  );
}
