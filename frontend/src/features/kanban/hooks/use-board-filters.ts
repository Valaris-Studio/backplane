// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useMemo, useRef, useState } from "react";
import { useCollectionView } from "@/components/collection";
import type { FilterOption, SortOption } from "@/components/collection";
import { extractPlainText } from "@/lib/text-utils";
import type { Card, Column, Priority, CardType } from "@/types/kanban";
import {
  doneColumnIdsOf,
  isCardBlocked,
  isCardExecuting,
  isCardMine,
  isCardOverdue,
} from "../utils/card-signals";

/**
 * Board-level sort identifiers.
 *
 * `manual` is the sentinel that means "defer to each column's own sort". When
 * the user picks anything else, the per-column sort is overridden and every
 * column renders cards in the board sort order.
 */
export type BoardSortId =
  | "manual"
  | "position"
  | "priority"
  | "created"
  | "updated"
  | "title"
  | "due_date"
  | "dependency";

export const BOARD_SORT_IDS: readonly BoardSortId[] = [
  "manual",
  "position",
  "priority",
  "created",
  "updated",
  "title",
  "due_date",
  "dependency",
] as const;

// `none` is the backend default and ranks below `low` — omitting it yielded an
// undefined rank, which sorted those cards arbitrarily under sort-by-priority.
const PRIORITY_RANK: Record<Priority, number> = {
  urgent: 0,
  high: 1,
  medium: 2,
  low: 3,
  none: 4,
};

interface UseBoardFiltersInput {
  boardId: string;
  columns: Column[];
  // "Mine" = the signed-in person is a participant in any role. Unknown until
  // /me answers, during which "mine" matches nothing.
  currentUserId?: string | null;
}

export type QuickFilterId = "blocked" | "overdue" | "mine" | "pendingApproval";

// Board-wide figures (never narrowed by the active filters), so the status
// sentence and the quick-filter chips always describe the whole board.
export interface QuickCounts {
  blocked: number;
  overdue: number;
  mine: number;
  pendingApproval: number;
  executing: number;
}

interface AssigneeOption {
  value: string;
  label: string;
}

interface UseBoardFiltersOutput {
  /**
   * Columns rebuilt with their filtered + (optionally) board-sorted cards.
   * Order of `columns` and their non-card properties is preserved.
   */
  filteredColumns: Column[];
  /** Total cards across all columns BEFORE filtering. */
  totalCount: number;
  /** Total cards across all columns AFTER filtering. */
  visibleCount: number;
  /** True iff a board-level sort is active (NOT `manual`). */
  boardSortActive: boolean;
  /** Pass-through controls + view-mode from `useCollectionView`. */
  view: ReturnType<typeof useCollectionView<Card>>;
  /** Per-column visible/total counts keyed by column id. */
  columnCounts: Record<string, { visible: number; total: number }>;
  /** Labels present on at least one card today — feeds the labels filter chip. */
  labelOptions: string[];
  /** Participant users present on at least one card — feeds the assignee chip. */
  assigneeOptions: AssigneeOption[];
  quickCounts: QuickCounts;
  /** Clears every filter and the search, then applies exactly one filter. */
  showOnly: (filterId: string, value: unknown) => void;
  /** The filters and search `showOnly` replaced, while its result is still on screen. */
  previousFilters: { restore: () => void } | null;
}

interface RestorePoint {
  filterValues: Record<string, unknown>;
  search: string;
  appliedSignature: string;
}

function filterSignature(filterValues: Record<string, unknown>, search: string): string {
  const ordered = Object.keys(filterValues)
    .sort()
    .map((id) => [id, filterValues[id]]);
  return JSON.stringify([ordered, search]);
}

function compareNullableStringDesc(a: string | null, b: string | null): number {
  // Nulls sink to the end. Used for `due_date` (we treat undated as "later").
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a < b ? -1 : 1;
}

