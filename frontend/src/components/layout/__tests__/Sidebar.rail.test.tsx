// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { QueryClient } from "@tanstack/react-query";
import { act, renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { stubAuthModes } from "@/features/sessions/__tests__/fixtures";
import { WorkspaceResolvedProvider } from "@/features/workspaces/hooks/use-workspace-resolved";
import { boardKeys, workspaceKeys } from "@/lib/query-keys";
import i18n from "@/i18n/config";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { Sidebar } from "../Sidebar";

const ACME = { id: "w-acme", slug: "acme", name: "Acme Platform", created_by: "u1", created_at: "2026-01-01T00:00:00Z", updated_at: "2026-01-01T00:00:00Z" };
const WORKSPACES = [
  ACME,
  { ...ACME, id: "w-ops", slug: "operaciones", name: "Operaciones Señuelo" },
  { ...ACME, id: "w-lab", slug: "lab", name: "Laboratorio Interno" },
];

function cachingClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: Infinity, staleTime: Infinity } },
  });
}

function renderRail({
  path = "/acme/notes",
  collapsed = false,
  resolved = true,
  queryClient = cachingClient(),
}: { path?: string; collapsed?: boolean; resolved?: boolean; queryClient?: QueryClient } = {}) {
  queryClient.setQueryData(workspaceKeys.bySlug("acme"), ACME);
  renderWithProviders(
    <Routes>
      <Route
        path="/:slug/*"
        element={
          <WorkspaceResolvedProvider resolved={resolved}>
            <Sidebar collapsed={collapsed} isMobile={false} mobileOpen={false} onCloseMobile={() => {}} />
          </WorkspaceResolvedProvider>
        }
      />
      <Route path="/" element={<p>All workspaces page</p>} />
    </Routes>,
    { queryClient, routerProps: { initialEntries: [path] } },
  );
  return queryClient;
}

function queryClientForDrawer() {
  const queryClient = cachingClient();
  queryClient.setQueryData(workspaceKeys.bySlug("acme"), ACME);
  renderWithProviders(
    <Routes>
      <Route
        path="/:slug/*"
        element={
          <WorkspaceResolvedProvider resolved>
            <Sidebar collapsed={false} isMobile mobileOpen onCloseMobile={() => {}} />
          </WorkspaceResolvedProvider>
        }
      />
    </Routes>,
    { queryClient, routerProps: { initialEntries: ["/acme/notes"] } },
  );
}

let workspaceListReads = 0;

