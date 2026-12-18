// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Figure } from "@/components/signal";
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
      className="mt-[14px] max-w-[72ch] text-body leading-[21px] text-ink-2"
    >
      <p>
        <Figure className="text-[13.5px] font-bold text-foreground">
          <span data-testid="trend-total">{view.total}</span>
        </Figure>{" "}
        {t("dashboard.activityTrend.events", { count: view.total })}
        {!matchesNothing && (
          <>
            {" · "}
            {/* Less activity is not an error: only the arrow and a quieter
                weight mark a drop, never red. */}
            <span className={cn(rose && "font-semibold text-foreground")}>
              {t(CHANGE_KEYS[change.kind], {
                percent: change.percent,
                count: rangeDays,
              })}
            </span>
          </>
        )}
      </p>

      <dl className="mt-[4px] flex flex-wrap gap-x-[20px] gap-y-[2px]">
        {busiest && (
          <Fact
            testId="trend-fact-busiest"
            label={t(
              weekly
                ? "dashboard.activityTrend.busiestWeek"
                : "dashboard.activityTrend.busiestDay",
            )}
          >
            {weekly
              ? t("dashboard.activityTrend.weekOf", {
                  date: text.shortDay(busiest.start),
                })
              : text.mediumDay(busiest.start)}
            {" · "}
            <Figure className="text-[13.5px]">{busiest.total}</Figure>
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
          <Figure className="text-[13.5px]">{view.quietCount}</Figure>
        </Fact>

        {split && (
          <Fact
            testId="trend-fact-split"
            label={t("dashboard.activityTrend.peopleAndAgents")}
          >
            {t("dashboard.activityTrend.peopleAgentsSplit", split)}
          </Fact>
        )}
      </dl>
    </div>
  );
}

function Fact({
  testId,
  label,
  children,
}: {
  testId: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div data-testid={testId} className="flex min-w-0 items-baseline gap-1.5">
      <dt>{label}</dt>
      <dd className="text-foreground">{children}</dd>
    </div>
  );
}
