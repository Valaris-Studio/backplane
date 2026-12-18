// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, expect, it, vi } from "vitest";
import { Route, Routes, useNavigate } from "react-router-dom";
import { QueryClient } from "@tanstack/react-query";
import type { WebSocketEvent } from "@/lib/websocket";
import { api } from "@/lib/api";
import { workspaceKeys } from "@/lib/query-keys";
import { WorkspaceResolvedProvider } from "@/features/workspaces/hooks/use-workspace-resolved";
import { decisionLink } from "@/features/resolution/decision-links";
import { ResolutionCenter } from "@/features/resolution/ResolutionCenter";
import {
  act,
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
} from "@/test/test-utils";
import { AccountMenu } from "../AccountMenu";
import { Sidebar } from "../Sidebar";

afterEach(() => vi.restoreAllMocks());

// The resolution center's workspace scope: the product Select, a labelled
// button that opens a listbox, named by its label and the scope it shows.
const scope = () => screen.getByRole("button", { name: /^Workspace\b/ });

const listeners = new Map<string, Set<(event: WebSocketEvent) => void>>();
function subscribe(pattern: string, listener: (event: WebSocketEvent) => void) {
  const set = listeners.get(pattern) ?? new Set();
  listeners.set(pattern, set);
  set.add(listener);
  return () => set.delete(listener);
}
vi.mock("@/providers/WebSocketProvider", () => ({
  useWebSocketContext: () => ({ status: "connected", subscribe }),
}));

function mockServer(workspaceCount = () => 1) {
  return vi.spyOn(api, "get").mockImplementation(async (url, config) => {
    if (url === "/me")
      return {
        data: {
          id: "ana",
          name: "Ana",
          email: "ana@example.test",
          decision_requests_available: true,
        },
      };
    if (url === "/workspaces")
      return { data: [{ id: "team", slug: "team", name: "Project team" }] };
    if (url.endsWith("/question-count")) {
      const { workspace } = config?.params as { workspace?: string };
      return {
        data: { count: workspace === "team" ? workspaceCount() : 3, workspace },
      };
    }
    if (url === "/me/resolution-center") {
      const { section } = config?.params as { section: string };
      return {
        data: { [section]: { status: "complete", items: [], total: 0 } },
      };
    }
    return { data: {} };
  });
}

function CenterWithBrowserBack() {
  const navigate = useNavigate();
  return (
    <>
      <button onClick={() => navigate(-1)}>Go back</button>
      <ResolutionCenter />
    </>
  );
}

function openWorkspace({ mobile = false, resolved = true } = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 }, mutations: { retry: false } } });
  // A resolved workspace is in the cache: WorkspaceLayout's own query keeps it there.
  if (resolved) {
    queryClient.setQueryDefaults(workspaceKeys.bySlug("team"), { gcTime: Infinity });
    queryClient.setQueryData(workspaceKeys.bySlug("team"), { id: "team", slug: "team", name: "Project team" });
  }
  return renderWithProviders(
    <Routes>
      <Route
        path="/:slug/notes"
        element={
          <WorkspaceResolvedProvider resolved={resolved}>
            <AccountMenu />
            <Sidebar
              collapsed={!mobile}
              isMobile={mobile}
              mobileOpen={mobile}
              onCloseMobile={() => {}}
            />
          </WorkspaceResolvedProvider>
        }
      />
      <Route path="/-/resolution-center" element={<CenterWithBrowserBack />} />
    </Routes>,
    { queryClient, routerProps: { initialEntries: ["/team/notes"] } },
  );
}

it.each([false, true])(
  "opens the workspace's decisions from its sidebar (mobile %s) and restores the manual filter on back",
  async (mobile) => {
    const read = mockServer();
    openWorkspace({ mobile });
    const link = screen.getByRole("link", { name: /Resolution center/ });
    expect(link).toHaveAttribute("href", "/-/resolution-center?scope=team");
    await waitFor(() =>
      expect(link).toHaveAccessibleName(/1 decision needs your answer/i),
    );
    const user = userEvent.setup();
    await user.click(link);
    expect(await screen.findByRole("button", { name: "Workspace Project team" })).toHaveTextContent("Project team");
    await user.click(scope());
    await user.click(await screen.findByRole("option", { name: "All workspaces" }));
    await user.click(screen.getByRole("link", { name: "History" }));
    await user.click(screen.getByRole("button", { name: "Go back" }));
    expect(scope()).toHaveTextContent("All workspaces");
    await user.click(screen.getByRole("button", { name: "Go back" }));
    expect(scope()).toHaveTextContent("Project team");
    expect(read).toHaveBeenCalledWith(
      "/me/resolution-center/question-count",
      expect.objectContaining({ params: { workspace: "team" } }),
    );
  },
);

