// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Fragment, useId, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Figure, Lamp, SectionHeading } from "@/components/signal";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import type { AgentMetric, ExecutionSummary } from "@/features/agents/api/agents";
import { formatPercentageSegments } from "@/lib/format";
import { cn } from "@/lib/utils";
import { INLINE_LINK, TOUCH_TARGET } from "../utils/link-styles";

interface RunnersSectionProps {
  slug: string;
  agents: AgentMetric[] | undefined;
  // Every row in flight: the backend serves status=inflight unpaged, so its length is the figure.
  inflight: ExecutionSummary[] | undefined;
  className?: string;
}

export function RunnersSection({ slug, agents, inflight, className }: RunnersSectionProps) {
  const { t } = useTranslation();
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} className={cn("min-w-0", className)}>
      <SectionHeading
        id={headingId}
        title={t("nav.agents")}
        actions={
          <Link to={`/${slug}/runner/overview`} className={cn(INLINE_LINK, TOUCH_TARGET)}>
            {t("workspacePanel.runners.open")}
          </Link>
        }
      />
      {!agents ? (
        <SkeletonRegion label={t("workspacePanel.runners.loading")}>
          <div data-testid="runner-facts-skeleton" className="pt-[12px]">
            <Skeleton className="h-[16px] w-3/4" />
          </div>
        </SkeletonRegion>
      ) : agents.length === 0 ? (
        // Rows in flight from runners no longer listed (removed or deactivated) are still work
        // running: say so, rather than that nothing is registered.
        <p className="flex flex-wrap gap-x-[12px] gap-y-[4px] pt-[12px] text-[13.5px] leading-6 text-ink-2">
          {inflight?.length ? (
            <InProgressLink slug={slug} count={inflight.length} />
          ) : (
            <span>{t("workspacePanel.runners.empty")}</span>
          )}
          <Link to={`/${slug}/documentation/registering-a-runner`} className={cn(INLINE_LINK, TOUCH_TARGET, "text-foreground")}>
            {t("workspacePanel.runners.docs")}
          </Link>
        </p>
      ) : (
        <RunnerFacts slug={slug} agents={agents} inflight={inflight ?? []} />
      )}
    </section>
  );
}

function InProgressLink({ slug, count }: { slug: string; count: number }) {
  const { t } = useTranslation();
  return (
    <Link to={`/${slug}/runner/activity?status=inflight`} className={cn(INLINE_LINK, TOUCH_TARGET, "text-ink-2")}>
      <Figure className="text-foreground">{count}</Figure> {t("workspacePanel.clauses.executions", { count })}
    </Link>
  );
}

function RunnerFacts({ slug, agents, inflight }: { slug: string; agents: AgentMetric[]; inflight: ExecutionSummary[] }) {
  const { t } = useTranslation();
  // Working is a runner count: one runner driving several stages at once is one busy runner.
  const workingRunners = new Set(inflight.map((execution) => execution.agent_id)).size;
  const totalExecutions = agents.reduce((sum, agent) => sum + agent.total_executions, 0);
  const completedExecutions = agents.reduce((sum, agent) => sum + agent.completed_executions, 0);
  const failedExecutions = agents.reduce((sum, agent) => sum + agent.failed_executions, 0);
  const successShare = totalExecutions > 0 ? Math.round((completedExecutions / totalExecutions) * 100) / 100 : 0;
  const success = formatPercentageSegments(successShare, { maximumFractionDigits: 0 });

  const facts: { key: string; content: ReactNode }[] = [
    {
      key: "registered",
      content: (
        <>
          <Figure className="text-foreground">{agents.length}</Figure>{" "}
          {t("workspacePanel.runners.registered", { count: agents.length })}
        </>
      ),
    },
  ];
  if (workingRunners > 0)
    facts.push({
      key: "working",
      content: (
        <>
          <Figure className="text-foreground">{workingRunners}</Figure>{" "}
          {t("workspacePanel.runners.working", { count: workingRunners })}
        </>
      ),
    });
  facts.push(
    {
      key: "in-progress",
      content:
        inflight.length > 0 ? (
          <InProgressLink slug={slug} count={inflight.length} />
        ) : (
          <>
            <Figure className="text-foreground">0</Figure> {t("workspacePanel.clauses.executions", { count: 0 })}
          </>
        ),
    },
    {
      key: "executions",
      content: (
        <>
          <Figure className="text-foreground">{totalExecutions}</Figure>{" "}
          {t("workspacePanel.runners.executions", { count: totalExecutions })}
        </>
      ),
    },
    {
      key: "success",
      content: (
        <>
          {success.prefix}
          <Figure className="text-foreground">{success.number}</Figure>
          {success.suffix} {t("workspacePanel.runners.succeeded")}
        </>
      ),
    },
  );
  // The failures are a figure over all time, said as such; the link to the failed list
  // carries no figure, since that list is not "all time" (same wording as the Runners page).
  if (failedExecutions > 0)
    facts.push(
      {
        key: "failed",
        content: (
          <span className="inline-flex items-center gap-2 font-semibold text-failure">
            <Lamp kind="failure" />
            <span>
              <Figure>{failedExecutions}</Figure> {t("workspacePanel.runners.failed", { count: failedExecutions })}
            </span>
          </span>
        ),
      },
      {
        key: "view-failed",
        content: (
          <Link to={`/${slug}/runner/activity?status=failed`} className={cn(INLINE_LINK, TOUCH_TARGET, "text-foreground")}>
            {t("workspacePanel.runners.viewFailed")}
          </Link>
        ),
      },
    );

  return (
    <p data-testid="runner-facts" className="pt-[12px] text-[13.5px] leading-6 text-ink-2 [&_.font-data]:text-figure">
      {facts.map((fact, index) => (
        <Fragment key={fact.key}>
          {index > 0 && (
            <>
              {" "}
              <span aria-hidden="true" className="text-muted-foreground">
                ·
              </span>{" "}
            </>
          )}
          <span className="whitespace-nowrap">{fact.content}</span>
        </Fragment>
      ))}
    </p>
  );
}
