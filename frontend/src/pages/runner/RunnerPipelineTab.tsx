// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { GitBranch, Diamond, OctagonMinus, SlidersHorizontal, FileText, ListTree } from "lucide-react";
import { cn } from "@/lib/utils";
import { buttonVariants } from "@/components/ui/button";
import { Lamp } from "@/components/signal";
import { Skeleton } from "@/components/ui/skeleton";
import { LifecyclePipelineBuilderPage } from "@/features/agents/components/pipeline-builder/LifecyclePipelineBuilderPage";
import { PipelineCanvas } from "@/features/agents/components/pipeline-canvas/PipelineCanvas";
import { PipelineTreeView } from "@/features/agents/components/pipeline-tree/PipelineTreeView";
import { useLifecycleDraft } from "@/features/agents/hooks/useLifecycleDraft";
import { useWorkspaceConfig } from "@/features/agents/hooks/useWorkspaceConfig";
import { LaunchRunnerWizard } from "@/features/agents/components/onboarding/LaunchRunnerWizard";
import { RunnerLaunchDialog } from "@/features/agents/components/onboarding/RunnerLaunchDialog";
import { useAgentMetrics } from "@/features/agents/hooks/useAgentMetrics";
import {
  type AdvancedView,
  readAdvancedView,
  writeAdvancedView,
} from "./pipelineViewPreference";

type View = "graph" | "advanced";

// Runner Console → Pipeline tab. The CANVAS is the primary surface: it shows
// every runner with its registered roles (roles never wired to each other — the
// runtime is signal-keyed), each role drilling into its own truthful lifecycle,
// and it is EDITABLE in place (add/remove roles, edit steps/prompts, rebind
// runners). The raw lifecycle DSL form is the "Advanced" escape hatch. Both
// views share ONE draft instance, so switching never loses edits.
export function RunnerPipelineTab({ slug: slugProp }: { slug?: string } = {}) {
  const params = useParams();
  const slug = slugProp ?? params.slug ?? "";
  const { t } = useTranslation();
  // A ?role= deep link names a TREE node, so it lands directly on the tree —
  // overriding both the graph landing view and a stored form preference for
  // that visit, without rewriting the preference the operator set deliberately.
  const [searchParams] = useSearchParams();
  const deepLinksToTree = searchParams.get("role") !== null;
  const [view, setView] = useState<View>(deepLinksToTree ? "advanced" : "graph");
  const [storedAdvancedView, setStoredAdvancedView] = useState<AdvancedView>(
    () => readAdvancedView(),
  );
  const advancedView: AdvancedView = deepLinksToTree ? "tree" : storedAdvancedView;

  const chooseAdvancedView = useCallback((next: AdvancedView) => {
    setStoredAdvancedView(next);
    writeAdvancedView(next);
  }, []);
  // Create-new-runner wizard: opened via a null agentId — from a runner lane's
  // rocket with no runner yet, or the BindRoleDialog's "Create runner" escape
  // when an unbound role has no active runner to bind.
  const [createOpen, setCreateOpen] = useState(false);
  // Launch-THIS-runner dialog: opened by a runner lane's rocket (real agentId).
  const [launchAgentId, setLaunchAgentId] = useState<string | null>(null);
  const draft = useLifecycleDraft(slug);
  const { data: agents } = useAgentMetrics(slug);
  // Scheduling is not part of the editable draft (only stages are), so the tree
  // reads it from the same cached config query useLifecycleDraft already holds
  // open — a cache hit, not a second fetch.
  const { data: workspaceConfig } = useWorkspaceConfig(slug);

  const launchAgent = agents?.find((a) => a.agent_id === launchAgentId);

  const handleLaunch = (agentId: string | null) => {
    if (agentId) setLaunchAgentId(agentId);
    else setCreateOpen(true);
  };

  return (
    <div className="flex h-full flex-col gap-[14px]">
      <div className="flex flex-wrap items-center justify-between gap-x-[16px] gap-y-[8px]">
        <SegmentedToggle view={view} onChange={setView} />
        <div className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px]">
          {view === "graph" ? (
            <GraphLegend />
          ) : (
            <AdvancedViewFallback view={advancedView} onChange={chooseAdvancedView} />
          )}
          {/* The prompts page has no console tab of its own — this is the
              discoverable way in (LLM steps also deep-link per stage). */}
          <Link
            to={`/${slug}/runner/prompts`}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            <FileText aria-hidden />
            {t("pipelineGraph.managePrompts")}
          </Link>
        </div>
      </div>
      {view === "advanced" ? (
        advancedView === "form" ? (
          <LifecyclePipelineBuilderPage draft={draft} />
        ) : draft.loading ? (
          <Skeleton className="h-[28rem] flex-1 rounded-[var(--radius-cap)]" />
        ) : (
          <PipelineTreeView
            draft={draft}
            workspaceSlug={slug}
            scheduling={
              workspaceConfig?.pipeline_config?.scheduling ?? {
                priority_order: [],
                mode: "priority",
              }
            }
          />
        )
      ) : draft.loading ? (
        <Skeleton className="h-[28rem] flex-1 rounded-[var(--radius-cap)]" />
      ) : (
        <div className="flex min-h-[28rem] flex-1 flex-col">
          <PipelineCanvas slug={slug} draft={draft} onLaunchRunner={handleLaunch} />
        </div>
      )}
      <LaunchRunnerWizard slug={slug} open={createOpen} onOpenChange={setCreateOpen} />
      {launchAgent ? (
        <RunnerLaunchDialog
          slug={slug}
          agentId={launchAgent.agent_id}
          agentName={launchAgent.name}
          open
          onOpenChange={(o) => (o ? undefined : setLaunchAgentId(null))}
        />
      ) : null}
    </div>
  );
}

