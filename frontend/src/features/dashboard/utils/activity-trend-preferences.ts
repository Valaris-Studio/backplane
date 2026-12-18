// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useState } from "react";

// Per browser, like the other view preferences: `valaris.*` namespace,
// validated on read, and a blocked storage only costs the memory of the choice.
export const TREND_PREFERENCE_KEYS = {
  workspaceExpanded: "valaris.activityTrend.workspaceExpanded",
  globalExpanded: "valaris.activityTrend.globalExpanded",
  globalOpen: "valaris.activityTrend.globalOpen",
} as const;

type TrendPreferenceKey =
  (typeof TREND_PREFERENCE_KEYS)[keyof typeof TREND_PREFERENCE_KEYS];

function readFlag(storageKey: TrendPreferenceKey, fallback: boolean): boolean {
  if (typeof window === "undefined") return fallback;
  try {
    const value = window.localStorage.getItem(storageKey);
    return value == null ? fallback : value === "true";
  } catch {
    return fallback;
  }
}

function writeFlag(storageKey: TrendPreferenceKey, value: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(storageKey, String(value));
  } catch {
    // Private mode or quota: the choice holds for this visit only.
  }
}

export function useStoredFlag(
  storageKey: TrendPreferenceKey,
  fallback = false,
): [boolean, (next: boolean) => void] {
  const [flag, setFlag] = useState(() => readFlag(storageKey, fallback));

  const updateFlag = useCallback(
    (next: boolean) => {
      setFlag(next);
      writeFlag(storageKey, next);
    },
    [storageKey],
  );

  return [flag, updateFlag];
}
