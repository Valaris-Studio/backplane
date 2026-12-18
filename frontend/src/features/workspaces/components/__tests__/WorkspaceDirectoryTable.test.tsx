// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { act, renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import type { Workspace } from "@/types/workspace";
import type { SortDirection, WorkspaceSortMode } from "../../hooks/use-workspace-sort";
import { WorkspaceDirectoryTable } from "../WorkspaceDirectoryTable";

const NOW = new Date("2026-12-11T12:00:00Z");

function ws(name: string, slug: string): Workspace {
  return {
    id: slug,
    name,
    slug,
    created_by: "u1",
    created_at: "2026-05-01T00:00:00Z",
    updated_at: "2026-05-01T00:00:00Z",
    board_count: 2,
    card_count: 9,
    last_activity_at: "2026-12-10T12:00:00Z",
  };
}

function renderTable({
  workspaces = [ws("Acme Platform", "acme-platform"), ws("Orbit Tools", "orbit-tools")],
  sortMode = "activity" as WorkspaceSortMode,
  sortDirection = "desc" as SortDirection,
  loading = false,
} = {}) {
  const onSortModeChange = vi.fn();
  const onToggleSortDirection = vi.fn();
  renderWithProviders(
    <WorkspaceDirectoryTable
      workspaces={workspaces}
      now={NOW}
      sortMode={sortMode}
      sortDirection={sortDirection}
      onSortModeChange={onSortModeChange}
      onToggleSortDirection={onToggleSortDirection}
      loading={loading}
    />,
  );
  return { onSortModeChange, onToggleSortDirection };
}

describe("WorkspaceDirectoryTable", () => {
  it("is one real table with a column header per datum and a row per workspace in the given order", () => {
    renderTable();
    const table = screen.getByRole("table", { name: /workspaces/i });
    const headers = within(table).getAllByRole("columnheader").map((header) => header.textContent);
    expect(headers).toEqual([
      expect.stringMatching(/workspace/i),
      expect.stringMatching(/boards/i),
      expect.stringMatching(/cards/i),
      expect.stringMatching(/activity/i),
      expect.stringMatching(/created/i),
    ]);
    const names = within(table).getAllByRole("rowheader").map((cell) => within(cell).getByRole("link").textContent);
    expect(names).toEqual(["Acme Platform", "Orbit Tools"]);
  });

  it("offers every sort mode as a column header button and marks only the sorted column with aria-sort", () => {
    renderTable({ sortMode: "activity", sortDirection: "desc" });
    for (const name of [/^workspace$/i, /^boards$/i, /^cards$/i, /^activity$/i, /^created$/i]) {
      expect(screen.getByRole("button", { name })).toBeInTheDocument();
    }
    const sorted = screen.getAllByRole("columnheader").filter((header) => header.hasAttribute("aria-sort"));
    expect(sorted).toHaveLength(1);
    expect(sorted[0]).toHaveTextContent(/activity/i);
    expect(sorted[0]).toHaveAttribute("aria-sort", "descending");
  });

  it("reports ascending order on the sorted column", () => {
    renderTable({ sortMode: "name", sortDirection: "asc" });
    const header = screen.getByRole("button", { name: /^workspace$/i }).closest("th")!;
    expect(header).toHaveAttribute("aria-sort", "ascending");
  });

  it("switches to another column's sort mode when its header is pressed", async () => {
    const user = userEvent.setup();
    const { onSortModeChange, onToggleSortDirection } = renderTable({ sortMode: "activity" });
    await user.click(screen.getByRole("button", { name: /^cards$/i }));
    expect(onSortModeChange).toHaveBeenCalledWith("cards");
    expect(onToggleSortDirection).not.toHaveBeenCalled();
  });

  it("flips the direction when the sorted column's header is pressed again", async () => {
    const user = userEvent.setup();
    const { onSortModeChange, onToggleSortDirection } = renderTable({ sortMode: "created" });
    await user.click(screen.getByRole("button", { name: /^created$/i }));
    expect(onToggleSortDirection).toHaveBeenCalledTimes(1);
    expect(onSortModeChange).not.toHaveBeenCalled();
  });

  it("keeps the recency track and its scale at every table width; only Created yields on narrow tables", () => {
    // jsdom has no layout, so pin the responsive classes the chosen design depends on:
    // the track is the directory's signature and never hides from 768px up.
    renderTable();
    const table = screen.getByRole("table", { name: /workspaces/i });
    const scale = table.querySelector("thead [data-recency-mark]")!.parentElement!;
    const track = table.querySelector("tbody [data-recency-tick]")!.parentElement!;
    expect(scale.className).not.toMatch(/hidden/);
    expect(track.className).not.toMatch(/hidden/);
    const createdHeader = screen.getByRole("button", { name: /^created$/i }).closest("th")!;
    expect(createdHeader.className).toMatch(/md:max-\[900px\]:hidden/);
    for (const cell of table.querySelectorAll('tbody [data-sort-field="created"]')) {
      expect(cell.className).toMatch(/md:max-\[900px\]:hidden/);
    }
  });

  it("keeps the headers and shows one row spanning the table when nothing matches", () => {
    renderWithProviders(
      <WorkspaceDirectoryTable
        workspaces={[]}
        now={NOW}
        sortMode="activity"
        sortDirection="desc"
        onSortModeChange={vi.fn()}
        onToggleSortDirection={vi.fn()}
        emptyResult={<button type="button">Clear filter</button>}
      />,
    );
    const table = screen.getByRole("table", { name: /workspaces/i });
    expect(within(table).getAllByRole("columnheader")).toHaveLength(5);
    const cell = within(table).getByRole("button", { name: "Clear filter" }).closest("td")!;
    expect(cell).toHaveAttribute("colspan", "5");
  });

  it("makes the horizontal scroller a focusable region only while the table overflows it", async () => {
    let notifyResize: () => void = () => {};
    const OriginalResizeObserver = window.ResizeObserver;
    window.ResizeObserver = class {
      constructor(callback: () => void) { notifyResize = callback; }
      observe() {}
      unobserve() {}
      disconnect() {}
    } as unknown as typeof ResizeObserver;
    try {
      renderTable();
      const table = screen.getByRole("table", { name: /workspaces/i });
      const scroller = table.parentElement!;
      expect(scroller).not.toHaveAttribute("tabindex");
      expect(screen.queryByRole("region")).toBeNull();

      Object.defineProperty(scroller, "clientWidth", { configurable: true, value: 600 });
      Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: 734 });
      act(() => notifyResize());
      expect(scroller).toHaveAttribute("tabindex", "0");
      expect(screen.getByRole("region", { name: /workspaces/i })).toBe(scroller);

      Object.defineProperty(scroller, "scrollWidth", { configurable: true, value: 600 });
      act(() => notifyResize());
      expect(scroller).not.toHaveAttribute("tabindex");
    } finally {
      window.ResizeObserver = OriginalResizeObserver;
    }
  });

  it("shows skeleton rows in the table's shape while loading, and announces the wait", () => {
    renderTable({ loading: true, workspaces: [] });
    const table = screen.getByRole("table", { name: /workspaces/i });
    expect(table).toHaveAttribute("aria-busy", "true");
    expect(within(table).queryAllByRole("rowheader")).toHaveLength(0);
    expect(table.querySelectorAll("[data-skeleton-row]").length).toBeGreaterThan(3);
    expect(screen.getByRole("status")).toHaveTextContent(/loading workspaces/i);
  });
});
