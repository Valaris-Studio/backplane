// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Activity } from "./activity";

/** Cards per column_type. `untyped` covers columns with no column_type set, so
 * the buckets always sum to the board's card_count. */
export interface BoardCardDistribution {
  backlog: number;
  active: number;
  review: number;
  done: number;
  blocked: number;
  untyped: number;
}

export interface BoardStats {
  board_id: string;
  name: string;
  slug: string | null;
  card_count: number;
  overdue_count: number;
  distribution: BoardCardDistribution;
}

/** One calendar day of the activity sparkline. `day` is an ISO date (no time). */
export interface ActivityTrendPoint {
  day: string;
  count: number;
}

export type ActivityTrendActorKind = "user" | "agent" | "others";

export interface ActivityTrendActor {
  /**
   * `user:{id}`, `agent:{id}`, or a server-side fold past 12 actors: one per
   * kind (`others:user`, `others:agent`), or a single `others` from servers
   * that predate folding by kind.
   */
  key: string;
  kind: ActivityTrendActorKind;
  /** Null for a deleted agent and for a fold. */
  name: string | null;
  total: number;
  /** How many actors a fold holds; null on named actors. */
  member_count?: number | null;
  /** What a fold holds; null on named actors and on a single legacy fold. */
  folded_kind?: "user" | "agent" | null;
}

/** `[day_index, family_index, actor_index, count]`, non-zero only. */
export type ActivityTrendCell = [number, number, number, number];
/** `[family_index, actor_index, count]` for the period before the window. */
export type ActivityTrendPreviousCell = [number, number, number];

export interface ActivityTrendRead {
  /** The IANA zone the server bucketed in; differs from the request on fallback. */
  timezone: string;
  /** Local calendar days (`YYYY-MM-DD`), oldest first; the last one is today. */
  days: string[];
  workspace_created_on: string;
  families: { key: string }[];
  actors: ActivityTrendActor[];
  cells: ActivityTrendCell[];
  previous: { start: string; end: string; cells: ActivityTrendPreviousCell[] };
  total: number;
}

export interface DashboardSummary {
  board_count: number;
  card_count: number;
  note_count: number;
  channel_count: number;
  recent_activity: Activity[];
  // Optional so a frontend deployed ahead of the backend still renders — the
  // panel treats a missing field as "no boards to report".
  board_stats?: BoardStats[];
  // Oldest day first, 30 entries, zero-filled. Optional for the same
  // forward-compat reason as board_stats.
  activity_trend?: ActivityTrendPoint[];
}
