// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { Link, useMatch, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ArrowLeft } from "lucide-react";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Skeleton } from "@/components/ui/skeleton";
import { PageHeader } from "@/components/layout/PageHeader";
import { SectionHeading, StatusLabel, TotalsLine, type LampKind } from "@/components/signal";
import { ToolInvocationList } from "@/features/agents/components/ToolInvocationList";
import { ExecutionInsights } from "@/features/agents/components/ExecutionInsights";
import { ExecutionPromptPanel } from "@/features/agents/components/ExecutionPromptPanel";
import { EntityLink } from "@/components/shared/EntityLink";
import { useExecution, useAgentMetrics } from "@/features/agents/hooks/useAgentMetrics";
import { useReceiptHistoryState } from "@/features/agents/hooks/useExecutionContextReceipts";
import { cn } from "@/lib/utils";
import { formatDuration, formatExactDateTime, formatUsd } from "@/lib/format";
import type { Execution } from "@/features/agents/api/agents";

type DetailTab = "overview" | "prompt";
const DETAIL_TABS: DetailTab[] = ["overview", "prompt"];

const STATUS_LAMP: Record<Execution["status"], LampKind> = {
  completed: "done",
  failed: "failure",
  running: "live",
  started: "live",
  aborted: "idle",
  skipped: "idle",
};

const QUIET_LINK =
  "inline-flex min-h-[44px] items-center gap-1.5 rounded-sm text-body font-semibold text-ink-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const INLINE_LINK =
  "rounded-sm font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";

