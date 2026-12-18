// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Figure, Lamp, type LampKind } from "@/components/signal";
import type { PipelineHealthSummary } from "@/features/agents/utils/lifecycle-graph";

interface PipelineHealthBannerProps {
  health: PipelineHealthSummary;
}

interface HealthClause {
  key: string;
  count: number;
  kind: LampKind;
  label: string;
}

/**
 * The strand-class headline for the graph overview: rolls up dead-ends, broken
 * links, and decision-without-on_failure gaps across all roles into one line so
 * a reader sees pipeline health before drilling in. Unlit when nothing is wrong.
 */
export function PipelineHealthBanner({ health }: PipelineHealthBannerProps) {
  const { t } = useTranslation();

  if (health.ok) {
    return <p className="text-body text-ink-2">{t("pipelineGraph.healthOk")}</p>;
  }

  // A dead end or a broken link stops a card (failure); a decision without an
  // on_failure route only needs a person to add one (waiting).
  const clauses: HealthClause[] = [
    {
      key: "strands",
      count: health.strandCount,
      kind: "failure" as const,
      label: t("pipelineGraph.healthClause.strands", { count: health.strandCount }),
    },
    {
      key: "dangling",
      count: health.danglingCount,
      kind: "failure" as const,
      label: t("pipelineGraph.healthClause.dangling", { count: health.danglingCount }),
    },
    {
      key: "failureGaps",
      count: health.missingFailureFallbackCount,
      kind: "waiting" as const,
      label: t("pipelineGraph.healthClause.failureGaps", {
        count: health.missingFailureFallbackCount,
      }),
    },
  ].filter((clause) => clause.count > 0);

  return (
    <div className="flex flex-wrap items-center gap-x-[24px] gap-y-[4px] text-body font-medium text-ink-2">
      <ul role="list" className="flex flex-wrap items-center gap-x-[24px] gap-y-[4px]">
        {clauses.map((clause) => (
          <li key={clause.key} className="inline-flex items-center gap-[8px]">
            <Lamp kind={clause.kind} />
            <Figure className="font-bold text-foreground">{clause.count}</Figure>{" "}
            <span>{clause.label}</span>
          </li>
        ))}
      </ul>
      {health.affectedRoles.length > 0 ? (
        <span className="text-small font-normal">
          {t("pipelineGraph.healthClause.affected", {
            roles: health.affectedRoles.join(", "),
          })}
        </span>
      ) : null}
    </div>
  );
}
