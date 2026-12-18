// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { BADGE_SIZE_SM, BADGE_SIZE_MD } from "@/components/ui/badge";
import en from "@/i18n/locales/en.json";
import { ColumnHeader } from "../ColumnHeader";
import { BoardLoopStatusChip } from "../BoardLoopStatusChip";

// jsdom computes no styles from Tailwind classes, so no test here can read
// back a rendered font size. These assert the exact class the size axis
// manipulates on the exact element, which is the strongest available signal in
// this environment — same limitation and treatment as marquee.test.tsx:23-26.
// The owner-visible pixel result was confirmed by eye.

// The harness resolves i18n for real, so the type badge's accessible name is
// the translated `columns.typeLabel` copy rather than the raw key.
const TYPE_LABEL = en.columns.typeLabel;

function renderHeader() {
  return renderWithProviders(
    <ColumnHeader
      name="To Do"
      columnType="backlog"
      cardCount={0}
      slug="acme"
      onRename={vi.fn()}
      onTypeChange={vi.fn()}
      onDelete={vi.fn()}
      sortMode="position"
      onSortChange={vi.fn()}
    />,
  );
}

// The owner asked for the column-type label and the loop state to read at one
// size when both were header pills. Neither is a pill any more: the type is a
// quiet word beside the column name, and the loop state is a clause of the
// board's status line. What must hold is that neither comes back as a pill.
describe("ColumnHeader: the column type is a word, not a pill", () => {
  it("renders the type as quiet text at the small chrome size, without pill geometry", () => {
    renderHeader();
    // Named by hidden words, not an aria-label (which a plain span cannot carry).
    const typeLabel = screen.getByText("backlog");
    expect(typeLabel).toHaveTextContent(new RegExp(`^${TYPE_LABEL}:\\s*backlog$`));
    expect(typeLabel.className).toContain(BADGE_SIZE_SM);
    expect(typeLabel.className).not.toContain(BADGE_SIZE_MD);
    expect(typeLabel.className).not.toMatch(/rounded-full|\bborder\b/);
  });

  it("keeps the loop state off pill geometry too, as a status-line clause", () => {
    renderWithProviders(
      <BoardLoopStatusChip state="off" status={undefined} onClick={vi.fn()} />,
    );
    const loopClause = screen.getByTestId("loop-status-chip");
    expect(loopClause.className).not.toMatch(/rounded-full|\bborder\b/);
    expect(loopClause.querySelector("[data-lamp]")).not.toBeNull();
  });
});
