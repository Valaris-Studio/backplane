// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { FileText, History, LayoutGrid, Timer } from "lucide-react";
import { renderWithProviders, screen } from "@/test/test-utils";
import { TabNav } from "@/components/layout/TabNav";

const tabs = [
  { label: "Kanban", path: "kanban", icon: LayoutGrid },
  { label: "Notes", path: "notes", icon: FileText },
  { label: "History", path: "history", icon: History, tone: "secondary" as const },
  { label: "Timeline", path: "timeline", icon: Timer, tone: "secondary" as const },
];

function renderTabNav(entry = "/acme/boards/b1/kanban") {
  return renderWithProviders(
    <TabNav tabs={tabs} basePath="/acme/boards/b1" />,
    { routerProps: { initialEntries: [entry] } },
  );
}

describe("TabNav active tab", () => {
  it("marks the active tab by weight plus a primary-token boundary, never a raw hex", () => {
    renderTabNav();
    const active = screen.getByRole("link", { name: "Kanban" });

    expect(active).toHaveAttribute("aria-current", "page");
    expect(active.className).toContain("font-bold");
    expect(active.className).toContain("border-[color:var(--color-primary)]");
    expect(active.className).not.toMatch(/#[0-9a-f]{6}/i);
  });

  it("leaves inactive tabs without the current marker", () => {
    renderTabNav();
    const inactive = screen.getByRole("link", { name: "Notes" });

    expect(inactive).not.toHaveAttribute("aria-current");
    expect(inactive.className).not.toContain("font-bold");
  });

  it("slides nothing: the boundary sits on the tab itself, no travelling indicator", () => {
    const { container } = renderTabNav();
    expect(container.querySelector("div.absolute.z-0")).toBeNull();
  });
});

describe("TabNav tones", () => {
  it("keeps secondary tabs visible and one click away, but quieter than primary ones", () => {
    renderTabNav();
    const primary = screen.getByRole("link", { name: "Notes" });
    const secondary = screen.getByRole("link", { name: "History" });

    expect(secondary).toHaveAttribute("href", "/acme/boards/b1/history");
    expect(primary.className).toContain("text-ink-2");
    expect(secondary.className).toContain("text-muted-foreground");
  });

  it("separates the secondary group from the primary one with a single rule", () => {
    const { container } = renderTabNav();
    expect(container.querySelectorAll("[data-tab-group-separator]")).toHaveLength(1);
  });

  it("marks an active secondary tab the same way as a primary one", () => {
    renderTabNav("/acme/boards/b1/timeline");
    const active = screen.getByRole("link", { name: "Timeline" });

    expect(active).toHaveAttribute("aria-current", "page");
    expect(active.className).toContain("font-bold");
    expect(active.className).toContain("text-foreground");
  });
});
