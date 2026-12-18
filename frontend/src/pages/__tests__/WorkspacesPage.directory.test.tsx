// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { renderNavigationRouter } from "@/test/navigation-router";
import { http, HttpResponse, server } from "@/test/msw-server";
import type { Workspace } from "@/types/workspace";

const useWorkspacesMock = vi.fn();
// Override ONLY useWorkspaces; keep the real useCreateWorkspace (the create dialog uses it).
vi.mock("@/features/workspaces/api/use-workspaces", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/workspaces/api/use-workspaces")>()),
  useWorkspaces: () => useWorkspacesMock(),
}));

import { MAIN_CONTENT_ID } from "@/components/layout/main-content-id";
import { WorkspacesPage } from "../WorkspacesPage";

const HOUR_MS = 3_600_000;

function ws(name: string, slug: string, overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: slug,
    name,
    slug,
    created_by: "u1",
    created_at: "2026-05-01T00:00:00Z",
    updated_at: "2026-05-01T00:00:00Z",
    board_count: 2,
    card_count: 9,
    last_activity_at: new Date(Date.now() - 2 * HOUR_MS).toISOString(),
    ...overrides,
  };
}

const ACME = ws("Acme Platform", "acme-platform");
const ORBIT = ws("Orbit Tools", "orbit-tools", { card_count: 0, last_activity_at: new Date(Date.now() - 40 * 24 * HOUR_MS).toISOString() });
const HALCYON = ws("Halcyon", "halcyon", { card_count: 31, last_activity_at: new Date(Date.now() - 20 * 24 * HOUR_MS).toISOString() });

function listWith(data: Workspace[] | undefined, overrides: Record<string, unknown> = {}) {
  useWorkspacesMock.mockReturnValue({ data, isLoading: false, isError: false, refetch: vi.fn(), ...overrides });
}

function rowNames() {
  return screen.queryAllByRole("rowheader").map((cell) => within(cell).getByRole("link").textContent);
}

function filterChip(name: RegExp) {
  return within(screen.getByRole("group", { name: /^show$/i })).getByRole("button", { name });
}

beforeEach(() => {
  window.localStorage.clear();
  listWith([ACME, ORBIT, HALCYON]);
});

