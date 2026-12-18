// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router-dom";
import { ArrowDown, ArrowUp, Kanban, Plus, Search, Snowflake, X } from "lucide-react";
import { RecencyTrackScale } from "@/components/signal";
import { ACTIVITY_GRID, BOARD_ROW_GRID, BOARD_TRACK_WIDTH, BoardRow } from "./BoardRow";
import { BoardSortDropdown } from "./BoardSortDropdown";
import { CreateBoardDialog } from "./CreateBoardDialog";
import { useBoards } from "../api/use-boards";
import { sortBoards, useBoardSort, type BoardSortMode, type SortDirection } from "../hooks/use-board-sort";
import { useShowFrozenBoards } from "../hooks/use-frozen-filter";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { cn } from "@/lib/utils";
import { EmptyState } from "@/components/layout/EmptyState";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const LOADING_ROW_COUNT = 6;
// Long enough that a person typing hears one count, not one per keystroke.
const RESULT_ANNOUNCE_DELAY_MS = 1400;

// Header cells are grid items (see BOARD_ROW_GRID): their labels sit at the bottom.
const HEADER_CELL = "flex flex-col justify-end pt-[10px] pb-[7px] pr-[16px] text-left text-fine font-semibold text-ink-2";
const SQUARE_CONTROL = "size-[36px] shrink-0 pointer-coarse:size-[44px]";

