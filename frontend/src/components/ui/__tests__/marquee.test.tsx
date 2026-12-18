// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Marquee } from "../marquee";

// Nothing moves on its own: the line truncates, and the full text is one
// hover (native title) or one keyboard focus away. jsdom performs no layout,
// so overflow is forced by stubbing the two properties the component reads:
// the line's scrollWidth (natural text width) and its clientWidth (box).
function stubWidths({ textWidth, boxWidth }: { textWidth: number; boxWidth: number }) {
  vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(textWidth);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(boxWidth);
}

const LONG = "A very long subtitle that will not fit in its container";

describe("Marquee", () => {
  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
  });

  it("renders the text once, truncated, when it fits", () => {
    stubWidths({ textWidth: 40, boxWidth: 400 });
    render(<Marquee text="Short subtitle" />);

    const line = screen.getByText("Short subtitle");
    expect(line.className).toContain("truncate");
    expect(line).not.toHaveAttribute("title");
  });

  it("never scrolls, even when the text overflows and is hovered", () => {
    stubWidths({ textWidth: 900, boxWidth: 200 });
    render(<Marquee text={LONG} />);
    fireEvent.mouseEnter(document.querySelector("[data-marquee]") as HTMLElement);

    expect(document.querySelector("[data-marquee-track]")).toBeNull();
    expect(document.querySelector('[class*="animate-"]')).toBeNull();
    expect(screen.getAllByText(LONG)).toHaveLength(1);
  });

  it("reveals the full text on hover through the title when it overflows", () => {
    stubWidths({ textWidth: 900, boxWidth: 200 });
    render(<Marquee text={LONG} />);

    expect(screen.getByText(LONG)).toHaveAttribute("title", LONG);
  });

  it("becomes a focus stop that unwraps the full text when it overflows on its own", () => {
    stubWidths({ textWidth: 900, boxWidth: 200 });
    render(<Marquee text={LONG} />);
    const container = document.querySelector("[data-marquee]") as HTMLElement;

    expect(container).toHaveAttribute("tabindex", "0");
    expect(container.className).toContain("focus-visible:[&>p]:whitespace-normal");
  });

  it("adds no focus stop when the text fits", () => {
    stubWidths({ textWidth: 40, boxWidth: 400 });
    render(<Marquee text="Fits" />);
    expect(document.querySelector("[data-marquee]")).not.toHaveAttribute("tabindex");
  });

  it("wraps in a strip that opens on the card's hover or keyboard focus when revealOnHover is set", () => {
    stubWidths({ textWidth: 900, boxWidth: 200 });
    render(<Marquee text="Card description" revealOnHover />);
    const strip = document.querySelector("[data-card-marquee]") as HTMLElement;

    expect(strip).not.toBeNull();
    expect(strip.className).toContain("group-hover:grid-rows-[1fr]");
    expect(strip.className).toContain("group-focus-within:grid-rows-[1fr]");
    // Inside a card the card itself is the focus stop: no nested one here.
    expect(document.querySelector("[data-marquee]")).not.toHaveAttribute("tabindex");
    expect(screen.getByText("Card description").className).toContain(
      "group-focus-within:whitespace-normal",
    );
  });

  it("stays always-visible (no hover strip) by default", () => {
    stubWidths({ textWidth: 40, boxWidth: 400 });
    render(<Marquee text="Header description" />);
    expect(document.querySelector("[data-card-marquee]")).toBeNull();
  });
});
