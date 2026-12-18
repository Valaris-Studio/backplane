// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { usePersonalActivityTrend } from "../api/use-activity-trend";
import {
  TREND_PREFERENCE_KEYS,
  useStoredFlag,
} from "../utils/activity-trend-preferences";
import {
  REQUEST_DAYS,
  trendDrawsChart,
  useTrendView,
} from "../utils/activity-trend-view";
import { ActivityTrendBody } from "./ActivityTrendBody";
import { ActivityTrendSection, TrendSectionActions } from "./ActivityTrendSection";

const GLOBAL_VIEW_KEY = "dashboard-activity-trend:global";

interface GlobalActivityTrendSectionProps {
  /** Placement in the page grid; full width overrides it while open and on. */
  className?: string;
  panel?: { expanded: boolean; toggle?: () => void };
}

export function GlobalActivityTrendSection({
  className,
  panel,
}: GlobalActivityTrendSectionProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const bodyId = useId();
  const [open, setOpen] = useStoredFlag(TREND_PREFERENCE_KEYS.globalOpen, !!panel);
  const [wide, setWide] = useStoredFlag(
    TREND_PREFERENCE_KEYS.globalExpanded,
  );
  const expanded = panel?.expanded ?? wide;
  const [view, updateView] = useTrendView(GLOBAL_VIEW_KEY);
  const trend = usePersonalActivityTrend({
    days: REQUEST_DAYS[view.range],
    enabled: open,
  });
  // A closed section is one heading row: spanning the grid would only push
  // the rest of the page around.
  const spansGrid = open && expanded;

  return (
    <ActivityTrendSection
      titleId={titleId}
      expanded={!panel && spansGrid}
      className={className}
      title={
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => {
            if (panel?.expanded) panel.toggle?.();
            setOpen(!open);
          }}
          className="-ml-[4px] inline-flex items-center gap-[6px] rounded-[var(--radius-cap)] px-[4px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-[44px] pointer-coarse:min-h-[44px]"
        >
          <ChevronRight
            aria-hidden="true"
            className={cn(
              "size-[16px] shrink-0 text-ink-2 transition-transform duration-150 ease-out motion-reduce:transition-none",
              open && "rotate-90",
            )}
          />
          {t("dashboard.activityTrend.title")}
        </button>
      }
      actions={
        open ? (
          <TrendSectionActions
            view={view}
            updateView={updateView}
            tableAvailable={trendDrawsChart(trend.data, view.boardId)}
            expanded={expanded}
            onExpandedChange={panel ? panel.toggle : setWide}
          />
        ) : undefined
      }
    >
      <div id={bodyId} hidden={!open}>
        {open && (
          <ActivityTrendBody
            compact={!!panel && !panel.toggle}
            trend={trend}
            view={view}
            updateView={updateView}
            emptyHint={t("dashboard.activityTrend.globalEmptyHint")}
            scopeNote={t("dashboard.activityTrend.globalScopeNote")}
            expanded={spansGrid}
          />
        )}
      </div>
    </ActivityTrendSection>
  );
}
