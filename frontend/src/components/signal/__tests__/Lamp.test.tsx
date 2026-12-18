// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { Figure, Lamp, StatusLabel, type LampKind } from "@/components/signal";

const ALL_KINDS: LampKind[] = ["live", "waiting", "failure", "overdue", "review", "idle", "done"];
const STATE_COLOR_BY_KIND: Record<LampKind, string | null> = {
  live: "text-live",
  waiting: "text-waiting",
  failure: "text-failure",
  overdue: "text-failure",
  review: null,
  idle: null,
  done: null,
};
const STATE_COLOR_CLASSES = ["text-live", "text-waiting", "text-failure"];

function lampOf(container: HTMLElement) {
  const lamp = container.querySelector("[data-lamp]");
  if (!lamp) throw new Error("no lamp rendered");
  return lamp;
}

describe("Lamp", () => {
  it.each(ALL_KINDS)("draws the %s lamp as a decorative shape", (kind) => {
    const { container } = render(<Lamp kind={kind} />);
    const lamp = lampOf(container);

    expect(lamp.tagName.toLowerCase()).toBe("svg");
    expect(lamp).toHaveAttribute("data-lamp", kind);
    expect(lamp).toHaveAttribute("aria-hidden", "true");
    expect(lamp).toHaveAttribute("focusable", "false");
    expect(lamp.querySelector("path, circle, rect, polygon")).not.toBeNull();
  });

  it("gives every kind a different shape", () => {
    const shapes = ALL_KINDS.map((kind) => {
      const { container, unmount } = render(<Lamp kind={kind} />);
      const markup = lampOf(container).innerHTML;
      unmount();
      return markup;
    });

    expect(new Set(shapes).size).toBe(ALL_KINDS.length);
  });

  it("sizes itself in em so it follows the surrounding text", () => {
    const { container } = render(<Lamp kind="waiting" />);

    expect(lampOf(container).getAttribute("class")).toMatch(/\[0\.75em\]/);
  });

  it.each(ALL_KINDS)("colors the %s lamp only when it is a state that takes color", (kind) => {
    const { container } = render(<Lamp kind={kind} />);
    const classes = lampOf(container).getAttribute("class") ?? "";
    const expected = STATE_COLOR_BY_KIND[kind];

    if (expected) {
      expect(classes).toContain(expected);
    } else {
      for (const stateColor of STATE_COLOR_CLASSES) expect(classes).not.toContain(stateColor);
    }
  });

  it("draws the live lamp as the plane glyph", () => {
    const { container } = render(<Lamp kind="live" />);

    expect(lampOf(container)).toHaveAttribute("viewBox", "0 0 24 24");
  });

  it("merges a caller className", () => {
    const { container } = render(<Lamp kind="idle" className="ml-1" />);

    expect(lampOf(container).getAttribute("class")).toContain("ml-1");
  });
});

describe("StatusLabel", () => {
  it("always renders the word next to the lamp", () => {
    const { container } = render(<StatusLabel kind="waiting">Waiting on you</StatusLabel>);

    expect(screen.getByText("Waiting on you")).toBeInTheDocument();
    expect(lampOf(container)).toHaveAttribute("data-lamp", "waiting");
  });

  it("exposes only the word to assistive technology", () => {
    const { container } = render(<StatusLabel kind="failure">Blocked by 3</StatusLabel>);

    expect(container.firstElementChild).toHaveTextContent(/^Blocked by 3$/);
    expect(lampOf(container)).toHaveAttribute("aria-hidden", "true");
  });

  it.each(ALL_KINDS)("colors the %s word only for the states that take color", (kind) => {
    const { container } = render(<StatusLabel kind={kind}>word</StatusLabel>);
    const label = container.firstElementChild as HTMLElement;
    const expected = STATE_COLOR_BY_KIND[kind];

    expect(label).toHaveAttribute("data-status", kind);
    if (expected) {
      expect(label.className).toContain(expected);
    } else {
      for (const stateColor of STATE_COLOR_CLASSES) expect(label.className).not.toContain(stateColor);
    }
  });

  it("passes a caller className through", () => {
    const { container } = render(
      <StatusLabel kind="done" className="text-sm">
        Saved
      </StatusLabel>,
    );

    expect((container.firstElementChild as HTMLElement).className).toContain("text-sm");
  });
});

describe("Figure", () => {
  it("renders the figure in the data face with tabular numerals", () => {
    render(<Figure>17</Figure>);
    const figure = screen.getByText("17");

    expect(figure.className).toContain("font-data");
    expect(figure.className).toContain("tabular-nums");
  });

  it("never inserts thousands separators", () => {
    render(<Figure>{2124}</Figure>);

    expect(screen.getByText("2124")).toBeInTheDocument();
  });

  it("renders zero and pre-formatted values as given", () => {
    render(
      <>
        <Figure>{0}</Figure>
        <Figure>50+</Figure>
      </>,
    );

    expect(screen.getByText("0")).toBeInTheDocument();
    expect(screen.getByText("50+")).toBeInTheDocument();
  });

  it("merges a caller className, keeping a named size next to a color", () => {
    render(<Figure className="text-figure text-muted-foreground">3</Figure>);

    expect(screen.getByText("3")).toHaveClass("text-figure", "text-muted-foreground");
  });
});
