// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { Link, useSearchParams } from "react-router-dom";
import { ChevronDown, RefreshCw } from "lucide-react";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { Button } from "@/components/ui/button";
import { formatDuration, formatExactDateTime, formatUsd, formatWhen } from "@/lib/format";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Figure, Row, RowList, SectionHeading, StatusLabel, type LampKind } from "@/components/signal";
import { EntityLink } from "@/components/shared/EntityLink";
import { CardRefs } from "./ExecutionInsights";
import { useExecutions } from "../hooks/useAgentMetrics";
import { usePipelineConfig } from "../hooks/usePipelineConfig";
import type { AgentMetric, ExecutionSummary } from "../api/agents";

interface ExecutionTimelineProps {
  slug: string;
  agents: AgentMetric[];
  defaultAgentId?: string;
  /** One level under the title of the page this timeline sits on. */
  headingLevel?: "h2" | "h3";
}

// Only what is running (live) and what failed take a state color; aborted and skipped
// executions never finished their work, which reads as an incomplete ring.
const STATUS_LAMP: Record<ExecutionSummary["status"], LampKind> = {
  completed: "done",
  failed: "failure",
  running: "live",
  started: "live",
  aborted: "idle",
  skipped: "idle",
};

// `inflight` is the backend's virtual started-or-running status: the same set the console's
// "in progress" figure counts, so its status sentence can link straight to this list. It is a
// filter, not a status the API returns, so its label lives outside `agents.executionStatus`.
const STATUS_FILTERS = ["inflight", "completed", "failed", "running", "started", "aborted"] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];

function isStatusFilter(value: string | null): value is StatusFilter {
  return value !== null && (STATUS_FILTERS as readonly string[]).includes(value);
}

function statusFilterLabelKey(status: StatusFilter) {
  return status === "inflight" ? "agents.executionFilter.inflight" : `agents.executionStatus.${status}`;
}

// Secondary controls sit above the row's stretched link so they stay their own targets.
const ABOVE_ROW_LINK = "relative z-10";
const DETAIL_CAPTION_CLASSES = "mb-1 text-xs font-semibold text-ink-2";

function agentNameById(agents: AgentMetric[], agentId: string): string {
  return agents.find((a) => a.agent_id === agentId)?.name ?? agentId.slice(0, 8);
}

function hasExpandableContent(execution: ExecutionSummary): boolean {
  return !!(
    execution.output_summary ||
    execution.cards_affected?.length ||
    execution.error_message ||
    execution.cost_usd != null ||
    execution.ship_warnings?.length
  );
}

