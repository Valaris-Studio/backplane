// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Figure } from "@/components/signal";
import { useMediaQuery } from "@/hooks/use-media-query";
import type { SessionPeriodSummary } from "@/types/agent-session";
import { formatTokens, formatUsd, formatWallTime } from "../utils/format";
import { COMPACT_LIST_QUERY } from "./SessionsTable";

interface PeriodTotalsProps {
  summary: SessionPeriodSummary;
  periodPhrase: string;
  partial: { filters: boolean; agent: boolean };
}

function summaryTokens(summary: SessionPeriodSummary): number {
  return summary.input_tokens + summary.output_tokens + summary.cache_read_tokens + summary.cache_creation_tokens;
}

// Plain text, not hero tiles: the period's totals, each cost under its own
// basis. API-equivalent is not money spent, so the two are never added.
export function PeriodTotals({ summary, periodPhrase, partial }: PeriodTotalsProps) {
  const { t } = useTranslation();
  const compact = useMediaQuery(COMPACT_LIST_QUERY);
  const unpriced = !summary.cost_complete ? (
    <span title={t("sessions.totals.unpriced")} className="cursor-help">
      <span aria-hidden>+</span>
      <span className="sr-only">{t("sessions.totals.unpricedLabel")}</span>
    </span>
  ) : null;
  const notes = [
    ...(partial.filters ? [t("sessions.totals.partial")] : []),
    ...(partial.agent ? [t("sessions.totals.partialAgent")] : []),
  ];
  const costs: { key: string; value: ReactNode; label: string }[] = [
    ...(summary.cost_api_equivalent_usd !== null
      ? [{ key: "api", value: <>{formatUsd(summary.cost_api_equivalent_usd)}{unpriced}</>, label: t("sessions.cost.apiEquivalent") }]
      : []),
    ...(summary.cost_spend_usd !== null
      ? [{ key: "spend", value: <>{formatUsd(summary.cost_spend_usd)}{unpriced}</>, label: t("sessions.cost.spend") }]
      : []),
  ];
  const facts = [
    { key: "sessions", value: summary.session_count, label: t("sessions.totals.sessions", { count: summary.session_count }) },
    { key: "wall", value: formatWallTime(summary.wall_duration_seconds), label: t("sessions.facts.wallTime") },
    { key: "tokens", value: formatTokens(summaryTokens(summary)), label: t("sessions.facts.tokens") },
    ...costs,
  ];
  const label = t("sessions.totals.label", { period: periodPhrase });

  if (compact) {
    // Three cells on a phone: count, wall time and the first cost basis.
    const cells = [facts[0], facts[1], costs[0] ?? facts[2]].filter((cell) => cell !== undefined);
    return (
      <div role="group" aria-label={label} className="flex w-full basis-full flex-col gap-1">
        <p className="flex flex-wrap items-baseline gap-x-4 gap-y-1 text-[13px] text-ink-2">
          {cells.map((cell) => (
            <span key={cell.key} className="whitespace-nowrap">
              <Figure className="font-bold text-foreground">{cell.value}</Figure> {cell.label}
            </span>
          ))}
        </p>
        {notes.length ? <p className="text-xs text-ink-2">{notes.join(" ")}</p> : null}
      </div>
    );
  }

  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-[13.5px] text-ink-2">
      {facts.map((fact) => (
        <span key={fact.key} className="whitespace-nowrap">
          <Figure className="text-[13px] font-bold text-foreground">{fact.value}</Figure> {fact.label}
        </span>
      ))}
      {notes.length ? <span className="text-xs">{notes.join(" ")}</span> : null}
    </div>
  );
}
