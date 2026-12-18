// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, fireEvent, screen } from "@testing-library/react";
import { renderWithProviders, stubReducedMotion, userEvent } from "@/test/test-utils";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "../sheet";
import { RichTooltip } from "../rich-tooltip";

// End-to-end F3b: Escape closes a sheet from wherever focus sits inside it and
// returns focus to the opener. A help tip opens only for the person: the focus
// a sheet moves on its own (its first stop on open, the opener on close) pops
// no tip, so no Escape is spent on a tip nobody asked for. A tip the person
// did open takes the first Escape; the next one closes the sheet.

beforeEach(() => stubReducedMotion(true));
afterEach(() => stubReducedMotion(false));

function ObserverLike() {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <RichTooltip summary="Watch live events">
        <button type="button" onClick={() => setOpen(true)}>
          Observer
        </button>
      </RichTooltip>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent>
          <header>
            <RichTooltip summary="Events as they arrive">
              <span>Live events</span>
            </RichTooltip>
            <RichTooltip summary="Empties the list">
              <button type="button">Clear</button>
            </RichTooltip>
          </header>
          <SheetTitle>Observer</SheetTitle>
        </SheetContent>
      </Sheet>
    </>
  );
}

async function openWithClick() {
  const user = userEvent.setup();
  renderWithProviders(<ObserverLike />);
  const opener = screen.getByRole("button", { name: "Observer" });
  await user.click(opener);
  await screen.findByRole("dialog");
  return { user, opener };
}

describe("Sheet, Escape and help tips", () => {
  it("pops no tip on the stop the sheet focuses by itself", async () => {
    await openWithClick();

    expect(screen.getByRole("dialog")).toContainElement(document.activeElement as HTMLElement);
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("closes with one Escape from its first stop and returns focus to the opener, with no tip on it", async () => {
    const { user, opener } = await openWithClick();

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
    expect(screen.queryByRole("tooltip")).toBeNull();
  });

  it("spends the first Escape on a tip the person opened, the second on the sheet", async () => {
    const { user } = await openWithClick();
    await user.hover(screen.getByRole("button", { name: "Clear" }));
    expect(await screen.findByRole("tooltip")).toHaveTextContent("Empties the list");

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("tooltip")).toBeNull();
    expect(screen.getByRole("dialog")).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("still shows the tip when the person tabs onto a stop", async () => {
    const { user } = await openWithClick();

    await user.tab();

    expect(screen.getByRole("tooltip")).toBeInTheDocument();
  });
});

// End-to-end F3: at 390 with a coarse pointer the 44px close button covered
// the Observer's Clear. The sheet keeps its close target's room clear in its
// header, whatever padding the caller gives it, at every pointer type.
describe("Sheet close button room", () => {
  it("sizes the close button from one variable and reserves that room in the header", () => {
    renderWithProviders(
      <Sheet open onOpenChange={() => {}}>
        <SheetContent className="p-0">
          <header className="px-4 pr-11">
            <button type="button">Clear</button>
          </header>
          <SheetHeader className="px-5">
            <SheetTitle>Notes</SheetTitle>
          </SheetHeader>
        </SheetContent>
      </Sheet>,
    );
    const sheet = screen.getByRole("dialog");
    const close = screen.getByRole("button", { name: "Close" });

    expect(sheet).toHaveClass(
      "[--sheet-close-size:32px]",
      "pointer-coarse:[--sheet-close-size:44px]",
      "[&>header]:pr-[var(--sheet-close-room)]",
      "[&_[data-sheet-header]]:pr-[var(--sheet-close-room)]",
    );
    expect(sheet.className).toMatch(/\[--sheet-close-room:calc\(0\.88rem_\+_var\(--sheet-close-size\)_\+_0\.5rem\)\]/);
    expect(close).toHaveClass("right-4", "top-4", "size-[var(--sheet-close-size)]");
    expect(screen.getByText("Notes").closest("[data-sheet-header]")).not.toBeNull();
  });

  it("closes on Escape from a focusable inside its header", () => {
    let open = true;
    const { rerender } = renderWithProviders(
      <Sheet open={open} onOpenChange={(next) => (open = next)}>
        <SheetContent>
          <header>
            <button type="button">Clear</button>
          </header>
          <SheetTitle>Observer</SheetTitle>
        </SheetContent>
      </Sheet>,
    );
    act(() => screen.getByRole("button", { name: "Clear" }).focus());
    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    rerender(<></>);

    expect(open).toBe(false);
  });
});
