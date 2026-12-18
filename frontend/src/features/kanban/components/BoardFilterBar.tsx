// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import { useTranslation } from "react-i18next";
import { ArrowDown, ArrowUp, Info, LayoutGrid, Rows3, Search, SlidersHorizontal, Table2, X } from "lucide-react";
import {
  FilterMultiSelect,
  type CollectionViewControls,
  type ViewMode,
} from "@/components/collection";
import { Figure } from "@/components/signal";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { cn } from "@/lib/utils";
import type { Card, CardType, Priority } from "@/types/kanban";
import { BOARD_SORT_IDS, type BoardSortId, type QuickCounts, type QuickFilterId } from "../hooks/use-board-filters";

// Density runs left to right: full cards, one-line cards, table rows.
const VIEW_MODE_SEGMENTS: { mode: ViewMode; Icon: typeof LayoutGrid; labelKey: string }[] = [
  { mode: "grid", Icon: LayoutGrid, labelKey: "kanban.viewMode.board" },
  { mode: "compact", Icon: Rows3, labelKey: "kanban.viewMode.compact" },
  { mode: "list", Icon: Table2, labelKey: "kanban.viewMode.table" },
];

const QUICK_FILTERS: { id: QuickFilterId; labelKey: string }[] = [
  { id: "blocked", labelKey: "kanban.board.quickFilters.blocked" },
  { id: "overdue", labelKey: "kanban.board.quickFilters.overdue" },
  { id: "mine", labelKey: "kanban.board.quickFilters.mine" },
  { id: "pendingApproval", labelKey: "kanban.board.quickFilters.awaitingApproval" },
];

const QUICK_FILTER_IDS = new Set<string>(QUICK_FILTERS.map((filter) => filter.id));
const QUICK_FILTER_LABEL_KEYS = Object.fromEntries(QUICK_FILTERS.map(({ id, labelKey }) => [id, labelKey])) as Record<
  QuickFilterId,
  string
>;

// The explanations the card face used to carry per card (dependency states,
// due dates), offered once beside the chip that filters by them.
const QUICK_FILTER_HELP: Partial<Record<QuickFilterId, { labelKey: string; tooltipKey: string; extraKey?: string }>> = {
  blocked: {
    labelKey: "kanban.board.quickFilters.blockedHelp",
    tooltipKey: "kanban.dependencies.stateBlocked",
    extraKey: "ui.tooltips.kanban.dependencies.stateUnblocked.summary",
  },
  overdue: {
    labelKey: "kanban.board.quickFilters.overdueHelp",
    tooltipKey: "kanban.dueDate",
  },
};

const CARD_TYPES: CardType[] = ["task", "bug", "feature", "issue"];
const PRIORITIES: Priority[] = ["urgent", "high", "medium", "low"];
const AGENT_PRESENCES = ["none", "eligible", "touched", "active"] as const;

// User-level preference (not per-board): whether the filter panel is open.
// Closed is the default: the board is viewport-bound, so every closed pixel
// is card space.
const FILTER_BAR_EXPANDED_KEY = "kanban:filter-bar-expanded";
export const FILTER_PANEL_ID = "board-filter-panel";

// Selection is weight plus a stronger boundary and a fill, never hue alone.
const PRESSABLE =
  "inline-flex items-center gap-[6px] whitespace-nowrap rounded-[2px] text-[12.5px] ring-inset transition-[background-color,color,box-shadow] duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring";
const PRESSED = "bg-card font-bold text-foreground ring-2 ring-control";
const RESTING = "font-medium text-ink-2 ring-1 ring-control hover:text-foreground";

export function useFilterPanelExpanded(): [boolean, () => void] {
  const [expanded, setExpanded] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(FILTER_BAR_EXPANDED_KEY) === "1";
    } catch {
      return false;
    }
  });
  const toggle = useCallback(() => {
    setExpanded((prev) => {
      const next = !prev;
      try {
        window.localStorage.setItem(FILTER_BAR_EXPANDED_KEY, next ? "1" : "0");
      } catch {
        /* storage disabled: a session-only preference */
      }
      return next;
    });
  }, []);
  return [expanded, toggle];
}

