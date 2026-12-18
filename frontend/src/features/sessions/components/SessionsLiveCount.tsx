// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { Figure, Lamp } from "@/components/signal";
import { cn } from "@/lib/utils";
import { useCompanionEnabled, useSessionSummary } from "../api/use-sessions";
import { useNow } from "../hooks/use-now";
import { periodStart } from "../hooks/use-session-filters";

// A session goes from live to idle by silence (15 minutes), which sends no
// event; poll at this pace so the count drops without one.
const LIVE_POLL_MS = 60_000;

// Beside "My sessions" in the rail, only while something is live. `compact`:
// the collapsed rail, the figure alone on the icon's corner.
export function SessionsLiveCount({ slug, compact = false }: { slug: string; compact?: boolean }) {
  const { t } = useTranslation();
  const enabled = useCompanionEnabled() === true;
  const now = useNow();
  const query = useMemo(() => ({ since: new Date(periodStart("today", now)).toISOString(), root_only: true }), [now]);
  const summary = useSessionSummary(slug, query, enabled, LIVE_POLL_MS);
  const live = summary.data?.live_count ?? 0;
  if (!live) return null;

  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-[7px] text-figure",
        compact ? "absolute -right-[4px] -top-[4px] rounded-sm bg-sidebar-background px-[2px] leading-[16px]" : "ml-auto",
      )}
    >
      {compact ? null : <Lamp kind="live" />}
      <Figure>
        <span aria-hidden="true">{live}</span>
      </Figure>
      <span className="sr-only">{t("sessions.liveCount", { count: live })}</span>
    </span>
  );
}
