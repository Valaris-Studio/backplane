// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { renderWithProviders } from "@/test/test-utils";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { TopBar } from "../TopBar";

// The bar's top edge meets the viewport, level with the rail's brand block
// (both are var(--topbar-height) tall, so their bottom rules line up). A top
// padding on the header (the old `pt-4`) pushed the bar below the rail once a
// page was tall enough to scroll. Guard against that offset returning.
describe("TopBar alignment with the rail", () => {
  it("renders the resting header without a top-padding offset", () => {
    const { container } = renderWithProviders(
      <TopBar isMobile={false} sidebarCollapsed={false} onToggleSidebar={() => {}} />,
    );
    const header = container.querySelector("header") as HTMLElement;
    expect(header).toBeTruthy();
    // No pt-* utility that would drop the bar below the sidebar's top edge.
    expect(header.className).not.toMatch(/\bpt-4\b/);
    expect(header.className).not.toMatch(/\bpt-\d/);
    // Still pinned to the top of its container so it stays put while main scrolls.
    expect(header.className).toContain("top-0");
  });
});
