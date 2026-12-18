// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { QueryClient } from "@tanstack/react-query";
import { act, renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { WorkspaceResolvedProvider } from "@/features/workspaces/hooks/use-workspace-resolved";
import { boardKeys, workspaceKeys } from "@/lib/query-keys";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

// The observer keeps its captured events in component state, so a remount
// would discard them: the stand-in counts its mounts.
const observerMounts = vi.hoisted(() => ({ count: 0 }));
vi.mock("@/features/observer", async () => {
  const { useEffect } = await import("react");
  return {
    ObserverPanel: () => {
      useEffect(() => {
        observerMounts.count += 1;
      }, []);
      return <button type="button" aria-label="Observer, 4 unseen events">Observer 4</button>;
    },
  };
});

import { TopBar } from "../TopBar";

// jsdom lays nothing out, so the bar's own measurements are stubbed: the
// header reports `barWidth`, the nav `navWidth`, and the trail is as wide as
// 200px per item it shows.
let barWidth = 1196;
let navWidth = 1000;

const observed: Array<{ callback: ResizeObserverCallback; target: Element }> = [];

class MeasuringResizeObserver {
  constructor(private readonly callback: ResizeObserverCallback) {}
  observe(target: Element) {
    observed.push({ callback: this.callback, target });
    this.callback([entryFor(target)], this as unknown as ResizeObserver);
  }
  unobserve() {}
  disconnect() {}
}

function entryFor(target: Element) {
  const width = target.tagName === "HEADER" ? barWidth : navWidth;
  return { target, contentRect: { width } } as unknown as ResizeObserverEntry;
}

function resizeBar(nextBar: number, nextNav: number) {
  barWidth = nextBar;
  navWidth = nextNav;
  act(() => {
    for (const { callback, target } of observed) callback([entryFor(target)], {} as ResizeObserver);
  });
}

const originalScrollWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "scrollWidth");
const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");

beforeEach(() => {
  observed.length = 0;
  vi.stubGlobal("ResizeObserver", MeasuringResizeObserver);
  Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.tagName === "OL" ? this.children.length * 200 : 0;
    },
  });
  Object.defineProperty(HTMLElement.prototype, "clientWidth", {
    configurable: true,
    get(this: HTMLElement) {
      return this.tagName === "NAV" ? navWidth : 0;
    },
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  if (originalScrollWidth) Object.defineProperty(HTMLElement.prototype, "scrollWidth", originalScrollWidth);
  if (originalClientWidth) Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
  barWidth = 1196;
  navWidth = 1000;
});

const ACME = { id: "w-acme", slug: "acme", name: "Laboratorio Interno", created_by: "u1", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };

function renderBoardBar() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity, enabled: false } } });
  queryClient.setQueryData(workspaceKeys.bySlug("acme"), ACME);
  queryClient.setQueryData(boardKeys.detail("acme", "cauce"), { id: "b-1", name: "Plataforma Cauce" });
  renderWithProviders(
    <Routes>
      <Route
        path="/:slug/boards/:boardId/*"
        element={
          <WorkspaceResolvedProvider resolved>
            <TopBar isMobile={false} sidebarCollapsed={false} onToggleSidebar={() => {}} />
          </WorkspaceResolvedProvider>
        }
      />
    </Routes>,
    { queryClient, routerProps: { initialEntries: ["/acme/boards/cauce/kanban"] } },
  );
}

function trail() {
  return screen.getByRole("navigation", { name: "Breadcrumb" });
}

function trailLinks() {
  return within(trail()).getAllByRole("link").map((link) => link.textContent);
}

function wordsShown() {
  return screen.getByRole("link", { name: "Docs" }).querySelector(".sr-only") === null;
}

function themeControl() {
  return screen.getByRole("button", { name: /system/i });
}

