// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import type {
  StackedBarsBucket,
  StackedBarsTick,
} from "@/components/ui/stacked-bars";
import {
  CALENDAR_DAY_TIME_ZONE,
  calendarDayToUtcDate,
} from "@/lib/calendar-day";
import { createDateTimeFormatter, formatNumber } from "@/lib/format";
import type {
  TrendBucket,
  TrendColorSlot,
  TrendSeriesKind,
  TrendView,
} from "./activity-trend-model";

const COMPACT_TICKS_ABOVE = 9_999;

interface NamedTrendEntry {
  key: string;
  kind: TrendSeriesKind;
  name: string | null;
  memberCount?: number;
}

export interface TrendText {
  /** "Nov 14" */
  shortDay: (day: string) => string;
  /** "Sat, Nov 14" */
  mediumDay: (day: string) => string;
  /** "Saturday, November 14" */
  longDay: (day: string) => string;
  /** "26 events" */
  eventCount: (count: number) => string;
  entryName: (entry: NamedTrendEntry) => string;
}

// Spelled out, never interpolated: Tailwind only emits the theme tokens it can
// find as literal text in the source.
const SERIES_COLORS: Record<TrendColorSlot, string> = {
  1: "var(--color-series-1)",
  2: "var(--color-series-2)",
  3: "var(--color-series-3)",
  4: "var(--color-series-4)",
  5: "var(--color-series-5)",
  6: "var(--color-series-6)",
  other: "var(--color-series-other)",
};

export function seriesColor(slot: TrendColorSlot) {
  return SERIES_COLORS[slot];
}

export function useTrendText(): TrendText {
  const { t, i18n } = useTranslation();
  const language = i18n.resolvedLanguage ?? i18n.language;

  return useMemo(() => {
    const calendarFormatter = (options: Intl.DateTimeFormatOptions) => {
      const formatter = createDateTimeFormatter(
        { ...options, timeZone: CALENDAR_DAY_TIME_ZONE },
        language,
      );
      return (day: string) => formatter.format(calendarDayToUtcDate(day));
    };

    return {
      shortDay: calendarFormatter({ month: "short", day: "numeric" }),
      mediumDay: calendarFormatter({
        weekday: "short",
        month: "short",
        day: "numeric",
      }),
      longDay: calendarFormatter({
        weekday: "long",
        month: "long",
        day: "numeric",
      }),
      eventCount: (count) =>
        `${formatNumber(count)} ${t("dashboard.activityTrend.events", { count })}`,
      entryName: (entry) => {
        if (entry.kind === "family") {
          return t(`dashboard.activityTrend.family.${entry.key}`, {
            // A family newer than this client still gets a readable label.
            defaultValue: entry.key,
          });
        }
        if (entry.kind === "others") {
          return t("dashboard.activityTrend.others", {
            count: entry.memberCount ?? 1,
          });
        }
        if (entry.name) return entry.name;
        return entry.kind === "agent"
          ? t("dashboard.activityTrend.removedAgent")
          : entry.key;
      },
    };
  }, [language, t]);
}

export function bucketSpanLabel(
  bucket: Pick<TrendBucket, "start" | "end">,
  text: TrendText,
  t: TFunction,
  dayStyle: "mediumDay" | "longDay",
) {
  return bucket.start === bucket.end
    ? text[dayStyle](bucket.start)
    : t("dashboard.activityTrend.dateRange", {
        start: text.shortDay(bucket.start),
        end: text.shortDay(bucket.end),
      });
}

// Labels count back from the newest bar, so "Today" is always labelled and the
// rest land a whole number of steps before it.
function axisLabelStep(bucketCount: number, roomy: boolean) {
  if (bucketCount <= 7) return 1;
  if (bucketCount <= 14) return roomy ? 2 : 4;
  return roomy ? 5 : 7;
}

interface ChartBucketOptions {
  view: TrendView;
  text: TrendText;
  t: TFunction;
  weekly: boolean;
  /** Wide enough for the denser label cadence. */
  roomyAxis: boolean;
  /** Left out where there is no history to open, e.g. across workspaces. */
  historyHref?: (untilDay: string) => string;
}

export function toChartBuckets({
  view,
  text,
  t,
  weekly,
  roomyAxis,
  historyHref,
}: ChartBucketOptions): StackedBarsBucket[] {
  const seriesByKey = new Map(view.series.map((series) => [series.key, series]));
  const labelStep = axisLabelStep(view.buckets.length, roomyAxis);
  const lastIndex = view.buckets.length - 1;

  return view.buckets.map((bucket, index) => {
    const segments = bucket.segments.map((segment) => {
      const series = seriesByKey.get(segment.key)!;
      return {
        key: segment.key,
        label: text.entryName(series),
        color: seriesColor(series.colorSlot),
        value: segment.count,
      };
    });
    const breakdown = segments
      .filter((segment) => segment.value > 0)
      .sort((a, b) => b.value - a.value)
      .map((segment) => `${segment.label} ${formatNumber(segment.value)}`)
      .join(", ");
    const sentenceDate = bucketSpanLabel(bucket, text, t, "longDay");
    const totalLabel = text.eventCount(bucket.total);
    const isLast = index === lastIndex;
    const stepsFromLast = lastIndex - index;

    return {
      id: bucket.start,
      label:
        bucket.total > 0
          ? t("dashboard.activityTrend.barSummary", {
              date: sentenceDate,
              events: totalLabel,
              breakdown: `${breakdown}.`,
            })
          : t("dashboard.activityTrend.barQuiet", { date: sentenceDate }),
      heading: bucketSpanLabel(bucket, text, t, "mediumDay"),
      totalLabel,
      axisLabel: isLast
        ? t(
            weekly
              ? "dashboard.activityTrend.thisWeek"
              : "dashboard.activityTrend.today",
          )
        : stepsFromLast % labelStep === 0
          ? text.shortDay(bucket.start)
          : undefined,
      segments,
      quiet: bucket.quiet,
      inactive: bucket.beforeWorkspace,
      weekend: bucket.weekend,
      partialLabel: bucket.partial
        ? t("dashboard.activityTrend.partialNote")
        : undefined,
      href:
        !historyHref || (bucket.beforeWorkspace && bucket.total === 0)
          ? undefined
          : historyHref(bucket.end),
    };
  });
}

export function toChartTicks(view: TrendView): StackedBarsTick[] {
  return view.axis.ticks.map((value) => ({
    value,
    label:
      value > COMPACT_TICKS_ABOVE
        ? formatNumber(value, { notation: "compact" })
        : formatNumber(value),
  }));
}
