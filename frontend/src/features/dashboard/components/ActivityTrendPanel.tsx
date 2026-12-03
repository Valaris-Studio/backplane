// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { StackedBars } from "@/components/ui/stacked-bars";
import { useBoards } from "@/features/kanban/api/use-boards";
import { useMediaQuery } from "@/hooks/use-media-query";
import { isApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import { useReturnNavigation } from "@/providers/ReturnNavigationProvider";
import { browserTimeZone, useActivityTrend } from "../api/use-activity-trend";
import {
  buildTrendView,
  chooseSelection,
  isolateSelection,
  toggleSelection,
  type TrendColorBy,
  type TrendFilterOption,
  type TrendSeries,
} from "../utils/activity-trend-model";
import {
  bucketSpanLabel,
  toChartBuckets,
  toChartTicks,
  useTrendText,
} from "../utils/activity-trend-text";
import { ActivityTrendFilters } from "./ActivityTrendFilters";
import { ActivityTrendLegend } from "./ActivityTrendLegend";
import { ActivityTrendSummary } from "./ActivityTrendSummary";
import { ActivityTrendTable } from "./ActivityTrendTable";

const RANGES = [7, 30, 90] as const;
type Range = (typeof RANGES)[number];

// 90 days are drawn as 13 whole weeks ending today, which takes 91 days.
const REQUEST_DAYS: Record<Range, number> = { 7: 7, 30: 30, 90: 91 };
const WEEKLY_RANGE: Range = 90;
const ROOMY_AXIS_QUERY = "(min-width: 640px)";
const SKELETON_BAR_HEIGHTS = [34, 58, 22, 71, 46, 88, 30, 64, 52, 78, 40, 60];

interface TrendPanelView {
  range: Range;
  colorBy: TrendColorBy;
  families: string[];
  actors: string[];
  boardId: string | null;
  tableOpen: boolean;
}

const DEFAULT_VIEW: TrendPanelView = {
  range: 30,
  colorBy: "type",
  families: [],
  actors: [],
  boardId: null,
  tableOpen: false,
};

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function storedViewOrDefault(stored: unknown): TrendPanelView {
  if (typeof stored !== "object" || stored === null) return DEFAULT_VIEW;
  const view = stored as Partial<Record<keyof TrendPanelView, unknown>>;
  const wellFormed =
    RANGES.includes(view.range as Range) &&
    (view.colorBy === "type" || view.colorBy === "person") &&
    isStringList(view.families) &&
    isStringList(view.actors) &&
    (view.boardId === null || typeof view.boardId === "string") &&
    typeof view.tableOpen === "boolean";
  return wellFormed ? (stored as TrendPanelView) : DEFAULT_VIEW;
}

function rangeCovering(dayCount: number): Range {
  return RANGES.find((range) => REQUEST_DAYS[range] === dayCount) ?? 30;
}

function keysOf(options: TrendFilterOption[]) {
  return options.flatMap((option) => option.filterKeys);
}

interface ActivityTrendPanelProps {
  slug: string;
}

export function ActivityTrendPanel({ slug }: ActivityTrendPanelProps) {
  const { t, i18n } = useTranslation();
  const text = useTrendText();
  const returnNavigation = useReturnNavigation();
  const viewKey = `dashboard-activity-trend:${slug}`;
  const [view, setView] = useState<TrendPanelView>(() =>
    storedViewOrDefault(returnNavigation?.readView(viewKey)),
  );
  const roomyAxis = useMediaQuery(ROOMY_AXIS_QUERY);

  const updateView = (patch: Partial<TrendPanelView>) => {
    const next = { ...view, ...patch };
    returnNavigation?.writeView(viewKey, next);
    setView(next);
  };

  const trend = useActivityTrend(slug, {
    days: REQUEST_DAYS[view.range],
    boardId: view.boardId,
  });
  const { data: boards = [] } = useBoards(slug);
  const response = trend.data;

  // The board remembered from an earlier visit may be gone; the endpoint
  // answers 404 for it, and the view quietly falls back to every board.
  const rememberedBoardIsGone =
    view.boardId !== null &&
    isApiError(trend.error) &&
    trend.error.status === 404;
  useEffect(() => {
    if (rememberedBoardIsGone) updateView({ boardId: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the 404 only
  }, [rememberedBoardIsGone]);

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
        ? toChartBuckets({
            view: trendView,
            text,
            t,
            weekly,
            roomyAxis,
            // History has no person or type filter, so only the board carries over.
            historyHref: (untilDay) =>
              view.boardId
                ? `/${slug}/boards/${view.boardId}/history?until=${untilDay}`
                : `/${slug}/history?until=${untilDay}`,
          })
        : [],
    [trendView, text, t, weekly, roomyAxis, slug, view.boardId],
  );

  const rangeChips = (
    <div
      role="group"
      aria-label={t("dashboard.activityTrend.rangeLabel")}
      className="inline-flex items-center gap-1"
    >
      {RANGES.map((option) => (
        <button
          key={option}
          type="button"
          aria-pressed={view.range === option}
          onClick={() => updateView({ range: option })}
          className={cn(
            "rounded-full border px-2 py-0.5 text-[0.65rem] font-semibold uppercase tracking-wider transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
            view.range === option
              ? "border-primary/40 bg-primary/15 text-primary"
              : "border-border/60 bg-transparent text-muted-foreground hover:bg-muted/40",
          )}
        >
          {t("dashboard.activityTrend.days", { count: option })}
        </button>
      ))}
    </div>
  );

  let body: React.ReactNode;
  if (!response || !trendView) {
    body =
      trend.isError && !rememberedBoardIsGone ? (
        <div role="alert" className="flex flex-col items-center gap-3 py-10">
          <p className="text-sm text-muted-foreground">
            {t("dashboard.activityTrend.error")}
          </p>
          <Button variant="outline" size="sm" onClick={() => trend.refetch()}>
            {t("dashboard.activityTrend.retry")}
          </Button>
        </div>
      ) : (
        <TrendSkeleton />
      );
  } else if (response.total === 0 && view.boardId === null) {
    body = (
      <div className="py-10 text-center">
        <p className="text-sm font-semibold text-foreground">
          {t("dashboard.activityTrend.emptyTitle", { count: shownRange })}
        </p>
        <p className="mt-1 text-sm text-muted-foreground">
          {t("dashboard.activityTrend.emptyHint")}
        </p>
      </div>
    );
  } else {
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
    const visibleSeries = trendView.series.filter((series) => series.visible);
    const unit = t(
      weekly
        ? "dashboard.activityTrend.unitWeek"
        : "dashboard.activityTrend.unitDay",
    );

    body = (
      <div className="space-y-4">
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
          boards={boards}
          boardId={view.boardId}
          onBoardChange={(boardId) => updateView({ boardId })}
          onReset={filtered ? resetFilters : undefined}
          text={text}
        />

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
          className={cn(
            "transition-opacity duration-150 motion-reduce:transition-none",
            trend.isPlaceholderData && "opacity-60",
          )}
        >
          {nothingMatches && (
            <div className="flex flex-col items-center gap-2 rounded-[var(--radius-cap)] bg-card/85 px-4 py-3">
              <p className="text-sm text-muted-foreground">
                {t("dashboard.activityTrend.noMatch")}
              </p>
              <Button variant="outline" size="sm" onClick={resetFilters}>
                {t("dashboard.activityTrend.resetFilters")}
              </Button>
            </div>
          )}
        </StackedBars>

        <ActivityTrendLegend
          series={trendView.series}
          text={text}
          onIsolate={(series: TrendSeries) =>
            updateView({
              [coloredBy]: isolateSelection(
                selection[coloredBy],
                series.filterKeys,
              ),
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

        <div className="flex flex-col gap-2 text-xs text-muted-foreground sm:flex-row sm:items-start sm:justify-between sm:gap-6">
          <p>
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
          <button
            type="button"
            aria-expanded={view.tableOpen}
            onClick={() => updateView({ tableOpen: !view.tableOpen })}
            className="shrink-0 self-start rounded-sm font-semibold text-foreground underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70"
          >
            {t(
              view.tableOpen
                ? "dashboard.activityTrend.hideTable"
                : "dashboard.activityTrend.showTable",
            )}
          </button>
        </div>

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

  return (
    <Card className="self-start overflow-hidden">
      <CardContent className="p-[var(--card-padding)]">
        <div className="mb-4 flex items-center justify-between gap-3">
          <p className="text-[0.7rem] font-semibold uppercase tracking-[0.16em] text-muted-foreground">
            {t("dashboard.activityTrend.title")}
          </p>
          {rangeChips}
        </div>
        {body}
      </CardContent>
    </Card>
  );
}

function TrendSkeleton() {
  return (
    <div data-testid="trend-skeleton" aria-hidden="true" className="space-y-4">
      <div className="flex flex-wrap items-end gap-x-9 gap-y-3">
        <Skeleton className="h-12 w-40" />
        <Skeleton className="h-9 w-28" />
        <Skeleton className="h-9 w-20" />
        <Skeleton className="h-9 w-40" />
      </div>
      <Skeleton className="h-8 w-80 max-w-full" />
      <div className="flex h-[140px] items-end gap-[3%] sm:h-[168px]">
        {SKELETON_BAR_HEIGHTS.map((height, index) => (
          <Skeleton
            key={index}
            className="flex-1 rounded-b-none"
            style={{ height: `${height}%` }}
          />
        ))}
      </div>
      <Skeleton className="h-7 w-full" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  );
}
