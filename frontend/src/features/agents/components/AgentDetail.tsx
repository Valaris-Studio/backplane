// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useMatch } from "react-router-dom";
import { toast } from "sonner";
import { ArrowLeft, Download, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/layout/PageHeader";
import { SectionHeading, StatusLabel, TotalsLine, type LampKind } from "@/components/signal";
import { AgentConfigPanel } from "./AgentConfigPanel";
import { BudgetPanel } from "./BudgetPanel";
import { DangerZoneCard } from "./DangerZoneCard";
import { RunnerRoleBindingCard } from "./RunnerRoleBindingCard";
import { RunnerLaunchPanel } from "./onboarding/RunnerLaunchPanel";
import { AdvancedSection } from "./AdvancedSection";
import { ExecutionTimeline } from "./ExecutionTimeline";
import { PausedBadge } from "./PausedBadge";
import { PauseToggle } from "./PauseToggle";
import {
  useAgentDetail,
  useAgentMetrics,
  usePollAgent,
  useUpdateAgent,
} from "../hooks/useAgentMetrics";
import { downloadAgentConfigBundle } from "../utils/exportConfig";
import { formatDuration, formatExactDateTime, formatPercentage, formatWhen } from "@/lib/format";
import { resolvePipelineValidationMessage } from "@/lib/localized-errors";
import type { AgentMetric } from "../api/agents";

interface AgentDetailProps {
  slug: string;
  agentId: string;
}

const BACK_LINK =
  "inline-flex min-h-[44px] items-center gap-1.5 rounded-sm text-body font-semibold text-ink-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

function BackToRunners({ slug }: { slug: string }) {
  const { t } = useTranslation();
  return (
    <Link to={`/${slug}/runner/runners`} className={BACK_LINK}>
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t("runnerTabs.runners")}
    </Link>
  );
}

