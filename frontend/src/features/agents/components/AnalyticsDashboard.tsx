// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import type { TFunction } from "i18next";
import { formatNumber, formatPercentage, formatShortDate, formatUsd } from "@/lib/format";
import { Figure, SectionHeading, StatusLabel, TotalsLine } from "@/components/signal";
import { Skeleton } from "@/components/ui/skeleton";
import {
  StackedBars,
  type StackedBarsBucket,
  type StackedBarsTick,
} from "@/components/ui/stacked-bars";
import { useExecutionAnalytics } from "../hooks/useAgentMetrics";
import type { ExecutionAnalytics } from "../api/agents";

interface AnalyticsDashboardProps {
  slug: string;
}

// Mirrors the `days` default of GET /metrics/execution-analytics, which this view does not override.
const ANALYTICS_WINDOW_DAYS = 30;
// The thresholds the old tiles colored by, now said in words when crossed.
const SUCCESS_RATE_TARGET = 0.8;
const REWORK_RATE_CEILING = 0.15;

// The two daily series, from the chart tokens shared with the activity trend.
const SUCCESS_SERIES_COLOR = "var(--color-series-1)";
const FAILURE_SERIES_COLOR = "var(--color-series-2)";
// One axis label a week over the 30-day window, ending on the last day.
const AXIS_LABEL_EVERY_DAYS = 7;

// daily_metrics carries calendar days ("2026-11-13"); read them as local dates so the label never
// shifts to the previous day west of UTC.
function calendarDay(isoDate: string): Date {
  const [year, month, day] = isoDate.split("-").map(Number);
  return new Date(year!, month! - 1, day!);
}

function chartAxis(maxTotal: number): { max: number; ticks: StackedBarsTick[] } {
  const max = Math.max(1, maxTotal);
  const middle = Math.round(max / 2);
  const values = middle > 0 && middle < max ? [0, middle, max] : [0, max];
  return { max, ticks: values.map((value) => ({ value, label: String(value) })) };
}

// role_distribution entries are EITHER a pipeline role ("implementer") or an
// action-derived label prefixed "action:" ("action:standup") for non-pipeline
// executions. "unknown" is the defensive role-less bucket. A pipeline role is configuration with no
// display name, so it shows as its identifier (a machine value); only the product's own words
// (the role-less bucket and the built-in actions) are translated.
function roleEntry(name: string, t: TFunction): { label: string; isIdentifier: boolean } {
  if (name === "unknown") return { label: t("analytics.noRole"), isIdentifier: false };
  if (name.startsWith("action:")) {
    const action = name.slice("action:".length);
    return {
      label: t(`analytics.actions.${action}`, { defaultValue: action.replace(/_/g, " ") }),
      isIdentifier: false,
    };
  }
  return { label: name, isIdentifier: true };
}

function dailyBuckets(analytics: ExecutionAnalytics, t: TFunction): StackedBarsBucket[] {
  const days = analytics.daily_metrics.slice(-ANALYTICS_WINDOW_DAYS);
  return days.map((day, index) => {
    const date = formatShortDate(calendarDay(day.date));
    // cards_completed is the count of executions with status==completed; the raw
    // `executions` total also includes started/running/aborted/skipped, so it
    // would inflate "successes" toward looking identical to failures.
    const successes = day.cards_completed;
    const failures = day.failures;
    // Counted back from the last day, so labels stay a week apart and the last one never sits
    // beside another.
    const daysBeforeLast = days.length - 1 - index;
    return {
      id: day.date,
      label: t("analytics.dayLabel", { date, successes, failures }),
      heading: date,
      totalLabel: t("analytics.dayTotal", { count: successes + failures }),
      axisLabel: daysBeforeLast % AXIS_LABEL_EVERY_DAYS === 0 ? date : undefined,
      quiet: successes + failures === 0,
      segments: [
        { key: "successes", label: t("analytics.successes"), color: SUCCESS_SERIES_COLOR, value: successes },
        { key: "failures", label: t("analytics.failures"), color: FAILURE_SERIES_COLOR, value: failures },
      ],
    };
  });
}

