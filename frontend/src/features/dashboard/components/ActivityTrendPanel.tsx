// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useId } from "react";
import { useTranslation } from "react-i18next";
import { useBoards } from "@/features/kanban/api/use-boards";
import { isApiError } from "@/lib/api-error";
import { useActivityTrend } from "../api/use-activity-trend";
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

interface ActivityTrendPanelProps {
  slug: string;
  /** Placement in the page grid; full width overrides it while on. */
  className?: string;
}

export function ActivityTrendPanel({ slug, className }: ActivityTrendPanelProps) {
  const { t } = useTranslation();
  const titleId = useId();
  const [view, updateView] = useTrendView(`dashboard-activity-trend:${slug}`);
  const [expanded, setExpanded] = useStoredFlag(
    TREND_PREFERENCE_KEYS.workspaceExpanded,
  );

  const trend = useActivityTrend(slug, {
    days: REQUEST_DAYS[view.range],
    boardId: view.boardId,
  });
  const { data: boards = [] } = useBoards(slug);

  // The board remembered from an earlier visit may be gone; the endpoint
  // answers 404 for it, and the view quietly falls back to every board.
  const rememberedBoardIsGone =
    view.boardId !== null &&
    isApiError(trend.error) &&
    trend.error.status === 404;
  useEffect(() => {
    if (rememberedBoardIsGone) updateView({ boardId: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- reacts to the 404 only
  }, [rememberedBoardIsGone]);

  // History has no person or type filter, so only the board carries over.
  const historyHref = useCallback(
    (untilDay: string) =>
      view.boardId
        ? `/${slug}/boards/${view.boardId}/history?until=${untilDay}`
        : `/${slug}/history?until=${untilDay}`,
    [slug, view.boardId],
  );

  return (
    <ActivityTrendSection
      titleId={titleId}
      title={t("dashboard.activityTrend.title")}
      expanded={expanded}
      className={className}
      actions={
        <TrendSectionActions
          view={view}
          updateView={updateView}
          tableAvailable={trendDrawsChart(trend.data, view.boardId)}
          expanded={expanded}
          onExpandedChange={setExpanded}
        />
      }
    >
      <ActivityTrendBody
        trend={trend}
        view={view}
        updateView={updateView}
        boards={boards}
        historyHref={historyHref}
        emptyHint={t("dashboard.activityTrend.emptyHint")}
        errorHandled={rememberedBoardIsGone}
        expanded={expanded}
      />
    </ActivityTrendSection>
  );
}
