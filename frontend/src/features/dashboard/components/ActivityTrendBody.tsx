// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import type { UseQueryResult } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { StackedBars } from "@/components/ui/stacked-bars";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import type { ActivityTrendRead } from "@/types/dashboard";
import { browserTimeZone } from "../api/use-activity-trend";
import {
  buildTrendView,
  chooseSelection,
  isolateSelection,
  toggleSelection,
  type TrendFilterOption,
  type TrendSeries,
} from "../utils/activity-trend-model";
import {
  seriesColor,
  bucketSpanLabel,
  toChartBuckets,
  toChartTicks,
  useTrendText,
} from "../utils/activity-trend-text";
import {
  WEEKLY_RANGE,
  rangeCovering,
  trendDrawsChart,
  type TrendPanelView,
} from "../utils/activity-trend-view";
import { ActivityTrendFilters, type TrendBoardOption } from "./ActivityTrendFilters";
import { ActivityTrendLegend } from "./ActivityTrendLegend";
import { ActivityTrendSummary } from "./ActivityTrendSummary";
import { ActivityTrendTable } from "./ActivityTrendTable";

const ROOMY_AXIS_QUERY = "(min-width: 640px)";
// Spanning the page, the plot also grows taller so its bars keep their shape.
const EXPANDED_PLOT_HEIGHT = "sm:h-[240px] lg:h-[280px]";
const SKELETON_BAR_HEIGHTS = [34, 58, 22, 71, 46, 88, 30, 64, 52, 78, 40, 60];

function keysOf(options: TrendFilterOption[]) {
  return options.flatMap((option) => option.filterKeys);
}

interface ActivityTrendBodyProps {
  compact?: boolean;
  trend: UseQueryResult<ActivityTrendRead>;
  view: TrendPanelView;
  updateView: (patch: Partial<TrendPanelView>) => void;
  /** Left out where activity spans workspaces: boards belong to one. */
  boards?: TrendBoardOption[];
  /** Where a bar's "view in history" link goes; left out, bars have none. */
  historyHref?: (untilDay: string) => string;
  emptyHint: string;
  /** Said before the time zone, for a trend whose scope is not obvious. */
  scopeNote?: string;
  /** An answer the caller is already recovering from, shown as loading. */
  errorHandled?: boolean;
  expanded: boolean;
}