// The scroller joins the tab order only while there is something to scroll.
function useHorizontalOverflow() {
  const ref = useRef<HTMLDivElement>(null);
  const [overflowing, setOverflowing] = useState(false);
  useEffect(() => {
    const scroller = ref.current;
    if (!scroller) return;
    const measure = () => setOverflowing(scroller.scrollWidth > scroller.clientWidth + 1);
    measure();
    window.addEventListener("resize", measure);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(scroller);
    if (scroller.firstElementChild) observer?.observe(scroller.firstElementChild);
    return () => {
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, []);
  return [ref, overflowing] as const;
}

interface SortHeaderProps {
  mode: BoardSortMode;
  label: string;
  sortMode: BoardSortMode;
  sortDirection: SortDirection;
  onSort: (mode: BoardSortMode) => void;
  className?: string;
  alignEnd?: boolean;
  /** Drawn after the sort button on the column's own grid (the activity column's recency scale). */
  trailing?: ReactNode;
}

function SortHeader({ mode, label, sortMode, sortDirection, onSort, className, alignEnd, trailing }: SortHeaderProps) {
  const sorted = mode === sortMode;
  const DirectionIcon = sortDirection === "asc" ? ArrowUp : ArrowDown;
  const button = (
    <button
      type="button"
      onClick={() => onSort(mode)}
      className={cn(
        "inline-flex min-h-[24px] items-center gap-[4px] justify-self-start rounded-[var(--radius-cap)] transition-colors duration-150 ease-out hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-[44px]",
        sorted ? "font-bold text-foreground" : "font-semibold",
        alignEnd && "flex-row-reverse",
      )}
    >
      {label}
      {sorted ? <DirectionIcon aria-hidden className="size-[14px]" /> : null}
    </button>
  );
  return (
    <th
      scope="col"
      role="columnheader"
      aria-sort={sorted ? (sortDirection === "asc" ? "ascending" : "descending") : undefined}
      className={cn(HEADER_CELL, alignEnd && "items-end text-right", className)}
    >
      {trailing ? (
        // The activity column's scale sits over the rows' recency tracks, on their grid.
        <div className={cn(ACTIVITY_GRID, "items-end")}>
          {button}
          {trailing}
        </div>
      ) : (
        button
      )}
    </th>
  );
}

function EmptyResultRow({ title, description, action }: { title: string; description: string; action: ReactNode }) {
  return (
    <tr role="row" className="grid">
      <td role="cell">
        <EmptyState title={title} description={description} action={action} className="py-[24px]" />
      </td>
    </tr>
  );
}

export function BoardList() {
  const { t } = useTranslation();
  const { slug = "" } = useParams();
  const { data: boards, isLoading } = useBoards(slug);
  const [createOpen, setCreateOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [sortMode, setSortMode, sortDirection, toggleSortDirection] = useBoardSort();
  const [showFrozen, toggleShowFrozen] = useShowFrozenBoards();
  const [scrollerRef, overflowing] = useHorizontalOverflow();

  const filtered = useMemo(() => {
    if (!boards) return [];
    const q = query.trim().toLowerCase();
    const searched = q
      ? boards.filter(
          (b) =>
            b.name.toLowerCase().includes(q) ||
            b.description.toLowerCase().includes(q) ||
            (b.slug ?? "").toLowerCase().includes(q) ||
            b.tags.some((tag) => tag.toLowerCase().includes(q)),
        )
      : boards;
    // is_frozen is optional on Board (single-board responses omit it) — absent
    // means not frozen, so only an explicit true is filtered out.
    const matched = showFrozen ? searched : searched.filter((b) => b.is_frozen !== true);
    return sortBoards(matched, sortMode, sortDirection);
  }, [boards, query, showFrozen, sortMode, sortDirection]);

  // One persistent status region: cleared the moment the filter changes, then
  // given the count once typing pauses, so a screen reader hears one number.
  const filterSignature = `${query.trim()}|${showFrozen}`;
  const settledSignature = useDebouncedValue(filterSignature, RESULT_ANNOUNCE_DELAY_MS);
  const announcedSignatureRef = useRef(filterSignature);
  const [resultAnnouncement, setResultAnnouncement] = useState("");
  useEffect(() => {
    setResultAnnouncement("");
  }, [filterSignature]);
  useEffect(() => {
    if (settledSignature === announcedSignatureRef.current) return;
    announcedSignatureRef.current = settledSignature;
    setResultAnnouncement(t("kanban.boardTable.resultCount", { count: filtered.length }));
  }, [settledSignature, filtered.length, t]);

  // Distinguishes "your search matched nothing" from "everything left is
  // frozen and you asked to hide frozen boards" — different dead ends, and the
  // second one is only escapable via the toggle, not by clearing the search.
  const hiddenOnlyByFrozenFilter = !showFrozen && !query.trim() && filtered.length === 0;

  const createAction = (
    <Button onClick={() => setCreateOpen(true)} className="h-[36px]">
      <Plus className="size-[16px]" aria-hidden />
      {t("boards.newBoard")}
    </Button>
  );
  const createDialog = <CreateBoardDialog slug={slug} open={createOpen} onOpenChange={setCreateOpen} />;

  if (isLoading) {
    return (
      <div className="space-y-[24px]">
        <PageHeader title={t("boards.title")} actions={createAction} />
        <div role="status" aria-busy="true">
          <span className="sr-only">{t("common.loading")}</span>
          {Array.from({ length: LOADING_ROW_COUNT }).map((_, index) => (
            <div key={index} aria-hidden className="h-[56px] border-b border-border bg-surface-1" />
          ))}
        </div>
        {createDialog}
      </div>
    );
  }

  const hasBoards = Boolean(boards && boards.length > 0);
  const frozenToggleLabel = t(showFrozen ? "boards.frozenFilter.hide" : "boards.frozenFilter.show");
  const directionLabel = t(
    sortDirection === "asc" ? "boards.sort.directionAsc" : "boards.sort.directionDesc",
  );
  const tableCaption = t("kanban.board.list.label");
  const sortState = {
    sortMode,
    sortDirection,
    onSort: (mode: BoardSortMode) => (mode === sortMode ? toggleSortDirection() : setSortMode(mode)),
  };

  return (
    <div className="space-y-[24px]">
      <PageHeader title={t("boards.title")} actions={createAction} />

      <p role="status" data-testid="board-list-result-status" className="sr-only">
        {resultAnnouncement}
      </p>

      {hasBoards && (
        <div className="flex w-full flex-wrap items-center gap-[8px]">
          <div className="relative w-full max-w-[384px]">
            <Search
              aria-hidden
              className="pointer-events-none absolute left-[12px] top-1/2 size-[16px] -translate-y-1/2 text-muted-foreground"
            />
            <Input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") setQuery("");
              }}
              placeholder={t("boards.searchPlaceholder")}
              className="h-[36px] w-full pl-[36px] pr-[36px] text-body"
              aria-label={t("boards.searchPlaceholder")}
            />
            {query && (
              <button
                type="button"
                aria-label={t("boards.clearSearch")}
                onClick={() => setQuery("")}
                className="absolute right-[4px] top-1/2 flex size-[28px] -translate-y-1/2 items-center justify-center rounded-[var(--radius-cap)] text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring pointer-coarse:size-[44px]"
              >
                <X className="size-[16px]" aria-hidden />
              </button>
            )}
          </div>
          <BoardSortDropdown value={sortMode} onChange={setSortMode} />
          <Button
            variant="outline"
            size="icon"
            onClick={toggleSortDirection}
            aria-label={directionLabel}
            title={directionLabel}
            className={cn(SQUARE_CONTROL, "text-muted-foreground")}
          >
            {sortDirection === "asc" ? (
              <ArrowUp className="size-[16px]" aria-hidden />
            ) : (
              <ArrowDown className="size-[16px]" aria-hidden />
            )}
          </Button>
          <button
            type="button"
            onClick={toggleShowFrozen}
            // Pressed means the filter is filtering: frozen boards are hidden.
            aria-pressed={!showFrozen}
            // Selection reads as a boundary plus a fill, never hue alone.
            className={cn(
              "inline-flex h-[36px] items-center gap-[6px] rounded-[var(--radius-cap)] border px-[10px] text-small font-medium transition-colors duration-150 ease-out focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:h-[44px]",
              showFrozen
                ? "border-transparent text-muted-foreground hover:text-foreground"
                : "border-control bg-surface-2 font-semibold text-foreground",
            )}
          >
            <Snowflake className="size-[16px]" aria-hidden />
            {frozenToggleLabel}
          </button>
        </div>
      )}

      {!hasBoards ? (
        <EmptyState
          icon={Kanban}
          title={t("boards.title")}
          description={t("dashboard.emptyDescription")}
          action={
            <Button size="lg" onClick={() => setCreateOpen(true)}>
              <Plus className="size-[16px]" aria-hidden />
              {t("boards.newBoard")}
            </Button>
          }
        />
      ) : (
        <div
          ref={scrollerRef}
          role={overflowing ? "region" : undefined}
          aria-label={overflowing ? tableCaption : undefined}
          tabIndex={overflowing ? 0 : undefined}
          className="overflow-x-auto rounded-[var(--radius-cap)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {/* Table markup laid out as a grid, roles explicit (a display change
              drops the implicit ones): see BOARD_ROW_GRID. */}
          <table role="table" aria-label={tableCaption} className="block w-full text-left">
            <thead role="rowgroup" className="block">
              <tr role="row" className={cn(BOARD_ROW_GRID, "border-b border-rule-strong")}>
                <SortHeader mode="name" label={t("kanban.board.list.headers.name")} {...sortState} />
                <SortHeader
                  mode="cards"
                  label={t("kanban.board.list.headers.cards")}
                  alignEnd
                  {...sortState}
                />
                <th scope="col" role="columnheader" className={cn(HEADER_CELL, "hidden items-end text-right sm:flex")}>
                  {/* The same box as the sort buttons beside it, so every label shares a baseline. */}
                  <span className="inline-flex min-h-[24px] items-center pointer-coarse:min-h-[44px]">
                    {t("kanban.board.list.headers.columns")}
                  </span>
                </th>
                <SortHeader
                  mode="activity"
                  label={t("kanban.board.list.headers.activity")}
                  trailing={<RecencyTrackScale className={cn("mb-[4px] hidden xl:block", BOARD_TRACK_WIDTH)} />}
                  {...sortState}
                />
                <SortHeader
                  mode="created"
                  label={t("kanban.board.list.headers.created")}
                  className="hidden pr-0 sm:flex"
                  {...sortState}
                />
              </tr>
            </thead>
            <tbody role="rowgroup" className="block">
              {hiddenOnlyByFrozenFilter ? (
                <EmptyResultRow
                  title={t("boards.frozenFilter.emptyTitle")}
                  description={t("boards.frozenFilter.emptyDescription")}
                  action={
                    <Button variant="outline" onClick={toggleShowFrozen} className="h-[36px]">
                      {t("boards.frozenFilter.show")}
                    </Button>
                  }
                />
              ) : filtered.length === 0 ? (
                <EmptyResultRow
                  title={t("boards.noMatchTitle", { query })}
                  description={t("boards.noMatchDescription")}
                  action={
                    <Button variant="outline" onClick={() => setQuery("")} className="h-[36px]">
                      {t("boards.clearSearch")}
                    </Button>
                  }
                />
              ) : (
                filtered.map((board) => (
                  <BoardRow key={board.id} board={board} workspaceSlug={slug} sortMode={sortMode} />
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      {createDialog}
    </div>
  );
}
