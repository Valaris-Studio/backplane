// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Panel, useReactFlow, useStore, type ReactFlowState } from "@xyflow/react";
import { Maximize, Minus, Plus } from "lucide-react";

// The same three controls React Flow's <Controls> offered, rebuilt so the panel
// is a named group (an aria-label on its plain div was ignored) and the labels
// follow the product's language. They float over the canvas.
const ZOOM_BUTTON =
  "inline-grid size-[32px] place-items-center border-b border-border bg-popover text-foreground transition-colors duration-150 ease-out last:border-b-0 hover:bg-surface-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:text-muted-foreground disabled:hover:bg-popover pointer-coarse:size-[44px] [&_svg]:size-[16px]";

const atMaxZoom = (s: ReactFlowState) => s.transform[2] >= s.maxZoom;
const atMinZoom = (s: ReactFlowState) => s.transform[2] <= s.minZoom;

export function CanvasZoomControls() {
  const { t } = useTranslation();
  const { zoomIn, zoomOut, fitView } = useReactFlow();
  const maxReached = useStore(atMaxZoom);
  const minReached = useStore(atMinZoom);

  return (
    // Bottom right: the first view starts from the top left, so this corner is
    // where the content ends, not where it begins.
    <Panel
      position="bottom-right"
      role="group"
      aria-label={t("pipelineGraph.canvas.zoomControls")}
      className="flex flex-col overflow-hidden rounded-[var(--radius-cap)] border border-border shadow-float"
    >
      <button
        type="button"
        className={ZOOM_BUTTON}
        aria-label={t("pipelineGraph.canvas.zoomIn")}
        title={t("pipelineGraph.canvas.zoomIn")}
        disabled={maxReached}
        onClick={() => void zoomIn()}
      >
        <Plus aria-hidden />
      </button>
      <button
        type="button"
        className={ZOOM_BUTTON}
        aria-label={t("pipelineGraph.canvas.zoomOut")}
        title={t("pipelineGraph.canvas.zoomOut")}
        disabled={minReached}
        onClick={() => void zoomOut()}
      >
        <Minus aria-hidden />
      </button>
      {/* The one view allowed below the readable floor: the whole graph, on request. */}
      <button
        type="button"
        className={ZOOM_BUTTON}
        aria-label={t("pipelineGraph.canvas.fitGraph")}
        title={t("pipelineGraph.canvas.fitGraph")}
        onClick={() => void fitView({ padding: 0.1 })}
      >
        <Maximize aria-hidden />
      </button>
    </Panel>
  );
}
