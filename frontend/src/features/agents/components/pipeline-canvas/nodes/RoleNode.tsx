// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { type NodeProps } from "@xyflow/react";
import { ChevronDown, ChevronRight, Crosshair, Unlink, UserPlus } from "lucide-react";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { Lamp, StatusLabel } from "@/components/signal";
import {
  ROLE_NODE_HEIGHT,
  ROLE_NODE_WIDTH,
} from "@/features/agents/utils/lifecycle-graph-layout";
import type { RoleNodeData } from "../canvasTypes";
import { useCanvasActions } from "../CanvasActionsContext";
import { CANVAS_ICON_BUTTON } from "./canvasNodeStyles";

const CROSS_ROLE_CHIP =
  "max-w-full truncate rounded-[var(--radius-cap)] border border-border px-[5px] text-fine text-ink-2";

// A role card inside a runner lane. Roles are INDEPENDENT — there are no edges
// between them, so this node carries NO source/target handles. Cross-role
// relations (wake_role targets, column handoffs) surface only as chips. When
// collapsed the card is fixed-size; when expanded it becomes a titled container
// whose lifecycle-step children are placed inside by the layout engine.
export function RoleNode({ id, data }: NodeProps) {
  const { t } = useTranslation();
  const { onSelectRole, onToggleRole, onFocusRole, onBindRole } = useCanvasActions();
  const d = data as RoleNodeData;

  const hasError = d.errorCount > 0;
  // Every state the card draws is also in its name, so it is heard, not only seen.
  const states = [
    d.working && t("pipelineGraph.canvas.inFlight"),
    d.hasStrand && t("pipelineGraph.strand"),
    d.hasDangling && t("pipelineGraph.healthDangling", { count: 1 }),
    d.missingFailureFallback && t("pipelineGraph.noFailureFallback"),
    hasError && t("pipelineGraph.canvas.validationOnNode", { count: d.errorCount }),
  ].filter((state): state is string => Boolean(state));
  const nodeName =
    states.length > 0
      ? t("pipelineGraph.canvas.roleLabelWithStates", { role: d.role, states: states.join(", ") })
      : t("pipelineGraph.canvas.roleLabel", { role: d.role });
  const working = d.working ? (
    <StatusLabel kind="live" className="shrink-0 text-fine">
      {t("pipelineGraph.canvas.inFlight")}
    </StatusLabel>
  ) : null;

  // Unbound roles have no runner — offer to bind one right here so the gap
  // lane is actionable, not just a warning.
  const actions = (
    <>
      {d.unbound ? (
        <button
          type="button"
          aria-label={t("pipelineGraph.canvas.bind.title", { role: d.role })}
          title={t("pipelineGraph.canvas.bindRunner")}
          onClick={(e) => {
            e.stopPropagation();
            onBindRole?.(d.role);
          }}
          className={CANVAS_ICON_BUTTON}
        >
          <UserPlus aria-hidden />
        </button>
      ) : null}
      <button
        type="button"
        aria-label={t("pipelineGraph.canvas.focusNamed", { role: d.role })}
        title={t("pipelineGraph.canvas.focus")}
        onClick={(e) => {
          e.stopPropagation();
          onFocusRole?.(id);
        }}
        className={CANVAS_ICON_BUTTON}
      >
        <Crosshair aria-hidden />
      </button>
    </>
  );

  return (
    <div
      role="group"
      aria-label={nodeName}
      style={
        d.expanded ? { minWidth: ROLE_NODE_WIDTH } : { width: ROLE_NODE_WIDTH, height: ROLE_NODE_HEIGHT }
      }
      // One boundary per object: collapsed, the role is a card; expanded, it is a
      // region on a surface step and its step cards are the boxes. A failure
      // boundary stays in both, because it is a state, not decoration.
      className={cn(
        "flex flex-col rounded-[var(--radius-cap)] transition-colors duration-150 ease-out",
        d.expanded ? "h-full bg-surface-2" : "border bg-card",
        hasError
          ? "border border-failure ring-1 ring-failure"
          : d.hasStrand
            ? "border border-failure"
            : d.expanded
              ? null
              : "border-border hover:border-control",
      )}
    >
      {/* Collapsed, the card is 184px wide: the name keeps the whole first line
          and the actions drop to the second, beside the cross-role chips. */}
      {/* 31 + 27 = the 58px inside the 60px card's 1px border. */}
      <div className="flex h-[31px] shrink-0 items-center gap-[4px] px-[6px]">
        <button
          type="button"
          aria-label={
            d.expanded
              ? t("pipelineGraph.canvas.collapseNamed", { role: d.role })
              : t("pipelineGraph.canvas.expandNamed", { role: d.role })
          }
          aria-expanded={d.expanded}
          onClick={(e) => {
            e.stopPropagation();
            onToggleRole?.(id);
          }}
          className={CANVAS_ICON_BUTTON}
        >
          {d.expanded ? <ChevronDown aria-hidden /> : <ChevronRight aria-hidden />}
        </button>

        <button
          type="button"
          onClick={() => onSelectRole?.(id)}
          className="min-w-0 flex-1 truncate rounded-[var(--radius-cap)] text-left text-[13.5px] font-semibold text-foreground decoration-control underline-offset-4 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          title={d.role}
        >
          {d.role}
        </button>

        {d.expanded ? working : null}
        {d.hasStrand ? (
          <span role="img" aria-label={t("pipelineGraph.strand")} className="inline-flex shrink-0">
            <Lamp kind="failure" />
          </span>
        ) : null}
        {d.hasDangling ? (
          <Unlink
            className="size-[13px] shrink-0 text-failure"
            aria-label={t("pipelineGraph.healthDangling", { count: 1 })}
          />
        ) : null}
        {d.missingFailureFallback ? (
          <span role="img" aria-label={t("pipelineGraph.noFailureFallback")} className="inline-flex shrink-0">
            <Lamp kind="waiting" />
          </span>
        ) : null}
        {hasError ? (
          <Badge
            variant="destructive"
            size="sm"
            className="shrink-0"
            aria-label={t("pipelineGraph.canvas.validationOnNode", { count: d.errorCount })}
          >
            {d.errorCount}
          </Badge>
        ) : null}

        {d.expanded ? actions : null}
      </div>

      {/* Cross-role chips — the ONLY representation of role-to-role relations. */}
      {!d.expanded ? (
        <div className="flex h-[27px] min-w-0 items-start gap-[4px] px-[6px]">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-[4px] pl-[2px] pt-[4px]">
            {working}
            {d.wakes.map((role) => (
              <span key={`wake-${role}`} className={CROSS_ROLE_CHIP}>
                {t("pipelineGraph.canvas.wakes", { role })}
              </span>
            ))}
            {d.handsTo.map((column) => (
              <span key={`hands-${column}`} className={CROSS_ROLE_CHIP}>
                {t("pipelineGraph.canvas.handsTo", { column })}
              </span>
            ))}
          </div>
          <div className="flex shrink-0 items-center gap-[2px]">{actions}</div>
        </div>
      ) : null}
    </div>
  );
}
