// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { render } from "@testing-library/react";
import { CountUp } from "../count-up";

// REAL gsap (no mock). This file once proved the count waited for a hidden
// tile to become visible before ticking. Counting is gone, so the contract it
// guards is now the simpler one: whatever hides an ancestor, the figure that
// reaches the screen is the final value, never an intermediate.

function countUpEl(container: HTMLElement): HTMLElement {
  const el = container.querySelector<HTMLElement>('[data-slot="count-up"]');
  if (!el) throw new Error("count-up span not rendered");
  return el;
}

describe("CountUp under hiding ancestors (real gsap)", () => {
  it.each([
    ["an entrance holding the tile hidden", { visibility: "hidden", opacity: 0 }],
    ["a display:none panel", { display: "none" }],
    ["a visible tile", {}],
  ] as const)("shows the final value at once under %s", (_case, style) => {
    const { container } = render(
      <div style={style}>
        <CountUp value={480} duration={0.12} />
      </div>,
    );

    expect(countUpEl(container).textContent).toBe("480");
  });
});
