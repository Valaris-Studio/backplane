// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { Routes, Route } from "react-router-dom";
import { act } from "@testing-library/react";
import { renderWithProviders, screen } from "@/test/test-utils";
import type { Card } from "@/types/kanban";
import { KanbanCard, type CardDensity } from "../KanbanCard";

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-1",
    title: "Build the thing",
    description: "",
    card_type: "task",
    priority: "medium",
    position: 1024,
    column_id: "col-1",
    participants: [],
    due_date: null,
    status: null,
    labels: null,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    ...overrides,
  };
}

// The active-state link uses useParams; route-shape the test so it resolves.
function renderKanban(card: Card, initialEntry = "/acme/boards/b-1", density: CardDensity = "comfortable") {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug/*" element={<KanbanCard card={card} boardId="b1" onClick={vi.fn()} density={density} />} />
    </Routes>,
    { routerProps: { initialEntries: [initialEntry] } },
  );
}

describe("KanbanCard — agent-presence state", () => {
  it("renders no robot when agent_presence is 'none'", () => {
    const { container } = renderKanban(makeCard({ agent_presence: "none" }));
    expect(container.querySelector(".lucide-bot")).toBeNull();
  });

  it("renders no robot when agent_presence is missing", () => {
    const { container } = renderKanban(makeCard());
    expect(container.querySelector(".lucide-bot")).toBeNull();
  });

  it("says 'agent assigned' in quiet ink when 'eligible'", () => {
    const { container } = renderKanban(makeCard({ agent_presence: "eligible" }));

    const words = screen.getByText("agent assigned");
    expect(words.closest("[data-agent-presence]")).toHaveAttribute("data-agent-presence", "eligible");
    expect(words.closest("[data-agent-presence]")?.className).toMatch(/text-muted-foreground/);
    expect(container.querySelector(".lucide-bot")).not.toBeNull();
    expect(container.querySelector(".animate-pulse")).toBeNull();
  });

  it("says when an agent last worked a 'touched' card, with the exact time on hover", () => {
    const when = "2026-04-10T09:30:00Z";
    renderKanban(makeCard({ agent_presence: "touched", last_agent_activity_at: when }));

    const words = screen.getByText(/^an agent worked on it /);
    const presence = words.closest("[data-agent-presence]");
    expect(presence).toHaveAttribute("data-agent-presence", "touched");
    // The rendered time is locale-dependent; the year is a stable token.
    expect(presence?.getAttribute("title")).toMatch(/2026/);
    expect(document.querySelector(".animate-pulse")).toBeNull();
  });

  it("reads a 'suspended' card as paused and waiting, never as working", () => {
    // A budget-suspended card is parked mid-implementation. It must read as
    // PAUSED at a glance, never as the live "working" state.
    renderKanban(makeCard({ agent_presence: "suspended", labels: ["budget-suspended"] }));

    const label = screen.getByText("agent paused at its budget").closest("[data-status]");
    expect(label).toHaveAttribute("data-status", "waiting");
    expect(document.querySelector('[data-lamp="live"]')).toBeNull();
  });

  it("does NOT highlight the card body as active for a 'suspended' card", () => {
    const { container } = renderKanban(
      makeCard({ agent_presence: "suspended", labels: ["budget-suspended"] }),
    );
    const root = container.querySelector("[data-card-root]");
    expect(root?.getAttribute("data-agent-active")).not.toBe("true");
  });

  it("says 'execution in progress' with the live lamp, still, when 'active'", () => {
    renderKanban(makeCard({ agent_presence: "active", active_execution_id: "exec-42" }));

    const link = screen.getByRole("link", { name: "execution in progress" });
    expect(link.querySelector('[data-lamp="live"]')).not.toBeNull();
    // Nothing moves on its own: agent activity never animates.
    expect(document.querySelector(".animate-pulse")).toBeNull();
    // The explanation is a tip the link itself opens, on hover and on focus.
    act(() => link.focus());
    expect(screen.getByRole("tooltip")).toHaveTextContent(/pipeline stage/i);
  });

  it.each(["comfortable", "compact"] as const)("keeps the %s execution link named and keyboard accessible", (density) => {
    renderKanban(makeCard({
      agent_presence: "active", active_execution_id: "exec-42",
    }), "/acme/boards/b-1", density);

    const name = density === "compact" ? "Open active runner execution" : "execution in progress";
    const link = screen.getByRole("link", { name });
    expect(link).toHaveAttribute("href", "/acme/runner/executions/exec-42");
    expect(link.querySelector('[data-lamp="live"]')).not.toBeNull();
    act(() => link.focus());
    expect(link).toHaveFocus();
    expect(screen.getByRole("tooltip")).toHaveTextContent(/pipeline stage/i);
  });

  it("highlights the card body itself when a runner is actively working it", () => {
    // The robot icon alone is easy to miss in a dense column; the card the
    // runner is working RIGHT NOW must stand out at a glance.
    const { container } = renderKanban(
      makeCard({ agent_presence: "active", active_execution_id: "exec-42" }),
    );
    const root = container.querySelector("[data-card-root]");
    expect(root).not.toBeNull();
    expect(root?.getAttribute("data-agent-active")).toBe("true");
  });

  it("does NOT highlight the card body for a merely picked-up (touched/eligible) card", () => {
    const { container } = renderKanban(
      makeCard({ agent_presence: "touched", last_agent_activity_at: "2026-04-10T09:30:00Z" }),
    );
    const root = container.querySelector("[data-card-root]");
    expect(root?.getAttribute("data-agent-active")).not.toBe("true");
  });

  it("links the active robot to the execution detail route when active_execution_id is present", () => {
    const { container } = renderKanban(
      makeCard({ agent_presence: "active", active_execution_id: "exec-42" }),
    );

    const link = container.querySelector('a[href^="/acme/runner/"]');
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("/acme/runner/executions/exec-42");
  });

  it("falls back to the runners page when active but active_execution_id is missing", () => {
    const { container } = renderKanban(
      makeCard({ agent_presence: "active", active_execution_id: null }),
    );

    const link = container.querySelector('a[href^="/acme/runner/"]');
    expect(link).not.toBeNull();
    expect(link?.getAttribute("href")).toBe("/acme/runner/overview");
  });
});
