// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, afterEach } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import type { Card, CardParticipant } from "@/types/kanban";
import { KanbanCard } from "../KanbanCard";

function makeParticipant(overrides: Partial<CardParticipant> = {}): CardParticipant {
  return {
    user_id: "u1",
    agent_id: null,
    role: "hero",
    added_at: "2026-04-01T00:00:00Z",
    user: { id: "u1", name: "Alice Builder", email: "alice@example.com", avatar_url: null },
    agent: null,
    ...overrides,
  };
}

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-1",
    title: "Build the thing",
    description: "A long description that would drive a marquee in comfortable mode",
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

function renderCompact(card: Card) {
  return renderWithProviders(
    <KanbanCard card={card} boardId="b1" density="compact" onClick={vi.fn()} />,
  );
}

afterEach(() => {
  vi.useRealTimers();
});

describe("KanbanCard compact density — one-line anatomy", () => {
  it("renders a single-line row with the card-type glyph and a truncated title", () => {
    const { container } = renderCompact(makeCard());
    const row = container.querySelector("[data-card-root][data-density='compact']");
    expect(row).not.toBeNull();

    // The type is a drawn shape with a name, not a 3px color bar.
    const typeGlyph = container.querySelector("[data-compact-type]");
    expect(typeGlyph).toHaveAttribute("role", "img");
    expect(typeGlyph).toHaveAttribute("aria-label", "Task");
    expect(typeGlyph?.querySelector("svg")).not.toBeNull();

    const title = screen.getByText("Build the thing");
    expect(title.className).toContain("truncate");
  });

  it("shows the whole title on hover, since the line cuts it short", () => {
    renderCompact(makeCard());
    expect(screen.getByRole("link", { name: "Build the thing" })).toHaveAttribute("title", "Build the thing");
  });

  it("renders a named priority glyph for medium and above", () => {
    const { container } = renderCompact(makeCard({ priority: "urgent" }));
    const glyph = container.querySelector("[data-compact-priority]");
    expect(glyph).toHaveAttribute("aria-label", "Urgent");
    expect(glyph?.querySelector("svg")).not.toBeNull();
  });

  it("stays silent for none/low priority: no glyph at all", () => {
    for (const priority of ["none", "low"] as const) {
      const { container, unmount } = renderCompact(makeCard({ priority }));
      expect(container.querySelector("[data-compact-priority]")).toBeNull();
      unmount();
    }
  });

  it("marks an overdue row and draws the date with the overdue lamp in failure ink", () => {
    const { container } = renderCompact(makeCard({ due_date: "2020-01-02" }));
    const row = container.querySelector("[data-card-root]") as HTMLElement;
    expect(row.getAttribute("data-overdue")).toBe("true");
    const date = container.querySelector("[data-compact-due]") as HTMLElement;
    expect(date.className).toContain("text-failure");
    expect(date.querySelector('[data-lamp="overdue"]')).not.toBeNull();
  });

  it("leaves a future due date in quiet ink and the row unmarked", () => {
    const { container } = renderCompact(makeCard({ due_date: "2099-01-02" }));
    const row = container.querySelector("[data-card-root]") as HTMLElement;
    expect(row.getAttribute("data-overdue")).toBeNull();
    const date = container.querySelector("[data-compact-due]") as HTMLElement;
    expect(date).not.toBeNull();
    expect(date.className).not.toContain("text-failure");
    expect(date.querySelector("[data-lamp]")).toBeNull();
  });

  it("renders trailing glyphs only when their signal is active", () => {
    const { container } = renderCompact(makeCard());
    expect(container.querySelector("[data-compact-due]")).toBeNull();
    expect(container.querySelector('[data-lamp="live"]')).toBeNull();
    expect(container.querySelector("[data-compact-approval]")).toBeNull();
    expect(container.querySelector("[data-compact-dependency]")).toBeNull();
  });

  it("shows the agent, approval and blocked glyphs when those signals are on", () => {
    const { container } = renderCompact(
      makeCard({
        agent_presence: "active",
        active_execution_id: "exec-1",
        has_pending_approval: true,
        dependency_status: "blocked",
        depends_on_count: 2,
      }),
    );
    expect(container.querySelector('[data-lamp="live"]')).not.toBeNull();
    expect(container.querySelector("[data-compact-approval]")).not.toBeNull();
    expect(container.querySelector("[data-compact-dependency]")).not.toBeNull();
  });

  it("shows at most one avatar plus a +N overflow", () => {
    const { container } = renderCompact(
      makeCard({
        participants: [
          makeParticipant({ role: "hero" }),
          makeParticipant({
            user_id: "u2",
            role: "helper",
            user: { id: "u2", name: "Bob Helper", email: "b@x", avatar_url: null },
          }),
          makeParticipant({
            user_id: "u3",
            role: "viewer",
            user: { id: "u3", name: "Cara Viewer", email: "c@x", avatar_url: null },
          }),
        ],
      }),
    );
    expect(container.querySelectorAll("[data-compact-avatar]")).toHaveLength(1);
    expect(screen.getByText("+2")).toBeInTheDocument();
  });
});

describe("KanbanCard compact density: one line, every action still reachable", () => {
  it("mounts no marquee and no corner tags, and keeps the card menu for keyboard moves", () => {
    const { container } = renderCompact(
      makeCard({ agent_presence: "active", active_execution_id: "exec-1" }),
    );
    expect(container.querySelector("[data-marquee]")).toBeNull();
    // "Move to…" lives in this menu: the keyboard alternative to dragging.
    expect(screen.getByRole("button", { name: "Card actions: Build the thing" })).toBeInTheDocument();
    expect(screen.queryByText("TASK")).not.toBeInTheDocument();
  });

  it("gives the comfortable card the same menu and no marquee at default density", () => {
    const { container } = renderWithProviders(
      <KanbanCard card={makeCard()} boardId="b1" onClick={vi.fn()} />,
    );
    expect(screen.getByRole("button", { name: "Card actions: Build the thing" })).toBeInTheDocument();
    expect(container.querySelector("[data-marquee]")).toBeNull();
  });
});
