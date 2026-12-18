// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import type { CollectionViewControls, FilterOption } from "@/components/collection";
import type { Card } from "@/types/kanban";
import {
  BoardFilterPanel,
  BoardQuickFilters,
  BoardResultCount,
  useFilterPanelExpanded,
} from "../BoardFilterBar";
import type { QuickCounts } from "../../hooks/use-board-filters";

const QUICK_COUNTS: QuickCounts = { blocked: 4, overdue: 2, mine: 6, pendingApproval: 1, executing: 0 };

function booleanFilter(id: string): FilterOption<Card> {
  return { id, label: id, defaultValue: false, predicate: () => true };
}

function makeControls(
  overrides: Partial<CollectionViewControls<Card>> = {},
): CollectionViewControls<Card> {
  return {
    search: "",
    setSearch: vi.fn(),
    sortId: "manual",
    setSortId: vi.fn(),
    sortDirection: "asc",
    setSortDirection: vi.fn(),
    toggleSortDirection: vi.fn(),
    filterValues: {},
    setFilterValue: vi.fn(),
    resetFilters: vi.fn(),
    sorters: [],
    filters: [],
    activeFilterCount: 0,
    ...overrides,
  };
}

// The board head composes the toolbar exactly like this.
function Toolbar({ controls }: { controls: CollectionViewControls<Card> }) {
  const [expanded, toggle] = useFilterPanelExpanded();
  return (
    <>
      <BoardResultCount visibleCount={5} totalCount={8} />
      <BoardQuickFilters controls={controls} quickCounts={QUICK_COUNTS} expanded={expanded} onToggleExpanded={toggle} />
      {expanded ? (
        <BoardFilterPanel controls={controls} labelOptions={["backend"]} assigneeOptions={[{ value: "u1", label: "Ana" }]} />
      ) : null}
    </>
  );
}

function renderBar(controls = makeControls()) {
  return renderWithProviders(<Toolbar controls={controls} />);
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("Board toolbar: quick filters always visible, every other filter one click away", () => {
  it("starts with the panel closed: quick chips, the count and More filters visible, search hidden", () => {
    renderBar();
    const toggle = screen.getByRole("button", { name: /more filters/i });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByPlaceholderText(/search cards/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/manual order/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("board-result-count")).toHaveTextContent("5 of 8");
    const chips = within(screen.getByRole("group", { name: "Quick filters" }))
      .getAllByRole("button")
      .filter((button) => button.hasAttribute("aria-pressed"));
    expect(chips.map((chip) => chip.textContent)).toEqual(["Blocked4", "Overdue2", "Mine6", "Awaiting approval1"]);
  });

  it("opening the panel reveals search, sort, and the filter menus", async () => {
    const user = userEvent.setup();
    renderBar();
    await user.click(screen.getByRole("button", { name: /more filters/i }));
    expect(screen.getByRole("button", { name: /more filters/i })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByPlaceholderText(/search cards/i)).toBeInTheDocument();
    expect(screen.getByText(/manual order/i)).toBeInTheDocument();
    expect(screen.getByText(/runner activity/i)).toBeInTheDocument();
  });

  it("remembers the open panel across mounts", async () => {
    const user = userEvent.setup();
    const first = renderBar();
    await user.click(screen.getByRole("button", { name: /more filters/i }));
    first.unmount();

    renderBar();
    expect(screen.getByRole("button", { name: /more filters/i })).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByPlaceholderText(/search cards/i)).toBeInTheDocument();
  });

  it("counts the panel's active controls on its closed toggle, so hidden filters can't silently eat cards", () => {
    renderBar(makeControls({
      activeFilterCount: 3,
      search: "auth",
      filters: [
        { id: "types", label: "types", defaultValue: [], predicate: () => true, isActive: (v) => Array.isArray(v) && v.length > 0 },
        booleanFilter("blocked"),
        { id: "labels", label: "labels", defaultValue: [], predicate: () => true, isActive: (v) => Array.isArray(v) && v.length > 0 },
      ],
      filterValues: { types: ["bug"], blocked: true, labels: ["x"] },
    }));
    // types + labels + search = 3; the quick "blocked" chip shows its own pressed state.
    expect(screen.getByRole("button", { name: /more filters/i })).toHaveTextContent(/3$/);
  });

  it("presses a quick chip with aria-pressed and a visible change of weight and boundary", async () => {
    const user = userEvent.setup();
    const controls = makeControls({ filterValues: { overdue: true } });
    renderBar(controls);

    const overdue = screen.getByRole("button", { name: /^overdue/i });
    expect(overdue).toHaveAttribute("aria-pressed", "true");
    expect(overdue.className).toMatch(/font-bold/);
    expect(overdue.className).toMatch(/ring-2/);
    const blocked = screen.getByRole("button", { name: /^blocked/i });
    expect(blocked).toHaveAttribute("aria-pressed", "false");

    await user.click(blocked);
    await user.click(overdue);
    expect(controls.setFilterValue).toHaveBeenCalledWith("blocked", true);
    expect(controls.setFilterValue).toHaveBeenCalledWith("overdue", false);
  });
});

describe("Board toolbar on narrow screens and for explanations", () => {
  it("wraps the quick filters instead of hiding the last ones past the edge", () => {
    renderBar();
    const group = screen.getByRole("group", { name: "Quick filters" });
    expect(group.className).toMatch(/flex-wrap/);
    expect(group.className).not.toMatch(/overflow-x-auto/);
  });

  it("explains dependency states and due dates behind named help controls beside their chips", () => {
    renderBar();
    // Plain content that opens a detail panel is one named button (ruling 29.2, corrected).
    for (const name of ["About blocked cards", "About due dates"]) {
      const help = screen.getByRole("button", { name });
      expect(help).toHaveAttribute("aria-haspopup", "dialog");
      expect(help.closest("button[aria-pressed]")).toBeNull();
    }
  });
});

describe("Board filter panel: sort menu under manual order", () => {
  it("marks the direction entry unavailable, so the arrows pass it by and Enter cannot land on it", async () => {
    const user = userEvent.setup();
    const controls = makeControls();
    renderBar(controls);
    await user.click(screen.getByRole("button", { name: /more filters/i }));
    screen.getByRole("button", { name: /sort by/i }).focus();

    await user.keyboard("{ArrowUp}");

    const direction = screen.getByRole("menuitem", { name: /ascending/i });
    expect(direction).toHaveAttribute("aria-disabled", "true");
    expect(direction).not.toHaveFocus();

    await user.keyboard("{End}{Enter}");

    expect(direction).not.toHaveFocus();
    expect(controls.toggleSortDirection).not.toHaveBeenCalled();
  });
});
