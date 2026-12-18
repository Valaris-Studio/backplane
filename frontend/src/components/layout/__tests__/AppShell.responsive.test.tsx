// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { QueryClient } from "@tanstack/react-query";
import { act, renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { workspaceKeys } from "@/lib/query-keys";
import { http, HttpResponse, server } from "@/test/msw-server";
import i18n from "@/i18n/config";
import { WorkspaceResolvedProvider } from "@/features/workspaces/hooks/use-workspace-resolved";

vi.mock("@/hooks/use-reduced-motion", () => ({ useReducedMotion: () => true }));
vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));
vi.mock("@/features/alerts/hooks/useCostAlerts", () => ({ useCostAlerts: () => {} }));
vi.mock("@/features/workspaces/components/CostAlertBanner", () => ({ CostAlertBanner: () => null }));

import { AppShell } from "../AppShell";

function responsiveViewport(initialWidth: number) {
  let width = initialWidth;
  const queries = new Map<string, { media: MediaQueryList; target: EventTarget }>();
  const matches = (query: string, atWidth: number) => {
    const breakpoint = query.match(/^\(max-width: (\d+)px\)$/);
    return breakpoint !== null && atWidth <= Number(breakpoint[1]);
  };

  vi.spyOn(window, "matchMedia").mockImplementation((query) => {
    const existing = queries.get(query);
    if (existing) return existing.media;
    const target = new EventTarget();
    const media = {
      get matches() { return matches(query, width); },
      media: query,
      onchange: null,
      addEventListener: target.addEventListener.bind(target),
      removeEventListener: target.removeEventListener.bind(target),
      dispatchEvent: target.dispatchEvent.bind(target),
      addListener: () => {},
      removeListener: () => {},
    } satisfies MediaQueryList;
    queries.set(query, { media, target });
    return media;
  });

  return async (nextWidth: number) => {
    const changed = [...queries].filter(([query]) => matches(query, width) !== matches(query, nextWidth));
    width = nextWidth;
    // Browsers deliver a separate change event for each crossed breakpoint.
    // Preserve that ordering so an intermediate tablet match can render.
    for (const [, { target }] of changed) {
      await act(async () => { target.dispatchEvent(new Event("change")); });
    }
  };
}

function sidebarToggle() {
  return screen.getByRole("button", { name: i18n.t("a11y.topbar.toggleSidebar") });
}

// Under 768px the top bar is compact and the full rail opens from "More" in
// the bottom bar, as a drawer.
function drawerOpener() {
  return within(screen.getByRole("navigation", { name: i18n.t("shell.mobileNav.label") })).getByRole("button", {
    name: i18n.t("shell.mobileNav.more"),
  });
}

function mobileCloseButton() {
  return screen.queryByRole("button", { name: i18n.t("a11y.sidebar.closeMobile") });
}

function drawer() {
  return screen.getByRole("dialog", { name: i18n.t("shell.drawer.label") });
}

beforeEach(() => {
  server.use(
    http.get("/api/auth/modes", () => HttpResponse.json({
      oidc_enabled: false, password_enabled: false, companion_enabled: false,
      dev_mode: true, login_path: "/login", logout_path: "/logout",
    })),
    http.get("/api/me", () => HttpResponse.json({
      id: "sidebar-owner", name: "Sidebar owner", email: "sidebar@example.test", avatar_url: null,
    })),
    http.get("/api/notifications", () => HttpResponse.json([])),
    http.get("/api/notifications/unread-count", () => HttpResponse.json({ count: 0 })),
  );
});

afterEach(() => { vi.restoreAllMocks(); });

