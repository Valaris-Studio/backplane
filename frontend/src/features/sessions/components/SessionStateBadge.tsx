// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { StatusLabel, type LampKind } from "@/components/signal";
import { cn } from "@/lib/utils";
import type { AgentSession, DisplayState } from "@/types/agent-session";

// Only a live session is lit. Capture trouble (incomplete, paused, disconnected) is explained in
// words and a hint, not alarmed: the session itself did not fail.
const LAMP_BY_STATE: Record<DisplayState, LampKind> = {
  active: "live",
  idle: "idle",
  ended: "done",
  incomplete: "idle",
  paused: "idle",
  disconnected: "idle",
};

type BadgeSession = Pick<AgentSession, "display_state" | "capture_gaps" | "ended_reason" | "coverage">;

export function SessionStateBadge({ session, className }: { session: BadgeSession; className?: string }) {
  const { t } = useTranslation();
  const labelClass = cn("text-[12.5px] leading-[18px] whitespace-nowrap", className);

  if (session.coverage === "usage_only") {
    return (
      <StatusLabel kind="idle" className={labelClass}>
        {t("sessions.states.usageOnly")}
      </StatusLabel>
    );
  }

  const state = session.display_state;
  const hint =
    state === "incomplete"
      ? session.capture_gaps > 0
        ? t("sessions.stateHints.gaps", { count: session.capture_gaps })
        : session.ended_reason === "abandoned"
          ? t("sessions.stateHints.abandoned")
          : undefined
      : state === "paused" || state === "disconnected"
        ? t(`sessions.stateHints.${state}`)
        : undefined;

  return (
    <span title={hint} className="inline-flex">
      <StatusLabel kind={LAMP_BY_STATE[state]} className={labelClass}>
        {t(`sessions.states.${state}`)}
      </StatusLabel>
    </span>
  );
}
