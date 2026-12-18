// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Skeleton } from "@/components/ui/skeleton";
import { ExecutionTimeline } from "@/features/agents/components/ExecutionTimeline";
import { useAgentMetrics } from "@/features/agents/hooks/useAgentMetrics";

// Runner Console → Activity tab. The live "what are the runners doing right now"
// feed, promoted to a first-class tab. An execution = one role-stage tick on one
// card; this is the single most informative operational surface (role, action,
// card, status, cost, duration, the full rendered prompt). Every row links to
// its in-shell execution detail (/:slug/runner/executions/:id).
export function RunnerActivityTab({ slug: slugProp }: { slug?: string } = {}) {
  const params = useParams();
  const slug = slugProp ?? params.slug ?? "";
  const { t } = useTranslation();
  const { data: agents, isLoading } = useAgentMetrics(slug, false);

  if (isLoading) {
    return (
      <div aria-busy="true" className="space-y-2">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <p className="max-w-[72ch] text-small text-ink-2">{t("runnerActivity.subtitle")}</p>
      <ExecutionTimeline slug={slug} agents={agents ?? []} />
    </div>
  );
}
