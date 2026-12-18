// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { fireEvent } from "@testing-library/react";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";
import { TabNav } from "@/components/layout/TabNav";

// A tab with help is still one tab: one Tab stop, no button around the link,
// and the help describes the link itself (ruling 29.2).

const tabs = [
  { label: "Kanban", path: "kanban", tooltipKey: "nav.boardTabs.kanban" },
  { label: "Notes", path: "notes", tooltipKey: "nav.boardTabs.notes" },
];

function renderTabs() {
  return renderWithProviders(
    <>
      <TabNav tabs={tabs} basePath="/acme/boards/b1" />
      <button type="button">After the tabs</button>
    </>,
    { routerProps: { initialEntries: ["/acme/boards/b1/kanban"] } },
  );
}

describe("TabNav tabs with help", () => {
  it("are one Tab stop each, with no button wrapped around the link", async () => {
    const user = userEvent.setup();
    const { container } = renderTabs();

    expect(container.querySelector("[role=button]")).toBeNull();
    await user.tab();
    expect(screen.getByRole("link", { name: "Kanban" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("link", { name: "Notes" })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole("button", { name: "After the tabs" })).toHaveFocus();
  });

  it("describe the link by its help while the help is shown", () => {
    renderTabs();
    const kanban = screen.getByRole("link", { name: "Kanban" });

    fireEvent.focus(kanban);

    expect(kanban).toHaveAccessibleDescription(screen.getByRole("tooltip").textContent ?? "");
    expect(screen.getByRole("tooltip").textContent).not.toBe("");
  });
});
