// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDownUp, SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import { useBoards } from "@/features/kanban/api/use-boards";
import { displayStateFor, SORTS, STATE_FILTERS, type Period, type SessionFilters } from "../hooks/use-session-filters";
import { AgentMark } from "./AgentMark";
import { SessionSearch } from "./SessionSearch";
import { COMPACT_LIST_QUERY } from "./SessionsTable";
import { Segmented, Switch } from "./controls";

const ANY = "any";

export interface AgentOption {
  key: string;
  harness: string;
  displayName: string;
}

interface PeriodPickerProps {
  period: Period;
  onChange: (period: Period) => void;
}

export function PeriodPicker({ period, onChange }: PeriodPickerProps) {
  const { t } = useTranslation();
  return (
    <Segmented
      label={t("sessions.period.label")}
      value={period}
      onChange={onChange}
      options={[
        { value: "today", label: t("sessions.period.today") },
        { value: "7d", label: t("sessions.period.d7") },
        { value: "30d", label: t("sessions.period.d30") },
      ]}
    />
  );
}

interface SortSelectProps {
  sort: SessionFilters["sort"];
  onChange: (sort: SessionFilters["sort"]) => void;
}

export function SortSelect({ sort, onChange }: SortSelectProps) {
  const { t } = useTranslation();
  return (
    <Select value={sort} onValueChange={(value) => onChange(value as SessionFilters["sort"])}>
      <SelectTrigger aria-label={t("sessions.filters.sort")} className="h-[36px] w-auto min-w-[147px] gap-[8px]">
        <ArrowDownUp aria-hidden className="size-[16px] text-muted-foreground" />
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {SORTS.map((option) => (
          <SelectItem key={option} value={option}>
            {t(`sessions.filters.sorts.${option}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

interface SessionsFilterBarProps {
  slug: string;
  filters: SessionFilters;
  agents: AgentOption[];
  onChange: (patch: Partial<SessionFilters>) => void;
  // Right edge of the same row (the sort control).
  trailing?: ReactNode;
}

export function SessionsFilterBar({ slug, filters, agents, onChange, trailing }: SessionsFilterBarProps) {
  const { t } = useTranslation();
  const boards = useBoards(slug);
  const compact = useMediaQuery(COMPACT_LIST_QUERY);
  const [moreOpen, setMoreOpen] = useState(false);
  const moreId = useId();
  // On a phone the first screen keeps agents, state and sort; the rest folds
  // behind "Filters", which counts what is set in it.
  const folded = [filters.q.trim(), filters.board, filters.linkedOnly, filters.subagents].filter(Boolean).length;

  const agentToggles = agents.length ? (
    // A chip is ink: its boundary and weight say whether it is chosen. The agent's identity colour
    // stays on the mark inside it, as everywhere a mark sits beside the agent's name.
    <div role="group" aria-label={t("sessions.filters.agents")} className="inline-flex flex-wrap gap-[6px]">
      {agents.map((agent) => {
        const pressed = filters.agent === agent.key;
        return (
          <button
            key={agent.key}
            type="button"
            aria-pressed={pressed}
            onClick={() => onChange({ agent: pressed ? null : agent.key })}
            className={cn(
              "inline-flex h-[30px] items-center gap-[6px] rounded-[var(--radius-cap)] border pl-[3px] pr-[10px] text-small transition-colors duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring pointer-coarse:min-h-[44px]",
              pressed
                ? "border-foreground bg-surface-1 font-bold text-foreground"
                : "border-control font-medium text-ink-2 hover:bg-accent hover:text-foreground",
            )}
          >
            <AgentMark harness={agent.harness} displayName={agent.displayName} decorative size="sm" />
            {agent.displayName}
            <span className="sr-only">{t("sessions.filters.onlyThisAgent")}</span>
          </button>
        );
      })}
    </div>
  ) : null;

  const stateSelect = (
    <Select value={filters.state ?? ANY} onValueChange={(value) => onChange({ state: value === ANY ? null : (value as SessionFilters["state"]) })}>
      <SelectTrigger
        aria-label={t("sessions.filters.state")}
        className={cn("h-[36px] w-auto min-w-[133px] gap-[8px]", filters.state && "border-foreground bg-surface-1 font-bold")}
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={ANY}>{t("sessions.filters.stateAny")}</SelectItem>
        {STATE_FILTERS.map((state) => (
          <SelectItem key={state} value={state}>
            {t(`sessions.states.${displayStateFor(state)}`)}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );

  const secondary = (
    <>
      <SessionSearch value={filters.q} onChange={(q) => onChange({ q })} />
      {boards.data?.length ? (
        <Select value={filters.board ?? ANY} onValueChange={(value) => onChange({ board: value === ANY ? null : value })}>
          <SelectTrigger
            aria-label={t("sessions.filters.board")}
            className={cn("h-[36px] w-auto min-w-[133px] max-w-[224px] gap-[8px]", filters.board && "border-foreground bg-surface-1 font-bold")}
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={ANY}>{t("sessions.filters.boardAny")}</SelectItem>
            {boards.data.map((board) => (
              <SelectItem key={board.id} value={board.id}>
                {board.name}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
      <Switch label={t("sessions.filters.linkedOnly")} checked={filters.linkedOnly} onChange={(linkedOnly) => onChange({ linkedOnly })} />
      <Switch label={t("sessions.filters.showSubagents")} checked={filters.subagents} onChange={(subagents) => onChange({ subagents })} />
    </>
  );

  if (compact) {
    return (
      <div role="search" aria-label={t("sessions.filters.label")} className="flex flex-col gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {agentToggles}
          {stateSelect}
          {trailing}
          <Button
            variant="outline"
            className="h-[36px]"
            aria-expanded={moreOpen}
            aria-controls={moreId}
            onClick={() => setMoreOpen((open) => !open)}
          >
            <SlidersHorizontal aria-hidden />
            {t("sessions.filters.more")}
            {folded ? <span className="tabular-nums">({folded})</span> : null}
          </Button>
        </div>
        {moreOpen ? (
          <div id={moreId} className="flex flex-wrap items-center gap-2">
            {secondary}
          </div>
        ) : null}
      </div>
    );
  }

  return (
    <div role="search" aria-label={t("sessions.filters.label")} className="flex flex-wrap items-center gap-2">
      {agentToggles}
      {stateSelect}
      {secondary}
      {trailing ? <div className="ml-auto flex items-center gap-2">{trailing}</div> : null}
    </div>
  );
}
