// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Bot } from "lucide-react";
import { cn } from "@/lib/utils";
import { useTableOverflow } from "@/hooks/use-table-overflow";

export interface TrendTableColumn {
  key: string;
  label: string;
  isAgent: boolean;
}

export interface TrendTableRow {
  id: string;
  label: string;
  /** One count per column, in column order. */
  counts: number[];
  total: number;
}

interface ActivityTrendTableProps {
  caption: string;
  columns: TrendTableColumn[];
  rows: TrendTableRow[];
}

const NUMERIC_CELL = "px-[10px] py-0 text-right font-data text-figure tabular-nums";

/** The chart's numbers as a real table: the non-visual way to read it. */
export function ActivityTrendTable({
  caption,
  columns,
  rows,
}: ActivityTrendTableProps) {
  const { t } = useTranslation();
  const [scrollerRef, overflowing] = useTableOverflow();

  return (
    <div
      ref={scrollerRef}
      role={overflowing ? "region" : undefined}
      aria-label={overflowing ? caption : undefined}
      tabIndex={overflowing ? 0 : undefined}
      className="mt-[14px] max-h-[308px] overflow-auto border-b border-border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <table className="w-full border-collapse text-small">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 bg-background text-ink-2 shadow-[inset_0_-1px_0_var(--color-rule-strong)]">
          <tr className="h-[36px] text-fine">
            <th scope="col" className="px-[10px] py-0 text-left font-semibold">
              {t("dashboard.activityTrend.tableDate")}
            </th>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn(NUMERIC_CELL, "font-sans text-fine font-semibold")}
              >
                <span className="inline-flex max-w-[154px] items-center justify-end gap-[4px] align-bottom">
                  {column.isAgent && (
                    <>
                      <Bot aria-hidden="true" className="size-[14px] shrink-0" />
                      <span className="sr-only">
                        {t("dashboard.activityTrend.agentBadge")}
                      </span>{" "}
                    </>
                  )}
                  <span className="truncate" title={column.label}>
                    {column.label}
                  </span>
                </span>
              </th>
            ))}
            <th scope="col" className={cn(NUMERIC_CELL, "font-sans text-fine font-semibold")}>
              {t("dashboard.activityTrend.tableTotal")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="h-[40px] border-t border-border">
              <th
                scope="row"
                className="whitespace-nowrap px-[10px] py-0 text-left font-medium text-foreground"
              >
                {row.label}
              </th>
              {row.counts.map((count, index) => (
                <td
                  key={columns[index]!.key}
                  className={cn(
                    NUMERIC_CELL,
                    count === 0 ? "text-muted-foreground" : "text-foreground",
                  )}
                >
                  {count}
                </td>
              ))}
              <td className={cn(NUMERIC_CELL, "font-semibold text-foreground")}>
                {row.total}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
