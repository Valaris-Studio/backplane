// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { BoardCardDistribution } from "@/types/dashboard";

export type DistributionBucket = keyof BoardCardDistribution;

export interface DistributionSegment {
  key: DistributionBucket;
  label: string;
  swatchClassName: string;
  count: number;
  share: number;
}

// Delivery order, so a bar reads left to right as progress. The bar and the legend
// both read this one list: a swatch can never drift from the segment it names.
// Only active (live) and blocked (failure) take a state color; the rest is an ink ramp,
// and untyped is hatched so it differs from backlog by pattern, not only by tone.
export const BUCKETS: { key: DistributionBucket; label: string; swatchClassName: string }[] = [
  { key: "backlog", label: "columns.type.backlog", swatchClassName: "bg-share-backlog" },
  { key: "active", label: "columns.type.active", swatchClassName: "bg-live" },
  { key: "review", label: "columns.type.review", swatchClassName: "bg-share-review" },
  { key: "done", label: "columns.type.done", swatchClassName: "bg-share-done" },
  { key: "blocked", label: "columns.type.blocked", swatchClassName: "bg-failure" },
  {
    key: "untyped",
    label: "dashboard.boardStats.untyped",
    swatchClassName:
      "bg-[repeating-linear-gradient(135deg,var(--color-share-backlog)_0_2px,transparent_2px_4px)]",
  },
];

export function distributionSegments(
  distribution: BoardCardDistribution,
  total: number,
): DistributionSegment[] {
  if (total <= 0) return [];
  return BUCKETS.filter(({ key }) => distribution[key] > 0).map((bucket) => ({
    ...bucket,
    count: distribution[bucket.key],
    share: distribution[bucket.key] / total,
  }));
}

export function openCardCount(distribution: BoardCardDistribution, total: number): number {
  return Math.max(0, total - distribution.done);
}
