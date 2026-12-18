// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { Diamond, OctagonMinus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Lamp, StatusLabel } from "@/components/signal";
import {
  STAGE_NODE_HEIGHT,
  STAGE_NODE_WIDTH,
  type StageNodeData,
} from "@/features/agents/utils/lifecycle-graph-layout";
import { useCanvasActions } from "../CanvasActionsContext";

// A single lifecycle step inside an expanded role box. Mirrors the old
// PipelineGraphView StageNode exactly (same handles, kind label, decision/
// terminal/strand/missing markers) so the drill-in reads identically; the only
// additions are `roleNodeId` (which role owns this step) + the select action.
export type LifecycleStepNodeData = StageNodeData & { roleNodeId: string };

export function LifecycleStepNode({ id, data }: NodeProps) {
  const { t } = useTranslation();
  const { onSelectStep } = useCanvasActions();
  const d = data as LifecycleStepNodeData;
  const isMissing = d.kind === "missing";
  const broken = d.strand || isMissing;

  // The handles sit OUTSIDE the button: a <button> may only hold phrasing
  // content, and the handles are React Flow's own positioned divs.
  return (
    <div
      style={{ width: STAGE_NODE_WIDTH, height: STAGE_NODE_HEIGHT }}
      className={cn(
        "relative rounded-[var(--radius-cap)] border bg-card transition-colors duration-150 ease-out",
        isMissing ? "border-dashed border-failure" : d.strand ? "border-failure" : "border-border hover:border-control",
      )}
    >
      <Handle type="target" position={Position.Left} className="!bg-border !border-card" />
      <button
        type="button"
        onClick={() => onSelectStep?.(id, d.roleNodeId)}
        className="flex h-full w-full flex-col justify-center gap-[4px] rounded-[var(--radius-cap)] px-[12px] text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        {/* The name owns the first line (about 23 characters at 200px); the
            kind and the markers share the second. */}
        <span className="flex w-full">
          <span
            className={cn("truncate text-body font-semibold", broken ? "text-failure" : "text-foreground")}
            title={d.label}
          >
            {d.label}
          </span>
        </span>
        <span className="flex items-center gap-[6px] text-fine">
          <span className="font-mono text-muted-foreground">
            {isMissing ? t("pipelineGraph.missing") : d.kind}
          </span>
          {d.producesDecision ? (
            <Diamond className="size-[12px] text-ink-2" aria-label={t("pipelineGraph.decision")} />
          ) : null}
          {d.terminal ? (
            <OctagonMinus className="size-[12px] text-ink-2" aria-label={t("pipelineGraph.terminal")} />
          ) : null}
          {d.strand ? <StatusLabel kind="failure">{t("pipelineGraph.strand")}</StatusLabel> : null}
          {d.missingFailureFallback ? (
            <span role="img" aria-label={t("pipelineGraph.noFailureFallback")} className="inline-flex">
              <Lamp kind="waiting" />
            </span>
          ) : null}
          {isMissing ? (
            <span role="img" aria-label={t("pipelineGraph.missing")} className="inline-flex">
              <Lamp kind="failure" />
            </span>
          ) : null}
        </span>
      </button>
      <Handle type="source" position={Position.Right} className="!bg-border !border-card" />
    </div>
  );
}
