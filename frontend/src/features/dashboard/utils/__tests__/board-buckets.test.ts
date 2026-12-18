// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import type { BoardCardDistribution } from "@/types/dashboard";
import { BUCKETS, distributionSegments, openCardCount } from "../board-buckets";

function distribution(overrides: Partial<BoardCardDistribution> = {}): BoardCardDistribution {
  return { backlog: 0, active: 0, review: 0, done: 0, blocked: 0, untyped: 0, ...overrides };
}

describe("board buckets", () => {
  it("reads left to right in delivery order", () => {
    expect(BUCKETS.map(({ key }) => key)).toEqual(["backlog", "active", "review", "done", "blocked", "untyped"]);
  });

  it("paints active with the live token and blocked with the failure token, the rest from the share ramp", () => {
    const swatch = Object.fromEntries(BUCKETS.map(({ key, swatchClassName }) => [key, swatchClassName]));
    expect(swatch.active).toBe("bg-live");
    expect(swatch.blocked).toBe("bg-failure");
    expect(swatch.backlog).toBe("bg-share-backlog");
    expect(swatch.review).toBe("bg-share-review");
    expect(swatch.done).toBe("bg-share-done");
    expect(swatch.untyped).toContain("repeating-linear-gradient");
  });

  it("gives one segment per non-empty bucket with its share of the board", () => {
    const segments = distributionSegments(distribution({ backlog: 4, active: 3, done: 3 }), 10);

    expect(segments).toEqual([
      expect.objectContaining({ key: "backlog", count: 4, share: 0.4 }),
      expect.objectContaining({ key: "active", count: 3, share: 0.3 }),
      expect.objectContaining({ key: "done", count: 3, share: 0.3 }),
    ]);
  });

  it("returns no segments for a board with no cards or with no bucketed cards", () => {
    expect(distributionSegments(distribution(), 0)).toEqual([]);
    expect(distributionSegments(distribution(), 3)).toEqual([]);
  });

  it("counts open cards as every card outside done columns", () => {
    expect(openCardCount(distribution({ backlog: 4, active: 3, done: 2, untyped: 1 }), 10)).toBe(8);
    expect(openCardCount(distribution(), 0)).toBe(0);
  });
});