export function BoardViewSwitch({
  viewMode,
  onViewModeChange,
}: {
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
}) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t("collection.viewMode")} className="inline-flex gap-[2px]">
      {VIEW_MODE_SEGMENTS.map(({ mode, Icon, labelKey }) => (
        <button
          key={mode}
          type="button"
          onClick={() => onViewModeChange(mode)}
          aria-pressed={viewMode === mode}
          aria-label={t(labelKey)}
          className={cn(
            PRESSABLE,
            "h-[28px] w-[30px] justify-center pointer-coarse:size-[44px]",
            viewMode === mode ? "bg-card text-foreground ring-1 ring-control" : "text-ink-2 hover:text-foreground",
          )}
        >
          <Icon aria-hidden className="size-[14px]" />
        </button>
      ))}
    </div>
  );
}

export function BoardResultCount({ visibleCount, totalCount }: { visibleCount: number; totalCount: number }) {
  const { t } = useTranslation();
  return (
    <span data-testid="board-result-count" className="whitespace-nowrap text-[12.5px] text-ink-2">
      <Figure>{visibleCount}</Figure> {t("kanban.board.head.of")} <Figure>{totalCount}</Figure>
    </span>
  );
}

// How long filtering or typing must pause before the new count is spoken.
const RESULT_ANNOUNCE_DELAY_MS = 1400;

/**
 * One persistent live region that speaks the result count once a change of
 * filters or search settles. It is cleared at each change, so a repeated
 * count is announced again rather than swallowed.
 */
export function BoardResultAnnouncer({
  visibleCount,
  totalCount,
  filterSignature,
}: {
  visibleCount: number;
  totalCount: number;
  filterSignature: string;
}) {
  const { t } = useTranslation();
  const [message, setMessage] = useState("");
  const lastSignature = useRef(filterSignature);
  const counts = useRef({ visibleCount, totalCount });
  counts.current = { visibleCount, totalCount };

  useEffect(() => {
    if (lastSignature.current === filterSignature) return;
    lastSignature.current = filterSignature;
    setMessage("");
    const timer = window.setTimeout(() => {
      setMessage(
        t("kanban.board.column.countFiltered", {
          visible: counts.current.visibleCount,
          total: counts.current.totalCount,
        }),
      );
    }, RESULT_ANNOUNCE_DELAY_MS);
    return () => window.clearTimeout(timer);
  }, [filterSignature, t]);

  return (
    <p role="status" className="sr-only">
      {message}
    </p>
  );
}

function countNonQuickControls(controls: CollectionViewControls<Card>): number {
  let count = controls.search.length > 0 ? 1 : 0;
  for (const filter of controls.filters) {
    if (QUICK_FILTER_IDS.has(filter.id)) continue;
    const value = controls.filterValues[filter.id];
    const active = filter.isActive ? filter.isActive(value) : value !== filter.defaultValue;
    if (active) count += 1;
  }
  return count;
}

/** Every filter a person cannot see on the row: the panel's own, plus quick filters folded into it. */
export function countFiltersOutOfSight(
  controls: CollectionViewControls<Card>,
  foldedQuickFilterIds: readonly QuickFilterId[],
): number {
  const foldedOn = foldedQuickFilterIds.filter((id) => controls.filterValues[id] === true).length;
  return countNonQuickControls(controls) + foldedOn;
}

export const QUICK_FILTER_ORDER: readonly QuickFilterId[] = QUICK_FILTERS.map((filter) => filter.id);

/**
 * How many quick filters, in order, fit beside "More filters" in `room` pixels.
 * The rest fold into the panel, so the chips never take a line of their own.
 * An unmeasured row (no layout yet) keeps every chip.
 */
