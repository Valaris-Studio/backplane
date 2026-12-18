// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { usePageFrameBreakout } from "../activity-trend-frame";

interface Box {
  left: number;
  width: number;
}

// jsdom lays nothing out: every box the hook reads is stated here.
const layout = {
  frame: { left: 244, width: 1196 } as Box,
  frameScrollbar: 0,
  section: { left: 300, width: 800 } as Box,
};

const observers: { callback: ResizeObserverCallback; targets: Element[] }[] = [];

class FakeResizeObserver {
  private entry: { callback: ResizeObserverCallback; targets: Element[] };
  constructor(callback: ResizeObserverCallback) {
    this.entry = { callback, targets: [] };
    observers.push(this.entry);
  }
  observe(target: Element) {
    this.entry.targets.push(target);
  }
  unobserve() {}
  disconnect() {
    observers.splice(observers.indexOf(this.entry), 1);
  }
}

function rect({ left, width }: Box): DOMRect {
  return {
    left,
    width,
    right: left + width,
    x: left,
    top: 0,
    y: 0,
    bottom: 100,
    height: 100,
    toJSON: () => ({}),
  };
}

function resizeEverything() {
  act(() => {
    for (const { callback, targets } of [...observers]) {
      callback(
        targets.map((target) => ({ target }) as ResizeObserverEntry),
        {} as ResizeObserver,
      );
    }
  });
}

function Section({ active }: { active: boolean }) {
  const ref = useRef<HTMLElement>(null);
  usePageFrameBreakout(ref, active);
  return <section ref={ref} data-testid="trend" />;
}

function mountInside(frame: HTMLElement | null, active: boolean) {
  const content = document.createElement("div");
  (frame ?? document.body).appendChild(content);
  const view = render(<Section active={active} />, { container: content });
  return { ...view, section: view.getByTestId("trend"), content };
}

// Installed before mounting: the hook measures in a layout effect.
function stateTheBoxes() {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(
    function (this: Element) {
      if (this.hasAttribute("data-page-frame")) return rect(layout.frame);
      if (!(this instanceof HTMLElement) || this.dataset.testid !== "trend") {
        return rect({ left: 0, width: 0 });
      }
      // Whatever offset the hook set moves the box from its natural place.
      return rect(
        this.style.width
          ? {
              left:
                layout.section.left +
                parseFloat(this.style.marginInlineStart || "0"),
              width: parseFloat(this.style.width),
            }
          : layout.section,
      );
    },
  );
}

function makeFrame() {
  const frame = document.createElement("main");
  frame.setAttribute("data-page-frame", "");
  frame.style.paddingLeft = "24px";
  frame.style.paddingRight = "24px";
  Object.defineProperty(frame, "clientWidth", {
    configurable: true,
    get: () => layout.frame.width - layout.frameScrollbar,
  });
  Object.defineProperty(frame, "clientLeft", { configurable: true, get: () => 0 });
  document.body.appendChild(frame);
  return frame;
}

beforeEach(() => {
  layout.frame = { left: 244, width: 1196 };
  layout.frameScrollbar = 0;
  layout.section = { left: 300, width: 800 };
  observers.length = 0;
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  stateTheBoxes();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("usePageFrameBreakout", () => {
  it("spans the frame's inner width, keeping its padding as the gutter", () => {
    const { section } = mountInside(makeFrame(), true);

    // Frame content box: 244 + 24 = 268 to 1440 - 24 = 1416.
    expect(section.style.marginInlineStart).toBe("-32px");
    expect(section.style.width).toBe("1148px");
  });

  it("leaves out a vertical scrollbar the frame may show", () => {
    layout.frameScrollbar = 15;
    const { section } = mountInside(makeFrame(), true);

    expect(section.style.width).toBe("1133px");
  });

  it("follows the frame when the window or the rail changes its size", () => {
    const frame = makeFrame();
    const { section, content } = mountInside(frame, true);
    expect(observers.flatMap((observer) => observer.targets)).toEqual(
      expect.arrayContaining([frame, content]),
    );

    layout.frame = { left: 72, width: 1368 };
    layout.section = { left: 160, width: 1100 };
    resizeEverything();

    expect(section.style.marginInlineStart).toBe("-64px");
    expect(section.style.width).toBe("1320px");
  });

  it("gives everything back when it collapses", () => {
    const frame = makeFrame();
    const { section, rerender } = mountInside(frame, true);

    rerender(<Section active={false} />);

    expect(section.style.marginInlineStart).toBe("");
    expect(section.style.width).toBe("");
    expect(observers).toHaveLength(0);
  });

  it("stops measuring when it unmounts", () => {
    const { unmount } = mountInside(makeFrame(), true);

    unmount();

    expect(observers).toHaveLength(0);
  });

  it("sets nothing while it is not expanded", () => {
    const { section } = mountInside(makeFrame(), false);

    expect(section.style.marginInlineStart).toBe("");
    expect(section.style.width).toBe("");
    expect(observers).toHaveLength(0);
  });

  it("keeps to its container when no page frame encloses it", () => {
    const { section } = mountInside(null, true);

    expect(section.style.marginInlineStart).toBe("");
    expect(section.style.width).toBe("");
    expect(observers).toHaveLength(0);
  });

  it("still breaks out once where the browser cannot observe sizes", () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("ResizeObserver", undefined);

    const { section } = mountInside(makeFrame(), true);

    expect(section.style.width).toBe("1148px");
  });
});
