// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";
import { PanelLayout, usePanels } from "../PanelLayout";

function Example({ view = "home" }: { view?: "home" | "decision" }) {
  const panels = usePanels(view);
  return (
    <main ref={panels.containerRef}>
      {panels.controls}
      <PanelLayout panels={panels}>
        {[
          <button onClick={() => panels.reveal(1)}>Open row</button>,
          <input aria-label="Write" />,
          <button onClick={() => panels.toggleExpanded(2)}>Expand</button>,
        ]}
      </PanelLayout>
    </main>
  );
}

afterEach(() => {
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

const button = (name: string) => screen.getByRole("button", { name });
const width = (divider: HTMLElement) => Number(divider.getAttribute("aria-valuenow"));

it("resizes adjacent panes, respects effective limits and restores each view independently", async () => {
  vi.stubGlobal("innerWidth", 1440);
  const user = userEvent.setup();
  const home = renderWithProviders(<Example />);
  const [first, second] = screen.getAllByRole("separator") as [HTMLElement, HTMLElement];
  expect(first).toHaveAttribute("aria-orientation", "vertical");
  expect(first).toHaveAccessibleName(/Navigation.*Workspaces/);
  expect(first.querySelector("svg")).toBeNull();
  expect(width(first)).toBe(202);
  expect(width(second)).toBe(518);
  first.focus();
  await user.keyboard("{ArrowRight}{Shift>}{ArrowRight}{/Shift}");
  expect(width(first)).toBe(262);
  expect(width(second)).toBe(458);
  await user.keyboard("{Home}");
  expect(width(first)).toBe(178);
  await user.keyboard("{End}");
  expect(width(second)).toBe(330);
  await user.dblClick(first);
  expect(width(first)).toBe(202);
  await user.keyboard("{ArrowRight}");
  home.unmount();
  const detail = renderWithProviders(<Example view="decision" />);
  expect(width(screen.getAllByRole("separator")[0]!)).toBe(307);
  detail.unmount();
  renderWithProviders(<Example />);
  expect(width(screen.getAllByRole("separator")[0]!)).toBe(214);
});

it("keeps a visible pane, restores the prior combination after expansion and preserves the editor on resize", async () => {
  vi.stubGlobal("innerWidth", 1024);
  const user = userEvent.setup();
  renderWithProviders(<Example />);
  expect(width(screen.getAllByRole("separator")[0]!)).toBe(64);
  await user.click(button("Hide Workspaces"));
  await user.click(button("Expand"));
  expect(screen.queryByRole("separator")).toBeNull();
  expect(button("Hide Summary")).toBeDisabled();
  await user.click(button("Expand"));
  expect(screen.getByRole("separator")).toHaveAccessibleName(/Navigation.*Summary/);
  await user.click(button("Open row"));
  const input = screen.getByLabelText("Write");
  await user.type(input, "draft");
  for (const w of [768, 390, 1280]) {
    vi.stubGlobal("innerWidth", w);
    fireEvent(window, new Event("resize"));
    expect(screen.queryAllByRole("separator")).toHaveLength(w === 1280 ? 2 : 0);
    expect(input).toHaveFocus();
    expect(input).toHaveValue("draft");
  }
});
