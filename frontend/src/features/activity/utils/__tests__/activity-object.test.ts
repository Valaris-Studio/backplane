// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import type { Activity } from "@/types/activity";
import { activityObjectParam } from "../activity-object";

function activity(overrides: Partial<Activity>): Activity {
  return {
    id: "a1",
    workspace_id: "w1",
    board_id: "b1",
    actor_id: "u1",
    actor_name: "Ada",
    actor_email: null,
    agent_id: null,
    entity_type: "card",
    entity_id: "c1",
    action: "moved",
    summary: "moved card",
    via_api_key: null,
    entity_title: null,
    created_at: "2026-12-11T10:00:00Z",
    ...overrides,
  };
}

describe("activityObjectParam", () => {
  it("names the message param that holds the object of each linkable type", () => {
    expect(activityObjectParam(activity({}))).toBe("card_title");
    expect(activityObjectParam(activity({ entity_type: "note" }))).toBe("note_title");
    expect(activityObjectParam(activity({ entity_type: "resource" }))).toBe("resource_name");
  });

  it("has no object param for types without a destination", () => {
    expect(activityObjectParam(activity({ entity_type: "board" }))).toBeNull();
  });
});