export function ExecutionDetailPage() {
  const { slug = "", executionId = "" } = useParams();
  const { t } = useTranslation();
  const activityPath = `/${slug}/runner/activity`;

  const { data: execution, isLoading, isError } = useExecution(slug, executionId);
  const { data: agents } = useAgentMetrics(slug);
  const [activeTab, setActiveTab] = useState<DetailTab>("overview");
  const receiptHistory = useReceiptHistoryState(`${slug}/${executionId}`);
  const tabIdPrefix = useId();
  const tabRefs = useRef<Record<DetailTab, HTMLButtonElement | null>>({ overview: null, prompt: null });
  const inConsole = useMatch("/:slug/runner/*") !== null;
  const sectionLevel = inConsole ? 3 : 2;

  const agentName =
    agents?.find((a) => a.agent_id === execution?.agent_id)?.name ??
    execution?.agent_id.slice(0, 8) ??
    "";

  const backLink = (
    <Link to={activityPath} className={QUIET_LINK}>
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t("executions.backToTimeline")}
    </Link>
  );

  if (isLoading) {
    return (
      <div aria-busy="true" className="space-y-8">
        <div className="space-y-3">
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-8 w-72" />
          <Skeleton className="h-5 w-2/3" />
        </div>
        <Skeleton className="h-10 w-56" />
        <Skeleton className="h-64 w-full" />
      </div>
    );
  }

  if (isError || !execution) {
    return (
      <div className="space-y-4">
        {backLink}
        <p className="text-body text-ink-2">{t("common.notFound")}</p>
      </div>
    );
  }

  const runnerAndStart = (
    <>
      <Link to={`/${slug}/runner/runners/${execution.agent_id}`} className={INLINE_LINK}>
        {agentName}
      </Link>
      <span aria-hidden="true" className="text-muted-foreground">
        {" · "}
      </span>
      <time dateTime={execution.started_at} className="tabular-nums">
        {formatExactDateTime(execution.started_at, { seconds: true })}
      </time>
    </>
  );

  function selectTabFromKeyboard(event: KeyboardEvent<HTMLButtonElement>, current: DetailTab) {
    const index = DETAIL_TABS.indexOf(current);
    let next: DetailTab | undefined;
    if (event.key === "ArrowRight") next = DETAIL_TABS[(index + 1) % DETAIL_TABS.length];
    else if (event.key === "ArrowLeft") next = DETAIL_TABS[(index - 1 + DETAIL_TABS.length) % DETAIL_TABS.length];
    else if (event.key === "Home") next = DETAIL_TABS[0];
    else if (event.key === "End") next = DETAIL_TABS[DETAIL_TABS.length - 1];
    if (!next) return;
    event.preventDefault();
    setActiveTab(next);
    tabRefs.current[next]?.focus();
  }

  return (
    <div className="space-y-8">
      <div className="space-y-3">
        {backLink}
        {/* Inside the runner console the page's one h1 is the console's title, so the execution is
            a level-2 section; reached on its own it keeps its own page title. */}
        {inConsole ? (
          <div className="space-y-1">
            <SectionHeading as="h2" title={execution.action} className="border-b-0 pb-0" />
            <p className="text-small text-ink-2">{runnerAndStart}</p>
          </div>
        ) : (
          <PageHeader title={execution.action} description={runnerAndStart} />
        )}
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
          <RichTooltip i18nKey="execution.status" side="bottom">
            <StatusLabel kind={STATUS_LAMP[execution.status]} className="text-body">
              {t(`agents.executionStatus.${execution.status}`)}
            </StatusLabel>
          </RichTooltip>
          {/* A figure the runner never reported is left out rather than shown as a placeholder. */}
          <TotalsLine
            items={[
              ...(execution.duration_seconds != null
                ? [{ key: "duration", value: formatDuration(execution.duration_seconds), label: t("executions.duration") }]
                : []),
              { key: "toolCalls", value: execution.tool_calls_count, label: t("agents.toolCalls") },
              ...(execution.tokens_used != null
                ? [{ key: "tokens", value: execution.tokens_used, label: t("agents.tokens") }]
                : []),
              ...(execution.cost_usd != null
                ? [{ key: "cost", value: formatUsd(execution.cost_usd), label: t("agents.costLabel") }]
                : []),
            ]}
          />
        </div>
        <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-small">
          <MachineFact label={t("agents.executionPrompt")} value={execution.prompt_slug ?? "—"} />
          {execution.provider && <MachineFact label={t("agents.executionProvider")} value={execution.provider} />}
          <MachineFact label={t("agents.executionModel")} value={execution.model ?? "—"} />
        </dl>
      </div>

      <div role="tablist" aria-label={t("executions.detail")} className="flex gap-6 border-b border-border">
        {DETAIL_TABS.map((tab) => {
          const isActive = activeTab === tab;
          return (
            <button
              key={tab}
              ref={(node) => {
                tabRefs.current[tab] = node;
              }}
              id={`${tabIdPrefix}-tab-${tab}`}
              role="tab"
              type="button"
              aria-selected={isActive}
              aria-controls={`${tabIdPrefix}-panel-${tab}`}
              tabIndex={isActive ? 0 : -1}
              onClick={() => setActiveTab(tab)}
              onKeyDown={(event) => selectTabFromKeyboard(event, tab)}
              className={cn(
                "-mb-px min-h-[44px] border-b-2 px-0.5 text-body transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                isActive
                  ? "border-foreground font-bold text-foreground"
                  : "border-transparent font-medium text-ink-2 hover:text-foreground",
              )}
            >
              {t(`executions.tabs.${tab}`)}
            </button>
          );
        })}
      </div>

      {activeTab === "overview" && (
        <div
          role="tabpanel"
          id={`${tabIdPrefix}-panel-overview`}
          aria-labelledby={`${tabIdPrefix}-tab-overview`}
          className="space-y-10"
        >
          <ExecutionInsights execution={execution} slug={slug} headingLevel={inConsole ? "h3" : "h2"} />

          <section aria-labelledby={`${tabIdPrefix}-tools`} className="space-y-3">
            <SectionHeading
              as={inConsole ? "h3" : "h2"}
              id={`${tabIdPrefix}-tools`}
              title={
                <RichTooltip i18nKey="execution.toolInvocations" side="bottom">
                  <span>{t("executions.toolInvocations")}</span>
                </RichTooltip>
              }
              count={execution.tool_invocations.length > 0 ? execution.tool_invocations.length : undefined}
            />
            {execution.cards_affected_detail.length > 0 && (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-small">
                <span className="text-xs font-semibold text-ink-2">{t("agents.workingCard")}</span>
                {execution.cards_affected_detail.map((ref) => (
                  <EntityLink
                    key={ref.id}
                    type="card"
                    id={ref.id}
                    boardId={ref.board_id ?? undefined}
                    slug={slug}
                    className={INLINE_LINK}
                  >
                    {ref.title}
                  </EntityLink>
                ))}
                {execution.role ? <span className="font-data text-xs text-ink-2">{execution.role}</span> : null}
              </div>
            )}
            <ToolInvocationList invocations={execution.tool_invocations} />
          </section>
        </div>
      )}

      {activeTab === "prompt" && (
        <div
          role="tabpanel"
          id={`${tabIdPrefix}-panel-prompt`}
          aria-labelledby={`${tabIdPrefix}-tab-prompt`}
          className="space-y-4"
        >
          <ExecutionPromptPanel
            slug={slug}
            execution={execution}
            history={receiptHistory}
            sectionLevel={sectionLevel}
          />
        </div>
      )}
    </div>
  );
}

function MachineFact({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline gap-2">
      <dt className="text-xs font-semibold text-ink-2">{label}</dt>
      <dd>
        <code className="font-mono text-xs text-foreground">{value}</code>
      </dd>
    </div>
  );
}
