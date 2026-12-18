// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { type NodeProps } from "@xyflow/react";
import { Figure, StatusLabel } from "@/components/signal";
import type { UnboundLaneNodeData } from "../canvasTypes";

// The lane for configured-but-unbound roles: same frame as a runner lane
// (children placed inside by the layout engine). No runner claims these roles,
// which waits on a person, so the header says it with the waiting lamp and words.
export function UnboundLaneNode({ data }: NodeProps) {
  const { t } = useTranslation();
  const d = data as UnboundLaneNodeData;

  return (
    <div
      role="group"
      aria-label={t("pipelineGraph.canvas.unboundLaneLabel", {
        roles: t("pipelineGraph.canvas.roleCount", { count: d.roleCount }),
      })}
      // A group on a quiet surface step: its role cards carry the only boundary.
      className="h-full w-full rounded-[var(--radius-cap)] bg-surface-1"
    >
      <div className="flex h-[44px] items-center gap-[10px] px-[12px]">
        <div className="flex min-w-0 flex-col">
          <StatusLabel kind="waiting" className="min-w-0 text-small">
            {t("pipelineGraph.canvas.unboundRoles")}
          </StatusLabel>
          <span className="truncate text-fine text-ink-2">
            {t("pipelineGraph.canvas.unboundRolesHint")}
          </span>
        </div>
        <span className="ml-auto shrink-0 text-ink-2">
          <Figure className="text-figure font-bold text-foreground">{d.roleCount}</Figure>
        </span>
      </div>
    </div>
  );
}
