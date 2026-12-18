// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import i18n from "@/i18n/config";

vi.mock("@/hooks/use-reduced-motion", () => ({ useReducedMotion: () => true }));
vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));
vi.mock("@/features/alerts/hooks/useCostAlerts", () => ({ useCostAlerts: () => {} }));
vi.mock("@/features/workspaces/components/CostAlertBanner", () => ({ CostAlertBanner: () => null }));
// The focus trap arms one commit after the drawer renders. This stands in for
// that window: a trap that has not armed yet, and has not taken focus.
vi.mock("@/hooks/use-focus-trap", () => ({ useFocusTrap: () => () => {} }));

import { AppShell } from "../AppShell";

beforeEach(() => {
  vi.spyOn(window, "matchMedia").mockImplementation((query) => ({
    matches: /max-width: (767|1023)px/.test(query),
    media: query,
    onchange: null,
    addEventListener: () => {},
    removeEventListener: () => {},
    addListener: () => {},
    removeListener: () => {},
    dispatchEvent: () => false,
  }));
  server.use(
    http.get("/api/auth/modes", () => HttpResponse.json({
      oidc_enabled: false, password_enabled: false, companion_enabled: false,
      dev_mode: true, login_path: "/login", logout_path: "/logout",
    })),
    http.get("/api/me", () => HttpResponse.json({ id: "drawer-owner", name: "Drawer owner", email: "drawer@example.test", avatar_url: null })),
    http.get("/api/notifications", () => HttpResponse.json([])),
    http.get("/api/notifications/unread-count", () => HttpResponse.json({ count: 0 })),
  );
});

afterEach(() => { vi.restoreAllMocks(); });

it("closes the drawer on Escape for as long as it is open, before it has taken focus too", async () => {
  const user = userEvent.setup();
  renderWithProviders(<AppShell><h1>Page body</h1></AppShell>);
  const more = within(screen.getByRole("navigation", { name: i18n.t("shell.mobileNav.label") }))
    .getByRole("button", { name: i18n.t("shell.mobileNav.more") });
  await user.click(more);
  expect(screen.getByRole("dialog", { name: i18n.t("shell.drawer.label") })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(more).toHaveFocus();
});
