// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { stubReducedMotion } from "@/test/test-utils";
import { Sheet, SheetContent, SheetTitle } from "../sheet";
import { EditorSheet } from "../editor-sheet";

// A sheet is never wider than the window, whatever width its caller asks for:
// the note sheet once measured 1024px in a 900px window. The cap rides on the
// inline style, which no caller class can outrank, and a resizable sheet's own
// width yields to the viewport ceiling as well.

function setViewportWidth(width: number) {
  Object.defineProperty(window, "innerWidth", { configurable: true, writable: true, value: width });
}

beforeEach(() => {
  stubReducedMotion(true);
  window.localStorage.clear();
  setViewportWidth(900);
});

afterEach(() => {
  cleanup();
  stubReducedMotion(false);
  window.localStorage.clear();
  setViewportWidth(1024);
});

describe("sheet width never exceeds the viewport", () => {
  it("caps a sheet whose caller asks for a wider class and style", () => {
    render(
      <Sheet open onOpenChange={() => {}}>
        <SheetContent className="w-[1024px] sm:max-w-[80rem]" style={{ width: 1024 }}>
          <SheetTitle>Note</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    const sheet = screen.getByRole("dialog");

    expect(sheet.style.maxWidth).toBe("100vw");
    expect(sheet.style.width).toBe("1024px");
  });

  it("keeps a caller's narrower max width and still caps it at the viewport", () => {
    render(
      <Sheet open onOpenChange={() => {}}>
        <SheetContent style={{ maxWidth: "40rem" }}>
          <SheetTitle>Note</SheetTitle>
        </SheetContent>
      </Sheet>,
    );

    expect(screen.getByRole("dialog").style.maxWidth).toBe("min(40rem, 100vw)");
  });

  it("renders a resizable sheet's stored or default width within the viewport ceiling", () => {
    window.localStorage.setItem("sheet-width:note-editor", "1200");
    render(
      <Sheet open onOpenChange={() => {}}>
        <SheetContent resizable resizeStorageKey="note-editor" defaultWidth={1024} minWidth={384} maxWidth={1280}>
          <SheetTitle>Note</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    const sheet = screen.getByRole("dialog");
    const handle = screen.getByRole("separator");

    // 90% of the 900px window is the resize ceiling.
    expect(sheet.style.width).toBe("810px");
    expect(sheet.style.maxWidth).toBe("100vw");
    expect(handle).toHaveAttribute("aria-valuenow", "810");
  });

  it("keeps the resize width when the caller also passes a style", () => {
    setViewportWidth(1600);
    render(
      <Sheet open onOpenChange={() => {}}>
        <SheetContent resizable defaultWidth={700} style={{ background: "red" }}>
          <SheetTitle>Note</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    const sheet = screen.getByRole("dialog");

    expect(sheet.style.width).toBe("700px");
    expect(sheet.style.background).toBe("red");
  });

  it("caps an editor sheet the same way", () => {
    render(
      <EditorSheet open onOpenChange={() => {}} title="Note" widthClassName="w-[1024px]">
        <p>Body</p>
      </EditorSheet>,
    );

    expect(screen.getByRole("dialog").style.maxWidth).toBe("100vw");
  });
});