function ExecutionRow({
  execution,
  agents,
  slug,
}: {
  execution: ExecutionSummary;
  agents: AgentMetric[];
  slug: string;
}) {
  const { t } = useTranslation();
  const [expanded, setExpanded] = useState(false);
  const detailsId = useId();
  const expandable = hasExpandableContent(execution);
  const detailPath = `/${slug}/runner/executions/${execution.id}`;

  return (
    <Row className="relative">
      <div className="grid gap-1 py-2.5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <Link
            to={detailPath}
            className="text-row font-semibold text-foreground after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
          >
            {execution.action}
          </Link>
          <span className={ABOVE_ROW_LINK}>
            <RichTooltip i18nKey="execution.status" side="top">
              <StatusLabel kind={STATUS_LAMP[execution.status]} className="text-small">
                {t(`agents.executionStatus.${execution.status}`)}
              </StatusLabel>
            </RichTooltip>
          </span>
          {execution.role && (
            <span className={ABOVE_ROW_LINK}>
              <RichTooltip i18nKey="execution.role" side="top">
                <span className="font-data text-xs text-ink-2">
                  {t(`teams.roles.${execution.role}`, { defaultValue: execution.role })}
                </span>
              </RichTooltip>
            </span>
          )}
          {execution.parent_execution_id && (
            <span className={`${ABOVE_ROW_LINK} flex items-center gap-1 text-xs text-ink-2`}>
              <RefreshCw className="h-3 w-3" aria-hidden />
              {t("agents.retryOf")}{" "}
              {/* The link is the tip's trigger, so the chip stays one tab stop. */}
              <RichTooltip i18nKey="execution.parentExecution" side="top">
                <EntityLink
                  type="execution"
                  id={execution.parent_execution_id}
                  slug={slug}
                  className="font-data text-foreground underline decoration-control underline-offset-4 hover:decoration-foreground"
                >
                  {execution.parent_execution_id.slice(0, 8)}
                </EntityLink>
              </RichTooltip>
            </span>
          )}
          {execution.ship_warnings?.length ? (
            <span className={ABOVE_ROW_LINK}>
              <RichTooltip i18nKey="execution.shipWarnings" side="top">
                <StatusLabel kind="waiting" className="text-small">
                  {t("agents.shipWarningsCount", { count: execution.ship_warnings.length })}
                </StatusLabel>
              </RichTooltip>
            </span>
          ) : null}
          <span className="ml-auto flex items-center gap-2">
            {execution.cost_usd != null && (
              <Figure className="text-figure text-ink-2">{formatUsd(execution.cost_usd)}</Figure>
            )}
            {expandable && (
              <button
                type="button"
                className={`${ABOVE_ROW_LINK} inline-grid size-[44px] place-items-center rounded-sm text-ink-2 hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring sm:size-[32px]`}
                onClick={() => setExpanded((value) => !value)}
                aria-expanded={expanded}
                aria-controls={detailsId}
                aria-label={t(expanded ? "agents.hideExecutionDetails" : "agents.showExecutionDetails", {
                  name: execution.action,
                })}
              >
                <ChevronDown
                  aria-hidden
                  className={`h-4 w-4 transition-transform duration-200 ease-out ${expanded ? "" : "-rotate-90"}`}
                />
              </button>
            )}
          </span>
        </div>

        <p className="text-small text-ink-2">
          <span className="font-medium text-foreground">{agentNameById(agents, execution.agent_id)}</span>
          {execution.input_summary ? <>: {execution.input_summary}</> : null}
        </p>

        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-xs text-ink-2">
          <time
            dateTime={execution.started_at}
            title={formatExactDateTime(execution.started_at)}
            className={`${ABOVE_ROW_LINK} tabular-nums`}
          >
            <span>{formatWhen(execution.started_at)}</span>
            <span className="sr-only">{formatExactDateTime(execution.started_at)}</span>
          </time>
          {execution.duration_seconds != null && (
            <Figure>{formatDuration(execution.duration_seconds)}</Figure>
          )}
          {execution.tool_calls_count > 0 && (
            <span>
              <Figure className="text-foreground">{execution.tool_calls_count}</Figure> {t("agents.toolCalls")}
            </span>
          )}
          {execution.tokens_used != null && (
            <span>
              <Figure className="text-foreground">{execution.tokens_used}</Figure> {t("agents.tokens")}
            </span>
          )}
          {execution.prompt_slug && (
            <span data-testid="execution-prompt-slot">
              {t("agents.executionPrompt")}:{" "}
              <code className="font-mono text-foreground">{execution.prompt_slug}</code>
            </span>
          )}
          {execution.provider && (
            <span data-testid="execution-provider-slot">
              {t("agents.executionProvider")}:{" "}
              <code className="font-mono text-foreground">{execution.provider}</code>
            </span>
          )}
          {execution.model && (
            <span data-testid="execution-model-slot">
              {t("agents.executionModel")}:{" "}
              <code className="font-mono text-foreground">{execution.model}</code>
            </span>
          )}
          {execution.cards_affected?.length ? (
            <span className={ABOVE_ROW_LINK}>
              <RichTooltip i18nKey="execution.cardsAffected" side="top">
                <span>
                  <Figure className="text-foreground">{execution.cards_affected.length}</Figure>{" "}
                  {t("agents.cardsAffectedCount", { count: execution.cards_affected.length })}
                </span>
              </RichTooltip>
            </span>
          ) : null}
        </div>
      </div>

      {expanded && (
        <div id={detailsId} className={`${ABOVE_ROW_LINK} space-y-3 border-t border-border pb-3 pt-3`}>
          {execution.error_message && (
            <div>
              <p className={DETAIL_CAPTION_CLASSES}>
                <StatusLabel kind="failure">{t("agents.errorDetails")}</StatusLabel>
              </p>
              <p className="whitespace-pre-wrap text-small text-foreground">{execution.error_message}</p>
            </div>
          )}

          {execution.output_summary && (
            <div>
              <p className={DETAIL_CAPTION_CLASSES}>{t("agents.outputSummary")}</p>
              <p className="whitespace-pre-wrap text-small leading-relaxed text-foreground">
                {execution.output_summary}
              </p>
            </div>
          )}

          {execution.ship_warnings?.length ? (
            <div>
              <p className={DETAIL_CAPTION_CLASSES}>
                <StatusLabel kind="waiting">{t("agents.shipWarnings")}</StatusLabel>
              </p>
              <ul className="list-disc space-y-1 pl-4 text-small text-foreground">
                {execution.ship_warnings.map((warning, idx) => (
                  <li key={idx} className="whitespace-pre-wrap">
                    {warning}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {execution.cards_affected?.length ? (
            <div>
              <p className={DETAIL_CAPTION_CLASSES}>{t("agents.cardsAffected")}</p>
              <div className="flex flex-wrap items-center gap-1.5">
                <CardRefs
                  cardIds={execution.cards_affected}
                  detail={execution.cards_affected_detail}
                  slug={slug}
                />
              </div>
            </div>
          ) : null}

          {execution.cost_usd != null && (
            <p className="text-small text-ink-2">
              {t("agents.costLabel")}: <Figure className="text-foreground">{formatUsd(execution.cost_usd)}</Figure>
            </p>
          )}

          <Link
            to={detailPath}
            className="inline-flex min-h-[44px] items-center rounded-sm text-small font-semibold text-foreground underline decoration-control decoration-1 underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            {t("executions.viewDetails")}
          </Link>
        </div>
      )}
    </Row>
  );
}

export function ExecutionTimeline({ slug, agents, defaultAgentId, headingLevel = "h2" }: ExecutionTimelineProps) {
  const { t } = useTranslation();
  const [searchParams, setSearchParams] = useSearchParams();
  const statusParam = searchParams.get("status");
  const statusFilter: StatusFilter | "all" = isStatusFilter(statusParam) ? statusParam : "all";
  const [agentFilter, setAgentFilter] = useState(defaultAgentId ?? "all");
  const [roleFilter, setRoleFilter] = useState("all");
  const { roles: FILTERABLE_ROLES } = usePipelineConfig(slug);

  // The status filter lives in the address so a status sentence clause can open this list already
  // filtered to exactly the executions it counts.
  function setStatusFilter(value: string) {
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value === "all") next.delete("status");
        else next.set("status", value);
        return next;
      },
      { replace: true },
    );
  }

  const filters = {
    ...(statusFilter !== "all" && { status: statusFilter }),
    ...(agentFilter !== "all" && { agent_id: agentFilter }),
  };

  const { data: executions, isLoading } = useExecutions(
    slug,
    Object.keys(filters).length > 0 ? filters : undefined,
  );

  const filteredExecutions = roleFilter === "all"
    ? executions
    : executions?.filter((e) => e.role === roleFilter);
  const filtersActive = statusFilter !== "all" || agentFilter !== (defaultAgentId ?? "all") || roleFilter !== "all";

  function clearFilters() {
    setStatusFilter("all");
    setAgentFilter(defaultAgentId ?? "all");
    setRoleFilter("all");
  }

  return (
    <section aria-labelledby="execution-timeline-title" className="space-y-1">
      <SectionHeading
        as={headingLevel}
        id="execution-timeline-title"
        title={t("agents.executionTimeline")}
        actions={
          <div className="flex flex-wrap gap-2">
            <Select value={statusFilter} onValueChange={setStatusFilter}>
              <SelectTrigger className="h-[36px] w-auto min-w-40 gap-2 text-small" aria-label={t("agents.executionFilterField.status")}>
                <SelectValue placeholder={t("agents.allStatuses")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("agents.allStatuses")}</SelectItem>
                {STATUS_FILTERS.map((status) => (
                  <SelectItem key={status} value={status}>
                    {t(statusFilterLabelKey(status))}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={agentFilter} onValueChange={setAgentFilter}>
              <SelectTrigger className="h-[36px] w-auto min-w-40 gap-2 text-small" aria-label={t("agents.executionFilterField.runner")}>
                <SelectValue placeholder={t("agents.allAgents")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("agents.allAgents")}</SelectItem>
                {agents.map((a) => (
                  <SelectItem key={a.agent_id} value={a.agent_id}>
                    {a.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>

            <Select value={roleFilter} onValueChange={setRoleFilter}>
              <SelectTrigger className="h-[36px] w-auto min-w-40 gap-2 text-small" aria-label={t("agents.executionFilterField.role")}>
                <SelectValue placeholder={t("agents.allRoles")} />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t("agents.allRoles")}</SelectItem>
                {FILTERABLE_ROLES.map((role) => (
                  <SelectItem key={role} value={role}>
                    {t(`teams.roles.${role}`, { defaultValue: role })}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        }
      />
      {isLoading ? (
        <div aria-busy="true" className="grid">
          {[0, 1, 2, 3].map((index) => (
            <div key={index} className="space-y-2 border-b border-border py-3">
              <Skeleton className="h-4 w-1/3" />
              <Skeleton className="h-3 w-2/3" />
            </div>
          ))}
        </div>
      ) : !filteredExecutions?.length ? (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 py-4">
          <p className="text-small text-ink-2">{t("agents.noExecutions")}</p>
          {filtersActive && (
            <Button variant="outline" size="sm" onClick={clearFilters}>
              {t("agents.clearExecutionFilters")}
            </Button>
          )}
        </div>
      ) : (
        <RowList role="list">
          {filteredExecutions.map((execution) => (
            <ExecutionRow
              key={execution.id}
              execution={execution}
              agents={agents}
              slug={slug}
            />
          ))}
        </RowList>
      )}
    </section>
  );
}
