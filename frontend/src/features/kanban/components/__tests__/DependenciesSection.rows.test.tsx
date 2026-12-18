// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import type { Card, CardDependencyRead } from "@/types/kanban";

const view = { depends_on: [] as CardDependencyRead[], blocks: [] as CardDependencyRead[] };
vi.mock("@/features/kanban/api/use-dependencies", () => ({
  useCardDependencies: () => ({ data: view }),
  useRemoveDependency: () => ({ mutate: vi.fn(), isPending: false }),
  useBulkSetDependencies: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { DependenciesSection } from "../DependenciesSection";

function edge(overrides: Partial<CardDependencyRead>): CardDependencyRead {
  return {
    card_id: "card-1", depends_on_card_id: "up-1", depends_on_title: "Upstream", depends_on_status: null,
    depends_on_column_type: "active", satisfied: false, created_at: "2026-09-13", created_by: "operator",
    ...overrides,
  };
}

function render() {
  renderWithProviders(<DependenciesSection card={{ id: "card-1" } as Card} slug="acme" boardId="board-1" columns={[]} />);
}

describe("dependency rows", () => {
  it("states each upstream dependency as lamp plus word on a ruled row", () => {
    view.depends_on = [
      edge({ depends_on_card_id: "a", depends_on_title: "Settled", satisfied: true }),
      edge({ depends_on_card_id: "b", depends_on_title: "Open", satisfied: false }),
    ];
    view.blocks = [];
    render();
    const [settled, open] = screen.getAllByRole("listitem");
    expect(within(settled!).getByText("Satisfied").closest("[data-status]")).toHaveAttribute("data-status", "done");
    expect(within(open!).getByText("Pending").closest("[data-status]")).toHaveAttribute("data-status", "idle");
    expect(within(open!).getByRole("link", { name: "Open" })).toHaveAttribute("href", "/acme/boards/board-1/kanban?card=b");
  });

  it("explains how to remove a downstream link through one reachable hint, not a glyph", () => {
    view.depends_on = [];
    view.blocks = [edge({ card_id: "down-1", depends_on_card_id: "card-1", depends_on_title: "Downstream" })];
    render();
    const row = screen.getByRole("listitem");
    // A tip around plain content is one focusable stop that is not a button (ENCARGO section 29, ruling 2).
    const stop = within(row).getByText("Open the dependent card to remove this link").closest('[tabindex="0"]');
    expect(stop).not.toBeNull();
    expect(stop).not.toHaveAttribute("role", "button");
    expect(row.textContent).not.toContain("↻");
  });

  it("says whether each link is met on the Blocks list too", () => {
    view.depends_on = [];
    view.blocks = [
      edge({ card_id: "down-1", depends_on_card_id: "card-1", depends_on_title: "Met downstream", satisfied: true }),
      edge({ card_id: "down-2", depends_on_card_id: "card-1", depends_on_title: "Open downstream", satisfied: false }),
    ];
    render();
    const [met, open] = screen.getAllByRole("listitem");
    expect(within(met!).getByText("Satisfied").closest("[data-status]")).toHaveAttribute("data-status", "done");
    expect(within(open!).getByText("Pending").closest("[data-status]")).toHaveAttribute("data-status", "idle");
  });
});
