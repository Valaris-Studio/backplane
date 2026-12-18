// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Figure, Lamp, StatusLabel, type LampKind } from "@/components/signal";
import { Link } from "react-router-dom";
import {
  useAgentMetrics,
  useInFlightExecutions,
} from "@/features/agents/hooks/useAgentMetrics";
import { useBoardLoopStatus } from "@/features/kanban/api/use-board-loop-status";
import type { AgentLiveness } from "@/features/agents/api/agents";

interface AgentStatusBarProps {
  slug: string;
  boardId: string;
  // Agent ids relevant to THIS board. The workspace metrics list has no board
  // axis, so board membership has to come in from the parent — without it the
  // bar shows every workspace runner on every board (three badges for a board
  // with one bound runner). Omitted = no scoping (workspace-wide), preserving
  // the pre-scoping behavior for any legacy mount.
  boardAgentIds?: string[];
}

// An alive runner that is not working is idle, which is normal and stays
// unlit; only a lapsed heartbeat or a lost connection takes a state color.
const LIVENESS_LAMP: Record<AgentLiveness, LampKind> = {
  alive: "idle",
  stale: "waiting",
  offline: "failure",
  unknown: "idle",
};

export function AgentStatusBar({
  slug,
  boardId,
  boardAgentIds,
}: AgentStatusBarProps) {
  const { t } = useTranslation();
  // Card 40424fb3 — the bar consumes the agent metrics list (which carries the
  // backend-derived liveness column) instead of executions, so a runner that
  // crashed mid-card still surfaces as offline.
  const { data: agents } = useAgentMetrics(slug);
  const { data: inflight } = useInFlightExecutions(slug);
  // Bound-vs-alive is a board fact, not a workspace one: it answers "does this
  // board actually have a runner that will serve it", which the per-agent
  // badges can't, since a badge only exists for an agent the metrics list
  // returned.
  // boardId here is always the canonical UUID (BoardView passes board.id), so
  // it doubles as the WS-filter UUID — keeping this subscription exactly as
  // wide as the header chip's.
  const { data: loopStatus } = useBoardLoopStatus(slug, boardId, boardId);

  const allAgents = agents ?? [];
  const visibleAgents = boardAgentIds
    ? allAgents.filter((a) => boardAgentIds.includes(a.agent_id))
    : allAgents;

  // Drives the "N working" headline only. Card 7a91173e removed the badge-level
  // override this used to feed: liveness is server-authoritative and the
  // backend already PROMOTES a genuinely-working runner to "alive", so a row
  // still reading "stale" next to an in-flight execution means the heartbeat
  // truly lapsed — masking that with a "working" badge hid real staleness from
  // operators.
  // Board-attributed only: the metrics `working` flag is workspace-wide and a
  // board-less execution belongs to no board — both counted phantom runners
  // onto every board (field lesson 2026-08-09). The flag still contributes for
  // agents already board-scoped by the caller via boardAgentIds.
  const workingAgentIds = new Set<string>([
    ...(boardAgentIds
      ? visibleAgents.filter((a) => a.working).map((a) => a.agent_id)
      : []),
    ...(inflight ?? [])
      .filter((e) => e.board_id === boardId)
      .map((e) => e.agent_id),
  ]);

  // Card db510916 — board attribution has exactly one signal (an OPEN
  // execution row on this board), and a loop runner between iterations has
  // none: alive, bound, about to claim, attributed to nothing. Unmounting on
  // an empty set therefore hid the bar precisely when an operator was watching
  // for it, and took the bound-vs-alive split — which comes from /loop/status
  // and is team-binding derived, independent of any execution row — with it.
  // Render whenever EITHER signal has something to say; stay silent only when
  // attribution is still unknown (boardAgentIds undefined) or the board has
  // genuinely nothing to report.
  const hasPresenceToReport =
    !!loopStatus && (loopStatus.bound_agent_count > 0 || visibleAgents.length > 0);
  if (boardAgentIds === undefined && visibleAgents.length === 0) return null;
  // The head has no separate "N working" badge any more, so an execution
  // attributed to this board keeps the count visible even before the metrics
  // list names its runner.
  if (visibleAgents.length === 0 && !hasPresenceToReport && workingAgentIds.size === 0) return null;


  return (
    <span data-testid="agent-status" className="inline-flex flex-wrap items-center gap-x-[18px] gap-y-[4px]">
      <WorkingRunners slug={slug} agentIds={[...workingAgentIds]} />
      {/* "0/0" says nothing: like every zero clause, it stays unlit. */}
      {loopStatus && loopStatus.bound_agent_count > 0 ? (
        <span
          data-testid="agent-bar-presence"
          title={t("agents.presence.tooltip", {
            alive: loopStatus.alive_agent_count,
            bound: loopStatus.bound_agent_count,
          })}
          className="text-ink-2"
        >
          {t("agents.presence.aliveOfBound", {
            alive: loopStatus.alive_agent_count,
            bound: loopStatus.bound_agent_count,
          })}
        </span>
      ) : null}
      {visibleAgents.map((agent) => {
        const state = (agent.liveness ?? "unknown") as AgentLiveness;
        return (
          <span key={agent.agent_id} data-liveness={state}>
            <StatusLabel kind={LIVENESS_LAMP[state]} className="font-medium">
              {t("kanban.board.clause.runnerLiveness", {
                state: t(`kanban.board.clause.liveness.${state}`),
                name: agent.name,
              })}
            </StatusLabel>
          </span>
        );
      })}
    </span>
  );
}

/**
 * How many runners are working this board right now. The board's other tabs
 * show only this, from the in-flight executions the head already reads, and
 * leave the per-runner liveness (a metrics read) to the kanban tab. Like every
 * clause of the sentence it leads to what it counts: the one runner's page,
 * or the runner console when several work the board.
 */
export function WorkingRunners({ slug, agentIds }: { slug: string; agentIds: readonly string[] }) {
  const { t } = useTranslation();
  const count = agentIds.length;
  const words = (
    <>
      <Figure className="font-bold text-foreground">{count}</Figure>{" "}
      <span className={count > 0 ? CLAUSE_WORDS : undefined}>{t("kanban.board.clause.runnersWorking", { count })}</span>
    </>
  );
  if (count === 0) {
    return (
      <span data-testid="agent-bar-working" className="inline-flex items-center gap-[7px]">
        {words}
      </span>
    );
  }
  const href = count === 1 ? `/${slug}/runner/runners/${agentIds[0]}` : `/${slug}/runner/overview`;
  return (
    <Link
      to={href}
      data-testid="agent-bar-working"
      className="group inline-flex items-center gap-[7px] rounded-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
    >
      <Lamp kind="live" />
      {words}
    </Link>
  );
}

const CLAUSE_WORDS =
  "underline decoration-control decoration-1 underline-offset-[5px] transition-colors duration-150 ease-out group-hover:text-foreground group-hover:decoration-foreground";
