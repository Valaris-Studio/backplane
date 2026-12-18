// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api";
import { dashboardKeys, personalActivityTrendKeys } from "@/lib/query-keys";
import { useDomainSync } from "@/hooks/useDomainSync";
import type { ActivityTrendRead } from "@/types/dashboard";

// An agent burst emits dozens of activity events in a couple of seconds; the
// chart only needs to catch up once the burst settles, or every 10 s while it
// goes on.
const LIVE_REFETCH_DEBOUNCE_MS = 2_000;
const LIVE_REFETCH_MAX_WAIT_MS = 10_000;
const STALE_TIME_MS = 30_000;

interface ActivityTrendParams {
  days: number;
  boardId: string | null;
}

export function browserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone;
}

export function useActivityTrend(
  slug: string,
  { days, boardId }: ActivityTrendParams,
) {
  // Every cached range and board of this workspace goes stale together.
  useDomainSync("activity", dashboardKeys.activityTrendAll(slug), {
    debounceMs: LIVE_REFETCH_DEBOUNCE_MS,
    maxWaitMs: LIVE_REFETCH_MAX_WAIT_MS,
  });

  return useQuery({
    queryKey: dashboardKeys.activityTrend(slug, days, boardId),
    queryFn: async () => {
      const { data } = await api.get<ActivityTrendRead>(
        `/workspaces/${slug}/activity-trend`,
        {
          params: {
            days,
            tz: browserTimeZone(),
            ...(boardId ? { board_id: boardId } : {}),
          },
        },
      );
      return data;
    },
    // A new range or board keeps the previous bars on screen until it lands.
    placeholderData: keepPreviousData,
    staleTime: STALE_TIME_MS,
    refetchOnMount: "always",
    // The panel has its own error state with a retry button; silent retries
    // would only delay it.
    retry: false,
  });
}

interface PersonalActivityTrendParams {
  days: number;
  enabled?: boolean;
}

// No workspace socket is open outside a workspace, so nothing pushes activity
// here: the trend is read again on every mount instead.
export function usePersonalActivityTrend({
  days,
  enabled = true,
}: PersonalActivityTrendParams) {
  return useQuery({
    queryKey: personalActivityTrendKeys.range(days),
    queryFn: async () => {
      const { data } = await api.get<ActivityTrendRead>("/me/activity-trend", {
        params: { days, tz: browserTimeZone() },
      });
      return data;
    },
    enabled,
    placeholderData: keepPreviousData,
    staleTime: STALE_TIME_MS,
    refetchOnMount: "always",
    retry: false,
  });
}
