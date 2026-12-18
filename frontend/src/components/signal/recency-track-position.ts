// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

const HOUR_MS = 3_600_000;

// Six equal segments, each linear inside: now, 1 hour, 1 day, 1 week, 1 month, 3 months, about 6 months.
// Ported from pista() in the approved sketches; anything older clamps to the end.
export const RECENCY_TRACK_CUTS_HOURS = [0, 1, 24, 168, 720, 2160, 4400] as const;

export const RECENCY_TRACK_SEGMENT_COUNT = RECENCY_TRACK_CUTS_HOURS.length - 1;

export function recencyTrackPosition(at: Date, now: Date): number {
  const ageHours = Math.max(0, (now.getTime() - at.getTime()) / HOUR_MS);
  let segmentStart = 0;

  for (const [segment, segmentEnd] of RECENCY_TRACK_CUTS_HOURS.slice(1).entries()) {
    if (ageHours <= segmentEnd) {
      return (segment + (ageHours - segmentStart) / (segmentEnd - segmentStart)) / RECENCY_TRACK_SEGMENT_COUNT;
    }
    segmentStart = segmentEnd;
  }
  return 1;
}