beforeEach(() => {
  workspaceListReads = 0;
  stubAuthModes(true);
  server.use(
    http.get("/api/workspaces", () => {
      workspaceListReads += 1;
      return HttpResponse.json(WORKSPACES);
    }),
  );
});

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("Sidebar rail", () => {
  it("leads with the brand mark, which goes home", () => {
    renderRail();
    expect(screen.getByRole("link", { name: "Backplane" })).toHaveAttribute("href", "/");
  });

  it("heads the rail with the workspace's name, never its slug", () => {
    renderRail();
    const switcher = screen.getByRole("button", { name: /Acme Platform/ });
    expect(switcher).toHaveAttribute("aria-haspopup", "menu");
    expect(screen.queryByText("acme")).not.toBeInTheDocument();
  });

  it("asks for the workspace list only when the switcher opens", async () => {
    renderRail();
    await new Promise((settle) => setTimeout(settle, 50));
    expect(workspaceListReads).toBe(0);
    await userEvent.click(screen.getByRole("button", { name: /Acme Platform/ }));
    await waitFor(() => expect(workspaceListReads).toBe(1));
  });

  it("switches workspace from a filterable menu that marks the current one", async () => {
    const user = userEvent.setup();
    renderRail();
    await user.click(screen.getByRole("button", { name: /Acme Platform/ }));
    const menu = await screen.findByRole("menu");
    const current = await within(menu).findByRole("menuitem", { name: /Acme Platform/ });
    expect(current).toHaveAccessibleName(/current/);
    expect(current).toHaveAttribute("aria-current", "true");
    expect(within(menu).getByRole("menuitem", { name: "Laboratorio Interno" })).toHaveAttribute("href", "/lab");

    await user.type(within(menu).getByRole("textbox", { name: "Find a workspace" }), "senuelo");
    expect(within(menu).getByRole("menuitem", { name: "Operaciones Señuelo" })).toHaveAttribute("href", "/operaciones");
    expect(within(menu).queryByRole("menuitem", { name: "Laboratorio Interno" })).not.toBeInTheDocument();
    expect(within(menu).getByRole("menuitem", { name: "All workspaces" })).toHaveAttribute("href", "/");
  });

  // A legacy address with a leading backslash would resolve like "//host" in a browser.
  it.each(["\\example.invalid", "\\\\example.invalid", "/\\example.invalid"])(
    "keeps a workspace link on this origin even for the stored address %s",
    async (legacySlug) => {
      server.use(http.get("/api/workspaces", () => HttpResponse.json([...WORKSPACES, { ...ACME, id: "w-legacy", slug: legacySlug, name: "Legacy" }])));
      const user = userEvent.setup();
      renderRail();
      await user.click(screen.getByRole("button", { name: /Acme Platform/ }));
      const legacy = await within(await screen.findByRole("menu")).findByRole("menuitem", { name: "Legacy" });
      expect(legacy).toHaveAttribute("href", `/${encodeURIComponent(legacySlug)}`);
    },
  );

  it("says so when no workspace matches the filter", async () => {
    const user = userEvent.setup();
    renderRail();
    await user.click(screen.getByRole("button", { name: /Acme Platform/ }));
    const menu = await screen.findByRole("menu");
    await within(menu).findByRole("menuitem", { name: "Laboratorio Interno" });
    await user.type(within(menu).getByRole("textbox", { name: "Find a workspace" }), "zzz");
    expect(within(menu).getByText("No workspace matches “zzz”.")).toBeInTheDocument();
  });

  it("orders every destination as the information architecture sets it, under plain group labels", async () => {
    renderRail();
    await screen.findByRole("link", { name: "My sessions" });
    const nav = screen.getByRole("navigation", { name: "Workspace" });
    const labels = within(nav).getAllByRole("link").map((link) => link.textContent?.trim());
    expect(labels).toEqual([
      "Dashboard",
      "Resolution center",
      "Approvals",
      "Boards",
      "Merge queue",
      "Notes",
      "Resources",
      "My sessions",
      "History",
      "Runners",
      "Skills",
      "Members",
      "Channels",
    ]);
    for (const group of ["Work", "Context", "Agents", "Team"]) {
      expect(within(nav).getByRole("list", { name: group })).toBeInTheDocument();
    }
    // Sentence case, like every other label in the rail.
    expect(screen.getByRole("link", { name: "Workspace settings" })).toHaveAttribute("href", "/acme/settings");
  });

  it("marks only the current place, for assistive technology too", () => {
    renderRail({ path: "/acme/boards/b-1/kanban" });
    expect(screen.getByRole("link", { name: "Boards" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("link", { name: "Notes" })).not.toHaveAttribute("aria-current");
  });

  it("puts a lamp and a figure beside a destination that waits on you, spoken as words", async () => {
    server.use(
      http.get("/api/workspaces/acme/approvals", () =>
        HttpResponse.json(Array.from({ length: 50 }, (_, index) => ({ id: `ap-${index}` }))),
      ),
    );
    renderRail();
    const approvals = screen.getByRole("link", { name: /^Approvals/ });
    await waitFor(() => expect(approvals).toHaveAccessibleName("Approvals 50 or more approvals pending"));
    expect(approvals.querySelector('[data-lamp="waiting"]')).not.toBeNull();
    expect(approvals).toHaveTextContent("50+");
  });

  // Deleting a workspace drops its cache subtree before the router leaves it.
  // A counter that re-rendered then would rebuild its removed query and ask a
  // deleted workspace for its approvals (a 404 in the console-clean gate).
  it.each([false, true])("asks nothing more of a workspace once it is removed from the cache (collapsed: %s)", async (collapsed) => {
    let approvalReads = 0;
    server.use(
      http.get("/api/workspaces/acme/approvals", () => {
        approvalReads += 1;
        return HttpResponse.json([{ id: "ap-1" }]);
      }),
    );
    const queryClient = renderRail({ collapsed });
    await waitFor(() => expect(screen.getByRole("link", { name: /^Approvals/ })).toHaveAccessibleName("Approvals 1 approval pending"));
    expect(approvalReads).toBe(1);
    act(() => {
      queryClient.removeQueries({ queryKey: workspaceKeys.bySlug("acme") });
    });
    await new Promise((settle) => setTimeout(settle, 50));
    expect(approvalReads).toBe(1);
    expect(screen.getByRole("link", { name: "Approvals" })).toHaveAttribute("href", "/acme/approvals");
  });

  it("counts the boards a page already loaded, without asking for them itself", async () => {
    let boardListReads = 0;
    server.use(
      http.get("/api/workspaces/acme/boards", () => {
        boardListReads += 1;
        return HttpResponse.json([]);
      }),
    );
    const queryClient = cachingClient();
    renderRail({ queryClient });
    const boards = screen.getByRole("link", { name: /^Boards/ });
    expect(boards).toHaveAccessibleName("Boards");
    act(() => {
      queryClient.setQueryData(boardKeys.byWorkspace("acme"), [{ id: "b-1" }, { id: "b-2" }, { id: "b-3" }]);
    });
    expect(boards).toHaveAccessibleName("Boards 3 boards");
    expect(boards).toHaveTextContent("3");
    await new Promise((settle) => setTimeout(settle, 50));
    expect(boardListReads).toBe(0);
  });

  it("offers the go-to search with its keyboard shortcut", () => {
    renderRail();
    const goTo = screen.getByRole("button", { name: "Search or go to…" });
    // jsdom is not an Apple platform: Ctrl+K, as the shortcut is matched off Apple.
    expect(goTo).toHaveAttribute("aria-keyshortcuts", "Control+K");
  });

  it("shows the approvals figure in the collapsed rail too, as it shows the decisions figure", async () => {
    server.use(
      http.get("/api/workspaces/acme/approvals", () =>
        HttpResponse.json(Array.from({ length: 3 }, (_, index) => ({ id: `ap-${index}` }))),
      ),
    );
    renderRail({ collapsed: true });
    const approvals = screen.getByRole("link", { name: /^Approvals/ });
    await waitFor(() => expect(approvals).toHaveAccessibleName("Approvals 3 approvals pending"));
    expect(approvals).toHaveTextContent("3");
  });

  // A long label in any language wraps to a second line rather than being cut
  // ("Configurações do espaço de trabalho" in the foot).
  it("lets a long destination name wrap instead of cutting it", async () => {
    await i18n.changeLanguage("pt-BR");
    renderRail();
    const settings = screen.getByRole("link", { name: "Configurações do espaço de trabalho" });
    expect(settings.className).toContain("min-h-[34px]");
    expect(settings.className).not.toMatch(/(^|\s)h-\[34px\]/);
    expect(within(settings).getByText("Configurações do espaço de trabalho").className).not.toContain("truncate");
  });

  it("keeps every destination named when collapsed to icons, and shows the name on focus", async () => {
    const user = userEvent.setup();
    renderRail({ collapsed: true });
    await screen.findByRole("link", { name: "My sessions" });
    const boards = screen.getByRole("link", { name: "Boards" });
    expect(boards).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Acme Platform/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Search or go to…" })).toBeInTheDocument();
    await user.hover(boards);
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Boards");
  });

  // Every rail item sits 36px square at x 10..46, y 200..236 here; its name
  // belongs beside it (right edge, vertical middle), never at the viewport's corner.
  it.each([
    ["the destination", () => screen.getByRole("link", { name: "Boards" }), "Boards"],
    ["the workspace head", () => screen.getByRole("button", { name: /Acme Platform/ }), "Acme Platform"],
    ["the go-to search", () => screen.getByRole("button", { name: "Search or go to…" }), "Search or go to…"],
  ])("shows %s's name beside it when collapsed, on focus and on hover", async (_, item, name) => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 10, y: 200, width: 36, height: 36 }),
    );
    const user = userEvent.setup();
    renderRail({ collapsed: true });
    await screen.findByRole("link", { name: "My sessions" });

    act(() => item().focus());
    const onFocus = await screen.findByRole("tooltip");
    expect(onFocus).toHaveTextContent(name);
    expect(onFocus.style.left).toBe("46px");
    expect(onFocus.style.top).toBe("218px");

    act(() => item().blur());
    await user.hover(item());
    const onHover = await screen.findByRole("tooltip");
    expect(onHover.style.left).toBe("46px");
    expect(onHover.style.top).toBe("218px");
    vi.restoreAllMocks();
  });

  it("shows one name at a time, the one last pointed at or focused", async () => {
    const user = userEvent.setup();
    renderRail({ collapsed: true });
    await screen.findByRole("link", { name: "My sessions" });
    act(() => screen.getByRole("link", { name: "Notes" }).focus());
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Notes");
    await user.hover(screen.getByRole("link", { name: "Runners" }));
    await waitFor(() => expect(screen.getAllByRole("tooltip")).toHaveLength(1));
    expect(screen.getByRole("tooltip")).toHaveTextContent("Runners");
  });

  it("keeps the boards count and the live sessions in the names when collapsed", async () => {
    server.use(http.get("/api/workspaces/acme/sessions/summary", () => HttpResponse.json({ live_count: 2 })));
    const queryClient = cachingClient();
    renderRail({ collapsed: true, queryClient });
    act(() => {
      queryClient.setQueryData(boardKeys.byWorkspace("acme"), [{ id: "b-1" }, { id: "b-2" }, { id: "b-3" }]);
    });
    expect(screen.getByRole("link", { name: /^Boards/ })).toHaveAccessibleName("Boards 3 boards");
    const sessions = await screen.findByRole("link", { name: /^My sessions/ });
    await waitFor(() => expect(sessions).toHaveAccessibleName("My sessions 2 live sessions"));
    // Live sessions are a signal, drawn on the icon's corner like the other figures.
    expect(sessions).toHaveTextContent("2");
  });

  // 44px rows cannot all fit a phone's height, so the drawer's list fades at
  // its bottom edge while it continues, and pads its end so the last row is
  // clear of the fade once reached.
  it("shows that the drawer's list continues below the fold", () => {
    queryClientForDrawer();
    const nav = screen.getByRole("navigation", { name: "Workspace" });
    expect(nav.className).toContain("scroll-fade-bottom");
    expect(nav.className).toContain("pb-[28px]");
  });

  it("does not fade the list of the desktop rail", () => {
    renderRail();
    expect(screen.getByRole("navigation", { name: "Workspace" }).className).not.toContain("scroll-fade-bottom");
  });

  it("still links every destination on a workspace that did not resolve, without naming it", () => {
    renderRail({ resolved: false, queryClient: new QueryClient() });
    expect(screen.getByRole("link", { name: "Notes" })).toHaveAttribute("href", "/acme/notes");
    expect(screen.queryByText("acme")).not.toBeInTheDocument();
  });
});
