// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { emptyResponse } from "@/features/dashboard/__tests__/activity-trend-fixtures";
import { http, HttpResponse } from "@/test/msw-server";

export const HOME_TREND_PATH = "/api/me/activity-trend";

// Home opens the personal chart by default. Keep other routes and unexpected
// parameters visible to each fixture's final catch-all and request ledger.
export function homeActivityTrend(
  pathname: () => string,
  record: (url: URL, request: Request) => void,
) {
  return http.get(HOME_TREND_PATH, ({ request }) => {
    const url = new URL(request.url);
    if (pathname() !== "/" || url.pathname !== HOME_TREND_PATH ||
        url.searchParams.size !== 2 || url.searchParams.get("days") !== "30" ||
        url.searchParams.get("tz") !== Intl.DateTimeFormat().resolvedOptions().timeZone) return;
    record(url, request);
    return HttpResponse.json(emptyResponse(30));
  });
}
