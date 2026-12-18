// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { stubReducedMotion } from "@/test/test-utils";
import { Sheet, SheetContent, SheetTitle } from "../sheet";
import { EditorSheet } from "../editor-sheet";

// A reading sheet can start below the top bar, so the bar, its breadcrumbs,
// notifications and account stay visible and clickable (design review 10).
// From the sm breakpoint up; a phone keeps the full-height sheet.

const BELOW_BAR_TOP = "sm:top-[var(--topbar-height)]";
const BELOW_BAR_HEIGHT = "sm:h-[calc(100dvh-var(--topbar-height))]";

beforeEach(() => stubReducedMotion(true));
afterEach(() => {
  cleanup();
  stubReducedMotion(false);
});

function veilOf(sheet: HTMLElement) {
  return sheet.previousElementSibling as HTMLElement;
}

describe("Sheet below the top bar", () => {
  it("starts the panel and its veil under the bar when asked", () => {
    render(
      <Sheet open onOpenChange={() => {}}>
        <SheetContent belowTopBar>
          <SheetTitle>Note</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    const sheet = screen.getByRole("dialog");

    expect(sheet).toHaveClass(BELOW_BAR_TOP, BELOW_BAR_HEIGHT);
    expect(veilOf(sheet)).toHaveClass(BELOW_BAR_TOP);
  });

  it("covers the whole height by default", () => {
    render(
      <Sheet open onOpenChange={() => {}}>
        <SheetContent>
          <SheetTitle>Note</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    const sheet = screen.getByRole("dialog");

    expect(sheet.className).not.toContain(BELOW_BAR_TOP);
    expect(veilOf(sheet).className).not.toContain(BELOW_BAR_TOP);
  });

  it("still closes on Escape and on a click on its veil", () => {
    const onOpenChange = vi.fn();
    render(
      <Sheet open onOpenChange={onOpenChange}>
        <SheetContent belowTopBar>
          <SheetTitle>Note</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    fireEvent.keyDown(document, { key: "Escape" });
    fireEvent.click(veilOf(screen.getByRole("dialog")));

    expect(onOpenChange).toHaveBeenCalledTimes(2);
    expect(onOpenChange).toHaveBeenLastCalledWith(false);
  });

  it("passes through EditorSheet", () => {
    render(
      <EditorSheet open onOpenChange={() => {}} title="Note" belowTopBar>
        <p>Body</p>
      </EditorSheet>,
    );
    expect(screen.getByRole("dialog")).toHaveClass(BELOW_BAR_TOP, BELOW_BAR_HEIGHT);
  });
});