describe("AppShell responsive sidebar preference", () => {
  it.each([false, true])("restores the desktop preference (collapsed: %s) independently of the mobile drawer", async (collapsed) => {
    const resize = responsiveViewport(1440);
    const user = userEvent.setup();
    renderWithProviders(<AppShell><h1>Page body</h1></AppShell>);
    const sidebar = screen.getByRole("complementary");
    expect(sidebar).toHaveClass("w-[var(--sidebar-width)]");
    if (collapsed) await user.click(sidebarToggle());
    const desktopWidth = collapsed ? "w-[var(--sidebar-collapsed-width)]" : "w-[var(--sidebar-width)]";
    expect(sidebar).toHaveClass(desktopWidth);

    await resize(390);
    expect(mobileCloseButton()).not.toBeInTheDocument();
    expect(sidebar.closest("[inert]")).not.toBeNull();
    await user.click(drawerOpener());
    expect(mobileCloseButton()).toBeInTheDocument();
    expect(drawer()).toHaveClass("translate-x-0");
    expect(sidebar.closest("[inert]")).toBeNull();
    expect(drawerOpener()).toHaveAttribute("aria-expanded", "true");

    await resize(1440);
    expect(sidebar).toHaveClass(desktopWidth);
    expect(mobileCloseButton()).not.toBeInTheDocument();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();

    await resize(390);
    expect(mobileCloseButton()).not.toBeInTheDocument();
    expect(sidebar.closest("[inert]")).not.toBeNull();
    expect(sidebar.closest("[class*='-translate-x-[110%]']")).not.toBeNull();
  });

  it("opens the drawer as a named dialog that takes focus, and keeps Tab off the page behind it", async () => {
    responsiveViewport(390);
    const user = userEvent.setup();
    renderWithProviders(<AppShell><h1>Page body</h1><button type="button">Page action</button></AppShell>);
    drawerOpener().focus();
    await user.keyboard("{Enter}");
    const opened = drawer();
    expect(opened).toHaveAttribute("aria-modal", "true");
    expect(opened).toContainElement(document.activeElement as HTMLElement);
    expect(screen.getByRole("main").closest("[inert]")).not.toBeNull();
    expect(screen.getByRole("navigation", { name: i18n.t("shell.mobileNav.label") }).closest("[inert]")).not.toBeNull();
    for (let press = 0; press < 25; press += 1) {
      await user.tab();
      expect(opened).toContainElement(document.activeElement as HTMLElement);
    }
  });

  it("closes the drawer from its own close button and hands focus back to More", async () => {
    responsiveViewport(390);
    const user = userEvent.setup();
    renderWithProviders(<AppShell><h1>Page body</h1></AppShell>);
    await user.click(drawerOpener());
    await user.click(within(drawer()).getByRole("button", { name: i18n.t("a11y.sidebar.closeMobile") }));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(drawerOpener()).toHaveFocus();
    expect(screen.getByRole("main").closest("[inert]")).toBeNull();
  });

  it("closes the drawer with Escape and hands focus back to More", async () => {
    responsiveViewport(390);
    const user = userEvent.setup();
    renderWithProviders(<AppShell><h1>Page body</h1></AppShell>);
    await user.click(drawerOpener());
    expect(mobileCloseButton()).toBeInTheDocument();
    await user.keyboard("{Escape}");
    expect(mobileCloseButton()).not.toBeInTheDocument();
    expect(screen.getByRole("complementary").closest("[inert]")).not.toBeNull();
    expect(drawerOpener()).toHaveFocus();
  });

  describe("navigations that start in the drawer", () => {
    function renderRoutedShell() {
      const workspaces = [
        { id: "w-acme", slug: "acme", name: "Acme Platform", created_by: "u", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
        { id: "w-lab", slug: "lab", name: "Laboratorio Interno", created_by: "u", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" },
      ];
      server.use(
        http.get("/api/workspaces", () => HttpResponse.json(workspaces)),
        http.get("/api/workspaces/acme/boards", () => HttpResponse.json([])),
      );
      // A resolved workspace is in the cache: WorkspaceLayout's own query put it there.
      const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
      for (const workspace of workspaces) queryClient.setQueryData(workspaceKeys.bySlug(workspace.slug), workspace);
      renderWithProviders(
        <Routes>
          <Route
            path="/:slug/*"
            element={
              <WorkspaceResolvedProvider resolved>
                <AppShell><h1>Page body</h1></AppShell>
              </WorkspaceResolvedProvider>
            }
          />
        </Routes>,
        { queryClient, routerProps: { initialEntries: ["/acme/notes"] } },
      );
    }

    it.each(["Merge queue", "Workspace settings"])("closes the drawer when its %s link is followed and puts focus on the new page", async (name) => {
      responsiveViewport(390);
      const user = userEvent.setup();
      renderRoutedShell();
      await user.click(drawerOpener());
      await user.click(within(drawer()).getByRole("link", { name }));
      expect(mobileCloseButton()).not.toBeInTheDocument();
      expect(screen.getByRole("main")).toHaveFocus();
    });

    it("closes the drawer when its workspace switcher moves to another workspace", async () => {
      responsiveViewport(390);
      const user = userEvent.setup();
      renderRoutedShell();
      await user.click(drawerOpener());
      const rail = screen.getByRole("complementary");
      await user.click(within(rail).getByRole("button", { name: /switch workspace/ }));
      await user.click(await within(screen.getByRole("menu")).findByRole("menuitem", { name: "Laboratorio Interno" }));
      expect(mobileCloseButton()).not.toBeInTheDocument();
      expect(rail.closest("[inert]")).not.toBeNull();
      expect(screen.getByRole("main")).toHaveFocus();
    });

    it("lets Escape close only the go-to palette opened from the drawer", async () => {
      responsiveViewport(390);
      const user = userEvent.setup();
      renderRoutedShell();
      await user.click(drawerOpener());
      await user.click(within(screen.getByRole("complementary")).getByRole("button", { name: "Search or go to…" }));
      await screen.findByRole("combobox", { name: "Search destinations, boards and workspaces" });
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("combobox", { name: "Search destinations, boards and workspaces" })).not.toBeInTheDocument();
      expect(mobileCloseButton()).toBeInTheDocument();
      expect(drawer()).toContainElement(document.activeElement as HTMLElement);
    });

    it("closes the drawer after the palette navigates and puts focus on the new page, not a hidden trigger", async () => {
      responsiveViewport(390);
      const user = userEvent.setup();
      renderRoutedShell();
      await user.click(drawerOpener());
      await user.click(within(screen.getByRole("complementary")).getByRole("button", { name: "Search or go to…" }));
      const input = await screen.findByRole("combobox", { name: "Search destinations, boards and workspaces" });
      await user.type(input, "members{Enter}");
      expect(mobileCloseButton()).not.toBeInTheDocument();
      expect(screen.getByRole("main")).toHaveFocus();
    });
  });

  it("automatically collapses at tablet width without replacing the expanded desktop preference", async () => {
    const resize = responsiveViewport(1440);
    renderWithProviders(<AppShell><h1>Page body</h1></AppShell>);
    const sidebar = screen.getByRole("complementary");
    expect(sidebar).toHaveClass("w-[var(--sidebar-width)]");

    await resize(900);
    expect(sidebar).toHaveClass("w-[var(--sidebar-collapsed-width)]");
    expect(mobileCloseButton()).not.toBeInTheDocument();

    await resize(1440);
    expect(sidebar).toHaveClass("w-[var(--sidebar-width)]");
  });
});
