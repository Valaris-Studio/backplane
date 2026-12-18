// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { stubReducedMotion } from "@/test/test-utils";
import { GradientWaves } from "../GradientWaves";

afterEach(() => {
  vi.restoreAllMocks();
  stubReducedMotion(false);
});

describe("GradientWaves at rest", () => {
  it("draws still bands and schedules no frame, even with motion allowed", () => {
    stubReducedMotion(false);
    const frame = vi.spyOn(window, "requestAnimationFrame");
    const { container } = render(<GradientWaves />);
    const bands = [...container.querySelectorAll("path")];

    expect(bands.length).toBeGreaterThan(0);
    for (const band of bands) {
      expect(band.getAttribute("d")).toMatch(/^M/);
      expect(band.style.transform ?? "").toBe("");
    }
    expect(frame).not.toHaveBeenCalled();
  });

  it("has no riding dot or strand that could move on its own", () => {
    const { container } = render(<GradientWaves />);

    expect(container.querySelector("circle")).toBeNull();
    expect(container.querySelector("filter")).toBeNull();
  });
});
