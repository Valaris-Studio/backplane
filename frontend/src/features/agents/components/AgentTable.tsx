// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { AlertTriangle, Bot, Download, Plus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { EntityLink } from "@/components/shared/EntityLink";
import { EmptyState } from "@/components/layout/EmptyState";
import { Figure, StatusLabel, TotalsLine, type LampKind } from "@/components/signal";
import { AgentLifecycleMenu } from "./AgentLifecycleMenu";
import { formatDuration, formatPercentage } from "@/lib/format";
import { downloadAgentConfigBundle } from "../utils/exportConfig";
import type { AgentMetric } from "../api/agents";

// null last_seen_at = never heartbeated. For freshly-created runners this is
// the "waiting to connect" window: distinguish it from an offline runner,
// which has heartbeated at some point and then went quiet.
//
// Card 7a91173e: online/offline comes from the server's `liveness` column, not
// from a client-side TTL over last_seen_at. The server owns the thresholds AND
// promotes a runner with an in-flight execution to alive, so a client fork
// could only ever disagree with the runner detail page about the same runner.
function agentStatus(agent: AgentMetric): { label: string; lamp: LampKind; detail: string | null } {
  if (agent.last_seen_at === null) {
    return { label: "waitingToConnect", lamp: "idle", detail: null };
  }
  if (agent.liveness === "offline") {
    return { label: "offline", lamp: "idle", detail: null };
  }
  // Stale (90s–600s silent) renders as its own degraded state instead of
  // falling through to health_status: otherwise a runner quiet for 5 minutes
  // would read "idle"/"working", hiding exactly the degradation the status
  // bar surfaces. Its heartbeat is late, so it takes the overdue lamp.
  if (agent.liveness === "stale") {
    return { label: "liveness.stale", lamp: "overdue", detail: null };
  }
  switch (agent.health_status) {
    case "working":
      return {
        label: "working",
        lamp: "live",
        detail: agent.health_current_card_id
          ? agent.health_current_card_id.length > 8
            ? agent.health_current_card_id.slice(0, 8) + "\u2026"
            : agent.health_current_card_id
          : null,
      };
    case "draining":
      return { label: "draining", lamp: "idle", detail: null };
    case "idle":
    default:
      return { label: "idle", lamp: "idle", detail: null };
  }
}

