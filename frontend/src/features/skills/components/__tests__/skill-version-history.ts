// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { http, HttpResponse } from "@/test/msw-server";

/**
 * GET .../skills/:skillSlug/versions for a library suite, as a single page.
 *
 * `versionsOf` should return the same fixtures the suite's skill-detail handler
 * serves, so the History panel and the detail can never disagree. It is called
 * on every request: a suite that mutates its versions is read live.
 */
export function versionHistoryHandler(
  skillsUrl: string,
  versionsOf: (skillSlug: string) => readonly object[] | undefined,
) {
  return http.get(skillsUrl + "/:skillSlug/versions", ({ params }) =>
    HttpResponse.json({
      items: versionsOf(params.skillSlug as string) ?? [],
      next_before_version: null,
    }),
  );
}
