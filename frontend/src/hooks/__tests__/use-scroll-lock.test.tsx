// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { useScrollLock } from "../use-scroll-lock";

// The document is the app's scroller, so an open modal locks it and pays the
// scrollbar's width back as padding, so the page behind does not shift.

function Lock({ active }: { active: boolean }) {
  useScrollLock(active);
  return null;
}

const SCROLLBAR = 15;
const root = document.documentElement;

beforeEach(() => {
  vi.spyOn(window, "innerWidth", "get").mockReturnValue(1200);
  vi.spyOn(root, "clientWidth", "get").mockReturnValue(1200 - SCROLLBAR);
  root.style.overflow = "";
  root.style.paddingRight = "";
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("useScrollLock", () => {
  it("locks the document and compensates for the scrollbar while active", () => {
    render(<Lock active />);

    expect(root.style.overflow).toBe("hidden");
    expect(root.style.paddingRight).toBe(`${SCROLLBAR}px`);
  });

  it("does nothing while inactive", () => {
    render(<Lock active={false} />);

    expect(root.style.overflow).toBe("");
    expect(root.style.paddingRight).toBe("");
  });

  it("restores the document's own inline values on release", () => {
    root.style.paddingRight = "3px";
    const { rerender } = render(<Lock active />);
    expect(root.style.paddingRight).toBe(`${3 + SCROLLBAR}px`);

    rerender(<Lock active={false} />);

    expect(root.style.overflow).toBe("");
    expect(root.style.paddingRight).toBe("3px");
  });

  it("holds the lock until the last of several overlays releases it", () => {
    const { rerender } = render(
      <>
        <Lock active />
        <Lock active />
      </>,
    );

    rerender(
      <>
        <Lock active={false} />
        <Lock active />
      </>,
    );
    expect(root.style.overflow).toBe("hidden");
    expect(root.style.paddingRight).toBe(`${SCROLLBAR}px`);

    rerender(
      <>
        <Lock active={false} />
        <Lock active={false} />
      </>,
    );
    expect(root.style.overflow).toBe("");
    expect(root.style.paddingRight).toBe("");
  });

  it("adds no padding when the page has no scrollbar to replace", () => {
    vi.spyOn(root, "clientWidth", "get").mockReturnValue(1200);
    render(<Lock active />);

    expect(root.style.overflow).toBe("hidden");
    expect(root.style.paddingRight).toBe("");
  });
});
