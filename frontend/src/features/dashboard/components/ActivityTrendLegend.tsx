// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Bot } from "lucide-react";
import { Figure } from "@/components/signal";
import { cn } from "@/lib/utils";
import type { TrendSeries } from "../utils/activity-trend-model";
import { seriesColor, type TrendText } from "../utils/activity-trend-text";

interface ActivityTrendLegendProps {
  series: TrendSeries[];
  text: TrendText;
  onIsolate: (series: TrendSeries) => void;
  /** Ctrl or Cmd click: hide or show this one series, leaving the rest. */
  onToggle: (series: TrendSeries) => void;
}

export function ActivityTrendLegend({
  series,
  text,
  onIsolate,
  onToggle,
}: ActivityTrendLegendProps) {
  const { t } = useTranslation();

  return (
    <div
      role="group"
      aria-label={t("dashboard.activityTrend.legendLabel")}
      className="-mx-[6px] mt-[12px] flex flex-wrap gap-x-[8px] gap-y-[2px]"
    >
      {series.map((entry) => {
        const name = text.entryName(entry);
        return (
          <button
            key={entry.key}
            type="button"
            aria-pressed={entry.visible}
            onClick={(event) =>
              event.ctrlKey || event.metaKey ? onToggle(entry) : onIsolate(entry)
            }
            className="inline-flex min-h-[30px] max-w-full items-center gap-[6px] rounded-[var(--radius-cap)] px-[6px] text-small text-ink-2 max-md:min-h-[44px] pointer-coarse:min-h-[44px] transition-colors duration-150 ease-out hover:bg-surface-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <span
              aria-hidden="true"
              className={cn(
                "h-[8px] w-[12px] shrink-0 forced-colors:border forced-colors:border-[CanvasText]",
                // A hidden series keeps its place as a hollow swatch.
                !entry.visible && "border-[1.5px] border-control",
              )}
              style={
                entry.visible
                  ? { backgroundColor: seriesColor(entry.colorSlot) }
                  : undefined
              }
            />
            {entry.kind === "agent" && (
              <>
                <Bot
                  aria-hidden="true"
                  className="size-[14px] shrink-0 text-muted-foreground"
                />
                <span className="sr-only">
                  {t("dashboard.activityTrend.agentBadge")}
                </span>{" "}
              </>
            )}
            <span title={name} className="max-w-[180px] truncate">
              {name}
            </span>{" "}
            <Figure className="text-figure text-foreground">{entry.total}</Figure>
          </button>
        );
      })}
    </div>
  );
}
