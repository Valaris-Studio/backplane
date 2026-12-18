// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Stat } from "@/components/ui/stat";
import { EntityLink } from "@/components/shared/EntityLink";
import { SectionHeading, StatusLabel } from "@/components/signal";
import { formatDuration, formatUsd } from "@/lib/format";
import type { Execution } from "../api/agents";

interface ExecutionInsightsProps {
  execution: Execution;
  slug: string;
  /** The level of the insight headings: one under the page's title. */
  headingLevel?: "h2" | "h3";
}

/**
 * tool_calls_count and tool_invocations are NOT two views of one number.
 * The MCP tracker reports the count on the execution PATCH and posts the
 * itemized rows to a separate endpoint; both are fire-and-forget, and non-MCP
 * runners report neither. So an execution can legitimately carry a reported
 * total with no rows behind it. Rendering that as "0" next to the head's
 * reported "3" reads as a contradiction rather than as missing detail: the
 * em-dash says "not captured", which is what actually happened.
 */
function itemizedToolCalls(execution: Execution): string {
  const itemized = execution.tool_invocations?.length ?? 0;
  if (itemized === 0 && execution.tool_calls_count > 0) return "\u2014";
  return String(itemized);
}

export function ExecutionInsights({ execution, slug, headingLevel = "h2" }: ExecutionInsightsProps) {
  const { t } = useTranslation();
  const isReview = execution.action?.includes("review");

  return (
    <div className="space-y-8">
      {execution.input_summary && (
        <section aria-label={t("analytics.inputSummary")} className="space-y-2">
          <SectionHeading as={headingLevel} title={t("analytics.inputSummary")} />
          <p className="max-w-[72ch] whitespace-pre-wrap text-body text-foreground">
            {execution.input_summary}
          </p>
        </section>
      )}

      {execution.output_summary && (
        <section
          aria-label={isReview ? t("analytics.reviewDecision") : t("analytics.outputSummary")}
          className="space-y-2"
        >
          <SectionHeading
            as={headingLevel}
            title={isReview ? t("analytics.reviewDecision") : t("analytics.outputSummary")}
          />
          <p className="max-w-[72ch] whitespace-pre-wrap text-body text-foreground">
            {execution.output_summary}
          </p>
        </section>
      )}

      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-2 border-y border-border py-3 text-small text-ink-2">
        <Stat
          label={t("analytics.cost")}
          value={formatUsd(execution.cost_usd ?? 0, {
            minimumFractionDigits: 4,
            maximumFractionDigits: 4,
          })}
        />
        <Stat label={t("analytics.tokens")} value={String(execution.tokens_used ?? 0)} />
        <Stat
          data-testid="stat-itemized-tool-calls"
          label={t("analytics.itemizedToolCalls")}
          value={itemizedToolCalls(execution)}
        />
        {execution.duration_seconds != null && (
          <Stat
            label={t("analytics.duration")}
            value={formatDuration(execution.duration_seconds)}
          />
        )}
      </div>

      {execution.error_message && (
        <section aria-label={t("analytics.errorDetails")} className="space-y-2">
          <StatusLabel kind="failure" className="text-body">
            {t("analytics.errorDetails")}
          </StatusLabel>
          <pre className="overflow-x-auto whitespace-pre-wrap rounded-sm bg-surface-1 p-3 font-mono text-xs text-foreground">
            {execution.error_message}
          </pre>
        </section>
      )}

      {execution.cards_affected && execution.cards_affected.length > 0 && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <RichTooltip i18nKey="execution.cardsAffected" side="top">
            <span className="text-xs font-semibold text-ink-2">
              {t("analytics.cardsAffected")}:
            </span>
          </RichTooltip>
          <CardRefs
            cardIds={execution.cards_affected}
            detail={execution.cards_affected_detail}
            slug={slug}
          />
        </div>
      )}
    </div>
  );
}

/**
 * Renders each affected card id as a titled deep-link when the backend resolved
 * it (cards_affected_detail), else a short-id badge. Deleted cards stay in the
 * raw id list but drop out of detail — those keep the truncated-id fallback so
 * the reference is still visible even when it can't be linked.
 */
export function CardRefs({
  cardIds,
  detail,
  slug,
}: {
  cardIds: string[];
  detail: Execution["cards_affected_detail"];
  slug: string;
}) {
  const byId = new Map(detail.map((ref) => [ref.id, ref]));
  return (
    <>
      {cardIds.map((id) => {
        const ref = byId.get(id);
        if (ref) {
          return (
            <EntityLink
              key={id}
              type="card"
              id={ref.id}
              boardId={ref.board_id ?? undefined}
              slug={slug}
              className="rounded-sm text-small font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {ref.title}
            </EntityLink>
          );
        }
        return (
          <span key={id} className="font-data text-xs text-ink-2" title={id}>
            {id.slice(0, 8)}
          </span>
        );
      })}
    </>
  );
}
