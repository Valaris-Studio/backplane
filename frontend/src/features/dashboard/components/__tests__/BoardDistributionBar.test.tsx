// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import type { BoardCardDistribution } from "@/types/dashboard";
import { BoardDistributionBar } from "../BoardDistributionBar";

function distribution(overrides: Partial<BoardCardDistribution> = {}): BoardCardDistribution {
  return { backlog: 4, active: 3, review: 1, done: 2, blocked: 0, untyped: 0, ...overrides };
}

function renderBar(value: BoardCardDistribution, total: number) {
  renderWithProviders(<BoardDistributionBar distribution={value} total={total} />);
  return screen.getByRole("img");
}

function segments(bar: HTMLElement) {
  return Array.from(bar.querySelectorAll<HTMLElement>("[data-bucket]"));
}

describe("BoardDistributionBar", () => {
  it("draws one segment per non-empty column type, in delivery order, sized by its share", () => {
    const bar = renderBar(distribution(), 10);

    expect(segments(bar).map((segment) => segment.dataset.bucket)).toEqual(["backlog", "active", "review", "done"]);
    expect(segments(bar).map((segment) => segment.style.width)).toEqual(["40%", "30%", "10%", "20%"]);
  });

  it("names every segment in words with its count and share, so color is never the only carrier", () => {
    const bar = renderBar(distribution(), 10);

    expect(bar).toHaveAccessibleName("Backlog: 4 (40%), Active: 3 (30%), Review: 1 (10%), Done: 2 (20%)");
  });

  it("keeps uneven shares exact to two decimals", () => {
    const bar = renderBar(distribution({ backlog: 1, active: 1, review: 1, done: 0 }), 3);

    expect(segments(bar).map((segment) => segment.style.width)).toEqual(["33.33%", "33.33%", "33.33%"]);
  });

  it("shows an empty track and says so for a board with no cards", () => {
    const bar = renderBar(distribution({ backlog: 0, active: 0, review: 0, done: 0 }), 0);

    expect(segments(bar)).toHaveLength(0);
    expect(bar).toHaveAccessibleName("No cards yet");
  });

  it("paints blocked with the failure token and active with the live token", () => {
    const bar = renderBar(distribution({ backlog: 0, active: 1, review: 0, done: 0, blocked: 1 }), 2);
    const [active, blocked] = segments(bar);

    expect(active!.className).toContain("bg-live");
    expect(blocked!.className).toContain("bg-failure");
  });
});