// Selection reads by weight plus a 3:1 boundary, never by a change of hue alone.
const SEGMENT =
  "inline-flex h-[30px] items-center gap-[6px] rounded-[var(--radius-cap)] px-[10px] text-[13px] transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px] [&_svg]:size-[14px]";
const SEGMENT_ON = "bg-surface-1 font-bold text-foreground ring-1 ring-inset ring-control";
const SEGMENT_OFF = "font-medium text-ink-2 hover:bg-surface-1 hover:text-foreground";

function SegmentedToggle({ view, onChange }: { view: View; onChange: (v: View) => void }) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t("pipelineGraph.viewLabel")} className="inline-flex gap-[2px]">
      <button
        type="button"
        onClick={() => onChange("graph")}
        className={cn(SEGMENT, view === "graph" ? SEGMENT_ON : SEGMENT_OFF)}
        aria-pressed={view === "graph"}
      >
        <GitBranch aria-hidden />
        {t("pipelineGraph.viewGraph")}
      </button>
      <button
        type="button"
        onClick={() => onChange("advanced")}
        className={cn(SEGMENT, view === "advanced" ? SEGMENT_ON : SEGMENT_OFF)}
        aria-pressed={view === "advanced"}
      >
        <SlidersHorizontal aria-hidden />
        {t("pipelineGraph.viewAdvanced")}
      </button>
    </div>
  );
}

// The tree IS the advanced editor now; the legacy nested form is a deliberately
// secondary escape hatch kept while the tree earns trust. Rendered as plain
// links rather than a second segmented control so it reads as an aside to the
// primary Graph/Advanced choice, not a peer of it.
function AdvancedViewFallback({
  view,
  onChange,
}: {
  view: AdvancedView;
  onChange: (v: AdvancedView) => void;
}) {
  const { t } = useTranslation();
  // Quieter than the Graph/Advanced choice on purpose: the chosen option is
  // marked by weight and a control-ink underline instead of a filled segment.
  const base =
    "inline-flex min-h-[30px] items-center gap-[6px] rounded-[var(--radius-cap)] px-[4px] text-small underline-offset-[6px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px] [&_svg]:size-[14px]";
  const on = "font-bold text-foreground underline decoration-control decoration-2";
  const off = "font-medium text-ink-2 hover:text-foreground";
  return (
    <div role="group" aria-label={t("pipelineGraph.advancedViewLabel")} className="flex items-center gap-[12px]">
      <button
        type="button"
        data-testid="advanced-view-tree"
        onClick={() => onChange("tree")}
        aria-pressed={view === "tree"}
        className={cn(base, view === "tree" ? on : off)}
      >
        <ListTree aria-hidden />
        {t("pipelineGraph.viewTree")}
      </button>
      <button
        type="button"
        data-testid="advanced-view-legacy-form"
        onClick={() => onChange("form")}
        aria-pressed={view === "form"}
        className={cn(base, view === "form" ? on : off)}
      >
        <SlidersHorizontal aria-hidden />
        {t("pipelineGraph.viewLegacyForm")}
      </button>
    </div>
  );
}

// The same marks the step nodes draw: categories (decision, terminal) in ink,
// states (a dead end stops a card; a missing fallback waits on a person) as lamps.
function GraphLegend() {
  const { t } = useTranslation();
  return (
    <ul
      role="list"
      aria-label={t("pipelineGraph.legendTitle")}
      className="flex flex-wrap items-center gap-x-[16px] gap-y-[4px] text-fine text-ink-2"
    >
      <li className="inline-flex items-center gap-[6px]">
        <Diamond className="size-[12px]" aria-hidden />
        {t("pipelineGraph.legendDecision")}
      </li>
      <li className="inline-flex items-center gap-[6px]">
        <OctagonMinus className="size-[12px]" aria-hidden />
        {t("pipelineGraph.legendTerminal")}
      </li>
      <li className="inline-flex items-center gap-[6px]">
        <Lamp kind="failure" />
        {t("pipelineGraph.legendStrand")}
      </li>
      <li className="inline-flex items-center gap-[6px]">
        <Lamp kind="waiting" />
        {t("pipelineGraph.legendFailureGap")}
      </li>
    </ul>
  );
}