export function AnalyticsDashboard({ slug }: AnalyticsDashboardProps) {
  const { t } = useTranslation();
  const { data: analytics, isLoading } = useExecutionAnalytics(slug);

  const buckets = useMemo(() => (analytics ? dailyBuckets(analytics, t) : []), [analytics, t]);
  const axis = useMemo(
    () => chartAxis(Math.max(0, ...buckets.map((bucket) => bucket.segments.reduce((sum, s) => sum + s.value, 0)))),
    [buckets],
  );
  const seriesTotals = useMemo(
    () => ({
      successes: buckets.reduce((sum, bucket) => sum + bucket.segments[0]!.value, 0),
      failures: buckets.reduce((sum, bucket) => sum + bucket.segments[1]!.value, 0),
    }),
    [buckets],
  );

  // Derive from the server-side GROUP BY (analytics.role_distribution) rather
  // than counting the executions list, which is capped at 50 rows and undercounts.
  const roleRows = useMemo(() => {
    const distribution = analytics?.role_distribution ?? [];
    const total = distribution.reduce((sum, { count }) => sum + count, 0);
    return distribution.map(({ role, count }) => ({
      key: role,
      ...roleEntry(role, t),
      count,
      share: total > 0 ? count / total : 0,
    }));
  }, [analytics, t]);

  if (isLoading) {
    return (
      <div aria-busy="true" className="space-y-3">
        <Skeleton className="h-6 w-40" />
        <Skeleton className="h-5 w-3/4" />
        <Skeleton className="h-56 w-full" />
      </div>
    );
  }

  if (!analytics) return null;

  return (
    <section aria-labelledby="runner-analytics" className="space-y-6">
      <div className="space-y-3">
        <SectionHeading id="runner-analytics" title={t("analytics.title")} />
        <TotalsLine
          items={[
            {
              key: "success",
              value: formatPercentage(analytics.success_rate),
              label: (
                <>
                  {t("analytics.totals.successRate", { days: ANALYTICS_WINDOW_DAYS })}
                  {analytics.success_rate < SUCCESS_RATE_TARGET && (
                    <>
                      {" "}
                      <StatusLabel kind="waiting">{t("analytics.totals.successBelowTarget")}</StatusLabel>
                    </>
                  )}
                </>
              ),
            },
            {
              key: "rework",
              value: formatPercentage(analytics.rework_rate),
              label: (
                <>
                  {t("analytics.totals.reworkRate", { days: ANALYTICS_WINDOW_DAYS })}
                  {analytics.rework_rate > REWORK_RATE_CEILING && (
                    <>
                      {" "}
                      <StatusLabel kind="waiting">{t("analytics.totals.reworkAboveTarget")}</StatusLabel>
                    </>
                  )}
                </>
              ),
            },
            {
              key: "costPerCard",
              value: formatUsd(analytics.avg_cost_per_card),
              label: t("analytics.totals.avgCostPerCard", { days: ANALYTICS_WINDOW_DAYS }),
            },
            {
              key: "duration",
              value: formatDuration(analytics.avg_duration_seconds),
              label: t("analytics.totals.avgDuration", { days: ANALYTICS_WINDOW_DAYS }),
            },
            {
              key: "executions",
              value: analytics.total_executions,
              label: t("analytics.totals.executions", { count: analytics.total_executions, days: ANALYTICS_WINDOW_DAYS }),
            },
            {
              key: "completed",
              value: analytics.total_completed,
              label: t("analytics.totals.completed", { count: analytics.total_completed, days: ANALYTICS_WINDOW_DAYS }),
            },
            {
              key: "failed",
              value: analytics.total_failed,
              label: t("analytics.totals.failed", { count: analytics.total_failed, days: ANALYTICS_WINDOW_DAYS }),
            },
            {
              key: "cost",
              value: formatUsd(analytics.total_cost_usd),
              label: t("analytics.totals.totalCost", { days: ANALYTICS_WINDOW_DAYS }),
            },
          ]}
        />
      </div>

      <div className="grid items-start gap-x-12 gap-y-8 lg:grid-cols-2">
        <section aria-labelledby="runner-analytics-daily" className="min-w-0 space-y-3">
          <SectionHeading as="h3" id="runner-analytics-daily" title={t("analytics.dailyActivity")} />
          {buckets.length === 0 ? (
            <p className="py-3 text-small text-ink-2">{t("analytics.noData")}</p>
          ) : (
            <>
              <StackedBars
                label={t("analytics.dailyChartLabel", { days: ANALYTICS_WINDOW_DAYS })}
                buckets={buckets}
                max={axis.max}
                ticks={axis.ticks}
                linkLabel={t("analytics.openActivity")}
              />
              <ul role="list" className="flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-2">
                {[
                  { key: "successes", label: t("analytics.successes"), color: SUCCESS_SERIES_COLOR, total: seriesTotals.successes },
                  { key: "failures", label: t("analytics.failures"), color: FAILURE_SERIES_COLOR, total: seriesTotals.failures },
                ].map((series) => (
                  <li key={series.key} className="inline-flex items-center gap-1.5">
                    <span aria-hidden="true" className="inline-block h-2 w-3 shrink-0" style={{ backgroundColor: series.color }} />
                    {series.label} <Figure className="text-figure text-foreground">{series.total}</Figure>
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <section aria-labelledby="runner-analytics-roles" className="min-w-0 space-y-3">
          <SectionHeading as="h3" id="runner-analytics-roles" title={t("analytics.roleDistribution")} />
          {roleRows.length === 0 ? (
            <p className="py-3 text-small text-ink-2">{t("analytics.noData")}</p>
          ) : (
            <ul role="list" aria-labelledby="runner-analytics-roles" className="grid">
              {roleRows.map((row) => (
                <li
                  key={row.key}
                  className="grid min-h-[40px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 border-b border-border py-2"
                >
                  <span className={row.isIdentifier ? "min-w-0 break-all font-data text-figure text-foreground" : "min-w-0 text-body text-foreground"}>
                    {row.label}
                  </span>
                  <Figure className="text-figure text-foreground">{row.count}</Figure>
                  <span aria-hidden="true" className="col-span-2 block h-1.5 bg-surface-2">
                    <span
                      data-share
                      className="block h-full bg-share-review"
                      style={{ width: `${Math.round(row.share * 1000) / 10}%` }}
                    />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </section>
  );
}

function formatDuration(seconds: number): string {
  if (seconds < 60)
    return `${formatNumber(seconds, { maximumFractionDigits: 0 })}s`;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${formatNumber(m)}m ${formatNumber(s)}s`;
}
