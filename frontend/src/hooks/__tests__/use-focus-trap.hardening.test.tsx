// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import * as React from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { useFocusTrap } from "../use-focus-trap";

afterEach(cleanup);

// The Tab stops a person actually reaches: nothing inside an inert subtree,
// nothing hidden, and one stop per radio group.
function Trap({ children, onEscape }: { children: React.ReactNode; onEscape?: () => void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  useFocusTrap(ref, true, { onEscape });
  return (
    <>
      <div data-testid="container" ref={ref} tabIndex={-1}>
        {children}
      </div>
      <button data-testid="outside">outside</button>
    </>
  );
}

function pressTab(options: { shiftKey?: boolean } = {}) {
  return fireEvent.keyDown(document, { key: "Tab", ...options });
}

function focusTestId(testId: string) {
  document.querySelector<HTMLElement>(`[data-testid="${testId}"]`)!.focus();
}

function activeTestId() {
  return document.activeElement?.getAttribute("data-testid") ?? null;
}

describe("useFocusTrap — only reachable stops", () => {
  it("wraps past controls inside an inert subtree", () => {
    render(
      <Trap>
        <button data-testid="first">first</button>
        <button data-testid="last">last</button>
        <div inert>
          <button data-testid="inert">inert</button>
        </div>
      </Trap>,
    );

    focusTestId("last");
    pressTab();

    expect(activeTestId()).toBe("first");
  });

  it("wraps past controls that are not displayed or not visible", () => {
    render(
      <Trap>
        <button data-testid="first">first</button>
        <button data-testid="last">last</button>
        <div style={{ display: "none" }}>
          <button data-testid="undisplayed">undisplayed</button>
        </div>
        <button data-testid="invisible" style={{ visibility: "hidden" }}>
          invisible
        </button>
      </Trap>,
    );

    focusTestId("last");
    pressTab();

    expect(activeTestId()).toBe("first");
  });

  it("lands initial focus on the first visible control, not a hidden one before it", () => {
    render(
      <Trap>
        <button data-testid="hidden-first" style={{ display: "none" }}>
          hidden
        </button>
        <button data-testid="first-visible">visible</button>
      </Trap>,
    );

    expect(activeTestId()).toBe("first-visible");
  });

  it("treats a radio group as one stop: its checked radio", () => {
    render(
      <Trap>
        <button data-testid="first">first</button>
        <input type="radio" name="size" data-testid="small" defaultChecked />
        <input type="radio" name="size" data-testid="large" />
      </Trap>,
    );

    focusTestId("small");
    pressTab();
    expect(activeTestId()).toBe("first");

    pressTab({ shiftKey: true });
    expect(activeTestId()).toBe("small");
  });

  it("treats an unchecked radio group as one stop: its first radio", () => {
    render(
      <Trap>
        <button data-testid="first">first</button>
        <input type="radio" name="tone" data-testid="calm" />
        <input type="radio" name="tone" data-testid="loud" />
      </Trap>,
    );

    focusTestId("first");
    pressTab({ shiftKey: true });

    expect(activeTestId()).toBe("calm");
  });
});

describe("useFocusTrap — Escape and text composition", () => {
  it("does not dismiss while an input method is composing", () => {
    const onEscape = vi.fn();
    render(
      <Trap onEscape={onEscape}>
        <input data-testid="field" />
      </Trap>,
    );

    fireEvent.keyDown(document, { key: "Escape", isComposing: true });
    fireEvent.keyDown(document, { key: "Escape", keyCode: 229 });
    expect(onEscape).not.toHaveBeenCalled();

    fireEvent.keyDown(document, { key: "Escape" });
    expect(onEscape).toHaveBeenCalledTimes(1);
  });
});

// F5: a dialog whose field has autoFocus used to record its own field as "what
// had focus before", so closing it dropped focus to the page top.
function AutoFocusDialog() {
  const [open, setOpen] = React.useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        New board
      </button>
      {open ? <TrappedForm onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function TrappedForm({ onClose }: { onClose: () => void }) {
  const ref = React.useRef<HTMLDivElement>(null);
  useFocusTrap(ref, true, { onEscape: onClose });
  return (
    <div ref={ref} role="dialog" aria-label="New board" tabIndex={-1}>
      <input aria-label="Board name" autoFocus />
    </div>
  );
}

describe("useFocusTrap — returning focus to the opener", () => {
  it("returns focus to the button that opened a dialog whose field takes focus on mount", () => {
    render(<AutoFocusDialog />);
    const opener = screen.getByRole("button", { name: "New board" });
    opener.focus();

    act(() => {
      fireEvent.click(opener);
    });
    expect(screen.getByLabelText("Board name")).toHaveFocus();

    act(() => {
      fireEvent.keyDown(document, { key: "Escape" });
    });
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(opener).toHaveFocus();
  });
});
