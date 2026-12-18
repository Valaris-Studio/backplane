// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/react";
import { stubReducedMotion } from "@/test/test-utils";
import { Dialog, DialogContent, DialogTitle } from "../dialog";
import { Sheet, SheetContent, SheetTitle } from "../sheet";

// A modal holds the page still behind it: the document stops scrolling while
// it is open and scrolls again the moment it closes.

const root = document.documentElement;

beforeEach(() => {
  stubReducedMotion(true);
  root.style.overflow = "";
  root.style.paddingRight = "";
});

afterEach(() => {
  cleanup();
  stubReducedMotion(false);
  vi.restoreAllMocks();
});

describe.each([
  [
    "dialog",
    (open: boolean, onOpenChange: (open: boolean) => void) => (
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent>
          <DialogTitle>Delete</DialogTitle>
          <input aria-label="name" />
        </DialogContent>
      </Dialog>
    ),
  ],
  [
    "sheet",
    (open: boolean, onOpenChange: (open: boolean) => void) => (
      <Sheet open={open} onOpenChange={onOpenChange}>
        <SheetContent>
          <SheetTitle>Card</SheetTitle>
          <input aria-label="name" />
        </SheetContent>
      </Sheet>
    ),
  ],
])("a %s", (_name, overlay) => {
  it("locks the page scroll while open and releases it on close", () => {
    const { rerender } = render(overlay(true, () => {}));
    expect(root.style.overflow).toBe("hidden");

    rerender(overlay(false, () => {}));
    expect(root.style.overflow).toBe("");
  });

  it("does not close on an Escape that ends a text composition", () => {
    const onOpenChange = vi.fn();
    render(overlay(true, onOpenChange));

    fireEvent.keyDown(document, { key: "Escape", isComposing: true });
    expect(onOpenChange).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
