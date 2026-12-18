// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { ChevronRight } from "lucide-react";
import { SectionHeading } from "@/components/signal";
import { InfoTooltip } from "@/components/shared/InfoTooltip";
import { usePipelineConfig } from "../hooks/usePipelineConfig";

const COLUMN_ORDER = ["backlog", "active", "review", "done"] as const;
const HEADING_ID = "team-pipeline-heading";

export function PipelineDiagram() {
  const { t } = useTranslation();
  const { slug = "" } = useParams<{ slug: string }>();
  const { pipelineConfig } = usePipelineConfig(slug);

  const steps = useMemo(() => {
    const roleByColumn: Record<string, string> = {};
    for (const stage of pipelineConfig?.stages ?? []) {
      if (stage.discover.column_type) {
        roleByColumn[stage.discover.column_type] = stage.role;
      }
    }
    return COLUMN_ORDER.map((columnType) => ({
      columnType,
      role: roleByColumn[columnType] ?? null,
    }));
  }, [pipelineConfig]);

  return (
    <section aria-labelledby={HEADING_ID} className="flex flex-col gap-[12px]">
      <SectionHeading
        id={HEADING_ID}
        title={t("teams.pipeline")}
        actions={<InfoTooltip text={t("teams.pipelineTooltip")} side="right" />}
      />
      <p className="text-small text-ink-2">{t("teams.pipelineDescription")}</p>
      {/* Read in order: one row on wide screens, a column at 390px. */}
      <ol className="grid grid-cols-1 gap-[6px] sm:grid-cols-4 sm:gap-[18px]">
        {steps.map((step, i) => (
          <li
            key={step.columnType}
            className="relative flex min-w-0 flex-col gap-[2px] rounded-[var(--radius-cap)] border border-border px-[12px] py-[10px]"
          >
            {i > 0 ? (
              <ChevronRight
                aria-hidden
                className="absolute top-1/2 -left-[16px] hidden size-[14px] -translate-y-1/2 text-ink-2 sm:block"
              />
            ) : null}
            <span className="truncate text-body font-semibold text-foreground">
              {t(`columns.type.${step.columnType}`)}
            </span>
            {step.role ? (
              <span className="truncate text-small text-ink-2">
                {t(`teams.roles.${step.role}`, { defaultValue: step.role })}
              </span>
            ) : null}
          </li>
        ))}
      </ol>
    </section>
  );
}
