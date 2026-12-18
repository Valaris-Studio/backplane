// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent } from "@testing-library/react";
import { renderWithProviders } from "@/test/test-utils";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { TopBar } from "../TopBar";

const FULL_HEIGHT_CLASS = "h-[var(--topbar-height)]";

function setScroll(y: number) {
  Object.defineProperty(window, "scrollY", { value: y, configurable: true, writable: true });
  fireEvent.scroll(window);
}

// The bar used to shrink to 40px once the page scrolled. Sticky page parts
// (session transcript actions, scroll margins) are offset by
// var(--topbar-height), so a shrinking bar left a gap above them and its
// height swing needed hysteresis and a cooldown to stop flicker. The flush
// bar keeps one height, which removes both problems at the root.
describe("TopBar height while scrolling", () => {
  afterEach(() => {
    Object.defineProperty(window, "scrollY", { value: 0, configurable: true, writable: true });
  });

  it("keeps the full bar height however far the page scrolls", () => {
    const { container } = renderWithProviders(
      <TopBar isMobile={false} sidebarCollapsed={false} onToggleSidebar={() => {}} />,
    );
    const header = container.querySelector("header") as HTMLElement;
    for (const y of [0, 50, 20, 400, 0]) {
      act(() => setScroll(y));
      expect(header.className).toContain(FULL_HEIGHT_CLASS);
      expect(header.className).not.toMatch(/\bh-10\b/);
    }
  });
});
