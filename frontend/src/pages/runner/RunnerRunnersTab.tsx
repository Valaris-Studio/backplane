// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useState } from "react";
import { useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { AlertTriangle, ChevronDown, ChevronRight, Plus, RotateCcw } from "lucide-react";
import { Toggle } from "@/components/ui/toggle";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { EmptyState } from "@/components/layout/EmptyState";
import { AgentTable } from "@/features/agents/components/AgentTable";
import { LaunchRunnerWizard } from "@/features/agents/components/onboarding/LaunchRunnerWizard";
import { TeamPanel } from "@/features/agents/components/TeamPanel";
import { useAgentMetrics } from "@/features/agents/hooks/useAgentMetrics";
import { useTeams } from "@/features/agents/hooks/useTeams";

// Runner Console → Runners tab. The registered runner processes (credential +
// liveness + budget) AND their role bindings — the redesign folds the former
// "Teams" tab in here, because the thing operators actually want ("which roles
// can this runner take") is a property of the runner, surfaced inline on each
// row and editable on the runner detail. The full team objects (multi-board
// scoping, etc.) live in a demoted, collapsible "Teams" section below.
export function RunnerRunnersTab({ slug: slugProp }: { slug?: string } = {}) {
  const params = useParams();
  const slug = slugProp ?? params.slug ?? "";
  const { t } = useTranslation();
  const [showInactive, setShowInactive] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [teamsOpen, setTeamsOpen] = useState(false);
  const { data: agents, isLoading, isError, refetch } = useAgentMetrics(slug, showInactive);
  const { data: teams } = useTeams(slug);

  // Aggregate each runner's roles across its team memberships → the inline
  // "roles this runner may take" summary on the table.
  const rolesByAgent = useMemo(() => {
    const map: Record<string, Set<string>> = {};
    for (const team of teams ?? []) {
      for (const member of team.members) {
        const set = (map[member.agent_id] ??= new Set());
        for (const role of member.roles) set.add(role);
      }
    }
    return Object.fromEntries(
      Object.entries(map).map(([id, set]) => [id, [...set]]),
    );
  }, [teams]);

  if (isLoading) {
    return (
      <div aria-busy="true" className="space-y-2">
        <Skeleton className="h-9 w-40" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
        <Skeleton className="h-11 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* One primary per screen: with no runners the empty state's "first runner" call leads. */}
        <Button
          size="sm"
          variant={(agents?.length ?? 0) === 0 ? "outline" : "default"}
          onClick={() => setCreateOpen(true)}
          className="gap-2"
        >
          <Plus className="h-4 w-4" />
          {t("runners.createRunner")}
        </Button>
        <Toggle
          pressed={showInactive}
          onPressedChange={setShowInactive}
          size="sm"
          aria-label={t("agents.showInactive")}
        >
          {t("agents.showInactive")}
        </Toggle>
      </div>
      {isError ? (
        // A fetch failure (e.g. the dev rate-limiter's 429) must NOT fall
        // through to AgentTable's empty state — that reads as an empty registry
        // and misleads a first-timer into re-creating runners. Distinct error +
        // retry instead; existing runners are untouched server-side.
        <EmptyState
          icon={AlertTriangle}
          title={t("runners.loadErrorTitle")}
          description={t("runners.loadErrorDescription")}
          action={
            <Button variant="outline" onClick={() => refetch()} className="gap-2">
              <RotateCcw className="h-4 w-4" />
              {t("runners.retry")}
            </Button>
          }
        />
      ) : (
        <>
          <AgentTable
            agents={agents ?? []}
            slug={slug}
            onCreate={() => setCreateOpen(true)}
            rolesByAgent={rolesByAgent}
          />

          {/* Demoted team management: the 20% case (multi-board team scoping,
              bulk role assignment). Per-runner role binding is the primary path
              (inline above + on runner detail). */}
          <section className="border-b border-border">
            <h2>
              <button
                type="button"
                onClick={() => setTeamsOpen((o) => !o)}
                aria-expanded={teamsOpen}
                aria-controls="runner-teams-section"
                className="flex min-h-[44px] w-full flex-wrap items-center gap-x-2.5 gap-y-0.5 py-2 text-left transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                {teamsOpen ? (
                  <ChevronDown className="h-4 w-4 text-ink-2" aria-hidden />
                ) : (
                  <ChevronRight className="h-4 w-4 text-ink-2" aria-hidden />
                )}
                <span className="font-display text-section font-semibold text-foreground">
                  {t("runners.teamsSection")}
                </span>
                <span className="text-small font-normal text-ink-2">{t("runners.teamsSectionHint")}</span>
              </button>
            </h2>
            {teamsOpen ? (
              <div id="runner-teams-section" className="pb-6 pt-2">
                <TeamPanel slug={slug} />
              </div>
            ) : null}
          </section>
        </>
      )}

      <LaunchRunnerWizard open={createOpen} onOpenChange={setCreateOpen} slug={slug} />
    </div>
  );
}
