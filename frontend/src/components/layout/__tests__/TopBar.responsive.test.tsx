// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, afterEach } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import i18n from "@/i18n/config";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { TopBar } from "../TopBar";

// A long localized root crumb ("Espacios de trabajo") next to a full right
// cluster is the tight case. jsdom does no layout, so the assertions are on
// the layout CONTRACT, the classes that decide wrap vs. shrink, not pixels.
function renderAt(pathname: string) {
  return renderWithProviders(
    <TopBar isMobile={false} sidebarCollapsed={false} onToggleSidebar={() => {}} />,
    { routerProps: { initialEntries: [pathname] } },
  );
}

function crumbLinks() {
  return Array.from(screen.getByRole("navigation").querySelectorAll("a"));
}

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("TopBar breadcrumbs — layout contract", () => {
  it("keeps every crumb on one line so a long locale cannot wrap the bar", async () => {
    await i18n.changeLanguage("es");
    renderAt("/acme/runner/overview");
    // "Espacios de trabajo" is three words: without nowrap it wrapped to three
    // lines inside a narrow bar.
    for (const crumb of crumbLinks()) expect(crumb.className).toContain("whitespace-nowrap");
    expect(screen.getByRole("navigation").querySelector("ol")!.className).toContain("flex-nowrap");
  });

  // Levels before the current one never shrink to a few letters: when the
  // trail does not fit they fold whole into a "…" menu (TopBar.fit.test.tsx).
  // Only the current level may take an ellipsis, as the last resort.
  it("keeps the levels before the current one whole, and lets only the current one shorten as a last resort", async () => {
    await i18n.changeLanguage("es");
    renderAt("/acme/runner/overview");
    const items = Array.from(screen.getByRole("navigation").querySelectorAll("li"));
    for (const item of items.slice(0, -1)) {
      expect(item.className).toContain("shrink-0");
      expect(item.querySelector("a")!.className).not.toContain("truncate");
    }
    const current = items.at(-1)!;
    expect(current.className).toMatch(/\bshrink\b/);
    expect(current.querySelector("a")!.className).toContain("truncate");
    expect(current.querySelector("a")).toHaveAttribute("aria-current", "page");
  });

  it("gives each shortened crumb its full name on hover", () => {
    renderAt("/acme/runner/overview");
    for (const crumb of crumbLinks()) expect(crumb).toHaveAttribute("title", crumb.textContent);
  });

  it("clips the nav so a long trail cannot push the bar wider than the viewport", () => {
    renderAt("/acme/runner/overview");
    const nav = screen.getByRole("navigation");
    // min-w-0 lets the flex item be narrower than its content; without it the
    // nav floors at its intrinsic width and the whole bar overflows.
    expect(nav.className).toContain("min-w-0");
    expect(nav.className).toContain("overflow-hidden");
  });

  it("labels the breadcrumb trail for assistive technology", () => {
    renderAt("/acme/runner/overview");
    expect(screen.getByRole("navigation")).toHaveAccessibleName(i18n.t("a11y.topbar.breadcrumb"));
  });
});
