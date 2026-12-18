// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Lamp, type LampKind } from "@/components/signal";
import { cn } from "@/lib/utils";
import type {
  BoardLoopState,
  BoardLoopStatus,
} from "@/features/kanban/api/use-board-loop-status";

// The loop's state as a clause of the board's status line: a lamp and words,
// and the way into the loop panel. It is always rendered, even for a
// never-configured board, because "the loop is off" is information an
// operator needs, and an absent clause reads the same as one that failed to
// load. Every state below is a read of server state; nothing is derived from
// timers on the client. Only states that ask for something take a color:
// running is live, waiting asks for attention, unattended is a failure.
const STATE_LAMP: Record<BoardLoopState, LampKind> = {
  // No data yet (loading or fetch error): never claim a real state before the
  // server has answered.
  unknown: "idle",
  off: "idle",
  waiting: "waiting",
  // The starvation-policy "park" resting state: a healthy idle, not a fault.
  parked: "idle",
  running: "live",
  // Loop enabled, no runner alive to serve it: the loop looks on but nothing
  // will happen until someone launches or binds a runner.
  unattended: "failure",
};

interface BoardLoopStatusChipProps {
  state: BoardLoopState;
  status: BoardLoopStatus | undefined;
  onClick: () => void;
}

export function BoardLoopStatusChip({
  state,
  status,
  onClick,
}: BoardLoopStatusChipProps) {
  const { t } = useTranslation();

  const label = t(`kanban.board.clause.loop.${state}`);
  // The reason a self-stopped loop gives for stopping is the single most
  // useful thing on this chip, so it rides on the element itself (title +
  // aria-label) rather than in a hover-only panel.
  // While the loop is OFF, disabled_reason is the live account. Once someone
  // restarts it that field goes null — and the story of how the previous run
  // ended is exactly what an operator opens this chip to read. last_stop_reason
  // survives the re-enable, so it is the fallback, not a second line: when both
  // hold the same stop, showing it twice would be noise.
  const reason = status?.disabled_reason ?? status?.last_stop_reason ?? null;
  // Unattended has no disabled_reason to explain itself — the cause is
  // structural (nothing bound or nothing alive), so name it explicitly.
  const detail =
    state === "unattended"
      ? t("boardLoop.chip.unattendedHint", {
          bound: status?.bound_agent_count ?? 0,
        })
      : null;
  const description = [label, reason, detail].filter(Boolean).join(". ");

  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="loop-status-chip"
      data-state={state}
      title={description}
      aria-label={t("boardLoop.chip.aria", { description })}
      className={cn(
        "group inline-flex shrink-0 items-center gap-[7px] whitespace-nowrap rounded-sm text-left",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
      )}
    >
      <Lamp kind={STATE_LAMP[state]} />
      <span className="underline decoration-control decoration-1 underline-offset-[5px] transition-colors duration-150 ease-out group-hover:text-foreground group-hover:decoration-foreground">
        {label}
      </span>
      {reason ? <span className="sr-only">{reason}</span> : null}
    </button>
  );
}