export function AgentDetail({ slug, agentId }: AgentDetailProps) {
  const { t } = useTranslation();
  const { data: agents, isLoading, isError } = useAgentMetrics(slug);
  // Pause state lives on AgentRead (full agent row), not on the metrics
  // projection: fetch the detail to read is_paused. The hook is already
  // wired to invalidate on `agent.*` WS events.
  const { data: agentDetail } = useAgentDetail(agentId);
  const isPaused = agentDetail?.is_paused ?? false;
  // Inside the runner console the page's one h1 is the console's title: the runner is a level-2
  // section and its parts sit at level 3. Reached on its own the runner keeps its own page title.
  const inConsole = useMatch("/:slug/runner/*") !== null;
  const sectionLevel = inConsole ? "h3" : "h2";

  const agent = agents?.find((a) => a.agent_id === agentId);

  if (isLoading) {
    return <AgentDetailSkeleton />;
  }

  if (isError) {
    return (
      <div className="space-y-4">
        <BackToRunners slug={slug} />
        <p role="alert" className="text-body text-failure">{t("common.loadError")}</p>
      </div>
    );
  }

  if (!agent) {
    return (
      <div className="space-y-4">
        <BackToRunners slug={slug} />
        <p className="text-body text-ink-2">{t("agents.notFound")}</p>
      </div>
    );
  }

  const successRate =
    agent.total_executions > 0
      ? formatPercentage(
          agent.completed_executions / agent.total_executions,
          { minimumFractionDigits: 1, maximumFractionDigits: 1 },
        )
      : formatPercentage(0);

  const handleExportConfig = async () => {
    try {
      await downloadAgentConfigBundle(agentId, agent.name);
    } catch {
      toast.error(t("agents.configSaveError"));
    }
  };

  const runnerTitle = (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      {agent.name}
      {isPaused && <PausedBadge />}
    </span>
  );
  const runnerDescription = t("agents.runnerDescription", { type: t(`agents.types.${agent.agent_type}`) });
  const runnerActions = (
    <div className="flex flex-wrap items-center gap-2">
      <PauseToggle slug={slug} agentId={agentId} isPaused={isPaused} />
      <Button variant="outline" size="sm" onClick={handleExportConfig}>
        <Download className="mr-1.5 h-3.5 w-3.5" />
        {t("agents.exportConfig")}
      </Button>
    </div>
  );

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <BackToRunners slug={slug} />
        {inConsole ? (
          <div className="space-y-1">
            <SectionHeading as="h2" title={runnerTitle} actions={runnerActions} className="border-b-0 pb-0" />
            <p className="text-small text-ink-2">{runnerDescription}</p>
          </div>
        ) : (
          <PageHeader title={runnerTitle} description={runnerDescription} actions={runnerActions} />
        )}
        <TotalsLine
          items={[
            {
              key: "executions",
              value: agent.total_executions,
              label: t("runnerOverview.totals.executions", { count: agent.total_executions }),
            },
            { key: "success", value: successRate, label: t("runnerOverview.totals.succeeded") },
            {
              key: "completed",
              value: agent.completed_executions,
              label: t("runnerOverview.totals.completed", { count: agent.completed_executions }),
            },
            {
              key: "failed",
              value: agent.failed_executions,
              label: t("runnerOverview.totals.failed", { count: agent.failed_executions }),
            },
            {
              key: "duration",
              value: formatDuration(agent.avg_duration_seconds ?? 0),
              label: t("runnerOverview.totals.averageDuration"),
            },
            {
              key: "tokens",
              value: agent.total_tokens_used,
              label: t("runnerOverview.totals.tokens", { count: agent.total_tokens_used }),
            },
          ]}
        />
      </div>

      <ScopeMismatchBanner agentId={agentId} slug={slug} />

      <HealthSection agent={agent} agentId={agentId} slug={slug} headingLevel={sectionLevel} />

      <RunnerRoleBindingCard slug={slug} agentId={agentId} agentName={agent.name} headingLevel={sectionLevel} />

      <section aria-labelledby="runner-launch-panel" className="space-y-3">
        <SectionHeading as={sectionLevel} id="runner-launch-panel" title={t("runner.launchPanel.title")} />
        <RunnerLaunchPanel slug={slug} agentId={agentId} agentName={agent.name} />
      </section>

      <ExecutionTimeline
        slug={slug}
        agents={agents ?? []}
        defaultAgentId={agentId}
        headingLevel={sectionLevel}
      />

      {/* Progressive disclosure: rate limits, budget, scope, and key rotation
          are power-user knobs touched rarely, collapsed by default so the
          operational view (health, roles, activity) stays focused. */}
      <AdvancedSection
        title={t("agents.advancedSettings")}
        hint={t("agents.advancedSettingsHint")}
      >
        <AgentConfigPanel agent={agent} agentId={agentId} slug={slug} />
        <BudgetPanel agentId={agentId} slug={slug} />
        <DangerZoneCard
          slug={slug}
          agentId={agentId}
          agentName={agent.name}
          lastKeyRotatedAt={agent.last_key_rotated_at}
        />
      </AdvancedSection>
    </div>
  );
}

function ScopeMismatchBanner({
  agentId,
  slug,
}: {
  agentId: string;
  slug: string;
}) {
  const { t } = useTranslation();
  const { data: detail } = useAgentDetail(agentId);
  const updateAgent = useUpdateAgent(slug);

  // Null allowed_workspaces = unrestricted → no mismatch.
  const allowed = detail?.allowed_workspaces;
  if (!detail || allowed == null) return null;
  if (allowed.includes(slug)) return null;

  const handleAdd = () => {
    updateAgent.mutate({
      agentId,
      data: { allowed_workspaces: [...allowed, slug] },
    });
  };

  return (
    <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-y border-border py-3">
      <div className="min-w-0 space-y-1">
        <StatusLabel kind="waiting" className="text-body">
          {t("agents.scopeMismatchTitle")}
        </StatusLabel>
        <p className="text-small text-ink-2">
          {t("agents.scopeMismatchDescription", { workspace: slug })}
        </p>
      </div>
      <Button
        size="sm"
        variant="outline"
        onClick={handleAdd}
        disabled={updateAgent.isPending}
      >
        {t("agents.addToWorkspace")}
      </Button>
    </div>
  );
}

