// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { useReturnNavigation } from "@/providers/ReturnNavigationProvider";
import type { ActivityTrendRead } from "@/types/dashboard";
import type { TrendColorBy } from "./activity-trend-model";

export const TREND_RANGES = [7, 30, 90] as const;
export type TrendRange = (typeof TREND_RANGES)[number];

// 90 days are drawn as 13 whole weeks ending today, which takes 91 days.
export const REQUEST_DAYS: Record<TrendRange, number> = { 7: 7, 30: 30, 90: 91 };
export const WEEKLY_RANGE: TrendRange = 90;

export interface TrendPanelView {
  range: TrendRange;
  colorBy: TrendColorBy;
  families: string[];
  actors: string[];
  boardId: string | null;
  tableOpen: boolean;
}

const DEFAULT_VIEW: TrendPanelView = {
  range: 30,
  colorBy: "type",
  families: [],
  actors: [],
  boardId: null,
  tableOpen: false,
};

function isStringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => typeof item === "string");
}

function storedViewOrDefault(stored: unknown): TrendPanelView {
  if (typeof stored !== "object" || stored === null) return DEFAULT_VIEW;
  const view = stored as Partial<Record<keyof TrendPanelView, unknown>>;
  const wellFormed =
    TREND_RANGES.includes(view.range as TrendRange) &&
    (view.colorBy === "type" || view.colorBy === "person") &&
    isStringList(view.families) &&
    isStringList(view.actors) &&
    (view.boardId === null || typeof view.boardId === "string") &&
    typeof view.tableOpen === "boolean";
  return wellFormed ? (stored as TrendPanelView) : DEFAULT_VIEW;
}

export function rangeCovering(dayCount: number): TrendRange {
  return TREND_RANGES.find((range) => REQUEST_DAYS[range] === dayCount) ?? 30;
}

/** The view travels with the page entry, like the History filters do. */
export function useTrendView(viewKey: string) {
  const returnNavigation = useReturnNavigation();
  const [view, setView] = useState<TrendPanelView>(() =>
    storedViewOrDefault(returnNavigation?.readView(viewKey)),
  );

  const updateView = (patch: Partial<TrendPanelView>) => {
    const next = { ...view, ...patch };
    returnNavigation?.writeView(viewKey, next);
    setView(next);
  };

  return [view, updateView] as const;
}

/** A filtered empty answer still draws its frame; an unfiltered one is the empty state. */
export function trendDrawsChart(
  response: ActivityTrendRead | undefined,
  boardId: string | null,
): response is ActivityTrendRead {
  return response !== undefined && (response.total > 0 || boardId !== null);
}
