// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";
import en from "@/i18n/locales/en.json";
import { ColumnHeader } from "../ColumnHeader";
import { StuckReasonsPanel } from "../StuckReasonsPanel";
import type { StuckReason } from "../../utils/stuckReasons";

// These tests assert the kanban surface wires RichTooltip against the new
// `ui.tooltips.kanban.*` subtree. We use the actual locale JSON (loaded via
// the shared i18n config in test-utils), so a regression in either the key
// path or the authored content surfaces here.

describe("ColumnHeader — kanban.* tooltips", () => {
  function setup() {
    return renderWithProviders(
      <ColumnHeader
        slug="default"
        name="To Do"
        columnType="backlog"
        cardCount={3}
        onRename={vi.fn()}
        onTypeChange={vi.fn()}
        onDelete={vi.fn()}
        sortMode="position"
        onSortChange={vi.fn()}
      />,
    );
  }

  // Ruling 29.2: a column head has at most one help stop. Name, count and
  // type used to be three tooltip "buttons" whose only job was help.
  function focusableHelpStops(container: HTMLElement) {
    const header = container.querySelector("[data-column-header]")!;
    const controls = new Set([
      screen.getByRole("button", { name: "Sort by" }),
      screen.getByRole("button", { name: "Column actions: To Do" }),
    ]);
    return [...header.querySelectorAll<HTMLElement>('button, a[href], [tabindex="0"]')].filter((el) => !controls.has(el));
  }

  it("offers one help stop for the whole head, on the name; count and type are plain text", () => {
    const { container } = setup();
    const stops = focusableHelpStops(container);
    expect(stops).toHaveLength(1);
    // Plain content that opens a detail panel is one named button (ruling 29.2, corrected).
    expect(stops[0]).toBe(screen.getByRole("button", { name: "To Do" }));
    expect(stops[0]).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("explains the name on hover, and the count and the type in the one help's detail", async () => {
    const user = userEvent.setup();
    setup();
    const help = screen.getByRole("button", { name: "To Do" });

    await user.hover(help);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(en.ui.tooltips.kanban.columnName.summary);

    await user.click(help);
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(en.ui.tooltips.kanban.columnType.summary);
    expect(dialog).toHaveTextContent(en.ui.tooltips.kanban.cardCount.summary);
    expect(dialog.textContent).toMatch(/column_scan with an empty column_type/i);
    expect(dialog.textContent).toMatch(/Unclaimed work\. Default hunting ground/i);
  });
});

describe("StuckReasonsPanel — kanban.stuckReasons.* tooltips", () => {
  const reasons: StuckReason[] = [
    { key: "blockedColumn" },
    { key: "stale", values: { days: 9 } },
  ];

  // Titles and tips come from the catalog, so a copy rewrite never breaks what this protects.
  const blockedTitle = en.agentic.card.reasonBlockedColumn.title;
  const staleTitle = en.agentic.card.reasonStale.title.replace("{{days}}", "9");
  const reasonTips = en.ui.tooltips.kanban.stuckReasons;

  it("wraps each reason title in a RichTooltip whose summary hints at the reason", async () => {
    const user = userEvent.setup();
    renderWithProviders(<StuckReasonsPanel reasons={reasons} />);

    // A title that opens a detail panel is one named button (ruling 29.2, corrected).
    const blockedTrigger = screen.getByRole("button", { name: blockedTitle });
    expect(blockedTrigger).toHaveAttribute("aria-haspopup", "dialog");

    await user.hover(blockedTrigger);
    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent(reasonTips.blockedColumn.summary);
  });

  it("expanded modal on the stale reason exposes the fallback-reason note callout", async () => {
    const user = userEvent.setup();
    renderWithProviders(<StuckReasonsPanel reasons={reasons} />);

    await user.click(screen.getByRole("button", { name: staleTitle }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog).toHaveTextContent(reasonTips.stale.callouts[0]!.text);
  });
});
