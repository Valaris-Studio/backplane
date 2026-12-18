// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import type { CollectionViewControls } from "@/components/collection";
import type { Card } from "@/types/kanban";
import { BoardFilterPanel, BoardQuickFilters, quickFiltersThatFit } from "../BoardFilterBar";
import type { QuickCounts } from "../../hooks/use-board-filters";

const QUICK_COUNTS: QuickCounts = { blocked: 4, overdue: 2, mine: 6, pendingApproval: 1, executing: 0 };

function makeControls(filterValues: Record<string, unknown> = {}): CollectionViewControls<Card> {
  return {
    search: "",
    setSearch: vi.fn(),
    sortId: "manual",
    setSortId: vi.fn(),
    sortDirection: "asc",
    setSortDirection: vi.fn(),
    toggleSortDirection: vi.fn(),
    filterValues,
    setFilterValue: vi.fn(),
    resetFilters: vi.fn(),
    sorters: [],
    filters: [],
    activeFilterCount: 0,
  };
}

function chipNames(group: HTMLElement) {
  return within(group)
    .getAllByRole("button")
    .filter((button) => button.hasAttribute("aria-pressed"))
    .map((chip) => chip.textContent);
}

describe("quickFiltersThatFit", () => {
  const chips = [90, 80, 60, 150];

  it("keeps every chip when the row has room for all of them and More filters", () => {
    expect(quickFiltersThatFit({ room: 900, chipWidths: chips, moreWidth: 110, gap: 6 })).toBe(4);
  });

  it("keeps the leading chips that fit beside More filters and folds the rest, in order", () => {
    // 110 + (6 + 90) + (6 + 80) = 292; the third chip would need 358.
    expect(quickFiltersThatFit({ room: 300, chipWidths: chips, moreWidth: 110, gap: 6 })).toBe(2);
  });

  it("folds every chip when only More filters fits", () => {
    expect(quickFiltersThatFit({ room: 120, chipWidths: chips, moreWidth: 110, gap: 6 })).toBe(0);
  });

  it("shows every chip while the row has not been laid out", () => {
    expect(quickFiltersThatFit({ room: 0, chipWidths: [0, 0, 0, 0], moreWidth: 0, gap: 6, measured: false })).toBe(4);
  });
});

describe("Quick filters that do not fit fold into More filters", () => {
  it("shows the leading chips inline and counts a folded chip that is on, on More filters", () => {
    renderWithProviders(
      <BoardQuickFilters
        controls={makeControls({ pendingApproval: true })}
        quickCounts={QUICK_COUNTS}
        inlineCount={2}
        expanded={false}
        onToggleExpanded={vi.fn()}
      />,
    );
    expect(chipNames(screen.getByRole("group", { name: "Quick filters" }))).toEqual(["Blocked4", "Overdue2"]);
    expect(screen.getByRole("button", { name: /^More filters/ })).toHaveTextContent("More filters1");
  });

  it("offers the folded chips at the start of the panel", () => {
    renderWithProviders(
      <BoardFilterPanel
        controls={makeControls({ pendingApproval: true })}
        labelOptions={[]}
        assigneeOptions={[]}
        quickCounts={QUICK_COUNTS}
        quickFilterIds={["mine", "pendingApproval"]}
      />,
    );
    const group = screen.getByRole("group", { name: "Quick filters" });
    expect(chipNames(group)).toEqual(["Mine6", "Awaiting approval1"]);
    expect(within(group).getByRole("button", { name: /Awaiting approval/ })).toHaveAttribute("aria-pressed", "true");
  });

  it("puts no chip group in the panel when nothing is folded", () => {
    renderWithProviders(
      <BoardFilterPanel controls={makeControls()} labelOptions={[]} assigneeOptions={[]} quickCounts={QUICK_COUNTS} quickFilterIds={[]} />,
    );
    expect(screen.queryByRole("group", { name: "Quick filters" })).toBeNull();
  });
});
