// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import type { Card } from "@/types/kanban";
import { KanbanCard } from "../KanbanCard";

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

describe("KanbanCard: title first, no marquee", () => {
  it("always renders the title", () => {
    renderWithProviders(
      <KanbanCard card={makeCard()} boardId="b1" onClick={vi.fn()} />,
    );
    expect(screen.getByText("Build the thing")).toBeInTheDocument();
  });

  it("does NOT render the description as a static visible paragraph", () => {
    renderWithProviders(
      <KanbanCard
        card={makeCard({ description: "<p>Implement the OAuth2 PKCE flow end to end</p>" })}
        boardId="b1"
        onClick={vi.fn()}
      />,
    );
    // The static line-clamped description paragraph is gone. The text only
    // lives inside the hover marquee track (a separate, aria-hidden element).
    const statics = screen.queryAllByText(
      "Implement the OAuth2 PKCE flow end to end",
    );
    // Any occurrences must be inside the marquee reveal, never a plain
    // line-clamp paragraph.
    for (const el of statics) {
      expect(el.closest("[data-card-marquee]")).not.toBeNull();
    }
  });

  it("offers the description as plain text on the title's hover hint, never as a marquee", () => {
    const { container } = renderWithProviders(
      <KanbanCard
        card={makeCard({ description: "<p>Implement the OAuth2 PKCE flow</p>" })}
        boardId="b1"
        onClick={vi.fn()}
      />,
    );
    expect(container.querySelector("[data-card-marquee]")).toBeNull();
    expect(screen.getByRole("link", { name: "Build the thing" })).toHaveAttribute(
      "title",
      expect.stringContaining("Implement the OAuth2 PKCE flow"),
    );
  });

  it("renders no marquee and no hint when there is no description", () => {
    const { container } = renderWithProviders(
      <KanbanCard card={makeCard({ description: "" })} boardId="b1" onClick={vi.fn()} />,
    );
    expect(container.querySelector("[data-card-marquee]")).toBeNull();
    expect(screen.getByRole("link", { name: "Build the thing" })).not.toHaveAttribute("title");
  });

  it("draws its boundary inset, so a highlight never grows or shifts the card", () => {
    const { container } = renderWithProviders(
      <KanbanCard card={makeCard()} boardId="b1" onClick={vi.fn()} />,
    );
    const root = container.querySelector("[data-card-root]");
    expect(root?.className).toMatch(/\bring-inset\b/);
    expect(root?.className).not.toMatch(/ring-offset/);
  });
});
