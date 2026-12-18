// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { type NodeProps } from "@xyflow/react";
import { Pencil, Rocket } from "lucide-react";
import { Figure, StatusLabel } from "@/components/signal";
import type { RunnerLaneNodeData } from "../canvasTypes";
import { useCanvasActions } from "../CanvasActionsContext";
import { LANE_ICON_BUTTON } from "./canvasNodeStyles";

// A runner swimlane: a labeled frame whose child role nodes are placed inside by
// the layout engine (we render the frame + header only). The header is exactly
// LANE_HEADER_H (44px) tall so the children never overlap it.
export function RunnerLaneNode({ data }: NodeProps) {
  const { t } = useTranslation();
  const { onLaunchRunner, onEditRoles } = useCanvasActions();
  const d = data as RunnerLaneNodeData;

  const state = d.working
    ? { kind: "live" as const, word: t("pipelineGraph.canvas.inFlight") }
    : d.liveness === "alive"
      ? { kind: "idle" as const, word: t("pipelineGraph.canvas.liveness.alive") }
      : { kind: "idle" as const, word: t("pipelineGraph.canvas.liveness.offline") };

  const roles = t("pipelineGraph.canvas.roleCount", { count: d.roleCount });

  return (
    <div
      role="group"
      aria-label={t("pipelineGraph.canvas.laneLabel", { runner: d.agentName, state: state.word, roles })}
      // A group on a quiet surface step: its role cards carry the only boundary.
      className="h-full w-full rounded-[var(--radius-cap)] bg-surface-1"
    >
      {/* Name over state, so each gets the full width; the layout widens the
          lane for a long name instead of letting it truncate. */}
      <div className="flex h-[44px] items-center gap-[8px] px-[10px]">
        <div className="flex min-w-0 flex-1 flex-col">
          <span
            className="truncate text-[13.5px] leading-[18px] font-semibold text-foreground"
            title={d.agentName}
          >
            {d.agentName}
          </span>
          <StatusLabel kind={state.kind} className="min-w-0 text-fine [&>span:last-child]:truncate">
            {state.word}
          </StatusLabel>
        </div>
        <span
          className="shrink-0 text-figure text-ink-2"
          title={roles}
        >
          <span aria-hidden="true">
            <Figure className="text-figure">{d.roleCount}</Figure>
          </span>
          <span className="sr-only">{roles}</span>
        </span>
        {d.claimsAllRoles ? (
          <span className="shrink-0 rounded-[var(--radius-cap)] border border-border px-[5px] text-fine text-ink-2">
            {t("pipelineGraph.canvas.anyRole")}
          </span>
        ) : null}

        <div className="ml-auto flex shrink-0 items-center gap-[2px]">
          <button
            type="button"
            aria-label={t("pipelineGraph.canvas.editRolesNamed", { runner: d.agentName })}
            title={t("pipelineGraph.canvas.editRoles")}
            onClick={() => onEditRoles?.(d.agentId)}
            className={LANE_ICON_BUTTON}
          >
            <Pencil aria-hidden />
          </button>
          <button
            type="button"
            aria-label={t("pipelineGraph.canvas.launchRunnerNamed", { runner: d.agentName })}
            title={t("pipelineGraph.canvas.launchRunner")}
            onClick={() => onLaunchRunner?.(d.agentId)}
            className={LANE_ICON_BUTTON}
          >
            <Rocket aria-hidden />
          </button>
        </div>
      </div>
    </div>
  );
}
