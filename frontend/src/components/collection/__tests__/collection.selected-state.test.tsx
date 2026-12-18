// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { CollectionLayout } from "../CollectionLayout";
import { CollectionToolbar } from "../CollectionToolbar";
import { FilterMultiSelect } from "../FilterMultiSelect";
import { FilterToggle } from "../FilterToggle";
import type { CollectionViewControls } from "../use-collection-view";

// A selected filter or view is shown by weight plus a boundary at control
// contrast, never by a tint alone; collections are rows on fine rules.

describe("filter toggles", () => {
  it("marks an active toggle by weight plus the control boundary", () => {
    renderWithProviders(<FilterToggle label="Mine" active onChange={() => {}} />);
    const toggle = screen.getByRole("button", { name: "Mine" });

    expect(toggle).toHaveAttribute("aria-pressed", "true");
    expect(toggle).toHaveClass("font-bold", "border-control");
  });

  it("leaves an inactive toggle at regular weight with no boundary", () => {
    renderWithProviders(<FilterToggle label="Mine" active={false} onChange={() => {}} />);
    const toggle = screen.getByRole("button", { name: "Mine" });

    expect(toggle).toHaveAttribute("aria-pressed", "false");
    expect(toggle).not.toHaveClass("font-bold");
    expect(toggle).toHaveClass("border-transparent");
  });

  it("bounds a multi-select at control contrast and marks it active by weight, with the count as a figure", () => {
    renderWithProviders(
      <FilterMultiSelect
        label="Labels"
        options={[{ value: "ux", label: "ux" }]}
        value={["ux"]}
        onChange={() => {}}
      />,
    );
    const trigger = screen.getByRole("button", { name: /labels/i });

    expect(trigger).toHaveClass("border-control", "font-bold");
    expect(trigger.className).not.toMatch(/rounded-full|bg-primary/);
    expect(screen.getByText("1")).toHaveClass("font-data");
  });
});

describe("collection layout", () => {
  it("lays a list out as rows on fine rules, with no box around them", () => {
    renderWithProviders(
      <CollectionLayout
        items={["a", "b"]}
        viewMode="list"
        getKey={(item) => item}
        renderGrid={(item) => <span>{item}</span>}
        renderList={(item) => <span>{item}</span>}
      />,
    );
    const list = screen.getByRole("list");

    expect(list).toHaveClass("divide-y", "divide-border");
    expect(list.className).not.toMatch(/\brounded|\bbg-|shadow/);
  });

  it("marks the chosen view by a boundary at control contrast", () => {
    const controls = {
      search: "",
      setSearch: vi.fn(),
      sortId: "name",
      setSortId: vi.fn(),
      sortDirection: "asc",
      toggleSortDirection: vi.fn(),
      sorters: [{ id: "name", label: "Name", compare: () => 0 }],
      activeFilterCount: 0,
      resetFilters: vi.fn(),
    } as unknown as CollectionViewControls<string>;
    renderWithProviders(
      <CollectionToolbar controls={controls} viewMode="list" onViewModeChange={() => {}} />,
    );
    const pressed = screen.getAllByRole("button").find((button) => button.getAttribute("aria-pressed") === "true");

    expect(pressed).toBeDefined();
    expect(pressed!.className).toContain("ring-control");
    expect(pressed!.className).not.toContain("shadow-soft");
  });

  // At 390px the search had been squeezed to a 75px stub beside the sort and
  // view controls, and on desktop its placeholder touched the icon.
  it("gives the search its own row on a phone and clears the icon", () => {
    renderWithProviders(
      <CollectionToolbar controls={toolbarControls()} viewMode="list" onViewModeChange={() => {}} />,
    );
    const search = screen.getByRole("searchbox");

    expect(search.parentElement).toHaveClass("basis-full", "sm:basis-auto");
    expect(search).toHaveClass("pl-[38px]");
  });

  it("sizes the view buttons like the toolbar's other controls", () => {
    renderWithProviders(
      <CollectionToolbar controls={toolbarControls()} viewMode="grid" onViewModeChange={() => {}} />,
    );
    const viewButtons = screen.getAllByRole("button").filter((button) => button.hasAttribute("aria-pressed"));

    expect(viewButtons).toHaveLength(2);
    for (const button of viewButtons) expect(button).toHaveClass("size-[36px]");
  });
});

function toolbarControls() {
  return {
    search: "",
    setSearch: vi.fn(),
    sortId: "name",
    setSortId: vi.fn(),
    sortDirection: "asc",
    toggleSortDirection: vi.fn(),
    sorters: [{ id: "name", label: "Name", compare: () => 0 }],
    activeFilterCount: 0,
    resetFilters: vi.fn(),
  } as unknown as CollectionViewControls<string>;
}
