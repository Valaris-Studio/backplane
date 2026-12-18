// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { motion } from "motion/react";
import { RotateCcw, Save } from "lucide-react";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { Button } from "@/components/ui/button";
import { StatusLabel } from "@/components/signal";

interface CanvasSaveBarProps {
  dirty: boolean;
  saving: boolean;
  errorCount: number;
  onSave: () => void;
  onDiscard: () => void;
}

const EASE_OUT_EXPO = [0.16, 1, 0.3, 1] as const;

// Floating dirty/save/discard bar for the pipeline canvas. Slides up when the
// draft diverges from the server config (a change the person made); hidden otherwise.
export function CanvasSaveBar({
  dirty,
  saving,
  errorCount,
  onSave,
  onDiscard,
}: CanvasSaveBarProps) {
  const { t } = useTranslation();
  const reduce = useReducedMotion();

  if (!dirty) return null;

  return (
    <motion.div
      initial={reduce ? false : { y: 16, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={reduce ? undefined : { y: 16, opacity: 0 }}
      transition={{ duration: 0.2, ease: EASE_OUT_EXPO }}
      className="pointer-events-auto flex flex-wrap items-center gap-x-[16px] gap-y-[8px] rounded-[var(--radius-cap)] border border-border bg-popover px-[14px] py-[10px] shadow-float"
      data-testid="canvas-save-bar"
    >
      {errorCount > 0 ? (
        <StatusLabel kind="failure" className="text-small">
          {t("pipelineGraph.canvas.errorCount", { count: errorCount })}
        </StatusLabel>
      ) : (
        <StatusLabel kind="waiting" className="text-small">
          {t("pipelineGraph.canvas.unsaved")}
        </StatusLabel>
      )}
      <div className="flex items-center gap-[8px]">
        <Button
          size="sm"
          variant="outline"
          onClick={onDiscard}
          disabled={saving}
          data-testid="canvas-discard"
        >
          <RotateCcw aria-hidden />
          {t("pipelineGraph.canvas.discard")}
        </Button>
        <Button
          size="sm"
          onClick={onSave}
          disabled={saving || errorCount > 0}
          data-testid="canvas-save"
        >
          <Save aria-hidden />
          {saving ? t("common.saving") : t("pipelineGraph.canvas.save")}
        </Button>
      </div>
    </motion.div>
  );
}
