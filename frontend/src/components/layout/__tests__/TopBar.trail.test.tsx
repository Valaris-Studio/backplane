// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { useState, type ReactNode } from "react";
import { Route, Routes } from "react-router-dom";
import { QueryClient } from "@tanstack/react-query";
import { act, renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { useOpenItemTitle } from "@/features/goto/use-document-title";
import { WorkspaceResolvedProvider } from "@/features/workspaces/hooks/use-workspace-resolved";
import { boardKeys, workspaceKeys } from "@/lib/query-keys";
import i18n from "@/i18n/config";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { TopBar } from "../TopBar";

const ACME = { id: "w-acme", slug: "acme", name: "Acme Platform", created_by: "u1", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };

function cachingClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity, enabled: false } } });
}

function renderBar(
  path: string,
  { isMobile = false, queryClient = cachingClient(), page = null }: { isMobile?: boolean; queryClient?: QueryClient; page?: ReactNode } = {},
) {
  queryClient.setQueryData(workspaceKeys.bySlug("acme"), ACME);
  renderWithProviders(
    <Routes>
      {["/:slug", "/:slug/boards/:boardId/*", "/:slug/documentation/:sectionSlug", "/:slug/*"].map((pattern) => (
        <Route
          key={pattern}
          path={pattern}
          element={
            <WorkspaceResolvedProvider resolved>
              <TopBar isMobile={isMobile} sidebarCollapsed={false} onToggleSidebar={() => {}} />
              {page}
            </WorkspaceResolvedProvider>
          }
        />
      ))}
    </Routes>,
    { queryClient, routerProps: { initialEntries: [path] } },
  );
  return queryClient;
}

afterEach(async () => {
  await i18n.changeLanguage("en");
  document.title = "";
});

