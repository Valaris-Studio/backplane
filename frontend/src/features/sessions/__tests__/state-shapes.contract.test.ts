// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";

// Every loading, empty, error and no-access state in this lane goes through the product's
// two shapes (ENCARGO section 28): placeholders sit inside a SkeletonRegion that says what is
// loading, and the rest is an EmptyState. Files owned by other lanes are left to them.
const SRC = join(__dirname, "..", "..", "..");
const LANE = ["features/sessions", "features/resolution", "features/notifications", "features/observer", "features/timeline"];
const OTHER_LANES = /(OwnerSessionOverview|OwnerSessionPreview|OwnerSessionCompactRow|SessionsLiveCount|DecisionBadge|AwaitingMyAnswer|NotificationPreferences|BrowserNotificationToggle|RelevanceSelector|PreferenceGrid)\.tsx$/;

function laneFiles(): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const name of readdirSync(dir)) {
      const path = join(dir, name);
      if (statSync(path).isDirectory()) {
        if (name !== "__tests__") walk(path);
      } else if (path.endsWith(".tsx") && !OTHER_LANES.test(path)) files.push(path);
    }
  };
  for (const folder of LANE) walk(join(SRC, folder));
  return files;
}

describe("this lane's states use the product's two shapes", () => {
  const files = laneFiles().map((path) => ({ path: relative(SRC, path), text: readFileSync(path, "utf8") }));

  it("puts every placeholder inside a region that says what is loading", () => {
    const bare = files.filter(({ text }) => /<Skeleton\b/.test(text) && !/<SkeletonRegion\b/.test(text)).map(({ path }) => path);
    expect(bare).toEqual([]);
  });

  it("does not stand a loading sentence alone where a region belongs", () => {
    const sentences = files
      .filter(({ text }) => /role="status"[^>]*>\s*\{t\("[^"]*[Ll]oading[^"]*"\)\}\s*</.test(text))
      .map(({ path }) => path);
    expect(sentences).toEqual([]);
  });

  it("passes no icon to EmptyState, which does not draw one", () => {
    const withIcon = files.filter(({ text }) => /<EmptyState\b[^>]*\bicon=/.test(text)).map(({ path }) => path);
    expect(withIcon).toEqual([]);
  });
});
