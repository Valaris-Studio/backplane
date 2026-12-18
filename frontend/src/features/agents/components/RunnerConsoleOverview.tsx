// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { EmptyState } from "@/components/layout/EmptyState";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Figure, StatusLabel, TotalsLine } from "@/components/signal";
import { formatDuration, formatPercentage, formatUsd } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useAgentMetrics, useInFlightExecutions } from "../hooks/useAgentMetrics";
import { PendingApprovalsPanel } from "./PendingApprovalsPanel";
import { LazyAnalyticsDashboard } from "./LazyAnalyticsDashboard";

interface RunnerConsoleOverviewProps {
  slug: string;
}

const NOTICE_LINK =
  "group grid gap-1 border-b border-border py-3 transition-colors duration-150 ease-out hover:border-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

// Console Overview tab: a CURATED, HEALTH-FIRST at-a-glance view. It deliberately
// DROPS what the dedicated tabs now own: the inline runners table + create CTA
// (Runners tab), the team panel (folded into Runners), the full execution feed
// (Activity tab), and the pipeline/prompts/roles nav buttons (the tab bar). What
// stays is genuine overview health: a notice for runners reporting config
// errors (an unauthored prompt silently disables a role in prod), the headline
// totals that link into their owning tab, pending approvals, and the analytics
// dashboard (which subsumes the velocity/quality/cost deep-dives).
export function RunnerConsoleOverview({ slug }: RunnerConsoleOverviewProps) {
  const { t } = useTranslation();
  const runnersPath = `/${slug}/runner/runners`;
  const activityPath = `/${slug}/runner/activity`;
  const { data: agents, isLoading: agentsLoading } = useAgentMetrics(slug, false);
  const { data: inflightExecutions } = useInFlightExecutions(slug);
  const inflightCount = inflightExecutions?.length ?? 0;

  if (agentsLoading) {
    return <RunnerConsoleOverviewSkeleton />;
  }

  const runners = agents ?? [];
  const totalAgents = runners.length;
  // health_config_errors surfaces "this role has no prompt": the silent
  // role-disabling failure mode. Count runners reporting any.
  const runnersWithConfigErrors = runners.filter((a) => (a.health_config_errors?.length ?? 0) > 0);
  const totalExecutions = runners.reduce((sum, a) => sum + a.total_executions, 0);
  const completedExecutions = runners.reduce((sum, a) => sum + a.completed_executions, 0);
  const successRatio = totalAgents > 0 ? completedExecutions / Math.max(totalExecutions, 1) : 0;
  const avgDuration =
    totalAgents > 0 ? runners.reduce((sum, a) => sum + (a.avg_duration_seconds ?? 0), 0) / totalAgents : 0;
  const failedExecutions = runners.reduce((sum, a) => sum + a.failed_executions, 0);
  const totalTokens = runners.reduce((sum, a) => sum + a.total_tokens_used, 0);
  const totalCost = runners.reduce((sum, a) => sum + a.total_cost_usd, 0);

  return (
    <div className="space-y-8">
      {totalAgents === 0 ? (
        // Worded so it stays true while executions run: in-flight work can come from runners
        // registered outside this workspace, so it is linked here instead of being denied.
        <EmptyState
          title={t("runnerOverview.emptyTitle")}
          description={t("runnerOverview.emptyDescription")}
          action={
            <>
              <Link to={runnersPath} className={cn(buttonVariants({ variant: "default" }))}>
                {t("runnerOverview.openRunners")}
              </Link>
              {inflightCount > 0 ? (
                <Link to={`${activityPath}?status=inflight`} className={cn(buttonVariants({ variant: "outline" }))}>
                  <Figure>{inflightCount}</Figure> {t("runner.clause.inProgress", { count: inflightCount })}
                </Link>
              ) : null}
            </>
          }
        />
      ) : (
        // Per-runner metrics are cumulative, so each figure says "to date"; only the runner count,
        // which equals the Runners list, is a link. The failed list is linked without a figure
        // because it shows the newest executions, not this total.
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          <TotalsLine
            items={[
              {
                key: "runners",
                value: totalAgents,
                label: t("runnerOverview.totals.runners", { count: totalAgents }),
                to: runnersPath,
              },
              {
                key: "executions",
                value: totalExecutions,
                label: t("runnerOverview.totals.executions", { count: totalExecutions }),
              },
              {
                key: "success",
                value: formatPercentage(successRatio, { minimumFractionDigits: 1, maximumFractionDigits: 1 }),
                label: t("runnerOverview.totals.succeeded"),
              },
              {
                key: "failed",
                value: failedExecutions,
                label: t("runnerOverview.totals.failed", { count: failedExecutions }),
              },
              {
                key: "duration",
                value: formatDuration(avgDuration),
                label: t("runnerOverview.totals.averageDuration"),
              },
              {
                key: "tokens",
                value: totalTokens,
                label: t("runnerOverview.totals.tokens", { count: totalTokens }),
              },
              {
                key: "cost",
                value: formatUsd(totalCost),
                label: t("runnerOverview.totals.cost"),
              },
            ]}
          />
          <Link
            to={`${activityPath}?status=failed`}
            className="rounded-sm text-small font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t("runnerOverview.totals.viewFailed")}
          </Link>
        </div>
      )}

      {runnersWithConfigErrors.length > 0 ? (
        <Link to={runnersPath} className={NOTICE_LINK}>
          <StatusLabel kind="failure" className="text-body">
            {t("runnerOverview.configErrorsTitle", { count: runnersWithConfigErrors.length })}
          </StatusLabel>
          <span className="text-small text-ink-2">{t("runnerOverview.configErrorsDescription")}</span>
        </Link>
      ) : null}

      <PendingApprovalsPanel slug={slug} />

      <LazyAnalyticsDashboard slug={slug} />
    </div>
  );
}

function RunnerConsoleOverviewSkeleton() {
  return (
    <div aria-busy="true" className="space-y-8">
      <Skeleton className="h-5 w-3/4" />
      <div className="space-y-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