function HealthSection({
  agent,
  agentId,
  slug,
  headingLevel,
}: {
  agent: AgentMetric;
  agentId: string;
  slug: string;
  headingLevel: "h2" | "h3";
}) {
  const { t, i18n } = useTranslation();
  const pollMutation = usePollAgent(slug);

  // Card 7a91173e: server `liveness` is the single source of truth for
  // online/offline (it owns the heartbeat thresholds and promotes a runner
  // with an in-flight execution to alive). The old client-side 5-minute TTL
  // over last_seen_at could disagree with the runners table about the same
  // runner, in both directions.
  const online = agent.liveness !== "offline";
  // Stale (silent 90s–600s) keeps the page usable (poll still allowed) but
  // reads as a late heartbeat: the same degraded treatment as the runners
  // table and the board status bar.
  const stale = agent.liveness === "stale";
  const waitingToConnect = agent.last_seen_at === null;

  let connection: { kind: LampKind; word: string };
  if (stale) connection = { kind: "overdue", word: t("agents.liveness.stale") };
  else if (online && agent.health_status === "working") connection = { kind: "live", word: t("agents.working") };
  else if (online) connection = { kind: "idle", word: t(`agents.${agent.health_status ?? "idle"}`) };
  else if (waitingToConnect) connection = { kind: "idle", word: t("agents.waitingToConnect") };
  else connection = { kind: "idle", word: t("agents.offline") };

  const handlePollNow = () => {
    pollMutation.mutate(agentId, {
      onSuccess: () => toast.success(t("agents.pollTriggered")),
      onError: () => toast.error(t("agents.pollFailed")),
    });
  };

  return (
    <section aria-labelledby="runner-health" className="space-y-3">
      <SectionHeading
        as={headingLevel}
        id="runner-health"
        title={t("agents.health")}
        actions={
          <>
            <StatusLabel kind={connection.kind}>{connection.word}</StatusLabel>
            <Button
              variant="outline"
              size="sm"
              onClick={handlePollNow}
              disabled={!online || pollMutation.isPending}
            >
              <RefreshCw className={`mr-1.5 h-3.5 w-3.5 ${pollMutation.isPending ? "animate-spin" : ""}`} />
              {t("agents.pollNow")}
            </Button>
          </>
        }
      />
      <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2 lg:grid-cols-3">
        <HealthField label={t("agents.version")} value={agent.health_version} machineValue />
        <HealthField
          label={t("agents.uptime")}
          value={
            agent.health_uptime_seconds != null
              ? formatUptime(agent.health_uptime_seconds)
              : null
          }
          machineValue
        />
        <HealthField
          label={t("agents.cardsProcessed")}
          value={agent.health_cards_processed?.toString()}
          machineValue
        />
        <HealthField
          label={t("agents.cardsFailed")}
          value={agent.health_cards_failed?.toString()}
          machineValue
        />
        <HealthField label={t("agents.lastError")} value={agent.health_last_error} />
        <HealthField
          label={t("agents.lastErrorAt")}
          value={
            agent.health_last_error_at ? (
              <time
                dateTime={agent.health_last_error_at}
                title={formatExactDateTime(agent.health_last_error_at, { seconds: true })}
              >
                <span>{formatWhen(agent.health_last_error_at)}</span>
                <span className="sr-only"> {formatExactDateTime(agent.health_last_error_at, { seconds: true })}</span>
              </time>
            ) : null
          }
        />
      </dl>
      {agent.health_config_errors && agent.health_config_errors.length > 0 && (
        <div className="space-y-2 border-t border-border pt-3">
          <StatusLabel kind="failure" className="text-body">
            {t("agents.configErrors")}
          </StatusLabel>
          <ul role="list" className="space-y-1.5">
            {agent.health_config_errors.map((err, i) => (
              <li key={i} className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 text-small text-ink-2">
                <span className="font-data text-xs text-foreground">{err.code}</span>
                <span>
                  {resolvePipelineValidationMessage(
                    {
                      code: err.code,
                      field: err.stage ?? "",
                      params: err.params,
                    },
                    t,
                    i18n,
                  )}
                  {err.stage && (
                    <code className="ml-1.5 font-mono text-xs text-foreground">{err.stage}</code>
                  )}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

function HealthField({
  label,
  value,
  machineValue = false,
}: {
  label: string;
  value: ReactNode;
  machineValue?: boolean;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-xs font-semibold text-ink-2">{label}</dt>
      <dd
        className={
          machineValue
            ? "truncate font-data text-figure text-foreground"
            : "break-words text-body text-foreground"
        }
      >
        {value ?? "—"}
      </dd>
    </div>
  );
}

function formatUptime(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function AgentDetailSkeleton() {
  return (
    <div aria-busy="true" className="space-y-8">
      <div className="space-y-3">
        <Skeleton className="h-4 w-24" />
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-5 w-3/4" />
      </div>
      <Skeleton className="h-32 w-full" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}
