// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Every time a person reads in this lane says "when" with the product's one form
// (ENCARGO section 27): formatWhen, formatShortDate, or formatExactDateTime where the
// instant itself is the datum. A time of day inside a session keeps its clock form, and a
// day heading names its day with the weekday (formatDate with `weekday`), as the base did.
const SRC = join(__dirname, "..", "..", "..");
const LANE = ["features/sessions", "features/resolution", "features/notifications", "features/observer", "features/timeline"];
const OTHER_LANES = /(OwnerSessionOverview|OwnerSessionPreview|OwnerSessionCompactRow|SessionsLiveCount|DecisionBadge|AwaitingMyAnswer|NotificationPreferences|BrowserNotificationToggle|RelevanceSelector|PreferenceGrid)\.tsx$/;
const OTHER_FORMS = /\b(formatRelative|formatRelativeShort|formatRelativeTime|formatRelativeTimeShort|formatDateTime|toLocaleDateString)\(|\bformatDate\((?![^)]*weekday)/;

function laneFiles(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name !== "__tests__") walk(path);
      } else if (/\.tsx?$/.test(path) && !OTHER_LANES.test(path)) files.push(path);
    }
  };
  for (const folder of LANE) walk(join(SRC, folder));
  return files;
}

describe("this lane's times", () => {
  it("use the product's one form for when, never another relative or date format", () => {
    const others = laneFiles()
      .filter((path) => OTHER_FORMS.test(readFileSync(path, "utf8")))
      .map((path) => relative(SRC, path));
    expect(others).toEqual([]);
  });
});