describe("TopBar trail and title", () => {
  it("builds the trail from names, with the current level marked", () => {
    const client = cachingClient();
    client.setQueryData(boardKeys.detail("acme", "plataforma-cauce"), { id: "b-1", name: "Plataforma Cauce" });
    renderBar("/acme/boards/plataforma-cauce/kanban", { queryClient: client });
    const trail = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(within(trail).getAllByRole("link").map((link) => link.textContent)).toEqual([
      "Workspaces",
      "Acme Platform",
      "Boards",
      "Plataforma Cauce",
    ]);
    expect(within(trail).getByRole("link", { name: "Plataforma Cauce" })).toHaveAttribute("aria-current", "page");
    expect(screen.queryByText("acme")).not.toBeInTheDocument();
    expect(screen.queryByText("plataforma-cauce")).not.toBeInTheDocument();
  });

  it("names a board from the workspace's board list when its detail is not cached, and follows a rename", () => {
    const client = cachingClient();
    client.setQueryData(boardKeys.byWorkspace("acme"), [{ id: "b-1", slug: "plataforma-cauce", name: "Plataforma Cauce" }]);
    renderBar("/acme/boards/plataforma-cauce/notes", { queryClient: client });
    expect(screen.getByRole("link", { name: "Plataforma Cauce" })).toBeInTheDocument();
    act(() => {
      client.setQueryData(boardKeys.detail("acme", "plataforma-cauce"), { id: "b-1", name: "Cauce" });
    });
    expect(screen.getByRole("link", { name: "Cauce" })).toBeInTheDocument();
  });

  it("names the browser tab after the page, most specific first", async () => {
    const client = cachingClient();
    client.setQueryData(boardKeys.detail("acme", "plataforma-cauce"), { id: "b-1", name: "Plataforma Cauce" });
    renderBar("/acme/boards/plataforma-cauce/kanban", { queryClient: client });
    await waitFor(() => expect(document.title).toBe("Kanban · Plataforma Cauce · Acme Platform · Backplane"));
  });

  it("names the browser tab after a card or note open over the page, ahead of the page, until it closes", async () => {
    function OpenItem({ name }: { name: string }) {
      useOpenItemTitle(name);
      return null;
    }
    function Sheet() {
      const [open, setOpen] = useState(true);
      return (
        <>
          {open ? <OpenItem name="Fix the login loop" /> : null}
          <button type="button" onClick={() => setOpen(false)}>Close sheet</button>
        </>
      );
    }
    const client = cachingClient();
    client.setQueryData(boardKeys.detail("acme", "plataforma-cauce"), { id: "b-1", name: "Plataforma Cauce" });
    renderBar("/acme/boards/plataforma-cauce/kanban", { queryClient: client, page: <Sheet /> });
    await waitFor(() =>
      expect(document.title).toBe("Fix the login loop · Kanban · Plataforma Cauce · Acme Platform · Backplane"),
    );
    await userEvent.click(screen.getByRole("button", { name: "Close sheet" }));
    await waitFor(() => expect(document.title).toBe("Kanban · Plataforma Cauce · Acme Platform · Backplane"));
  });

  it("names the workspace dashboard's tab after the workspace, in the reader's language for sections", async () => {
    renderBar("/acme");
    await waitFor(() => expect(document.title).toBe("Acme Platform · Backplane"));
  });

  it.each([
    ["en", "What Backplane Is", "Documentation"],
    ["es", "Qué es Backplane", "Documentación"],
  ])("names a documentation section by its own %s title, in the trail and the tab", async (language, sectionTitle, documentation) => {
    await i18n.changeLanguage(language);
    renderBar("/acme/documentation/what-backplane-is");
    // The titles load with the documentation's own chunk; the humanized slug holds the place until then.
    const current = await screen.findByRole("link", { name: sectionTitle });
    expect(current).toHaveAttribute("aria-current", "page");
    expect(screen.queryByText("what backplane is")).not.toBeInTheDocument();
    await waitFor(() => expect(document.title).toBe(`${sectionTitle} · ${documentation} · Acme Platform · Backplane`));
  });

  it("keeps every utility the bar had, each with its label where it has one", async () => {
    renderBar("/acme/notes");
    expect(screen.getByRole("button", { name: "Toggle sidebar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /system/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /notifications/i })).toBeInTheDocument();
    expect(screen.getByTestId("connection-status")).toHaveTextContent("Live");
    expect(screen.getByTestId("connection-status").parentElement).toHaveTextContent(/^Live, Live updates connected$/);
    expect(screen.getByRole("link", { name: "Docs" })).toHaveAttribute("href", "/acme/documentation");
    expect(screen.getByRole("combobox", { name: "Language" })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /account/i })).toBeInTheDocument();
  });

  it("holds one height whatever the scroll, so sticky offsets built on it stay true", () => {
    const { container } = { container: document.body };
    renderBar("/acme/notes");
    const header = container.querySelector("header")!;
    expect(header.className).toContain("h-[var(--topbar-height)]");
    expect(header.className).toContain("sticky");
    expect(header.className).not.toMatch(/backdrop-blur|shadow|rounded/);
  });
});

describe("TopBar under 768px", () => {
  it("leads deeper pages with a way back to the level above and names the current one", () => {
    const client = cachingClient();
    client.setQueryData(boardKeys.detail("acme", "plataforma-cauce"), { id: "b-1", name: "Plataforma Cauce" });
    renderBar("/acme/boards/plataforma-cauce/kanban", { isMobile: true, queryClient: client });
    expect(screen.getByRole("link", { name: "Back to Boards" })).toHaveAttribute("href", "/acme/boards");
    expect(screen.getByText("Plataforma Cauce")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Breadcrumb" })).not.toBeInTheDocument();
  });

  it.each(["/acme", "/acme/notes", "/acme/boards/plataforma-cauce/kanban"])(
    "on %s, reaches every workspace in one tap through the brand mark",
    (path) => {
      renderBar(path, { isMobile: true });
      const banner = screen.getByRole("banner");
      const home = within(banner).getByRole("link", { name: "Backplane" });
      expect(home).toHaveAttribute("href", "/");
      expect(banner.firstElementChild).toBe(home);
    },
  );

  // At 320px a long name ran under the bell: the menu's own wrapper sized
  // itself to the whole name. Every box from the bar's slot to the name gives way.
  it("lets a long workspace name shorten with an ellipsis rather than run under the bell", () => {
    renderBar("/acme", { isMobile: true });
    const switcher = screen.getByRole("button", { name: /switch workspace/i });
    const menuRoot = switcher.parentElement!;
    const fit = menuRoot.parentElement!;
    expect(fit.className).toMatch(/(^|\s)flex(\s|$)/);
    expect(fit.className).toMatch(/(^|\s)min-w-0(\s|$)/);
    expect(fit.className).toContain("[&>div]:min-w-0");
    expect(within(switcher).getByText("Acme Platform").className).toContain("truncate");
  });

  it("heads the workspace's own page with the workspace switcher", () => {
    renderBar("/acme", { isMobile: true });
    expect(screen.getByRole("button", { name: /Acme Platform/ })).toHaveAttribute("aria-haspopup", "menu");
  });

  it("keeps notifications and the account at hand and folds the rest behind More controls", async () => {
    renderBar("/acme/notes", { isMobile: true });
    expect(screen.getByRole("button", { name: /notifications/i })).toBeInTheDocument();
    expect(await screen.findByRole("button", { name: /account/i })).toBeInTheDocument();
    const more = screen.getByLabelText("More controls");
    expect(within(more.closest("details")!).getByRole("link", { name: "Docs" })).toBeInTheDocument();
  });
});