export function quickFiltersThatFit({
  room,
  chipWidths,
  moreWidth,
  gap,
  measured = true,
}: {
  room: number;
  chipWidths: readonly number[];
  moreWidth: number;
  gap: number;
  measured?: boolean;
}): number {
  if (!measured) return chipWidths.length;
  let used = moreWidth;
  let fitting = 0;
  for (const width of chipWidths) {
    if (used + gap + width > room) break;
    used += gap + width;
    fitting += 1;
  }
  return fitting;
}

function QuickFilterChip({
  id,
  controls,
  quickCounts,
}: {
  id: QuickFilterId;
  controls: CollectionViewControls<Card>;
  quickCounts: QuickCounts;
}) {
  const { t } = useTranslation();
  const pressed = controls.filterValues[id] === true;
  const help = QUICK_FILTER_HELP[id];
  return (
    <span className="inline-flex items-center">
      <button
        type="button"
        aria-pressed={pressed}
        onClick={() => controls.setFilterValue(id, !pressed)}
        className={cn(PRESSABLE, "h-[28px] shrink-0 px-[8px] pointer-coarse:h-[44px]", pressed ? PRESSED : RESTING)}
      >
        {t(QUICK_FILTER_LABEL_KEYS[id])}
        <Figure className="text-xs text-ink-2">{quickCounts[id]}</Figure>
      </button>
      {help ? (
        <RichTooltip
          i18nKey={help.tooltipKey}
          side="bottom"
          customPanel={help.extraKey ? <p className="text-small">{t(help.extraKey)}</p> : undefined}
        >
          <span className="inline-grid size-[24px] place-items-center text-ink-2 pointer-coarse:size-[44px]">
            <Info aria-hidden className="size-[14px]" />
            <span className="sr-only">{t(help.labelKey)}</span>
          </span>
        </RichTooltip>
      ) : null}
    </span>
  );
}

function QuickFilterGroup({
  ids,
  controls,
  quickCounts,
}: {
  ids: readonly QuickFilterId[];
  controls: CollectionViewControls<Card>;
  quickCounts: QuickCounts;
}) {
  const { t } = useTranslation();
  return (
    <div role="group" aria-label={t("kanban.board.quickFilters.label")} className="flex min-w-0 flex-wrap items-center gap-[6px] p-[2px]">
      {ids.map((id) => (
        <QuickFilterChip key={id} id={id} controls={controls} quickCounts={quickCounts} />
      ))}
    </div>
  );
}

/**
 * Every chip and "More filters" laid out invisibly at full width, so the row
 * can tell how many chips fit before showing any of them. Children are in
 * QUICK_FILTER_ORDER, then "More filters".
 */
export function QuickFilterMeasure({ quickCounts, ref }: { quickCounts: QuickCounts; ref?: Ref<HTMLDivElement> }) {
  const { t } = useTranslation();
  return (
    <div ref={ref} aria-hidden inert className="pointer-events-none invisible absolute left-0 top-0 flex gap-[6px] whitespace-nowrap">
      {QUICK_FILTERS.map(({ id, labelKey }) => (
        <span key={id} className="inline-flex items-center">
          <span className={cn(PRESSABLE, "h-[28px] px-[8px] font-bold ring-2 ring-control")}>
            {t(labelKey)}
            <Figure className="text-xs">{quickCounts[id]}</Figure>
          </span>
          {QUICK_FILTER_HELP[id] ? <span className="size-[24px] pointer-coarse:size-[44px]" /> : null}
        </span>
      ))}
      <span className={cn(PRESSABLE, "h-[30px] px-[10px] font-bold")}>
        <SlidersHorizontal className="size-[14px]" />
        {t("kanban.board.quickFilters.moreFilters")}
        <Figure className="text-xs">0</Figure>
      </span>
    </div>
  );
}

