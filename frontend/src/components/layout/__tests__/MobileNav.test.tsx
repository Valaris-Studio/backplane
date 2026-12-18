// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { renderWithProviders, screen, stubReducedMotion, userEvent, within } from "@/test/test-utils";
import { GoToProvider } from "@/features/goto/GoToProvider";
import { WorkspaceResolvedProvider } from "@/features/workspaces/hooks/use-workspace-resolved";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { MobileNav } from "../MobileNav";

function renderNav(path = "/acme/boards/b-1/kanban", onOpenMore = vi.fn()) {
  renderWithProviders(
    <Routes>
      <Route
        path="/:slug/*"
        element={
          <WorkspaceResolvedProvider resolved>
            <GoToProvider workspace="acme">
              <MobileNav moreOpen={false} onOpenMore={onOpenMore} />
            </GoToProvider>
          </WorkspaceResolvedProvider>
        }
      />
    </Routes>,
    { routerProps: { initialEntries: [path] } },
  );
  return onOpenMore;
}

describe("MobileNav", () => {
  it("offers the most used places plus search and the full menu, each a 44px target", () => {
    renderNav();
    const nav = screen.getByRole("navigation", { name: "Main sections" });
    expect(within(nav).getByRole("link", { name: "Dashboard" })).toHaveAttribute("href", "/acme");
    expect(within(nav).getByRole("link", { name: "Boards" })).toHaveAttribute("href", "/acme/boards");
    expect(within(nav).getByRole("link", { name: /^Center/ })).toHaveAttribute("href", "/-/resolution-center?scope=acme");
    expect(within(nav).getByRole("button", { name: "Search" })).toBeInTheDocument();
    expect(within(nav).getByRole("button", { name: "More" })).toHaveAttribute("aria-expanded", "false");
    for (const control of [...within(nav).getAllByRole("link"), ...within(nav).getAllByRole("button")]) {
      // 44px written in pixels: at this project's 14px root, min-h-11 is only 34px.
      expect(control.className).toContain("min-h-[44px]");
    }
  });

  it("marks where you are", () => {
    renderNav();
    expect(screen.getByRole("link", { name: "Boards" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
  });

  it("opens the full rail from More", async () => {
    const onOpenMore = renderNav();
    await userEvent.click(screen.getByRole("button", { name: "More" }));
    expect(onOpenMore).toHaveBeenCalledTimes(1);
  });

  it("opens the go-to search from Search", async () => {
    stubReducedMotion(true);
    renderNav();
    await userEvent.click(screen.getByRole("button", { name: "Search" }));
    expect(await screen.findByRole("combobox", { name: "Search destinations, boards and workspaces" })).toBeInTheDocument();
    stubReducedMotion(false);
  });
});
