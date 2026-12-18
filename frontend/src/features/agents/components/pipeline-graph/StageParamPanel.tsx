// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Diamond, OctagonMinus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { LifecycleStep } from "@/features/agents/api/pipelineConfig";
import {
  effectiveProducesDecision,
  KIND_SEMANTICS,
} from "@/features/agents/utils/lifecycle-graph";

interface StageParamPanelProps {
  step: LifecycleStep;
  onClose: () => void;
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-[2px]">
      <span className="font-mono text-fine font-semibold text-ink-2">{label}</span>
      <span className="break-words text-body text-foreground">{value}</span>
    </div>
  );
}

/**
 * Read-only peek at a lifecycle step's config — bridges the graph to the form
 * editor. Renders the step's transitions + its kind-specific params (flattened
 * from `params`) so a reader can see WHAT a node does without leaving the graph.
 */
export function StageParamPanel({ step, onClose }: StageParamPanelProps) {
  const { t } = useTranslation();
  const sem = KIND_SEMANTICS[step.kind];
  const params = (step.params ?? {}) as Record<string, unknown>;

  const paramEntries = Object.entries(params).filter(
    ([, v]) => v !== undefined && v !== null && v !== "",
  );

  return (
    <aside className="flex w-72 shrink-0 flex-col gap-[12px] overflow-y-auto border-l border-border pl-[16px]">
      <div className="flex items-start justify-between gap-[8px]">
        <div>
          <h3 className="font-mono text-row font-semibold text-foreground">{step.name}</h3>
          <span className="font-mono text-fine text-muted-foreground">{step.kind}</span>
        </div>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          onClick={onClose}
          aria-label={t("common.close")}
        >
          <X aria-hidden />
        </Button>
      </div>

      <div className="flex flex-wrap gap-x-[12px] gap-y-[4px] text-small text-ink-2">
        {effectiveProducesDecision(step) ? (
          <span className="inline-flex items-center gap-[6px]">
            <Diamond className="size-[12px]" aria-hidden />
            {t("pipelineGraph.decision")}
          </span>
        ) : null}
        {sem?.terminal ? (
          <span className="inline-flex items-center gap-[6px]">
            <OctagonMinus className="size-[12px]" aria-hidden />
            {t("pipelineGraph.terminal")}
          </span>
        ) : null}
      </div>

      <div className="flex flex-col gap-[10px]">
        {paramEntries.length === 0 ? (
          <p className="text-small text-ink-2">{t("pipelineGraph.noParams")}</p>
        ) : (
          paramEntries.map(([key, value]) => (
            <Row
              key={key}
              label={key}
              value={
                typeof value === "object" ? (
                  <code className="font-mono text-small">{JSON.stringify(value)}</code>
                ) : (
                  String(value)
                )
              }
            />
          ))
        )}
      </div>

      <div className="mt-auto flex flex-col gap-[8px] border-t border-border pt-[12px]">
        {step.next ? <Row label={t("pipelineGraph.onSuccess")} value={step.next} /> : null}
        {step.branches && Object.keys(step.branches).length > 0 ? (
          <Row
            label={t("pipelineGraph.branches")}
            value={
              <span className="flex flex-col gap-[2px]">
                {Object.entries(step.branches).map(([d, target]) => (
                  <span key={d} className="font-mono text-small">
                    <span className="font-semibold">{d}</span> → {target}
                  </span>
                ))}
              </span>
            }
          />
        ) : null}
        {step.on_failure ? (
          <Row
            label={t("pipelineGraph.onFailure")}
            value={<span className="font-mono">{step.on_failure}</span>}
          />
        ) : null}
      </div>
    </aside>
  );
}