/** Quick filters as pressable chips, plus the control that opens every other filter. */
export function BoardQuickFilters({
  controls,
  quickCounts,
  inlineCount = QUICK_FILTERS.length,
  expanded,
  onToggleExpanded,
}: {
  controls: CollectionViewControls<Card>;
  quickCounts: QuickCounts;
  /** How many chips, in order, the row has room for; the rest fold into the panel. */
  inlineCount?: number;
  expanded: boolean;
  onToggleExpanded: () => void;
}) {
  const { t } = useTranslation();
  const inlineIds = QUICK_FILTER_ORDER.slice(0, inlineCount);
  // Everything the panel narrows the board by, search and folded chips
  // included, shown on its closed toggle so hidden filters can't silently eat cards.
  const outOfSight = countFiltersOutOfSight(controls, QUICK_FILTER_ORDER.slice(inlineCount));

  return (
    <div className="flex min-w-0 items-center gap-[6px]">
      {inlineIds.length > 0 ? <QuickFilterGroup ids={inlineIds} controls={controls} quickCounts={quickCounts} /> : null}
      <button
        type="button"
        onClick={onToggleExpanded}
        aria-expanded={expanded}
        aria-controls={FILTER_PANEL_ID}
        className={cn(
          PRESSABLE,
          "h-[30px] shrink-0 px-[10px] font-bold text-foreground ring-1 ring-control pointer-coarse:h-[44px]",
          expanded && "bg-card",
        )}
      >
        <SlidersHorizontal aria-hidden className="size-[14px]" />
        {t("kanban.board.quickFilters.moreFilters")}
        {outOfSight > 0 ? <Figure className="text-xs">{outOfSight}</Figure> : null}
      </button>
    </div>
  );
}

/**
 * On a phone, the one control in the head that opens every filter, quick
 * filters included. Its name says how many filters are on.
 */
export function BoardFiltersControl({
  controls,
  expanded,
  onToggleExpanded,
}: {
  controls: CollectionViewControls<Card>;
  expanded: boolean;
  onToggleExpanded: () => void;
}) {
  const { t } = useTranslation();
  const onCount = controls.activeFilterCount + (controls.search.trim().length > 0 ? 1 : 0);
  return (
    <button
      type="button"
      onClick={onToggleExpanded}
      aria-expanded={expanded}
      aria-controls={FILTER_PANEL_ID}
      aria-label={onCount > 0 ? t("kanban.board.head.filtersOn", { count: onCount }) : t("kanban.board.head.filters")}
      className={cn(
        "inline-flex h-[44px] min-w-[44px] items-center justify-center gap-[4px] rounded-[2px] px-[8px] text-ink-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
        (expanded || onCount > 0) && "text-foreground",
        expanded && "bg-card ring-1 ring-inset ring-control",
      )}
    >
      <SlidersHorizontal aria-hidden className="size-[18px]" />
      {onCount > 0 ? <Figure className="text-[12.5px] font-bold">{onCount}</Figure> : null}
    </button>
  );
}

