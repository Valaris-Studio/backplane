// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";

// Nothing moves on its own: a figure is the figure, at once. gsap is mocked
// only to prove no tween is ever started.
const { gsapToMock } = vi.hoisted(() => ({ gsapToMock: vi.fn() }));
vi.mock("gsap", () => ({ gsap: { to: gsapToMock } }));

import { CountUp } from "../count-up";

beforeEach(() => {
  gsapToMock.mockReset();
});

describe("CountUp", () => {
  it("renders the final value at once", () => {
    render(<CountUp value={1234} />);
    expect(screen.getByText("1,234")).toBeInTheDocument();
  });

  it("applies a custom format to the rendered value", () => {
    render(<CountUp value={12345} format={(v) => `#${v}`} />);
    expect(screen.getByText("#12345")).toBeInTheDocument();
  });

  it("renders fixed decimals when decimals is set", () => {
    render(<CountUp value={92.5} decimals={1} />);
    expect(screen.getByText("92.5")).toBeInTheDocument();
  });

  it("never counts: no tween on mount or on a new value, with any duration", () => {
    const { rerender } = render(<CountUp value={10} duration={2} />);
    rerender(<CountUp value={25} duration={2} />);

    expect(gsapToMock).not.toHaveBeenCalled();
    expect(screen.getByText("25")).toBeInTheDocument();
  });

  it("keeps the slot hook and the caller's class on the figure", () => {
    const { container } = render(<CountUp value={7} className="font-data" />);
    const figure = container.querySelector('[data-slot="count-up"]');

    expect(figure?.textContent).toBe("7");
    expect(figure?.className).toBe("font-data");
  });
});
