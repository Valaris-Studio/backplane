// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { renderWithProviders, screen, stubReducedMotion, userEvent } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { WebSocketProvider } from "@/providers/WebSocketProvider";
import { WorkspaceLayout } from "../WorkspaceLayout";

class CountedSocket {
  static opened = 0;
  readyState = 0;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  constructor() {
    CountedSocket.opened += 1;
  }
  send() {}
  close() {}
}

beforeEach(() => {
  CountedSocket.opened = 0;
  vi.stubGlobal("WebSocket", CountedSocket);
  stubReducedMotion(true);
  server.use(
    http.get("/api/workspaces/ghost", () => HttpResponse.json({ detail: "Workspace not found" }, { status: 404 })),
    http.get("/api/me", () => HttpResponse.json({ id: "ana", name: "Ana", email: "ana@example.test", avatar_url: null })),
    http.get("/api/auth/modes", () => HttpResponse.json({ oidc_enabled: false, password_enabled: false, dev_mode: true, companion_enabled: false })),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  stubReducedMotion(false);
});

function renderGhost() {
  renderWithProviders(
    <WebSocketProvider>
      <Routes>
        <Route element={<WorkspaceLayout />}>
          <Route path="/:slug/*" element={<h1>Page body</h1>} />
        </Route>
      </Routes>
    </WebSocketProvider>,
    { routerProps: { initialEntries: ["/ghost/notes"] } },
  );
}

describe("WorkspaceLayout on an address with no workspace behind it", () => {
  it("shows the not-found state under the global bar, with no rail into a place that does not exist", async () => {
    renderGhost();
    const notFound = await screen.findByTestId("workspace-not-found");
    expect(screen.getByRole("banner", { name: "Backplane" })).toBeInTheDocument();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Workspace" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Search or go to…" })).not.toBeInTheDocument();
    expect(screen.queryByText("Page body")).not.toBeInTheDocument();
    expect(notFound).toContainElement(screen.getByRole("heading", { name: "Workspace not found" }));
    expect(screen.getByRole("link", { name: "Back to your workspaces" })).toHaveAttribute("href", "/");
  });

  it("starts with the skip link, which leads to the not-found page's main region without a ring around it", async () => {
    const user = userEvent.setup();
    renderGhost();
    await screen.findByTestId("workspace-not-found");
    const skip = screen.getByRole("link", { name: "Skip to content" });
    const main = screen.getByRole("main");
    expect(main).toHaveAttribute("id", skip.getAttribute("href")!.slice(1));
    expect(main.className).toContain("focus:outline-none");
    await user.click(skip);
    expect(main).toHaveFocus();
  });

  it("never opens the workspace socket for it", async () => {
    renderGhost();
    await screen.findByTestId("workspace-not-found");
    await new Promise((settle) => setTimeout(settle, 50));
    expect(CountedSocket.opened).toBe(0);
  });
});
