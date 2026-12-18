// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { LampKind } from "@/components/signal";
import type { GitConnection } from "@/types/git";

export type ConnectionHealth = "healthy" | "scopesUnconfirmed" | "failing" | "unverified";

// Health is read straight off the row the server last wrote: no client timers,
// no inference. `last_error` outranks `last_verified_at` because a connection
// that verified once and failed since is broken NOW, and an operator reading
// "working" on a dead credential is worse than no state at all.
export function resolveConnectionHealth(connection: GitConnection): ConnectionHealth {
  if (connection.last_error) return "failing";
  // Explicitly false only: null means no probe ever assessed the scopes, and
  // warning on that would flag every row written before the verdict existed.
  if (connection.scopes_confirmed === false) return "scopesUnconfirmed";
  return connection.last_verified_at ? "healthy" : "unverified";
}

// The one definition of "a Git connection in error" that every status sentence counts.
export function isConnectionFailing(connection: GitConnection): boolean {
  return resolveConnectionHealth(connection) === "failing";
}

// Unconfirmed permissions wait on a person to re-issue the token; only a failing credential is a failure.
export const CONNECTION_HEALTH_LAMP: Record<ConnectionHealth, LampKind> = {
  healthy: "done",
  scopesUnconfirmed: "waiting",
  failing: "failure",
  unverified: "idle",
};
