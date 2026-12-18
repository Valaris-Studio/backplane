// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

// The icon maps are module-private `Record<ActivityAction, Icon>` constants;
// the type checker enforces completeness only once the union carries the
// member, so the source is read directly here. The panel's recent activity
// draws no per-action icon (time, actor, action, object), so only the history
// timeline keeps a map.
const ICON_MAPS = {
  "ActivityTimeline.tsx": resolve(__dirname, "../ActivityTimeline.tsx"),
};

function actionIconEntries(source: string): string[] {
  const match = source.match(/const actionIcons: Record<ActivityAction, [^>]+> = \{([\s\S]*?)\n\};/);
  if (!match) throw new Error("no actionIcons map found");
  return match[1]!
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("//"))
    .map((line) => line.split(":")[0]!.trim());
}

describe("activity action icons", () => {
  it.each(Object.entries(ICON_MAPS))("%s maps task_run to an icon", (_name, path) => {
    const entries = actionIconEntries(readFileSync(path, "utf8"));
    expect(entries).toContain("task_run");
    // Everything the union names is still there.
    expect(entries).toEqual(expect.arrayContaining(["created", "moved", "dependency_added"]));
  });

  it("the ActivityAction union names task_run", () => {
    const union = readFileSync(resolve(__dirname, "../../../../types/activity.ts"), "utf8");
    expect(union).toMatch(/\|\s*"task_run"/);
  });
});
