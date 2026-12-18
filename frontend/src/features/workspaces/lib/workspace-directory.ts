// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Workspace } from "@/types/workspace";
import { toWorkspaceSlug } from "./workspace-slug";

export type WorkspaceDirectoryFilter = "all" | "activeThisWeek" | "withoutCards";

export const WORKSPACE_DIRECTORY_FILTERS: readonly WorkspaceDirectoryFilter[] = [
  "all",
  "activeThisWeek",
  "withoutCards",
] as const;

const ACTIVE_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

// Activity and row timestamps come from naive Postgres columns: UTC without a
// zone marker, which `new Date()` would otherwise read as local time.
const HAS_ZONE_MARKER = /[zZ]$|[+-]\d{2}:?\d{2}$/;

export function parseApiTimestamp(value: string): Date {
  return new Date(HAS_ZONE_MARKER.test(value) ? value : `${value}Z`);
}

// The one "last active" moment: what the Activity column shows, what the activity sort
// orders by, and what "active this week" counts. A workspace with no activity logged
// yet falls back to its row's own update.
export function workspaceActivityAt(workspace: Workspace): Date {
  return parseApiTimestamp(workspace.last_activity_at ?? workspace.updated_at);
}

function foldForSearch(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

export function matchesWorkspaceSearch(workspace: Workspace, query: string): boolean {
  const needle = foldForSearch(query.trim()).replace(/^\/+/, "");
  if (!needle) return true;
  return foldForSearch(workspace.name).includes(needle) || foldForSearch(workspace.slug).includes(needle);
}

export function matchesWorkspaceFilter(
  workspace: Workspace,
  filter: WorkspaceDirectoryFilter,
  now: Date,
): boolean {
  switch (filter) {
    case "activeThisWeek":
      return now.getTime() - workspaceActivityAt(workspace).getTime() <= ACTIVE_WINDOW_MS;
    case "withoutCards":
      return workspace.card_count === 0;
    case "all":
    default:
      return true;
  }
}

export function countWorkspacesByFilter(
  workspaces: readonly Workspace[],
  now: Date,
): Record<WorkspaceDirectoryFilter, number> {
  const counts = { all: 0, activeThisWeek: 0, withoutCards: 0 };
  for (const workspace of workspaces) {
    for (const filter of WORKSPACE_DIRECTORY_FILTERS) {
      if (matchesWorkspaceFilter(workspace, filter, now)) counts[filter] += 1;
    }
  }
  return counts;
}

export function isWorkspaceDirectoryFilter(value: unknown): value is WorkspaceDirectoryFilter {
  return WORKSPACE_DIRECTORY_FILTERS.includes(value as WorkspaceDirectoryFilter);
}

// The create dialog derives the address with toWorkspaceSlug, which drops
// accented letters; addresses made elsewhere usually fold them instead.
export function addressDiffersFromName(workspace: Workspace): boolean {
  const folded = workspace.name.normalize("NFD").replace(/\p{M}/gu, "");
  return workspace.slug !== toWorkspaceSlug(workspace.name) && workspace.slug !== toWorkspaceSlug(folded);
}

// Encoded so a stored address can never turn the href into another origin
// (a leading backslash resolves like "//host" in browsers).
export function workspaceHref(slug: string): string {
  return `/${encodeURIComponent(slug)}`;
}
