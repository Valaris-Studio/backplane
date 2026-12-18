// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { formatList } from "@/lib/format";
import type { BoardFiltersState } from "../hooks/board-filters-context";

// Each filter's name as the person met it: quick filters by their chip, the
// rest by their filter-panel label.
const FILTER_NAME_KEYS: Record<string, string> = {
  blocked: "kanban.board.quickFilters.blocked",
  overdue: "kanban.board.quickFilters.overdue",
  mine: "kanban.board.quickFilters.mine",
  pendingApproval: "kanban.board.quickFilters.awaitingApproval",
  types: "kanban.filterBar.filter.types",
  priorities: "kanban.filterBar.filter.priorities",
  labels: "kanban.filterBar.filter.labels",
  assignees: "kanban.filterBar.filter.assignees",
  agentPresence: "kanban.filterBar.filter.agentPresence",
};

export function activeFilterNames(
  controls: BoardFiltersState["view"]["controls"],
  t: (key: string, options?: Record<string, unknown>) => string,
): string[] {
  const names: string[] = [];
  for (const filter of controls.filters) {
    const value = controls.filterValues[filter.id];
    const active = filter.isActive ? filter.isActive(value) : value !== filter.defaultValue;
    if (active) names.push(t(FILTER_NAME_KEYS[filter.id] ?? filter.label));
  }
  const query = controls.search.trim();
  if (query) names.push(t("kanban.board.noResults.search", { query }));
  return names;
}

/** The summary above a board whose filters match no card, with the way to clear them. */
export function BoardNoResults({ filters }: { filters: BoardFiltersState }) {
  const { t } = useTranslation();
  const list = formatList(activeFilterNames(filters.view.controls, t));

  return (
    <div
      data-testid="board-no-results"
      className="flex flex-wrap items-center gap-x-[12px] gap-y-[6px] rounded-[4px] bg-card px-[14px] py-[9px] ring-1 ring-inset ring-control"
    >
      <p className="min-w-0 flex-1 text-body text-ink-2">
        <span className="font-semibold text-foreground">{t("kanban.board.noResults.title")}.</span>{" "}
        {t("kanban.board.noResults.body", { count: filters.totalCount, filters: list })}
      </p>
      <button
        type="button"
        onClick={filters.view.controls.resetFilters}
        className="inline-flex h-[30px] items-center rounded-[2px] px-[10px] text-[12.5px] font-bold text-foreground ring-1 ring-inset ring-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:h-[44px]"
      >
        {t("kanban.board.noResults.clear")}
      </button>
    </div>
  );
}
