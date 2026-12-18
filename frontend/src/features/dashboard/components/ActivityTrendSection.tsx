// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ChevronsLeftRight } from "lucide-react";
import { SectionHeading } from "@/components/signal";
import { cn } from "@/lib/utils";
import { usePageFrameBreakout } from "../utils/activity-trend-frame";
import {
  TREND_RANGES,
  type TrendPanelView,
} from "../utils/activity-trend-view";

interface TrendSegmentButtonProps {
  pressed: boolean;
  onClick: () => void;
  className?: string;
  children: ReactNode;
}

export function TrendSegmentButton({
  pressed,
  onClick,
  className,
  children,
}: TrendSegmentButtonProps) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cn(
        "inline-flex h-[28px] shrink-0 items-center gap-[6px] whitespace-nowrap rounded-[var(--radius-cap)] px-[10px] text-small transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:h-[44px] pointer-coarse:min-h-[44px]",
        // Selection is weight plus a 3:1 boundary, never hue alone.
        pressed
          ? "bg-surface-1 font-bold text-foreground shadow-[inset_0_0_0_1px_var(--color-control)]"
          : "font-medium text-ink-2 hover:bg-surface-1 hover:text-foreground",
        className,
      )}
    >
      {children}
    </button>
  );
}

interface ActivityTrendSectionProps {
  titleId: string;
  /** The heading's content: the title, or the button that discloses the section. */
  title: ReactNode;
  actions?: ReactNode;
  expanded: boolean;
  className?: string;
  children: ReactNode;
}

/**
 * Meant to be a direct child of the page grid. Expanded, it spans every
 * column and then the whole page frame (`data-page-frame`); with no frame
 * around it, it simply fills the width it is given.
 */
export function ActivityTrendSection({
  titleId,
  title,
  actions,
  expanded,
  className,
  children,
}: ActivityTrendSectionProps) {
  const sectionRef = useRef<HTMLElement>(null);
  usePageFrameBreakout(sectionRef, expanded);

  return (
    <section
      ref={sectionRef}
      aria-labelledby={titleId}
      data-trend-expanded={expanded ? "true" : "false"}
      style={expanded ? { gridColumn: "1 / -1" } : undefined}
      className={cn("min-w-0 self-start", className)}
    >
      <SectionHeading id={titleId} title={title} actions={actions} />
      {children}
    </section>
  );
}

interface TrendSectionActionsProps {
  view: TrendPanelView;
  updateView: (patch: Partial<TrendPanelView>) => void;
  /** The table alternative only exists while there are bars to tabulate. */
  tableAvailable: boolean;
  expanded: boolean;
  onExpandedChange?: (expanded: boolean) => void;
}

export function TrendSectionActions({
  view,
  updateView,
  tableAvailable,
  expanded,
  onExpandedChange,
}: TrendSectionActionsProps) {
  const { t } = useTranslation();

  return (
    <>
      {tableAvailable && (
        <button
          type="button"
          aria-expanded={view.tableOpen}
          onClick={() => updateView({ tableOpen: !view.tableOpen })}
          className="inline-flex items-center rounded-[var(--radius-cap)] text-foreground underline decoration-control decoration-1 underline-offset-4 transition-colors duration-150 hover:decoration-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:min-h-[44px] pointer-coarse:min-h-[44px]"
        >
          {t(
            view.tableOpen
              ? "dashboard.activityTrend.hideTable"
              : "dashboard.activityTrend.showTable",
          )}
        </button>
      )}
      <div
        role="group"
        aria-label={t("dashboard.activityTrend.rangeLabel")}
        className="inline-flex gap-[2px]"
      >
        {TREND_RANGES.map((range) => (
          <TrendSegmentButton
            key={range}
            pressed={view.range === range}
            onClick={() => updateView({ range })}
          >
            {t("dashboard.activityTrend.days", { count: range })}
          </TrendSegmentButton>
        ))}
      </div>
      {onExpandedChange && (
        <TrendSegmentButton
          pressed={expanded}
          onClick={() => onExpandedChange(!expanded)}
          // Below md every page stacks into one column: there is no wider to go.
          className="max-md:hidden"
        >
          <ChevronsLeftRight aria-hidden="true" className="size-[14px]" />
          {t("dashboard.activityTrend.fullWidth")}
        </TrendSegmentButton>
      )}
    </>
  );
}