export function ActivityTrendBody({
  compact = false,
  trend,
  view,
  updateView,
  boards,
  historyHref,
  emptyHint,
  scopeNote,
  errorHandled = false,
  expanded,
}: ActivityTrendBodyProps) {
  const { t, i18n } = useTranslation();
  const text = useTrendText();
  const roomyAxis = useMediaQuery(ROOMY_AXIS_QUERY);
  const [details, setDetails] = useState(false);
  const response = trend.data;

  // While a new range loads the previous bars stay up, so everything on screen
  // is described by the response in hand, not by the chip just pressed.
  const shownRange = response ? rangeCovering(response.days.length) : view.range;
  const weekly = shownRange === WEEKLY_RANGE;

  const trendView = useMemo(
    () =>
      response &&
      buildTrendView(response, {
        colorBy: view.colorBy,
        families: view.families,
        actors: view.actors,
        weekly,
      }),
    [response, view.colorBy, view.families, view.actors, weekly],
  );

  const chartBuckets = useMemo(
    () =>
      trendView
        ? toChartBuckets({ view: trendView, text, t, weekly, roomyAxis, historyHref })
        : [],
    [trendView, text, t, weekly, roomyAxis, historyHref],
  );

  if (!response || !trendView) {
    return trend.isError && !errorHandled ? (
      <div role="alert" className="mt-[14px] flex flex-wrap items-center gap-[12px] py-[18px]">
        <p className="text-body text-foreground">
          {t("dashboard.activityTrend.error")}
        </p>
        <Button variant="outline" size="sm" onClick={() => trend.refetch()}>
          {t("dashboard.activityTrend.retry")}
        </Button>
      </div>
    ) : (
      <TrendSkeleton />
    );
  }

  if (!trendDrawsChart(response, view.boardId)) {
    return (
      <div className="mt-[14px] max-w-[72ch] py-[18px]">
        <p className="text-body font-semibold text-foreground">
          {t("dashboard.activityTrend.emptyTitle", { count: shownRange })}
        </p>
        <p className="mt-[4px] text-body text-ink-2">{emptyHint}</p>
      </div>
    );
  }

  const { selection } = trendView;
  const filtered =
    selection.families.length > 0 ||
    selection.actors.length > 0 ||
    view.boardId !== null;
  const nothingMatches = trendView.total === 0;
  const resetFilters = () =>
    updateView({ families: [], actors: [], boardId: null });
  const coloredBy = view.colorBy === "type" ? "families" : "actors";
  const coloredKeys = keysOf(
    view.colorBy === "type" ? trendView.familyOptions : trendView.actorOptions,
  );
  const condensed = compact && !details && !filtered;
  const visibleSeries = trendView.series.filter((series) => series.visible);
  const unit = t(
    weekly ? "dashboard.activityTrend.unitWeek" : "dashboard.activityTrend.unitDay",
  );

  return (
    <div>
      {compact && !filtered && (
        <div className="mt-[8px] flex items-center justify-between gap-[8px] text-small text-ink-2">
          {condensed && (
            <span>
              <span data-testid="trend-total" className="font-data font-bold text-foreground">{trendView.total}</span>{" "}
              {t("dashboard.activityTrend.events", { count: trendView.total })}
            </span>
          )}
          <Button variant="link" size="sm" className="ml-auto px-0" aria-expanded={details} onClick={() => setDetails(!details)}>
            {t(details ? "homePanels.hideDetails" : "homePanels.details")}
          </Button>
        </div>
      )}
      {!condensed && (
        <>
          <ActivityTrendSummary
            view={trendView}
            rangeDays={shownRange}
            weekly={weekly}
            matchesNothing={nothingMatches}
            text={text}
          />

          <ActivityTrendFilters
            colorBy={view.colorBy}
            onColorByChange={(colorBy) => updateView({ colorBy })}
            actorOptions={trendView.actorOptions}
            selectedActors={selection.actors}
            onActorChoice={(option) =>
              updateView({
                actors: chooseSelection(
                  selection.actors,
                  option.filterKeys,
                  keysOf(trendView.actorOptions),
                ),
              })
            }
            familyOptions={trendView.familyOptions}
            selectedFamilies={selection.families}
            onFamilyChoice={(option) =>
              updateView({
                families: chooseSelection(
                  selection.families,
                  option.filterKeys,
                  keysOf(trendView.familyOptions),
                ),
              })
            }
            boardFilter={
              boards && {
                boards,
                boardId: view.boardId,
                onBoardChange: (boardId) => updateView({ boardId }),
              }
            }
            onReset={filtered ? resetFilters : undefined}
            text={text}
          />

        </>
      )}
      <StackedBars
        // Remounting per range replays the grow-in for a new range only;
        // live refetches keep their bars and stay still.
        key={shownRange}
        label={t("dashboard.activityTrend.plotLabel", {
          unit,
          count: shownRange,
          events: text.eventCount(trendView.total),
        })}
        buckets={chartBuckets}
        max={trendView.axis.max}
        ticks={toChartTicks(trendView)}
        linkLabel={t("dashboard.activityTrend.viewInHistory")}
        plotClassName={expanded ? EXPANDED_PLOT_HEIGHT : condensed ? "h-[110px]" : undefined}
        className={cn(
          "mt-[14px] transition-opacity duration-150 motion-reduce:transition-none",
          trend.isPlaceholderData && "opacity-60",
        )}
      >
        {nothingMatches && (
          <div className="flex flex-col items-center gap-[8px] rounded-[var(--radius-cap)] bg-popover px-[14px] py-[10px] shadow-panel">
            <p className="text-body text-foreground">
              {t("dashboard.activityTrend.noMatch")}
            </p>
            <Button variant="outline" size="sm" onClick={resetFilters}>
              {t("dashboard.activityTrend.resetFilters")}
            </Button>
          </div>
        )}
      </StackedBars>

      {condensed ? (
        <ul className="mt-[10px] flex flex-wrap gap-x-[12px] gap-y-[4px] text-fine text-ink-2">
          {visibleSeries.filter(entry => entry.total > 0).map(entry => (
            <li key={entry.key} className="inline-flex min-w-0 items-center gap-[5px]">
              <span aria-hidden className="h-[8px] w-[10px] shrink-0" style={{ backgroundColor: seriesColor(entry.colorSlot) }} />
              <span className="truncate">{text.entryName(entry)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <ActivityTrendLegend
            series={trendView.series}
            text={text}
            onIsolate={(series: TrendSeries) =>
              updateView({
                [coloredBy]: isolateSelection(selection[coloredBy], series.filterKeys),
              })
            }
            onToggle={(series: TrendSeries) =>
              updateView({
                [coloredBy]: toggleSelection(
                  selection[coloredBy],
                  series.filterKeys,
                  coloredKeys,
                ),
              })
            }
          />

          <p className="mt-[10px] max-w-[72ch] text-fine text-muted-foreground">
            {scopeNote && <>{scopeNote} </>}
            {/* The server falls back to UTC for a zone it cannot use. */}
            {response.timezone === browserTimeZone()
              ? t("dashboard.activityTrend.timezoneNote", {
                  timezone: response.timezone,
                })
              : t("dashboard.activityTrend.timezoneFallbackNote", {
                  timezone: response.timezone,
                })}{" "}
            {t("dashboard.activityTrend.partialNote")}
          </p>

        </>
      )}
      {view.tableOpen && (
        <ActivityTrendTable
          caption={t("dashboard.activityTrend.tableCaption", {
            unit,
            dimension: t(
              view.colorBy === "type"
                ? "dashboard.activityTrend.colorByType"
                : "dashboard.activityTrend.colorByPerson",
            ).toLocaleLowerCase(i18n.resolvedLanguage),
          })}
          columns={visibleSeries.map((series) => ({
            key: series.key,
            label: text.entryName(series),
            isAgent: series.kind === "agent",
          }))}
          rows={trendView.buckets.map((bucket) => ({
            id: bucket.start,
            label: bucketSpanLabel(bucket, text, t, "mediumDay"),
            counts: bucket.segments.map((segment) => segment.count),
            total: bucket.total,
          }))}
        />
      )}
    </div>
  );
}

function TrendSkeleton() {
  return (
    <div data-testid="trend-skeleton" aria-hidden="true" className="mt-[14px] space-y-[14px]">
      <Skeleton className="h-[20px] w-[min(448px,100%)]" />
      <Skeleton className="h-[30px] w-[min(364px,100%)]" />
      <div className="flex h-[140px] items-end gap-[3%] sm:h-[168px]">
        {SKELETON_BAR_HEIGHTS.map((height, index) => (
          <Skeleton
            key={index}
            className="flex-1 rounded-b-none"
            style={{ height: `${height}%` }}
          />
        ))}
      </div>
      <Skeleton className="h-[16px] w-2/3" />
    </div>
  );
}
