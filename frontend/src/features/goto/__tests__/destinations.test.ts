// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import {
  WORKSPACE_DESTINATIONS,
  availableDestinations,
  isDestinationActive,
} from "../destinations";

function destination(key: string) {
  const found = WORKSPACE_DESTINATIONS.find((entry) => entry.key === key);
  if (!found) throw new Error(`no destination ${key}`);
  return found;
}

describe("workspace destinations", () => {
  it("lists all fourteen workspace places once, in rail order", () => {
    expect(WORKSPACE_DESTINATIONS.map((entry) => entry.key)).toEqual([
      "dashboard",
      "resolution",
      "approvals",
      "boards",
      "mergeQueue",
      "notes",
      "resources",
      "sessions",
      "history",
      "runner",
      "skills",
      "members",
      "channels",
      "settings",
    ]);
  });

  it("keeps every route the rail linked to before the redesign", () => {
    const hrefs = WORKSPACE_DESTINATIONS.map((entry) => entry.href("acme"));
    for (const path of ["", "/boards", "/sessions", "/notes", "/resources", "/skills", "/channels", "/members", "/approvals", "/merge-queue", "/runner", "/history", "/settings"]) {
      expect(hrefs).toContain(`/acme${path}`);
    }
    expect(hrefs).toContain("/-/resolution-center?scope=acme");
  });

  it("offers My sessions only where Companion capture is on", () => {
    expect(availableDestinations(false).map((entry) => entry.key)).not.toContain("sessions");
    expect(availableDestinations(true).map((entry) => entry.key)).toContain("sessions");
  });

  it("marks a place active on its own path and on the pages beneath it, by whole segment", () => {
    expect(isDestinationActive(destination("boards"), "acme", "/acme/boards")).toBe(true);
    expect(isDestinationActive(destination("boards"), "acme", "/acme/boards/b-1/kanban")).toBe(true);
    expect(isDestinationActive(destination("notes"), "acme", "/acme/notes-archive")).toBe(false);
    expect(isDestinationActive(destination("dashboard"), "acme", "/acme")).toBe(true);
    expect(isDestinationActive(destination("dashboard"), "acme", "/acme/boards")).toBe(false);
    expect(isDestinationActive(destination("resolution"), "acme", "/-/resolution-center")).toBe(false);
  });
});
