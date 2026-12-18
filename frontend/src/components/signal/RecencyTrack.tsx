// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { cn } from "@/lib/utils";
import { RECENCY_TRACK_SEGMENT_COUNT, recencyTrackPosition } from "./recency-track-position";

const SEGMENT_STARTS = Array.from(
  { length: RECENCY_TRACK_SEGMENT_COUNT },
  (_, index) => index / RECENCY_TRACK_SEGMENT_COUNT,
);

// The 1-hour cut is drawn but unlabelled, as in the comp: the scale reads now, 1 day, 1 week, 1 month, 3 months.
// Inner labels centre on their tick; the first and last hang off theirs into the open segment beside them,
// because "1 mes" and a centred "3 meses" need a 40.4px segment and collide on the comp's 240px track.
const SCALE_MARKS = [
  { cutIndex: 0, labelKey: "signal.recencyTrack.now", centred: false },
  { cutIndex: 2, labelKey: "signal.recencyTrack.oneDay", centred: true },
  { cutIndex: 3, labelKey: "signal.recencyTrack.oneWeek", centred: true },
  { cutIndex: 4, labelKey: "signal.recencyTrack.oneMonth", centred: true },
  { cutIndex: 5, labelKey: "signal.recencyTrack.threeMonths", centred: false },
] as const;

function toPercent(fraction: number) {
  return `${fraction * 100}%`;
}

function parseActivityTime(at: Date | string | null | undefined): Date | null {
  if (at == null) return null;
  const parsed = at instanceof Date ? at : new Date(at);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

interface RecencyTrackProps {
  at: Date | string | null | undefined;
  now?: Date;
  className?: string;
}

// Decorative: every row that draws a track also states the relative time in words. Its parts are positioned,
// so they would paint above a row's stretched link; pointer-events-none (inherited) lets every click through.
export function RecencyTrack({ at, now, className }: RecencyTrackProps) {
  const lastActivity = parseActivityTime(at);
  const position = lastActivity ? recencyTrackPosition(lastActivity, now ?? new Date()) : null;

  return (
    <span
      aria-hidden="true"
      className={cn("pointer-events-none relative block h-[12px] border-r border-control", className)}
    >
      <span className="absolute inset-x-0 top-1/2 h-px -translate-y-1/2 bg-border" />
      {SEGMENT_STARTS.map((start) => (
        <span
          key={start}
          data-recency-tick=""
          className="absolute inset-y-0 w-px bg-control"
          style={{ left: toPercent(start) }}
        />
      ))}
      {position !== null && (
        <span
          data-recency-dot=""
          className="absolute top-[2px] -ml-[4px] size-[8px] rounded-full bg-ink-2"
          style={{ left: toPercent(position) }}
        />
      )}
    </span>
  );
}

interface RecencyTrackScaleProps {
  className?: string;
}

export function RecencyTrackScale({ className }: RecencyTrackScaleProps) {
  const { t } = useTranslation();

  return (
    <span
      aria-hidden="true"
      className={cn("pointer-events-none relative block h-[16px] text-fine font-medium text-muted-foreground", className)}
    >
      {SCALE_MARKS.map(({ cutIndex, labelKey, centred }) => (
        <span
          key={labelKey}
          data-recency-mark=""
          className={cn("absolute top-0 whitespace-nowrap", centred && "-translate-x-1/2")}
          style={{ left: toPercent(cutIndex / RECENCY_TRACK_SEGMENT_COUNT) }}
        >
          {t(labelKey)}
        </span>
      ))}
    </span>
  );
}
