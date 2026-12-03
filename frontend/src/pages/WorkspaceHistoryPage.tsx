// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useState } from "react";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ActivityFiltersBar } from "@/features/activity/components/ActivityFilters";
import { ActivityTimeline } from "@/features/activity/components/ActivityTimeline";
import { HistoryUntilChip } from "@/features/activity/components/HistoryUntilChip";
import { PageHeader } from "@/components/layout/PageHeader";
import { localMidnightAfter } from "@/lib/calendar-day";
import { useReturnNavigation } from "@/providers/ReturnNavigationProvider";
import type { ActivityFilters } from "@/types/activity";

interface HistoryFiltersView {
  filters: ActivityFilters;
  searchInput: string;
}

export function WorkspaceHistoryPage() {
  const { slug = "" } = useParams();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  // `?until=YYYY-MM-DD` arrives from a bar of the dashboard's activity trend.
  const untilDay = searchParams.get("until") ?? "";
  return (
    <WorkspaceHistoryView
      key={`${slug}:${location.key}`}
      slug={slug}
      untilDay={localMidnightAfter(untilDay) ? untilDay : null}
    />
  );
}

function WorkspaceHistoryView({
  slug,
  untilDay,
}: {
  slug: string;
  untilDay: string | null;
}) {
  const { t } = useTranslation();
  const returnNavigation = useReturnNavigation();
  const viewKey = `workspace-history-filter-input:${slug}`;
  const [view, setView] = useState<HistoryFiltersView>(() =>
    returnNavigation?.readView<HistoryFiltersView>(viewKey) ?? { filters: {}, searchInput: "" },
  );
  const { filters, searchInput } = view;

  const updateFilters = useCallback((filters: ActivityFilters) => {
    const next = { filters, searchInput };
    returnNavigation?.writeView(viewKey, next);
    setView(next);
  }, [returnNavigation, searchInput, viewKey]);

  function updateSearchInput(searchInput: string) {
    // Capture pending text before navigation can unmount the debounce timer.
    const next = { filters, searchInput };
    returnNavigation?.writeView(viewKey, next);
    setView(next);
  }

  return (
    <div className="space-y-[var(--page-section-gap)]">
      <PageHeader
        eyebrow={t("common.workspace")}
        title={t("activity.workspaceHistory")}
      />
      <ActivityFiltersBar
        filters={filters}
        onChange={updateFilters}
        searchInput={searchInput}
        onSearchInputChange={updateSearchInput}
      />
      {untilDay && (
        <HistoryUntilChip untilDay={untilDay} latestHref={`/${slug}/history`} />
      )}
      <ActivityTimeline
        slug={slug}
        filters={filters}
        // The trend's days are the viewer's local days, so the day ends at
        // the viewer's own next midnight.
        initialBefore={
          untilDay ? localMidnightAfter(untilDay)?.toISOString() : undefined
        }
      />
    </div>
  );
}