function formatUptime(seconds: number | null): string {
  if (!seconds) return "\u2014";
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

const HEADER_CELL = "px-3 py-2 text-left text-xs font-semibold text-ink-2";
const NUMBER_HEADER = "px-2 py-2 text-right text-xs font-semibold text-ink-2";
const NUMBER_CELL = "px-2 py-2.5 text-right text-figure text-ink-2";
// Secondary controls sit above the row's stretched link so they stay their own targets.
const ABOVE_ROW_LINK = "relative z-10";

function cnHeader(extra: string) {
  return `${HEADER_CELL} ${extra}`;
}

interface AgentTableProps {
  agents: AgentMetric[];
  slug: string;
  onCreate?: () => void;
  // agent_id → the roles it may take, aggregated across team memberships.
  // Optional: when absent (e.g. legacy mounts), the roles summary is hidden.
  rolesByAgent?: Record<string, string[]>;
}

export function AgentTable({ agents, slug, onCreate, rolesByAgent }: AgentTableProps) {
  const { t } = useTranslation();

  const handleExport = async (agent: AgentMetric) => {
    try {
      await downloadAgentConfigBundle(agent.agent_id, agent.name);
    } catch {
      toast.error(t("agents.configSaveError"));
    }
  };

  if (!agents.length) {
    return (
      <EmptyState
        icon={Bot}
        title={t("agents.title")}
        description={
          <>
            {t("agents.noAgents")}
            <span className="mt-2 block text-small text-muted-foreground">
              {t("agents.emptyStateExplainer")}
            </span>
          </>
        }
        action={
          onCreate ? (
            <Button onClick={onCreate} className="gap-2">
              <Plus className="h-4 w-4" />
              {t("agents.createFirstRunner")}
            </Button>
          ) : undefined
        }
      />
    );
  }

  return (
    <div className="overflow-x-auto">
      {/* Laid out as a grid with subgrid rows: a grid row is a containing block in every engine,
          so each row's stretched link stays inside its row (a <tr> is not one in WebKit). The
          table roles are stated because the display change would otherwise drop them.
          Below 1280px (where nine columns leave the runner's name too narrow beside the expanded
          sidebar) a row is two lines: name and actions, then connection and figures at full width. */}
      <table
        role="table"
        className="grid w-full grid-cols-[minmax(0,1fr)_auto] text-body xl:grid-cols-[minmax(10rem,1.6fr)_minmax(8rem,1.2fr)_repeat(6,auto)_auto]"
      >
        <thead role="rowgroup" className="contents">
          <tr role="row" className="col-span-full grid grid-cols-subgrid border-b border-rule-strong">
            <th role="columnheader" scope="col" className={HEADER_CELL}>{t("agents.name")}</th>
            <th role="columnheader" scope="col" className={cnHeader("max-xl:sr-only")}>
              <RichTooltip i18nKey="runners.table.status" side="bottom">
                <span>{t("agents.connection")}</span>
              </RichTooltip>
            </th>
            <th role="columnheader" scope="col" className={cnHeader("hidden xl:block")}>
              <RichTooltip i18nKey="runners.metrics.successRate" side="bottom">
                <span>{t("agents.status")}</span>
              </RichTooltip>
            </th>
            <th role="columnheader" scope="col" className={`${NUMBER_HEADER} hidden xl:block`}>{t("agents.executions")}</th>
            <th role="columnheader" scope="col" className={`${NUMBER_HEADER} hidden xl:block`}>{t("agents.completed")}</th>
            <th role="columnheader" scope="col" className={`${NUMBER_HEADER} hidden xl:block`}>{t("agents.failed")}</th>
            <th role="columnheader" scope="col" className={`${NUMBER_HEADER} hidden xl:block`}>
              <RichTooltip i18nKey="runners.metrics.avgDuration" side="bottom">
                <span>{t("agents.avgDuration")}</span>
              </RichTooltip>
            </th>
            <th role="columnheader" scope="col" className={`${NUMBER_HEADER} hidden xl:block`}>{t("agents.totalTokens")}</th>
            <th role="columnheader" scope="col" className={NUMBER_HEADER}>{t("agents.actions")}</th>
          </tr>
        </thead>
        <tbody role="rowgroup" className="contents">
          {agents.map((agent) => {
            const successRateRatio =
              agent.total_executions > 0
                ? agent.completed_executions / agent.total_executions
                : 0;
            const successRate = formatPercentage(
              successRateRatio,
              agent.total_executions > 0
                ? { minimumFractionDigits: 1, maximumFractionDigits: 1 }
                : undefined,
            );

            const status = agentStatus(agent);
            const hasHealth = agent.health_version || agent.health_uptime_seconds != null || agent.health_cards_processed != null;
            const configErrors = agent.health_config_errors ?? [];

            return (
              <tr
                key={agent.agent_id}
                role="row"
                className="relative col-span-full grid min-h-[44px] grid-cols-subgrid border-b border-border transition-colors duration-150 ease-out hover:bg-surface-1 has-[:focus-visible]:bg-surface-1"
              >
                <td role="cell" className="min-w-0 px-3 py-2.5">
                  <Link
                    to={`/${slug}/runner/runners/${agent.agent_id}`}
                    className="text-row font-semibold text-foreground after:absolute after:inset-0 after:content-[''] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
                  >
                    {agent.name}
                  </Link>
                  <span className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-small">
                    {!agent.is_active && <StatusLabel kind="idle">{t("agents.inactive")}</StatusLabel>}
                    {agent.is_active && agent.is_paused && (
                      <StatusLabel kind="waiting">{t("agents.paused")}</StatusLabel>
                    )}
                    {configErrors.length > 0 && (
                      <span className={ABOVE_ROW_LINK}>
                        <RichTooltip summary={configErrors.map((c) => c.message).join("; ")} side="top">
                          <StatusLabel kind="failure">{t("runners.table.configErrorBadge")}</StatusLabel>
                        </RichTooltip>
                      </span>
                    )}
                  </span>
                  {rolesByAgent ? <RolesSummary roles={rolesByAgent[agent.agent_id]} /> : null}
                </td>
                <td role="cell" className="min-w-0 px-3 py-2.5 max-xl:col-span-full max-xl:pt-0">
                  <div className="flex flex-col gap-0.5">
                    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-0.5 text-small">
                      <StatusLabel kind={status.lamp}>{t(`agents.${status.label}`)}</StatusLabel>
                      {status.detail &&
                        (agent.health_current_card_id && agent.health_current_board_id ? (
                          <EntityLink
                            type="card"
                            id={agent.health_current_card_id}
                            boardId={agent.health_current_board_id}
                            slug={slug}
                            className={`${ABOVE_ROW_LINK} font-data text-xs text-foreground underline decoration-control underline-offset-4 hover:decoration-foreground`}
                          >
                            {status.detail}
                          </EntityLink>
                        ) : (
                          <span className="font-data text-xs text-ink-2">{status.detail}</span>
                        ))}
                      {agent.health_last_error && (
                        <span className={ABOVE_ROW_LINK}>
                          <RichTooltip
                            i18nKey="runners.table.healthLastError"
                            summary={agent.health_last_error}
                            side="top"
                          >
                            <AlertTriangle
                              className="h-3.5 w-3.5 text-failure"
                              aria-label={agent.health_last_error}
                            />
                          </RichTooltip>
                        </span>
                      )}
                    </span>
                    {hasHealth && (
                      <span className="font-data text-xs leading-tight text-muted-foreground">
                        {agent.health_version && <span>v{agent.health_version}</span>}
                        {agent.health_uptime_seconds != null && (
                          <span>{agent.health_version ? " \u00b7 " : ""}{formatUptime(agent.health_uptime_seconds)}</span>
                        )}
                        {agent.health_cards_processed != null && (
                          <span>
                            {" \u00b7 "}
                            {agent.health_cards_processed}ok
                            {agent.health_cards_failed ? `/${agent.health_cards_failed}err` : ""}
                          </span>
                        )}
                      </span>
                    )}
                  </div>
                  {/* Below 1280px the numeric columns are hidden, so the row carries every figure here. */}
                  <div data-testid={`runner-facts-${agent.agent_id}`} className="mt-1.5 xl:hidden">
                    <TotalsLine
                      className="text-small"
                      items={[
                        {
                          key: "executions",
                          value: agent.total_executions,
                          label: t("runnerOverview.totals.executions", { count: agent.total_executions }),
                        },
                        {
                          key: "success",
                          value: successRate,
                          label: (
                            <>
                              {t("runnerOverview.totals.succeeded")} <SuccessThreshold agent={agent} />
                            </>
                          ),
                        },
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
                </td>
                <td
                  role="cell"
                  data-testid={`runner-success-${agent.agent_id}`}
                  className="hidden px-3 py-2.5 xl:block"
                >
                  <span className="flex flex-col items-start gap-0.5 text-small">
                    <Figure className="text-figure text-foreground">{successRate}</Figure>
                    <SuccessThreshold agent={agent} />
                  </span>
                </td>
                <td role="cell" className={`${NUMBER_CELL} hidden xl:block`}>
                  <Figure>{agent.total_executions}</Figure>
                </td>
                <td role="cell" className={`${NUMBER_CELL} hidden xl:block`}>
                  <Figure>{agent.completed_executions}</Figure>
                </td>
                <td role="cell" className={`${NUMBER_CELL} hidden xl:block`}>
                  <Figure className={agent.failed_executions > 0 ? "text-failure" : undefined}>
                    {agent.failed_executions}
                  </Figure>
                </td>
                <td role="cell" className={`${NUMBER_CELL} hidden xl:block`}>
                  <Figure>{formatDuration(agent.avg_duration_seconds ?? 0)}</Figure>
                </td>
                <td role="cell" className={`${NUMBER_CELL} hidden xl:block`}>
                  <Figure>{agent.total_tokens_used}</Figure>
                </td>
                <td role="cell" className="px-3 py-1.5 text-right max-xl:col-start-2 max-xl:row-start-1">
                  <span className={`${ABOVE_ROW_LINK} inline-flex items-center justify-end`}>
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-[36px] text-ink-2 hover:text-foreground"
                      onClick={() => void handleExport(agent)}
                      title={t("agents.exportConfig")}
                      aria-label={t("a11y.agents.exportConfigNamed", { name: agent.name })}
                    >
                      <Download className="h-3.5 w-3.5" />
                    </Button>
                    <AgentLifecycleMenu
                      slug={slug}
                      agentId={agent.agent_id}
                      name={agent.name}
                      isActive={agent.is_active}
                      isPaused={agent.is_paused ?? false}
                    />
                  </span>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

// The thresholds the old success-rate badge colored by (green from 90%, amber from 50%, red below),
// now said with a lamp and a word, and only when crossed.
const SUCCESS_RATE_TARGET = 0.9;
const SUCCESS_RATE_FLOOR = 0.5;

function SuccessThreshold({ agent }: { agent: AgentMetric }) {
  const { t } = useTranslation();
  if (agent.total_executions === 0) return null;
  const ratio = agent.completed_executions / agent.total_executions;
  if (ratio < SUCCESS_RATE_FLOOR) {
    return <StatusLabel kind="failure">{t("runners.table.successLow")}</StatusLabel>;
  }
  if (ratio < SUCCESS_RATE_TARGET) {
    return <StatusLabel kind="waiting">{t("runners.table.successBelowTarget")}</StatusLabel>;
  }
  return null;
}

// Compact "roles this runner may take" chips under the runner name. Two
// distinct empty-ish states, per the scheduler's semantics: `undefined` = no
// team membership at all — the runner has no pipeline and exits fatal on
// launch — while `[]` = bound with empty roles = role-agnostic (claims every
// pipeline role). Collapsing them showed "Any role" for runners that won't
// start (audit r2 finding 1).
function RolesSummary({ roles }: { roles: string[] | undefined }) {
  const { t } = useTranslation();
  if (roles === undefined) {
    return (
      <span className="mt-1 block text-xs">
        <StatusLabel kind="waiting">{t("runners.table.unbound")}</StatusLabel>
      </span>
    );
  }
  if (roles.length === 0) {
    return (
      <span className="mt-1 block text-xs text-muted-foreground">
        {t("runners.table.anyRole")}
      </span>
    );
  }
  const shown = roles.slice(0, 3);
  const extra = roles.length - shown.length;
  return (
    <span className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-2">
      {shown.map((role) => (
        <span key={role} className="font-data">
          {role}
        </span>
      ))}
      {extra > 0 && (
        <span className="text-muted-foreground">
          {t("runners.table.moreRoles", { count: extra })}
        </span>
      )}
    </span>
  );
}
