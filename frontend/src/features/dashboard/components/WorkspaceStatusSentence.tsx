// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { StatusSentence, type StatusClause } from "@/components/signal";
import { useInFlightExecutions } from "@/features/agents/hooks/useAgentMetrics";
import { useApprovals } from "@/features/approvals/hooks/useApprovals";
import { useGitConnections } from "@/features/integrations/api/use-git-connections";
import { isConnectionFailing } from "@/features/integrations/utils/connection-health";
import {
  APPROVAL_LIST_LIMIT,
  usePendingDecisionCount,
} from "@/features/resolution/components/AwaitingMyAnswer";
import { resolutionCenterLink } from "@/features/resolution/decision-links";
import { cn } from "@/lib/utils";
import { INLINE_LINK } from "../utils/link-styles";

type SourceKey = "git" | "decisions" | "approvals" | "executions";

interface WorkspaceStatusSentenceProps {
  slug: string;
  // Undefined while the summary it comes from is still loading.
  overdueCount: number | undefined;
  onShowOverdue: () => void;
  className?: string;
}

export function WorkspaceStatusSentence({
  slug,
  overdueCount,
  onShowOverdue,
  className,
}: WorkspaceStatusSentenceProps) {
  const { t, i18n } = useTranslation();
  const connections = useGitConnections(slug);
  const decisions = usePendingDecisionCount(slug);
  const approvals = useApprovals(slug, "pending");
  // The page's own in-flight list (same query, no second request); served unpaged, so its length is exact.
  const inflight = useInFlightExecutions(slug);

  // A source that failed and has nothing to show must never read as zero.
  const sources: { key: SourceKey; query: { data: unknown; isError: boolean; isLoading: boolean; refetch: () => unknown } }[] = [
    { key: "git", query: connections },
    { key: "decisions", query: decisions },
    { key: "approvals", query: approvals },
    { key: "executions", query: inflight },
  ];
  const unchecked = sources.filter(({ query }) => query.isError && query.data === undefined);

  // The settings page's sentence counts with the same definition, so this figure lands on its list.
  const failingConnections = (connections.data ?? []).filter(isConnectionFailing).length;
  const pendingApprovals = approvals.data?.length ?? 0;
  const decisionCount = decisions.data ?? 0;
  const inflightCount = inflight.data?.length ?? 0;

  const clauses: StatusClause[] = [
    {
      key: "git-errors",
      count: failingConnections,
      kind: "failure",
      label: t("workspacePanel.clauses.gitErrors", { count: failingConnections }),
      to: `/${slug}/settings#integrations`,
    },
    {
      key: "decisions",
      count: decisionCount,
      kind: "waiting",
      label: t("workspacePanel.clauses.decisions", { count: decisionCount }),
      to: resolutionCenterLink(slug),
    },
    {
      key: "approvals",
      count: pendingApprovals >= APPROVAL_LIST_LIMIT ? `${APPROVAL_LIST_LIMIT}+` : pendingApprovals,
      kind: "waiting",
      label: t("workspacePanel.clauses.approvals", { count: pendingApprovals }),
      to: `/${slug}/approvals`,
    },
    {
      key: "overdue",
      count: overdueCount ?? 0,
      kind: "overdue",
      // The visible words stay the comp's; the name also says what pressing does.
      label: (
        <>
          {t("workspacePanel.clauses.overdue", { count: overdueCount ?? 0 })}
          <span className="sr-only">, {t("workspacePanel.clauses.overdueAction")}</span>
        </>
      ),
      onClick: onShowOverdue,
    },
    {
      key: "executions",
      count: inflightCount,
      kind: "live",
      label: t("workspacePanel.clauses.executions", { count: inflightCount }),
      to: `/${slug}/runner/activity?status=inflight`,
    },
  ];

  const anyLit = clauses.some((clause) => clause.count !== 0);
  const settled = sources.every(({ query }) => !query.isLoading) && overdueCount !== undefined;
  const sentence = (
    <StatusSentence
      clauses={clauses}
      quiet={t("workspacePanel.quiet")}
      label={t("workspacePanel.statusLabel")}
    />
  );

  if (unchecked.length) {
    const names = new Intl.ListFormat(i18n.resolvedLanguage ?? i18n.language, { type: "conjunction" }).format(
      unchecked.map(({ key }) => t(`workspacePanel.uncheckedSources.${key}`)),
    );
    return (
      <div data-testid="workspace-status-sentence" className={cn("grid gap-y-[6px]", className)}>
        {anyLit && sentence}
        <p role="status" className="flex flex-wrap items-baseline gap-x-[10px] text-lead text-ink-2">
          <span>{t("workspacePanel.unchecked", { sources: names })}</span>
          <button
            type="button"
            onClick={() => unchecked.forEach(({ query }) => void query.refetch())}
            className={cn(INLINE_LINK, "text-foreground")}
          >
            {t("workspacePanel.retry")}
          </button>
        </p>
      </div>
    );
  }

  // Until every source has answered, an unlit sentence would be a false "all clear".
  if (!anyLit && !settled) {
    return <div data-testid="workspace-status-sentence" aria-hidden="true" className={cn("h-6", className)} />;
  }

  return (
    <div data-testid="workspace-status-sentence" className={className}>
      {sentence}
    </div>
  );
}
