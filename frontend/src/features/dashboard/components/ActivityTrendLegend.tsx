// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Bot } from "lucide-react";
import { formatNumber } from "@/lib/format";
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
      className="-mx-1.5 flex flex-wrap gap-x-1 gap-y-0.5"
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
            className={cn(
              "inline-flex max-w-full items-center gap-1.5 rounded-[var(--radius-cap)] px-1.5 py-1 text-xs transition-[background-color,opacity] duration-150 hover:bg-muted/70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/70",
              !entry.visible && "opacity-55 hover:opacity-100",
            )}
          >
            <span
              aria-hidden="true"
              className={cn(
                "size-2.5 shrink-0 rounded-[2px] forced-colors:border forced-colors:border-[CanvasText]",
                // A hidden series keeps its place as a hollow swatch.
                !entry.visible && "border-[1.5px] border-muted-foreground",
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
                  className="size-3.5 shrink-0 text-muted-foreground"
                />
                <span className="sr-only">
                  {t("dashboard.activityTrend.agentBadge")}
                </span>{" "}
              </>
            )}
            <span title={name} className="max-w-[180px] truncate text-foreground">
              {name}
            </span>{" "}
            <span className="font-semibold tabular-nums text-foreground">
              {formatNumber(entry.total)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