describe("TopBar fitting the trail and the utilities", () => {
  it("shows every level whole and every utility with its word while they fit", () => {
    navWidth = 1000;
    renderBoardBar();
    expect(trailLinks()).toEqual(["Workspaces", "Laboratorio Interno", "Boards", "Plataforma Cauce"]);
    expect(wordsShown()).toBe(true);
    expect(screen.getByTestId("connection-status")).toHaveTextContent("Live");
    expect(themeControl().closest("details")).toBeNull();
  });

  it("sheds the utilities' words first, keeping their names, before any level of the trail folds", () => {
    // Words off is not enough in this stub (the nav does not widen), so the
    // trail folds its middle next; theme and language stay in the bar.
    navWidth = 650;
    renderBoardBar();
    expect(wordsShown()).toBe(false);
    expect(screen.getByRole("link", { name: "Docs" })).toBeInTheDocument();
    expect(screen.getByTestId("connection-status")).not.toHaveTextContent("Live");
    expect(screen.getByTestId("connection-status").parentElement).toHaveTextContent(/^Live, Live updates connected$/);
    expect(trailLinks()).toEqual(["Workspaces", "Plataforma Cauce"]);
    expect(themeControl().closest("details")).toBeNull();
    expect(screen.getByRole("combobox", { name: "Language" }).closest("details")).toBeNull();
  });

  it("sheds the words of docs and the connection before those of theme, observer and language", () => {
    navWidth = 750;
    // Shedding the quiet words gives the trail 100px back in this stub.
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get(this: HTMLElement) {
        if (this.tagName !== "NAV") return 0;
        const docsShed = document.querySelector('a[href="/acme/documentation"] .sr-only') !== null;
        return navWidth + (docsShed ? 100 : 0);
      },
    });
    renderBoardBar();
    expect(wordsShown()).toBe(false);
    expect(screen.getByTestId("connection-status")).not.toHaveTextContent("Live");
    expect(themeControl().closest('[class*="text-[0px]"]')).toBeNull();
    expect(screen.getByRole("button", { name: /observer/i }).closest('[class*="text-[0px]"]')).toBeNull();
    expect(trailLinks()).toHaveLength(4);
  });

  it("folds the middle levels into a menu that lists them", async () => {
    navWidth = 650;
    renderBoardBar();
    await userEvent.click(within(trail()).getByRole("button", { name: "2 hidden levels" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitem", { name: "Laboratorio Interno" })).toHaveAttribute("href", "/acme");
    expect(within(menu).getByRole("menuitem", { name: "Boards" })).toHaveAttribute("href", "/acme/boards");
  });

  it("folds the first level too before any utility leaves the bar", () => {
    navWidth = 450;
    renderBoardBar();
    expect(trailLinks()).toEqual(["Plataforma Cauce"]);
    expect(within(trail()).getByRole("button", { name: "3 hidden levels" })).toBeInTheDocument();
    expect(themeControl().closest("details")).toBeNull();
  });

  it("only as the last step folds theme, language and docs behind More controls, never what carries a live figure", () => {
    navWidth = 300;
    renderBoardBar();
    const more = screen.getByLabelText("More controls").closest("details")!;
    expect(within(more).getByRole("button", { name: /system/i })).toBeInTheDocument();
    expect(within(more).getByRole("combobox", { name: "Language" })).toBeInTheDocument();
    expect(within(more).getByRole("link", { name: "Docs" })).toBeInTheDocument();
    expect(more).not.toContainElement(screen.getByRole("button", { name: /notifications/i }));
    expect(more).not.toContainElement(screen.getByTestId("connection-status"));
  });

  // In a browser the current level shrinks before the list overflows, so a
  // list that "fits" can still be hiding the current level behind an ellipsis.
  it("keeps going while the current level would be cut, even when the list itself fits", () => {
    navWidth = 650;
    Object.defineProperty(HTMLElement.prototype, "scrollWidth", {
      configurable: true,
      get(this: HTMLElement) {
        if (this.tagName === "OL") return Math.min(this.children.length * 200, navWidth);
        return this.getAttribute("aria-current") === "page" ? 400 : 0;
      },
    });
    Object.defineProperty(HTMLElement.prototype, "clientWidth", {
      configurable: true,
      get(this: HTMLElement) {
        if (this.tagName === "NAV") return navWidth;
        if (this.getAttribute("aria-current") !== "page") return 0;
        const others = (this.closest("ol")?.children.length ?? 1) - 1;
        return Math.max(0, navWidth - others * 200);
      },
    });
    renderBoardBar();
    expect(trailLinks()).toEqual(["Plataforma Cauce"]);
    expect(themeControl().closest("details")).toBeNull();
  });

  it("starts over from the full bar when the bar widens again", () => {
    navWidth = 300;
    renderBoardBar();
    expect(screen.queryByLabelText("More controls")).toBeInTheDocument();
    resizeBar(1400, 1000);
    expect(screen.queryByLabelText("More controls")).not.toBeInTheDocument();
    expect(trailLinks()).toHaveLength(4);
    expect(wordsShown()).toBe(true);
  });

  it("never remounts notifications or the observer while the bar changes shape, and never folds them", () => {
    navWidth = 1000;
    observerMounts.count = 0;
    renderBoardBar();
    const bell = screen.getByRole("button", { name: /notifications/i });
    const observer = screen.getByRole("button", { name: /observer/i });
    resizeBar(700, 300);
    const more = screen.getByLabelText("More controls").closest("details")!;
    expect(screen.getByRole("button", { name: /notifications/i })).toBe(bell);
    expect(screen.getByRole("button", { name: /observer/i })).toBe(observer);
    expect(more).not.toContainElement(observer);
    resizeBar(1400, 1000);
    expect(screen.getByRole("button", { name: /notifications/i })).toBe(bell);
    expect(screen.getByRole("button", { name: /observer/i })).toBe(observer);
    expect(observerMounts.count).toBe(1);
  });
});
