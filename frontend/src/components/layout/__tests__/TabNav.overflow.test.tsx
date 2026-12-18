// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent } from "@testing-library/react";
import { renderWithProviders, screen } from "@/test/test-utils";
import { TabNav } from "@/components/layout/TabNav";

// A row of tabs wider than the screen says so: a fade on each edge where tabs
// continue, the active tab scrolled into view, and arrow keys that walk the
// tabs. Callers whose tabs wrapped before can ask for `wrap` instead. jsdom
// performs no layout, so the scroller's geometry is stubbed.

const tabs = [
  { label: "Kanban", path: "kanban" },
  { label: "Definitions", path: "definitions" },
  { label: "Resources", path: "resources" },
  { label: "Notes", path: "notes" },
  { label: "History", path: "history" },
  { label: "Timeline", path: "timeline", tone: "secondary" as const },
  { label: "Git", path: "git", tone: "secondary" as const },
  { label: "Alerts", path: "alerts", tone: "secondary" as const },
];

function renderTabs(entry = "/acme/boards/b1/kanban", wrap = false) {
  return renderWithProviders(<TabNav tabs={tabs} basePath="/acme/boards/b1" wrap={wrap} />, {
    routerProps: { initialEntries: [entry] },
  });
}

function scroller(container: HTMLElement) {
  return container.querySelector("[data-tab-scroller]") as HTMLElement;
}

function stubGeometry(element: HTMLElement, { scrollWidth, clientWidth }: { scrollWidth: number; clientWidth: number }) {
  Object.defineProperty(element, "scrollWidth", { configurable: true, value: scrollWidth });
  Object.defineProperty(element, "clientWidth", { configurable: true, value: clientWidth });
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("TabNav when the tabs do not fit", () => {
  it("shows a fade on the edge where tabs continue, and moves it as the row scrolls", () => {
    const { container } = renderTabs();
    const row = scroller(container);
    stubGeometry(row, { scrollWidth: 800, clientWidth: 358 });

    act(() => {
      row.scrollLeft = 0;
      fireEvent.scroll(row);
    });
    expect(container.querySelector("[data-tab-fade=end]")).not.toBeNull();
    expect(container.querySelector("[data-tab-fade=start]")).toBeNull();

    act(() => {
      row.scrollLeft = 442;
      fireEvent.scroll(row);
    });
    expect(container.querySelector("[data-tab-fade=start]")).not.toBeNull();
    expect(container.querySelector("[data-tab-fade=end]")).toBeNull();
  });

  it("shows no fade when every tab fits", () => {
    const { container } = renderTabs();
    const row = scroller(container);
    stubGeometry(row, { scrollWidth: 358, clientWidth: 358 });

    act(() => {
      fireEvent.scroll(row);
    });
    expect(container.querySelector("[data-tab-fade]")).toBeNull();
  });

  it("scrolls the active tab into view when it sits past the visible edge", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (this: HTMLElement) {
      const isScroller = this.hasAttribute("data-tab-scroller");
      const isActive = this.getAttribute("aria-current") === "page";
      const left = isScroller ? 0 : isActive ? 700 : 0;
      const width = isScroller ? 358 : 60;
      return { left, right: left + width, width, top: 0, bottom: 36, height: 36, x: left, y: 0, toJSON: () => ({}) } as DOMRect;
    });
    const { container } = renderTabs("/acme/boards/b1/alerts");

    // The active tab's right edge (760) lands inside the 358px row, with room for the fade.
    expect(scroller(container).scrollLeft).toBeGreaterThanOrEqual(760 - 358);
  });
});

describe("TabNav wrap mode", () => {
  it("wraps the tabs onto more lines instead of scrolling, with no fades", () => {
    const { container } = renderTabs("/acme/boards/b1/kanban", true);
    const row = scroller(container);

    expect(row).toHaveClass("flex-wrap");
    expect(row.className).not.toMatch(/overflow-x-auto/);
    expect(container.querySelector("[data-tab-fade]")).toBeNull();
  });
});

describe("TabNav keyboard", () => {
  it.each([false, true])("walks the tabs with the arrow keys, Home and End (wrap: %s)", (wrap) => {
    renderTabs("/acme/boards/b1/kanban", wrap);
    const kanban = screen.getByRole("link", { name: "Kanban" });
    kanban.focus();

    fireEvent.keyDown(kanban, { key: "ArrowRight" });
    expect(screen.getByRole("link", { name: "Definitions" })).toHaveFocus();

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "ArrowLeft" });
    expect(kanban).toHaveFocus();

    fireEvent.keyDown(kanban, { key: "ArrowLeft" });
    expect(screen.getByRole("link", { name: "Alerts" })).toHaveFocus();

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Home" });
    expect(kanban).toHaveFocus();

    fireEvent.keyDown(kanban, { key: "End" });
    expect(screen.getByRole("link", { name: "Alerts" })).toHaveFocus();
  });
});

describe("TabNav name", () => {
  it("names its navigation when the caller gives a label, so two tab rows on one page differ", () => {
    renderWithProviders(<TabNav tabs={tabs} basePath="/acme/boards/b1" label="Template sections" />, {
      routerProps: { initialEntries: ["/acme/boards/b1/kanban"] },
    });
    expect(screen.getByRole("navigation", { name: "Template sections" })).toBeInTheDocument();
  });

  it("leaves the navigation unnamed when there is no label", () => {
    renderTabs();
    expect(screen.getByRole("navigation")).not.toHaveAttribute("aria-label");
  });
});
