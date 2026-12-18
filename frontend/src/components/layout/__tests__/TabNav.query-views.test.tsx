// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { TabNav } from "@/components/layout/TabNav";

// Views that live in the query string of one route (the resolution center's
// "?view=") still use TabNav: each tab names its own target, the caller says
// which one is active, and a count rides inside the link so it is part of the
// link's name.

const CENTER = "/-/resolution-center";

function renderCenter(view: "decisions" | "watches" | "approvals") {
  return renderWithProviders(
    <TabNav
      basePath={CENTER}
      label="Resolution center views"
      tabs={[
        {
          key: "decisions",
          label: "Decisions",
          to: `${CENTER}?view=decisions`,
          active: view === "decisions",
          badge: <span data-testid="decision-count">3</span>,
        },
        { key: "watches", label: "Private follow-up", to: `${CENTER}?view=watches`, active: view === "watches" },
        { key: "approvals", label: "Approvals", to: `${CENTER}?view=approvals`, active: view === "approvals" },
      ]}
    />,
    { routerProps: { initialEntries: [`${CENTER}?view=${view}`] } },
  );
}

describe("TabNav with query-string views", () => {
  it("links each tab to its own target", () => {
    renderCenter("decisions");
    expect(screen.getByRole("link", { name: "Private follow-up" })).toHaveAttribute(
      "href",
      `${CENTER}?view=watches`,
    );
  });

  it("marks the tab the caller says is active, whatever the pathname matches", () => {
    renderCenter("watches");

    expect(screen.getByRole("link", { name: "Private follow-up" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("link", { name: /Decisions/ })).not.toHaveAttribute("aria-current");
  });

  it("renders a badge inside the link, after the label, as part of its name", () => {
    renderCenter("decisions");
    const decisions = screen.getByRole("link", { name: "Decisions 3" });

    expect(decisions).toContainElement(screen.getByTestId("decision-count"));
    expect(decisions.lastElementChild).toBe(screen.getByTestId("decision-count"));
  });

  it("keeps path-based tabs working unchanged", () => {
    renderWithProviders(<TabNav basePath="/acme/boards/b1" tabs={[{ label: "Kanban", path: "kanban" }]} />, {
      routerProps: { initialEntries: ["/acme/boards/b1/kanban"] },
    });
    expect(screen.getByRole("link", { name: "Kanban" })).toHaveAttribute("href", "/acme/boards/b1/kanban");
    expect(screen.getByRole("link", { name: "Kanban" })).toHaveAttribute("aria-current", "page");
  });
});
