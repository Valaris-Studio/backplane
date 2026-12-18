// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import { Stat } from "../stat";

// No hero-metric tile: a compact figure with its label inline after it, the way the totals
// line reads. The value goes through Figure, which picks the face from the content.
describe("Stat", () => {
  it("renders label and value", () => {
    render(<Stat label="Cost" value="$1.23" />);
    expect(screen.getByText("Cost")).toBeInTheDocument();
    expect(screen.getByText("$1.23")).toBeInTheDocument();
  });

  it("renders numeric values", () => {
    render(<Stat label="Tokens" value={4096} />);
    expect(screen.getByText("4096")).toBeInTheDocument();
  });

  it("sets an integer in the data face, inline before its label", () => {
    const { container } = render(<Stat label="Runs" value={12} />);
    const figure = screen.getByText("12");
    const label = screen.getByText("Runs");

    expect(figure).toHaveAttribute("data-figure-face", "data");
    expect(figure).toHaveClass("font-data");
    expect(container.firstElementChild).toHaveClass("inline-flex", "items-baseline");
    expect(container.firstElementChild).not.toHaveClass("text-center");
    expect(figure.compareDocumentPosition(label) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it.each(["0,1169 US$", "$0.1169", "US$ 0,1169", "0,0000 US$"])(
    "sets the cost %s in the interface face, as one number",
    (cost) => {
      render(<Stat label="Cost" value={cost} />);
      const figure = screen.getByText(cost);

      expect(figure).toHaveAttribute("data-figure-face", "ui");
      expect(figure).not.toHaveClass("font-data");
      expect(figure.className).not.toMatch(/tracking-/);
      expect(figure.childNodes).toHaveLength(1);
    },
  );

  it.each([
    [undefined, "text-figure"],
    ["md", "text-[15px]/[20px]"],
    ["lg", "text-section"],
  ] as const)("keeps size %s compact (%s), never a hero figure", (size, expected) => {
    render(<Stat label="Cost" value="$1" size={size} />);
    expect(screen.getByText("$1")).toHaveClass(expected);
  });

  it("renders an optional icon", () => {
    render(<Stat label="Cost" value="$1" icon={<svg data-testid="stat-icon" />} />);
    expect(screen.getByTestId("stat-icon")).toBeInTheDocument();
  });
});
