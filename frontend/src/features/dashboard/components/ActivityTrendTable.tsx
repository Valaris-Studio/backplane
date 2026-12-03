// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Bot } from "lucide-react";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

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

const NUMERIC_CELL = "px-2.5 py-1.5 text-right tabular-nums";

/** The chart's numbers as a real table: the non-visual way to read it. */
export function ActivityTrendTable({
  caption,
  columns,
  rows,
}: ActivityTrendTableProps) {
  const { t } = useTranslation();

  return (
    <div className="max-h-[280px] overflow-auto rounded-[var(--radius-cap)] border border-border/70">
      <table className="w-full border-collapse text-xs">
        <caption className="sr-only">{caption}</caption>
        <thead className="sticky top-0 bg-[color:var(--color-surface-1)] text-muted-foreground">
          <tr>
            <th scope="col" className="px-2.5 py-1.5 text-left font-semibold">
              {t("dashboard.activityTrend.tableDate")}
            </th>
            {columns.map((column) => (
              <th
                key={column.key}
                scope="col"
                className={cn(NUMERIC_CELL, "font-semibold")}
              >
                <span className="inline-flex max-w-[11rem] items-center justify-end gap-1 align-bottom">
                  {column.isAgent && (
                    <>
                      <Bot aria-hidden="true" className="size-3.5 shrink-0" />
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
            <th scope="col" className={cn(NUMERIC_CELL, "font-semibold")}>
              {t("dashboard.activityTrend.tableTotal")}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={row.id} className="border-t border-border/50">
              <th
                scope="row"
                className="whitespace-nowrap px-2.5 py-1.5 text-left font-medium text-foreground"
              >
                {row.label}
              </th>
              {row.counts.map((count, index) => (
                <td
                  key={columns[index]!.key}
                  className={cn(
                    NUMERIC_CELL,
                    count === 0 ? "text-muted-foreground/70" : "text-foreground",
                  )}
                >
                  {formatNumber(count)}
                </td>
              ))}
              <td className={cn(NUMERIC_CELL, "font-semibold text-foreground")}>
                {formatNumber(row.total)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