/** Search, sort, every filter that is not a quick filter, and the quick filters the row had no room for. */
export function BoardFilterPanel({
  controls,
  labelOptions,
  assigneeOptions,
  quickCounts,
  quickFilterIds = [],
}: {
  controls: CollectionViewControls<Card>;
  labelOptions: string[];
  assigneeOptions: { value: string; label: string }[];
  quickCounts?: QuickCounts;
  quickFilterIds?: readonly QuickFilterId[];
}) {
  const { t } = useTranslation();
  const sortId = controls.sortId as BoardSortId;
  const sortDirectionDisabled = sortId === "manual";
  const types = (controls.filterValues.types as CardType[] | undefined) ?? [];
  const priorities = (controls.filterValues.priorities as Priority[] | undefined) ?? [];
  const labels = (controls.filterValues.labels as string[] | undefined) ?? [];
  const assignees = (controls.filterValues.assignees as string[] | undefined) ?? [];
  const presence = (controls.filterValues.agentPresence as string[] | undefined) ?? [];
  const hasActiveControls = controls.activeFilterCount > 0 || controls.search.length > 0;

  return (
    <div id={FILTER_PANEL_ID} className="flex flex-wrap items-center gap-[8px] border-b border-border py-[8px]">
      {quickCounts && quickFilterIds.length > 0 ? (
        <div className="basis-full">
          <QuickFilterGroup ids={quickFilterIds} controls={controls} quickCounts={quickCounts} />
        </div>
      ) : null}
      <div className="relative min-w-[12rem] flex-1 sm:max-w-sm">
        <Search aria-hidden className="pointer-events-none absolute left-[9px] top-1/2 size-[16px] -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={controls.search}
          onChange={(e) => controls.setSearch(e.target.value)}
          placeholder={t("kanban.filterBar.searchPlaceholder")}
          className="h-[32px] pl-[32px]"
          aria-label={t("kanban.filterBar.searchPlaceholder")}
        />
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger
          className="inline-flex h-[32px] items-center gap-[6px] rounded-[2px] px-[10px] text-[12.5px] font-semibold text-foreground ring-1 ring-inset ring-control hover:bg-card"
        >
          <span className="font-medium text-ink-2">{t("collection.sortBy")}:</span>
          <span>{t(`kanban.filterBar.sort.${sortId}`)}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuLabel>{t("collection.sortBy")}</DropdownMenuLabel>
          {BOARD_SORT_IDS.map((id) => (
            <DropdownMenuItem
              key={id}
              onClick={() => controls.setSortId(id)}
              className={cn(id === sortId && "font-semibold")}
            >
              {t(`kanban.filterBar.sort.${id}`)}
            </DropdownMenuItem>
          ))}
          <DropdownMenuSeparator />
          <DropdownMenuItem
            aria-disabled={sortDirectionDisabled || undefined}
            onClick={() => {
              if (sortDirectionDisabled) return;
              controls.toggleSortDirection();
            }}
          >
            {controls.sortDirection === "asc" ? <ArrowUp aria-hidden className="size-[16px]" /> : <ArrowDown aria-hidden className="size-[16px]" />}
            {controls.sortDirection === "asc" ? t("collection.ascending") : t("collection.descending")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <Button
        type="button"
        variant="outline"
        size="icon"
        onClick={controls.toggleSortDirection}
        disabled={sortDirectionDisabled}
        aria-label={controls.sortDirection === "asc" ? t("collection.ascending") : t("collection.descending")}
      >
        {controls.sortDirection === "asc" ? <ArrowUp aria-hidden className="size-[16px]" /> : <ArrowDown aria-hidden className="size-[16px]" />}
      </Button>

      <FilterMultiSelect
        label={t("kanban.filterBar.filter.types")}
        options={CARD_TYPES.map((v) => ({ value: v, label: t(`cards.types.${v}`) }))}
        value={types}
        onChange={(next) => controls.setFilterValue("types", next)}
      />
      <FilterMultiSelect
        label={t("kanban.filterBar.filter.priorities")}
        options={PRIORITIES.map((v) => ({ value: v, label: t(`cards.priorities.${v}`) }))}
        value={priorities}
        onChange={(next) => controls.setFilterValue("priorities", next)}
      />
      <FilterMultiSelect
        label={t("kanban.filterBar.filter.labels")}
        options={labelOptions.map((v) => ({ value: v, label: v }))}
        value={labels}
        onChange={(next) => controls.setFilterValue("labels", next)}
      />
      <FilterMultiSelect
        label={t("kanban.filterBar.filter.assignees")}
        options={assigneeOptions}
        value={assignees}
        onChange={(next) => controls.setFilterValue("assignees", next)}
      />
      <FilterMultiSelect
        label={t("kanban.filterBar.filter.agentPresence")}
        options={AGENT_PRESENCES.map((v) => ({ value: v, label: t(`kanban.filterBar.presence.${v}`) }))}
        value={presence}
        onChange={(next) => controls.setFilterValue("agentPresence", next)}
      />

      {hasActiveControls ? (
        <Button type="button" variant="ghost" size="sm" onClick={controls.resetFilters} className="text-ink-2">
          <X aria-hidden className="size-[14px]" />
          {t("collection.clear")}
        </Button>
      ) : null}
    </div>
  );
}
