// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import type { Workspace } from "@/types/workspace";
import {
  addressDiffersFromName,
  countWorkspacesByFilter,
  isWorkspaceDirectoryFilter,
  matchesWorkspaceFilter,
  matchesWorkspaceSearch,
  parseApiTimestamp,
  workspaceActivityAt,
  workspaceHref,
} from "../workspace-directory";

const NOW = new Date("2026-12-11T12:00:00Z");

function workspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: "ws-1",
    name: "Acme Platform",
    slug: "acme-platform",
    created_by: "u1",
    created_at: "2026-05-01T00:00:00Z",
    updated_at: "2026-05-01T00:00:00Z",
    board_count: 2,
    card_count: 9,
    last_activity_at: "2026-12-10T12:00:00Z",
    ...overrides,
  };
}

describe("parseApiTimestamp", () => {
  it("reads a zone-less API timestamp as UTC, the way naive Postgres columns are stored", () => {
    expect(parseApiTimestamp("2026-12-10T12:00:00").toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });

  it("keeps an explicit zone", () => {
    expect(parseApiTimestamp("2026-12-10T12:00:00+02:00").toISOString()).toBe("2026-12-10T10:00:00.000Z");
    expect(parseApiTimestamp("2026-12-10T12:00:00Z").toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });
});

describe("matchesWorkspaceSearch", () => {
  it("matches every workspace for an empty or blank query", () => {
    expect(matchesWorkspaceSearch(workspace(), "")).toBe(true);
    expect(matchesWorkspaceSearch(workspace(), "   ")).toBe(true);
  });

  it("matches the name case-insensitively", () => {
    expect(matchesWorkspaceSearch(workspace(), "PLATFORM")).toBe(true);
    expect(matchesWorkspaceSearch(workspace(), "orbit")).toBe(false);
  });

  it("matches the address (slug), including a leading slash as people type it", () => {
    const finance = workspace({ name: "Finanzas", slug: "operaciones-internas" });
    expect(matchesWorkspaceSearch(finance, "operaciones")).toBe(true);
    expect(matchesWorkspaceSearch(finance, "/operaciones")).toBe(true);
  });

  it("ignores accents on either side so Spanish and Portuguese names are found as typed", () => {
    const optica = workspace({ name: "Zeta Óptica", slug: "zeta-optica" });
    expect(matchesWorkspaceSearch(optica, "optica")).toBe(true);
    expect(matchesWorkspaceSearch(workspace({ name: "Metodologia" }), "metodología")).toBe(true);
  });
});

describe("matchesWorkspaceFilter", () => {
  it("keeps everything under all", () => {
    expect(matchesWorkspaceFilter(workspace({ card_count: 0, last_activity_at: null }), "all", NOW)).toBe(true);
  });

  it("counts activity within the last seven days as this week, by last_activity_at", () => {
    expect(matchesWorkspaceFilter(workspace({ last_activity_at: "2026-12-04T12:00:00Z" }), "activeThisWeek", NOW)).toBe(true);
    expect(matchesWorkspaceFilter(workspace({ last_activity_at: "2026-12-04T11:59:59Z" }), "activeThisWeek", NOW)).toBe(false);
  });

  it("reads the same moment the Activity column shows: the last activity, else the row's own update", () => {
    const neverLogged = workspace({ last_activity_at: null, updated_at: "2026-12-11T11:00:00Z" });
    expect(workspaceActivityAt(neverLogged).toISOString()).toBe("2026-12-11T11:00:00.000Z");
    expect(matchesWorkspaceFilter(neverLogged, "activeThisWeek", NOW)).toBe(true);
    const staleRowRecentActivity = workspace({ last_activity_at: "2026-12-10T12:00:00Z", updated_at: "2026-01-01T00:00:00Z" });
    expect(workspaceActivityAt(staleRowRecentActivity).toISOString()).toBe("2026-12-10T12:00:00.000Z");
  });

  it("treats a timestamp slightly ahead of the local clock as active", () => {
    expect(matchesWorkspaceFilter(workspace({ last_activity_at: "2026-12-11T12:05:00Z" }), "activeThisWeek", NOW)).toBe(true);
  });

  it("keeps only workspaces whose card count is known to be zero under without cards", () => {
    expect(matchesWorkspaceFilter(workspace({ card_count: 0 }), "withoutCards", NOW)).toBe(true);
    expect(matchesWorkspaceFilter(workspace({ card_count: 3 }), "withoutCards", NOW)).toBe(false);
    expect(matchesWorkspaceFilter(workspace({ card_count: null }), "withoutCards", NOW)).toBe(false);
    expect(matchesWorkspaceFilter(workspace({ card_count: undefined }), "withoutCards", NOW)).toBe(false);
  });
});

describe("countWorkspacesByFilter", () => {
  it("counts each filter over the given list", () => {
    const list = [
      workspace({ id: "a", card_count: 0, last_activity_at: "2026-12-11T10:00:00Z" }),
      workspace({ id: "b", card_count: 0, last_activity_at: "2026-10-01T10:00:00Z" }),
      workspace({ id: "c", card_count: 12, last_activity_at: "2026-12-09T10:00:00Z" }),
      workspace({ id: "d", card_count: 4, last_activity_at: null }),
    ];
    expect(countWorkspacesByFilter(list, NOW)).toEqual({ all: 4, activeThisWeek: 2, withoutCards: 2 });
  });

  it("counts zero for every filter of an empty list", () => {
    expect(countWorkspacesByFilter([], NOW)).toEqual({ all: 0, activeThisWeek: 0, withoutCards: 0 });
  });
});

describe("isWorkspaceDirectoryFilter", () => {
  it("accepts the three filters and rejects anything else a stored view could hold", () => {
    expect(isWorkspaceDirectoryFilter("all")).toBe(true);
    expect(isWorkspaceDirectoryFilter("activeThisWeek")).toBe(true);
    expect(isWorkspaceDirectoryFilter("withoutCards")).toBe(true);
    expect(isWorkspaceDirectoryFilter("archived")).toBe(false);
    expect(isWorkspaceDirectoryFilter(undefined)).toBe(false);
    expect(isWorkspaceDirectoryFilter(3)).toBe(false);
  });
});

describe("addressDiffersFromName", () => {
  it("is false when the address is just the name made into an address", () => {
    expect(addressDiffersFromName(workspace({ name: "Acme Platform", slug: "acme-platform" }))).toBe(false);
  });

  it("is false when the only difference is accents dropped from the name", () => {
    expect(addressDiffersFromName(workspace({ name: "Zeta Óptica", slug: "zeta-optica" }))).toBe(false);
  });

  it("is false when the address keeps the plain slugified form that drops accented letters", () => {
    expect(addressDiffersFromName(workspace({ name: "Zeta Óptica", slug: "zeta-ptica" }))).toBe(false);
  });

  it("is true when the address says something the name does not", () => {
    expect(addressDiffersFromName(workspace({ name: "Finanzas", slug: "operaciones-internas" }))).toBe(true);
    expect(addressDiffersFromName(workspace({ name: "CFO", slug: "operaciones-internas-valaris" }))).toBe(true);
  });
});

describe("workspaceHref", () => {
  it("is the workspace's root path", () => {
    expect(workspaceHref("acme-platform")).toBe("/acme-platform");
  });

  it.each(["\\example.invalid", "\\\\example.invalid", "/\\example.invalid", "//example.invalid"])(
    "keeps a stored address %j on this origin instead of letting it resolve elsewhere",
    (slug) => {
      const origin = "https://backplane.test";
      const resolved = new URL(workspaceHref(slug), `${origin}/`);
      expect(resolved.origin).toBe(origin);
      expect(resolved.pathname.split("/").filter(Boolean)).toHaveLength(1);
    },
  );
});