it("gives the workspace account menu its own scope and accessible count", async () => {
  mockServer();
  openWorkspace();
  await userEvent.click(
    await screen.findByRole("button", { name: /account/i }),
  );
  const entry = screen.getByRole("menuitem", { name: /Resolution center/ });
  expect(entry).toHaveAttribute("href", "/-/resolution-center?scope=team");
  await waitFor(() =>
    expect(entry).toHaveAccessibleName(/1 decision needs your answer/i),
  );
});

it("gives a global account menu the all-workspaces count", async () => {
  mockServer();
  renderWithProviders(<AccountMenu />, {
    routerProps: { initialEntries: ["/-/sessions"] },
  });
  await userEvent.click(
    await screen.findByRole("button", { name: /account/i }),
  );
  const entry = screen.getByRole("menuitem", { name: /Resolution center/ });
  expect(entry).toHaveAttribute("href", "/-/resolution-center");
  await waitFor(() =>
    expect(entry).toHaveAccessibleName(/3 decisions need your answer/i),
  );
});

it("never shows or requests a global badge while the workspace is unavailable", async () => {
  const read = mockServer();
  openWorkspace({ resolved: false });
  await waitFor(() =>
    expect(screen.getByRole("button", { name: /account/i })).toHaveTextContent(
      "A",
    ),
  );
  await userEvent.click(screen.getByRole("button", { name: /account/i }));
  await screen.findByRole("menuitem", { name: "Resolution center" });
  expect(
    screen.getByRole("link", { name: "Resolution center" }),
  ).toHaveAttribute("href", "/-/resolution-center?scope=team");
  expect(
    read.mock.calls.filter(([url]) => url.endsWith("/question-count")),
  ).toHaveLength(0);
});

it("refreshes on membership loss while the sidebar is open and quietly drops the badge", async () => {
  let remaining = 1;
  mockServer(() => remaining);
  openWorkspace();
  const link = screen.getByRole("link", { name: /Resolution center/ });
  await waitFor(() =>
    expect(link).toHaveAccessibleName(/1 decision needs your answer/i),
  );
  remaining = 0;
  act(() => {
    for (const listener of listeners.get("activity.member.*") ?? []) {
      listener({
        event: "activity.member.removed_member",
        payload: {},
      } as WebSocketEvent);
    }
  });
  await waitFor(() => expect(link).toHaveAccessibleName("Resolution center"));
  expect(link).not.toHaveTextContent("0");
});

it("keeps a revoked scope selected and lets the person explicitly switch to All workspaces", async () => {
  const read = mockServer();
  renderWithProviders(<ResolutionCenter />, {
    routerProps: { initialEntries: ["/-/resolution-center?scope=removed"] },
  });
  await screen.findByText(/no longer available or you don’t have access/i);
  expect(scope()).toHaveTextContent("Workspace unavailable");
  // The page's global bar may read the all-workspaces count; nothing may
  // read a count for the workspace the person lost.
  expect(
    read.mock.calls.some(
      ([url, config]) =>
        url.endsWith("/question-count") &&
        (config?.params as { workspace?: string } | undefined)?.workspace === "removed",
    ),
  ).toBe(false);
  await userEvent.click(scope());
  await userEvent.click(await screen.findByRole("option", { name: "All workspaces" }));
  expect(
    await screen.findByText("No decisions need your answer"),
  ).toBeVisible();
});

it.each([null, "board"])(
  "preserves the authorized question ID and workspace when returning from an origin with board %s",
  async (board) => {
    const read = mockServer();
    renderWithProviders(<ResolutionCenter />, {
      routerProps: {
        initialEntries: [decisionLink("team", board, "question")],
      },
    });
    const back = await screen.findByRole("link", { name: "Back to decisions" });
    const path = board ? "/workspaces/team/boards/board" : "/workspaces/team";
    await waitFor(() =>
      expect(read).toHaveBeenCalledWith(
        path + "/decision-requests/question",
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      ),
    );
    expect(back).toHaveAttribute("href", "/-/resolution-center?scope=team");
    await userEvent.click(back);
    expect(scope()).toHaveTextContent("Project team");
  },
);
