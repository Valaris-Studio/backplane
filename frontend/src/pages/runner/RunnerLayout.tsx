// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Suspense } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Activity, Bot, Cpu, GitBranch, Repeat } from "lucide-react";
import { Outlet } from "react-router-dom";
import { useInFlightExecutions } from "@/features/agents/hooks/useAgentMetrics";
import { PageHeader } from "@/components/layout/PageHeader";
import { RouteFallback } from "@/components/layout/RouteFallback";
import { TabNav } from "@/components/layout/TabNav";
import { StatusSentence } from "@/components/signal";

// The consolidated Runner Console shell (Track 2). Unifies the scattered
// /:slug/agents/* surface under one tabbed route tree. The redesign collapses
// the original 6 tabs to 4 around the two mental models that matter: the
// autonomous PIPELINE (graph-first, with each role's lifecycle + prompts) and
// the RUNNERS that execute it (with their role bindings), plus live ACTIVITY.
// Roles+Prompts fold into Pipeline; Teams folds into Runners. Legacy
// /:slug/agents/* routes stay mounted + flagged as an untouched fallback.
const runnerTabs = [
  { label: "runnerTabs.overview", path: "overview", icon: Cpu },
  { label: "runnerTabs.pipeline", path: "pipeline", icon: GitBranch },
  // Loops sits directly beside Pipeline so the two runner features read as
  // siblings: deliberately separate surfaces, never one mixed list.
  { label: "runnerTabs.loops", path: "loops", icon: Repeat },
  { label: "runnerTabs.runners", path: "runners", icon: Bot },
  { label: "runnerTabs.activity", path: "activity", icon: Activity },
];

export function RunnerLayout() {
  const { slug = "" } = useParams();
  const { t } = useTranslation();
  const { data: inflightExecutions, isError, refetch } = useInFlightExecutions(slug);

  const inflightCount = inflightExecutions?.length ?? 0;
  const activityPath = `/${slug}/runner/activity`;

  return (
    <div className="flex h-full flex-col gap-5">
      <div className="space-y-3">
        <PageHeader title={t("runner.title")} />
        {/* What is true now only: a cumulative failure count never returns to zero, so it lives in
            the overview's totals line with its window named, not in this sentence. Until the
            in-flight figure is known, an unlit sentence would be a false "nothing is running".
            In-flight rows can belong to runners registered outside this workspace, so the clause
            counts executions only: a runner count here could contradict the Runners list. */}
        {inflightExecutions === undefined ? (
          isError ? (
            <p role="status" className="flex flex-wrap items-baseline gap-x-[10px] text-lead text-ink-2">
              <span>{t("runner.statusUnchecked")}</span>
              <button
                type="button"
                onClick={() => void refetch()}
                className="rounded-sm font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {t("runner.statusRetry")}
              </button>
            </p>
          ) : (
            <div aria-hidden="true" className="h-6" />
          )
        ) : (
          <StatusSentence
            label={t("runner.statusLabel")}
            quiet={t("runner.statusQuiet")}
            clauses={[
              {
                key: "inflight",
                count: inflightCount,
                kind: "live",
                label: t("runner.clause.inProgress", { count: inflightCount }),
                to: `${activityPath}?status=inflight`,
              },
            ]}
          />
        )}
      </div>
      <TabNav
        label={t("runnerTabs.label")}
        tabs={runnerTabs.map((tab) => ({ ...tab, label: t(tab.label) }))}
        basePath={`/${slug}/runner`}
      />
      <div className="flex-1 overflow-hidden">
        {/* Tab-local boundary: a lazy tab chunk suspends HERE so the console
            shell (header + tab nav) stays mounted while it loads, instead of
            bubbling to the top-level boundary and blanking the whole page. */}
        <Suspense fallback={<RouteFallback />}>
          <Outlet />
        </Suspense>
      </div>
    </div>
  );
}
