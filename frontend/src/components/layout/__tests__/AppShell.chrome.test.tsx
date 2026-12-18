// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { Link, Route, Routes } from "react-router-dom";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";

const fadeInUp = vi.hoisted(() => vi.fn());
vi.mock("@/lib/animations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/animations")>()),
  fadeInUp,
}));
vi.mock("@/hooks/use-reduced-motion", () => ({ useReducedMotion: () => false }));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => false }));
vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));
vi.mock("@/features/alerts/hooks/useCostAlerts", () => ({ useCostAlerts: () => {} }));
vi.mock("@/features/workspaces/components/CostAlertBanner", () => ({ CostAlertBanner: () => <p>Cost alert banner</p> }));

import { AppShell } from "../AppShell";

function renderShell() {
  renderWithProviders(
    <Routes>
      <Route element={<AppShell />}>
        <Route path="/:slug/notes" element={<Link to="/acme/members">Members page link</Link>} />
        <Route path="/:slug/members" element={<h1>Members body</h1>} />
      </Route>
    </Routes>,
    { routerProps: { initialEntries: ["/acme/notes"] } },
  );
}

describe("AppShell chrome", () => {
  it("frames every page with the rail, the bar, the cost alert and the main region", () => {
    renderShell();
    expect(screen.getByRole("complementary")).toBeInTheDocument();
    expect(screen.getByRole("banner")).toBeInTheDocument();
    expect(screen.getByText("Cost alert banner")).toBeInTheDocument();
    expect(screen.getByRole("main")).toContainElement(screen.getByRole("link", { name: "Members page link" }));
  });

  it("starts the tab order with a link that skips the chrome to the page", async () => {
    const user = userEvent.setup();
    renderShell();
    await user.tab();
    const skip = screen.getByRole("link", { name: "Skip to content" });
    expect(skip).toHaveFocus();
    await user.click(skip);
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("changes page without an entrance animation", async () => {
    renderShell();
    await userEvent.click(screen.getByRole("link", { name: "Members page link" }));
    expect(await screen.findByRole("heading", { name: "Members body" })).toBeInTheDocument();
    expect(fadeInUp).not.toHaveBeenCalled();
  });

  it("opens the go-to search with Ctrl K anywhere in the shell", async () => {
    const user = userEvent.setup();
    renderShell();
    await user.keyboard("{Control>}k{/Control}");
    expect(await screen.findByRole("combobox", { name: "Search destinations, boards and workspaces" })).toBeInTheDocument();
  });
});
