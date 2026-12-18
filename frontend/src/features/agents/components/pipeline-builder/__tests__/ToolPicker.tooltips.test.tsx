// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { ToolPicker } from "../ToolPicker";

// RichTooltip (ruling 29.2, corrected, case 3): plain content whose detail panel
// opens on click or Enter sits in one focusable element that says it is a
// button, shows the tip on hover and focus, and holds nothing interactive.
function badgeHelpTrigger(tool: string): HTMLElement {
  // The tool label is rendered inside the selected badge AND as a row in the
  // group list below; the badge's label is the one in the code stack.
  const badgeLabel = screen
    .getAllByText(tool)
    .find((el) => el.className.includes("font-mono") && el.closest('[tabindex="0"]'));
  const trigger = badgeLabel?.closest<HTMLElement>('[tabindex="0"]');
  if (!trigger) throw new Error(`no focusable help trigger on the ${tool} badge`);
  return trigger;
}

describe("ToolPicker — selected tool badge tooltips", () => {
  it("does not render a raw HTML title attribute on selected badges", () => {
    const { container } = renderWithProviders(
      <ToolPicker value={["Read"]} onChange={vi.fn()} />,
    );
    // The purge migration swapped the raw title for a RichTooltip; nothing in
    // the ToolPicker subtree should carry a raw `title`.
    expect(container.querySelectorAll("[title]")).toHaveLength(0);
  });

  it("makes each selected tool's name one button that opens its help panel, with nothing interactive inside it", () => {
    renderWithProviders(<ToolPicker value={["Read"]} onChange={vi.fn()} />);
    const trigger = badgeHelpTrigger("Read");
    // 29.2 corrected, case 3: plain content that opens a panel says it is a
    // button, named by its own text. The remove control lives beside it.
    expect(trigger).toBe(screen.getByRole("button", { name: /^read$/i }));
    expect(trigger).toHaveAttribute("aria-haspopup", "dialog");
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(trigger.querySelector("button, a[href], input, select, textarea")).toBeNull();
  });

  it("shows the catalog summary for a known tool on hover and on keyboard focus", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ToolPicker value={["Read"]} onChange={vi.fn()} />);
    const trigger = badgeHelpTrigger("Read");

    await user.hover(trigger);
    const hovered = await screen.findByRole("tooltip");
    expect(hovered.textContent?.length ?? 0).toBeGreaterThan(10);
    await user.unhover(trigger);

    act(() => trigger.focus());
    const focused = await screen.findByRole("tooltip");
    expect(focused).toHaveTextContent(hovered.textContent ?? "");
    expect(trigger).toHaveAttribute("aria-describedby", focused.id);
  });

  it("opens the expanded panel with the toolBadge key summary on click and on Enter", async () => {
    const user = userEvent.setup();
    renderWithProviders(<ToolPicker value={["Read"]} onChange={vi.fn()} />);

    await user.click(badgeHelpTrigger("Read"));
    // Header shows the known-tool summary override ("Read a file…"); the body
    // pulls examples from the toolBadge i18n key — assert one of those so we
    // know the RichTooltip is reading the right key.
    expect(await screen.findByTestId("rt-backdrop")).toHaveTextContent(/de-duplicates/i);
    expect(badgeHelpTrigger("Read")).toHaveAttribute("aria-expanded", "true");
    await user.keyboard("{Escape}");

    act(() => badgeHelpTrigger("Read").focus());
    await user.keyboard("{Enter}");
    expect(await screen.findByTestId("rt-backdrop")).toHaveTextContent(/de-duplicates/i);
  });

  it("still renders a help trigger for an unknown/custom tool id", () => {
    renderWithProviders(
      <ToolPicker value={["mcp__custom__tool"]} onChange={vi.fn()} />,
    );
    expect(badgeHelpTrigger("mcp__custom__tool")).toBeInTheDocument();
  });
});

describe("ToolPicker — group tooltips preserved", () => {
  it("keeps the claudeBuiltins group help as one named stop beside the toggle, never inside it", () => {
    renderWithProviders(<ToolPicker value={[]} onChange={vi.fn()} />);
    // The toggle's name leads with the group's name; the help's leads with "Help".
    const groupToggle = screen.getByRole("button", { name: /^claude code built-ins/i });
    expect(groupToggle).toHaveAttribute("aria-expanded");
    // A control nested inside another control is unreachable for many
    // assistive technologies, so the help sits next to the toggle.
    expect(within(groupToggle).queryAllByRole("button")).toHaveLength(0);
    expect(groupToggle.querySelector('[tabindex="0"]')).toBeNull();

    // An icon alone would be a silent stop: the help button says what it helps with.
    const help = screen.getByRole("button", { name: /^help: claude code built-ins$/i });
    expect(help).toHaveAttribute("aria-haspopup", "dialog");
    const headerRow = groupToggle.parentElement as HTMLElement;
    expect(headerRow).toContainElement(help);
    expect(Array.from(headerRow.querySelectorAll('[tabindex="0"]'))).toEqual([help]);
  });

  it("keeps a selected tool's remove control outside its help trigger", async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<ToolPicker value={["Read"]} onChange={onChange} />);
    const remove = screen.getByRole("button", { name: /remove read/i });
    expect(badgeHelpTrigger("Read")).not.toContainElement(remove);
    await user.click(remove);
    expect(onChange).toHaveBeenCalledWith([]);
  });
});
