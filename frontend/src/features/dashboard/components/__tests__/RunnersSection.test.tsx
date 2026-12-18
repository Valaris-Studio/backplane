// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import i18n from "@/i18n/config";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import type { AgentMetric, ExecutionSummary } from "@/features/agents/api/agents";
import { RunnersSection } from "../RunnersSection";

function agent(overrides: Partial<AgentMetric>): AgentMetric {
  return {
    agent_id: "a1",
    name: "alpha",
    total_executions: 0,
    completed_executions: 0,
    failed_executions: 0,
    ...overrides,
  } as AgentMetric;
}

const twoAgents = [
  agent({ agent_id: "a1", total_executions: 30, completed_executions: 27, failed_executions: 3 }),
  agent({ agent_id: "a2", total_executions: 10, completed_executions: 3, failed_executions: 7 }),
];

function inflight(...agentIds: string[]) {
  return agentIds.map((agentId, index) => ({ id: `e${index}`, agent_id: agentId, board_id: "b1", status: "running" })) as unknown as ExecutionSummary[];
}

function renderSection(props: Partial<Parameters<typeof RunnersSection>[0]> = {}) {
  renderWithProviders(
    <RunnersSection slug="acme" agents={twoAgents} inflight={inflight("a1", "a1", "a1")} {...props} />,
  );
  return { line: () => screen.getByTestId("runner-facts") };
}

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("RunnersSection", () => {
  it("states the facts in one line, naming the window of every cumulative figure", () => {
    const { line } = renderSection();

    expect(line()).toHaveTextContent(
      "2 registered · 1 runner working · 3 executions in progress · 40 executions to date · 75% succeeded to date · 10 failed to date · View failed executions",
    );
  });

  it("counts working runners by distinct agent and executions in progress by row", () => {
    const { line } = renderSection({ inflight: inflight("a1", "a1", "a1", "a1") });

    expect(line()).toHaveTextContent("1 runner working");
    expect(line()).toHaveTextContent("4 executions in progress");
  });

  it("states the failures as plain text and links the failed list with a label that carries no figure", () => {
    const { line } = renderSection();

    expect(within(line()).queryByRole("link", { name: /10/ })).not.toBeInTheDocument();
    expect(within(line()).getByText(/failed to date/).closest("a")).toBeNull();
    expect(within(line()).getByRole("link", { name: "View failed executions" })).toHaveAttribute(
      "href",
      "/acme/runner/activity?status=failed",
    );
  });

  it("omits failures, their link and working runners when there are none", () => {
    renderSection({
      agents: [agent({ total_executions: 4, completed_executions: 4, failed_executions: 0 })],
      inflight: [],
    });

    const line = screen.getByTestId("runner-facts");
    expect(line).toHaveTextContent(
      "1 registered · 0 executions in progress · 4 executions to date · 100% succeeded to date",
    );
    expect(within(line).queryByRole("link")).not.toBeInTheDocument();
  });

  it("links to the runner console, and leaves the MCP agent connection to the page head", () => {
    renderSection();

    expect(screen.getByRole("link", { name: "Open runners" })).toHaveAttribute("href", "/acme/runner/overview");
    // An MCP agent is not a runner (the wizard says so), so its entry does not live here.
    expect(screen.queryByRole("button", { name: "Connect your agent" })).not.toBeInTheDocument();
  });

  it("links the executions in progress to the in-flight list", () => {
    const { line } = renderSection();

    expect(within(line()).getByRole("link", { name: "3 executions in progress" })).toHaveAttribute(
      "href",
      "/acme/runner/activity?status=inflight",
    );
  });

  it("never claims no runner is registered while executions are running", () => {
    renderSection({ agents: [], inflight: inflight("gone-1", "gone-2") });

    expect(screen.queryByText("No runner is registered in this workspace yet.")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "2 executions in progress" })).toHaveAttribute(
      "href",
      "/acme/runner/activity?status=inflight",
    );
    expect(screen.getByRole("link", { name: "How to register a runner" })).toBeInTheDocument();
  });

  // Accessibility review F14 (ENCARGO 29.6): a standalone link is 44px tall to a finger.
  it("makes its standalone links full touch targets", () => {
    renderSection({ agents: [], inflight: inflight("gone-1") });

    for (const name of [/^Open runners$/i, "How to register a runner", "1 execution in progress"]) {
      expect(screen.getByRole("link", { name }).className).toContain("pointer-coarse:min-h-[44px]");
    }
  });

  it("explains an empty runner list and points to how to register one", () => {
    renderSection({ agents: [], inflight: [] });

    expect(screen.getByText("No runner is registered in this workspace yet.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "How to register a runner" })).toHaveAttribute(
      "href",
      "/acme/documentation/registering-a-runner",
    );
  });

  it("shows a placeholder line while the runners load, and names what is loading after two seconds", () => {
    vi.useFakeTimers();
    try {
      renderSection({ agents: undefined });

      expect(screen.getByTestId("runner-facts-skeleton").closest("[aria-busy='true']")).not.toBeNull();
      act(() => vi.advanceTimersByTime(2000));
      expect(screen.getByRole("status")).toHaveTextContent("Loading the runners…");
    } finally {
      vi.useRealTimers();
    }
  });

  it("renders figures in the data voice", () => {
    const { line } = renderSection();

    expect(within(line()).getByText("40").className).toContain("font-data");
  });

  it("writes the line natively in Spanish", async () => {
    await i18n.changeLanguage("es");
    const { line } = renderSection();

    expect(line()).toHaveTextContent(
      "2 registrados · 1 runner trabajando · 3 ejecuciones en curso · 40 ejecuciones hasta hoy · 75 % correctas hasta hoy · 10 fallidas hasta hoy · Ver las fallidas",
    );
  });

  it("writes the line natively in Portuguese", async () => {
    await i18n.changeLanguage("pt-BR");
    const { line } = renderSection();

    expect(line()).toHaveTextContent("40 execuções até hoje");
    expect(line()).toHaveTextContent("10 com falha até hoje");
    expect(within(line()).getByRole("link", { name: "Ver as que falharam" })).toBeInTheDocument();
  });
});