export function useBoardFilters({
  boardId,
  columns,
  currentUserId = null,
}: UseBoardFiltersInput): UseBoardFiltersOutput {
  const flatCards = useMemo<Card[]>(() => {
    const out: Card[] = [];
    for (const col of columns) {
      for (const card of col.cards) out.push(card);
    }
    return out;
  }, [columns]);

  // Distinct labels / participant ids surfaced from the live data so the filter
  // chips only show options that actually exist on the board today.
  const labelOptions = useMemo(() => {
    const set = new Set<string>();
    for (const c of flatCards) for (const l of c.labels ?? []) set.add(l);
    return Array.from(set).sort();
  }, [flatCards]);

  const assigneeOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of flatCards) {
      for (const p of c.participants) {
        map.set(p.user.id, p.user.name || p.user.email);
      }
    }
    return Array.from(map.entries())
      .map(([value, label]) => ({ value, label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  }, [flatCards]);

  const sorters = useMemo<SortOption<Card>[]>(
    () => [
      // `manual` keeps cards in their column-supplied order. The position
      // compare here is a stable seatbelt only — when manual is active, we
      // skip the flat sort entirely below.
      { id: "manual", label: "manual", compare: (a, b) => a.position - b.position },
      { id: "position", label: "position", compare: (a, b) => a.position - b.position },
      {
        id: "priority",
        label: "priority",
        compare: (a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority],
      },
      {
        id: "created",
        label: "created",
        // ISO-8601 strings sort lexicographically == chronologically.
        compare: (a, b) => (a.created_at < b.created_at ? -1 : a.created_at > b.created_at ? 1 : 0),
      },
      {
        id: "updated",
        label: "updated",
        compare: (a, b) => (a.updated_at < b.updated_at ? -1 : a.updated_at > b.updated_at ? 1 : 0),
      },
      { id: "title", label: "title", compare: (a, b) => a.title.localeCompare(b.title) },
      {
        id: "due_date",
        label: "due_date",
        compare: (a, b) => compareNullableStringDesc(a.due_date, b.due_date),
      },
      {
        // The dependency tree is built in KanbanTableView from the board edge
        // list; the flat compare is a stable position fallback (used by the
        // board view and as the within-tree tiebreak between sibling roots).
        id: "dependency",
        label: "dependency",
        compare: (a, b) => a.position - b.position,
      },
    ],
    [],
  );

  // Keyed by the done-column ids, not the columns array: every card move hands
  // in a new columns array, and a fresh filter list would refilter the board.
  const doneColumnKey = [...doneColumnIdsOf(columns)].sort().join(",");
  const doneColumnIds = useMemo(
    () => new Set(doneColumnKey ? doneColumnKey.split(",") : []),
    [doneColumnKey],
  );

  const filters = useMemo<FilterOption<Card>[]>(
    () => [
      {
        id: "types",
        label: "types",
        defaultValue: [],
        predicate: (c, value) => {
          const v = (value as CardType[] | undefined) ?? [];
          return v.length === 0 || v.includes(c.card_type);
        },
        isActive: (value) => Array.isArray(value) && value.length > 0,
      },
      {
        id: "priorities",
        label: "priorities",
        defaultValue: [],
        predicate: (c, value) => {
          const v = (value as Priority[] | undefined) ?? [];
          return v.length === 0 || v.includes(c.priority);
        },
        isActive: (value) => Array.isArray(value) && value.length > 0,
      },
      {
        id: "labels",
        label: "labels",
        defaultValue: [],
        predicate: (c, value) => {
          const v = (value as string[] | undefined) ?? [];
          if (v.length === 0) return true;
          const labels = c.labels ?? [];
          return v.some((l) => labels.includes(l));
        },
        isActive: (value) => Array.isArray(value) && value.length > 0,
      },
      {
        id: "assignees",
        label: "assignees",
        defaultValue: [],
        predicate: (c, value) => {
          const v = (value as string[] | undefined) ?? [];
          if (v.length === 0) return true;
          return c.participants.some((p) => v.includes(p.user.id));
        },
        isActive: (value) => Array.isArray(value) && value.length > 0,
      },
      {
        id: "agentPresence",
        label: "agentPresence",
        defaultValue: [],
        predicate: (c, value) => {
          const v = (value as string[] | undefined) ?? [];
          if (v.length === 0) return true;
          return v.includes(c.agent_presence ?? "none");
        },
        isActive: (value) => Array.isArray(value) && value.length > 0,
      },
      {
        id: "pendingApproval",
        label: "pendingApproval",
        defaultValue: false,
        predicate: (c, value) => (value ? c.has_pending_approval === true : true),
      },
      {
        id: "blocked",
        label: "kanban.board.quickFilters.blocked",
        defaultValue: false,
        predicate: (c, value) => (value ? isCardBlocked(c) : true),
      },
      {
        id: "overdue",
        label: "kanban.board.quickFilters.overdue",
        defaultValue: false,
        predicate: (c, value) => (value ? isCardOverdue(c, doneColumnIds.has(c.column_id)) : true),
      },
      {
        id: "mine",
        label: "kanban.board.quickFilters.mine",
        defaultValue: false,
        predicate: (c, value) => (value ? isCardMine(c, currentUserId) : true),
      },
    ],
    [doneColumnIds, currentUserId],
  );

  // Stable identity: useCollectionView's visibleItems memo lists searchFields
  // as a dependency, so an inline arrow here would recompute the full
  // filter+sort on every render.
  const searchFields = useCallback(
    (c: Card) => [c.title, extractPlainText(c.description ?? "", 5000), ...(c.labels ?? [])],
    [],
  );

  const view = useCollectionView<Card>({
    items: flatCards,
    searchFields,
    sorters,
    filters,
    defaultSortId: "manual",
    defaultSortDirection: "asc",
    defaultViewMode: "grid",
    persistenceKey: `kanban:${boardId}`,
  });

  const boardSortActive = view.controls.sortId !== "manual";

  // Re-bucket the filtered cards back into their original columns, preserving
  // the order returned by `useCollectionView`. When `manual` is active, the
  // hook still returns a flat-sorted array — but we simply group by column id,
  // and each column re-applies its own per-column sort downstream. When a
  // board sort is active, the flat order IS authoritative; columns render in
  // that order without re-sorting.
  // Column identity is load-bearing downstream: KanbanCard's React.memo and
  // dnd-kit's SortableContext both key off it, so a rebuilt object for an
  // untouched column re-renders that column's whole card list. Reuse the
  // previous object whenever a column's visible card sequence is unchanged.
  const previousColumnsRef = useRef(new Map<string, Column>());
  const filteredColumns = useMemo<Column[]>(() => {
    const visibleByColumn = new Map<string, Card[]>();
    for (const c of view.visibleItems) {
      const list = visibleByColumn.get(c.column_id);
      if (list) list.push(c);
      else visibleByColumn.set(c.column_id, [c]);
    }
    const previous = previousColumnsRef.current;
    const next = new Map<string, Column>();
    const result = columns.map((col) => {
      const cards = visibleByColumn.get(col.id) ?? [];
      const prior = previous.get(col.id);
      const unchanged =
        prior !== undefined
        && prior.cards.length === cards.length
        && prior.cards.every((card, i) => card === cards[i])
        // A column's own fields (name, type, position) still come from a fresh
        // `col` — only the card list is compared above, so identity must not be
        // reused when the column row itself changed.
        && prior.name === col.name
        && prior.column_type === col.column_type
        && prior.position === col.position;
      const resolved = unchanged ? prior : { ...col, cards };
      next.set(col.id, resolved);
      return resolved;
    });
    previousColumnsRef.current = next;
    return result;
  }, [columns, view.visibleItems]);

  const columnCounts = useMemo<Record<string, { visible: number; total: number }>>(() => {
    const out: Record<string, { visible: number; total: number }> = {};
    for (const col of columns) {
      out[col.id] = { visible: 0, total: col.cards.length };
    }
    for (const c of view.visibleItems) {
      const slot = out[c.column_id];
      if (slot) slot.visible += 1;
    }
    return out;
  }, [columns, view.visibleItems]);

  const quickCounts = useMemo<QuickCounts>(() => {
    const counts: QuickCounts = { blocked: 0, overdue: 0, mine: 0, pendingApproval: 0, executing: 0 };
    const now = new Date();
    for (const card of flatCards) {
      if (isCardBlocked(card)) counts.blocked += 1;
      if (isCardOverdue(card, doneColumnIds.has(card.column_id), now)) counts.overdue += 1;
      if (isCardMine(card, currentUserId)) counts.mine += 1;
      if (card.has_pending_approval === true) counts.pendingApproval += 1;
      if (isCardExecuting(card)) counts.executing += 1;
    }
    return counts;
  }, [flatCards, doneColumnIds, currentUserId]);

  const { resetFilters, setFilterValue, setSearch, filterValues, search, filters: filterOptions } = view.controls;
  const [restorePoint, setRestorePoint] = useState<RestorePoint | null>(null);

  const showOnly = useCallback(
    (filterId: string, value: unknown) => {
      const replacedSomething =
        search.trim().length > 0 ||
        filterOptions.some((filter) => {
          const current = filterValues[filter.id];
          return filter.isActive ? filter.isActive(current) : current !== filter.defaultValue;
        });
      const applied: Record<string, unknown> = {};
      for (const filter of filterOptions) applied[filter.id] = filter.defaultValue;
      applied[filterId] = value;
      setRestorePoint(
        replacedSomething
          ? { filterValues, search, appliedSignature: filterSignature(applied, "") }
          : null,
      );
      resetFilters();
      setFilterValue(filterId, value);
    },
    [resetFilters, setFilterValue, search, filterOptions, filterValues],
  );

  // Offered only while the board still shows the clause's own result; once
  // the person changes a filter or the search, there is nothing to go back to.
  const isShowingClauseResult =
    restorePoint !== null && restorePoint.appliedSignature === filterSignature(filterValues, search);

  const previousFilters = useMemo(() => {
    if (!restorePoint || !isShowingClauseResult) return null;
    return {
      restore: () => {
        for (const [id, value] of Object.entries(restorePoint.filterValues)) setFilterValue(id, value);
        setSearch(restorePoint.search);
        setRestorePoint(null);
      },
    };
  }, [restorePoint, isShowingClauseResult, setFilterValue, setSearch]);

  return {
    filteredColumns,
    totalCount: view.totalCount,
    visibleCount: view.visibleItems.length,
    boardSortActive,
    view,
    columnCounts,
    labelOptions,
    assigneeOptions,
    quickCounts,
    showOnly,
    previousFilters,
  };
}