describe("WorkspacesPage directory", () => {
  it("titles the page and states the total number of workspaces", () => {
    renderWithProviders(<WorkspacesPage />);
    expect(screen.getByRole("heading", { level: 1, name: "Workspaces" })).toBeInTheDocument();
    expect(screen.getByText("3 workspaces")).toBeInTheDocument();
  });

  it("lists every workspace in one table, most recently active first by default", () => {
    renderWithProviders(<WorkspacesPage />);
    expect(screen.getByRole("table", { name: /workspaces/i })).toBeInTheDocument();
    expect(rowNames()).toEqual(["Acme Platform", "Halcyon", "Orbit Tools"]);
  });

  it("offers the three filters with their counts and marks the selected one", () => {
    renderWithProviders(<WorkspacesPage />);
    expect(filterChip(/^all/i)).toHaveAttribute("aria-pressed", "true");
    expect(filterChip(/^all/i)).toHaveTextContent("3");
    expect(filterChip(/active this week/i)).toHaveAttribute("aria-pressed", "false");
    expect(filterChip(/active this week/i)).toHaveTextContent("1");
    expect(filterChip(/without cards/i)).toHaveTextContent("1");
  });

  it("narrows the table to the chosen filter", async () => {
    const user = userEvent.setup();
    renderWithProviders(<WorkspacesPage />);
    await user.click(filterChip(/without cards/i));
    expect(filterChip(/without cards/i)).toHaveAttribute("aria-pressed", "true");
    expect(filterChip(/^all/i)).toHaveAttribute("aria-pressed", "false");
    expect(rowNames()).toEqual(["Orbit Tools"]);
    await user.click(filterChip(/active this week/i));
    expect(rowNames()).toEqual(["Acme Platform"]);
  });

  it("combines search and filter, and the filter counts follow the search", async () => {
    const user = userEvent.setup();
    renderWithProviders(<WorkspacesPage />);
    await user.type(screen.getByRole("textbox", { name: /search workspaces by name or address/i }), "t");
    // "t" matches Acme Platform and Orbit Tools, not Halcyon.
    expect(filterChip(/^all/i)).toHaveTextContent("2");
    expect(filterChip(/active this week/i)).toHaveTextContent("1");
    expect(filterChip(/without cards/i)).toHaveTextContent("1");
    await user.clear(screen.getByRole("textbox", { name: /search workspaces/i }));
    await user.type(screen.getByRole("textbox", { name: /search workspaces/i }), "halcyon");
    expect(filterChip(/^all/i)).toHaveTextContent("1");
    expect(filterChip(/without cards/i)).toHaveTextContent("0");
    await user.click(filterChip(/^all/i));
    expect(rowNames()).toEqual(["Halcyon"]);
  });

  it("announces how many workspaces are shown once searching pauses, in one persistent status region", async () => {
    const user = userEvent.setup();
    renderWithProviders(<WorkspacesPage />);
    const region = document.querySelector('[data-directory-announcer][role="status"]')!;
    expect(region).toBeInTheDocument();
    expect(region).toHaveTextContent("");
    await user.type(screen.getByRole("textbox", { name: /search workspaces/i }), "orbit");
    await waitFor(() => expect(region).toHaveTextContent("1 workspace shown"), { timeout: 3000 });
    await user.click(filterChip(/active this week/i));
    // Cleared at once so the next count is announced as a change.
    expect(region).toHaveTextContent("");
    await waitFor(() => expect(region).toHaveTextContent("0 workspaces shown"), { timeout: 3000 });
  });

  it("focuses the search with the / key without typing the slash", async () => {
    const user = userEvent.setup();
    renderWithProviders(<WorkspacesPage />);
    const search = screen.getByRole("textbox", { name: /search workspaces/i });
    expect(search).toHaveAttribute("aria-keyshortcuts", "/");
    await user.keyboard("/");
    expect(search).toHaveFocus();
    expect(search).toHaveValue("");
  });

  it("clears the search with Escape", async () => {
    const user = userEvent.setup();
    renderWithProviders(<WorkspacesPage />);
    const search = screen.getByRole("textbox", { name: /search workspaces/i });
    await user.type(search, "orbit");
    expect(rowNames()).toEqual(["Orbit Tools"]);
    await user.keyboard("{Escape}");
    expect(search).toHaveValue("");
    expect(rowNames()).toHaveLength(3);
  });

  it("says what was searched under which filter when nothing matches, and clears both", async () => {
    const user = userEvent.setup();
    renderWithProviders(<WorkspacesPage />);
    await user.click(filterChip(/without cards/i));
    await user.type(screen.getByRole("textbox", { name: /search workspaces/i }), "acme");
    expect(screen.getByText("No workspaces match “acme”")).toBeInTheDocument();
    expect(screen.getByText(/only “without cards” is shown\. you have 3 workspaces in all\./i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /clear search and filter/i }));
    expect(screen.getByRole("textbox", { name: /search workspaces/i })).toHaveValue("");
    expect(filterChip(/^all/i)).toHaveAttribute("aria-pressed", "true");
    expect(rowNames()).toHaveLength(3);
  });

  it("offers to show everything when a filter alone leaves nothing", async () => {
    listWith([ACME, HALCYON]);
    const user = userEvent.setup();
    renderWithProviders(<WorkspacesPage />);
    await user.click(filterChip(/without cards/i));
    expect(screen.getByText(/no workspaces under “without cards”/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /show all workspaces/i }));
    expect(rowNames()).toHaveLength(2);
  });

  it("reports a failed load with a way to retry instead of claiming there are no workspaces", async () => {
    const refetch = vi.fn();
    listWith(undefined, { isError: true, refetch });
    const user = userEvent.setup();
    renderWithProviders(<WorkspacesPage />);
    expect(screen.getByText(/we couldn't load your workspaces/i)).toBeInTheDocument();
    expect(screen.queryByText(/no workspaces yet/i)).toBeNull();
    await user.click(screen.getByRole("button", { name: /try again/i }));
    expect(refetch).toHaveBeenCalled();
  });

  it("keeps the list when only a background refresh failed", () => {
    listWith([ACME], { isError: true });
    renderWithProviders(<WorkspacesPage />);
    expect(rowNames()).toEqual(["Acme Platform"]);
    expect(screen.queryByText(/we couldn't load your workspaces/i)).toBeNull();
  });

  it("states that there are no workspaces in one sentence next to the create action", () => {
    listWith([]);
    renderWithProviders(<WorkspacesPage />);
    expect(screen.getByText("You have no workspaces yet.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /create workspace/i })).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
  });

  it("keeps the sort menu and direction toggle available independent of the width of the directory", () => {
    renderWithProviders(<WorkspacesPage />);
    const controls = screen.getByRole("button", { name: /descending order/i }).parentElement!;
    expect(controls).toContainElement(screen.getByRole("button", { name: "Sort by: Activity" }));
    expect(controls.closest('[data-panel-body="1"]')).toBeInTheDocument();
  });

  it("keeps the directory and the global overview in separately adjustable panels", () => {
    renderWithProviders(<WorkspacesPage />);
    expect(screen.getAllByRole("separator", { name: /./ })).toHaveLength(2);
    expect(screen.getByRole("complementary").closest('[data-panel-body="2"]')).toBeInTheDocument();
  });

  it("sorts from the column headers and keeps the choice for the next visit", async () => {
    const user = userEvent.setup();
    const { unmount } = renderWithProviders(<WorkspacesPage />);
    await user.click(screen.getByRole("button", { name: /^cards$/i }));
    expect(rowNames()).toEqual(["Halcyon", "Acme Platform", "Orbit Tools"]);
    await user.click(screen.getByRole("button", { name: /^cards$/i }));
    expect(rowNames()).toEqual(["Orbit Tools", "Acme Platform", "Halcyon"]);
    unmount();
    renderWithProviders(<WorkspacesPage />);
    expect(rowNames()).toEqual(["Orbit Tools", "Acme Platform", "Halcyon"]);
    expect(screen.getByRole("button", { name: /^cards$/i }).closest("th")).toHaveAttribute("aria-sort", "ascending");
  });

  it("starts with global activity open, unless explicitly closed", () => {
    const { unmount } = renderWithProviders(<WorkspacesPage />);
    const trend = screen.getByRole("region", { name: /activity trend/i });
    expect(screen.getByRole("complementary")).toContainElement(trend);
    expect(within(trend).getByRole("button", { name: /activity trend/i })).toHaveAttribute("aria-expanded", "true");
    unmount();
    localStorage.setItem("valaris.activityTrend.globalOpen", "false");
    renderWithProviders(<WorkspacesPage />);
    expect(screen.getByRole("button", { name: /activity trend/i })).toHaveAttribute("aria-expanded", "false");
  });

  it("marks the page frame the full-width trend measures: the main landmark under the bar, holding the trend", () => {
    renderWithProviders(<WorkspacesPage />);
    const frame = document.querySelector("[data-page-frame]")!;
    expect(frame).toBe(screen.getByRole("main"));
    expect(frame).toContainElement(screen.getByRole("region", { name: /activity trend/i }));
    expect(frame).not.toContainElement(screen.getByRole("banner"));
  });

  it("makes the main region the skip link's target, focusable by script only and without a page-wide ring", () => {
    renderWithProviders(<WorkspacesPage />);
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", MAIN_CONTENT_ID);
    expect(main).toHaveAttribute("tabindex", "-1");
    expect(main).toHaveClass("focus:outline-none");
  });

  it("puts what awaits an answer and the person's sessions in the side column", () => {
    renderWithProviders(<WorkspacesPage />);
    const aside = screen.getByRole("complementary");
    expect(within(aside).getByRole("heading", { name: /awaiting your answer|to answer|for you to answer/i })).toBeInTheDocument();
    expect(within(aside).getByRole("heading", { name: /your sessions/i })).toBeInTheDocument();
  });

  it("creates a workspace from the title row and opens it", async () => {
    server.use(http.post("/api/workspaces", async ({ request }) => {
      const body = (await request.json()) as { name: string; slug: string };
      return HttpResponse.json(ws(body.name, body.slug), { status: 201 });
    }));
    const user = userEvent.setup();
    const { router } = renderNavigationRouter([
      { path: "/", element: <WorkspacesPage /> },
      { path: "/:slug", element: <h1>Opened workspace</h1> },
    ]);
    await user.click(await screen.findByRole("button", { name: /new workspace/i }));
    await user.type(screen.getByPlaceholderText("My Workspace"), "Nueva Sede");
    await user.click(screen.getByRole("button", { name: /^create$/i }));
    await screen.findByRole("heading", { name: "Opened workspace" });
    expect(router.state.location.pathname).toBe("/nueva-sede");
  });

  it("keeps the search and the filter when the person comes back from a workspace", async () => {
    const user = userEvent.setup();
    const { router } = renderNavigationRouter([
      { path: "/", element: <WorkspacesPage /> },
      { path: "/:slug", element: <h1>Opened workspace</h1> },
    ]);
    await user.click(await screen.findByRole("button", { name: /active this week/i }));
    await user.type(screen.getByRole("textbox", { name: /search workspaces/i }), "acme");
    await user.click(screen.getByRole("link", { name: "Acme Platform" }));
    await screen.findByRole("heading", { name: "Opened workspace" });
    await act(() => router.navigate(-1));
    await waitFor(() => expect(screen.getByRole("textbox", { name: /search workspaces/i })).toHaveValue("acme"));
    expect(screen.getByRole("button", { name: /active this week/i })).toHaveAttribute("aria-pressed", "true");
    expect(rowNames()).toEqual(["Acme Platform"]);
  });
});
