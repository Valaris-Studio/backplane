// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { CountUp } from "@/components/ui/count-up";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { TrendView } from "../utils/activity-trend-model";
import type { TrendText } from "../utils/activity-trend-text";

interface ActivityTrendSummaryProps {
  view: TrendView;
  /** The range the bars on screen cover, in days. */
  rangeDays: number;
  weekly: boolean;
  /**
   * The filters match nothing: a change, a busiest day or a split of zero
   * events says nothing true, so only the total and the quiet count remain.
   */
  matchesNothing: boolean;
  text: TrendText;
}

const CHANGE_KEYS = {
  up: "dashboard.activityTrend.changeUp",
  down: "dashboard.activityTrend.changeDown",
  flat: "dashboard.activityTrend.changeFlat",
  large: "dashboard.activityTrend.changeLarge",
  noPrevious: "dashboard.activityTrend.changeNoPrevious",
} as const;

export function ActivityTrendSummary({
  view,
  rangeDays,
  weekly,
  matchesNothing,
  text,
}: ActivityTrendSummaryProps) {
  const { t } = useTranslation();
  const { busiest, change, split } = view;
  const rose = change.kind === "up" || change.kind === "large";

  return (
    <div
      data-testid="trend-summary"
      className="grid grid-cols-2 items-start gap-x-6 gap-y-3 sm:flex sm:flex-wrap sm:items-end sm:gap-x-9"
    >
      <div className="col-span-2">
        <p className="flex items-baseline gap-2">
          <span
            data-testid="trend-total"
            className="font-display text-[2.3rem] font-bold leading-none tabular-nums tracking-tight text-foreground"
          >
            <CountUp value={view.total} />
          </span>
          <span className="text-sm font-medium text-muted-foreground">
            {t("dashboard.activityTrend.events", { count: view.total })}
          </span>
        </p>{" "}
        {!matchesNothing && (
          // Less activity is not an error: only the arrow and a quieter ink
          // mark a drop, never red.
          <p
            className={cn(
              "mt-1.5 text-xs font-semibold",
              rose ? "text-primary" : "text-muted-foreground",
            )}
          >
            {t(CHANGE_KEYS[change.kind], {
              percent: change.percent,
              count: rangeDays,
            })}
          </p>
        )}
      </div>

      {/* Grid cells on a phone; from sm up a row of their own, so the three
          labels share a line whatever sits under them. */}
      <div className="contents sm:flex sm:items-start sm:gap-x-9">
        {busiest && (
          <Fact
            testId="trend-fact-busiest"
            label={t(
              weekly
                ? "dashboard.activityTrend.busiestWeek"
                : "dashboard.activityTrend.busiestDay",
            )}
          >
            {`${
              weekly
                ? t("dashboard.activityTrend.weekOf", {
                    date: text.shortDay(busiest.start),
                  })
                : text.mediumDay(busiest.start)
            } · ${formatNumber(busiest.total)}`}
          </Fact>
        )}

        <Fact
          testId="trend-fact-quiet"
          label={t(
            weekly
              ? "dashboard.activityTrend.quietWeeks"
              : "dashboard.activityTrend.quietDays",
          )}
        >
          {formatNumber(view.quietCount)}
        </Fact>

        {split && (
          <Fact
            testId="trend-fact-split"
            label={t("dashboard.activityTrend.peopleAndAgents")}
            className="col-span-2"
          >
            {t("dashboard.activityTrend.peopleAgentsSplit", split)}
            {/* Ink and muted ink, not series colours: this is not a legend. */}
            <span aria-hidden="true" className="mt-1.5 flex h-1.5 w-40 gap-0.5">
              {split.people > 0 && (
                <span
                  className="min-w-1 rounded-full bg-foreground forced-colors:border forced-colors:border-[CanvasText]"
                  style={{ flexGrow: split.people }}
                />
              )}
              {split.agents > 0 && (
                <span
                  className="min-w-1 rounded-full bg-muted-foreground/55 forced-colors:border forced-colors:border-[CanvasText]"
                  style={{ flexGrow: split.agents }}
                />
              )}
            </span>
          </Fact>
        )}
      </div>
    </div>
  );
}

function Fact({
  testId,
  label,
  className,
  children,
}: {
  testId: string;
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <div data-testid={testId} className={cn("min-w-0 text-xs", className)}>
      <p className="text-muted-foreground">{label}</p>
      <div className="mt-0.5 text-[0.92rem] font-semibold text-foreground">
        {children}
      </div>
    </div>
  );
}
