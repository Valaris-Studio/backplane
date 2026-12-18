// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import {
  DndContext,
  DragOverlay,
  PointerSensor,
  useDraggable,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  ChevronDown,
  ChevronRight,
  CornerDownRight,
  MoreVertical,
  RotateCcw,
  Trash2,
  Unlink,
} from "lucide-react";
import { Figure, Lamp } from "@/components/signal";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useMediaQuery } from "@/hooks/use-media-query";
import { formatShortDate } from "@/lib/format";
import { cn } from "@/lib/utils";
import { useDeleteCard } from "../api/use-cards";
import { useBulkSetDependencies } from "../api/use-dependencies";
import { useOptimisticCardMove } from "../hooks/use-optimistic-card-move";
import { buildCardLink } from "../utils/card-link";
import { isCardOverdue, parseDueDate } from "../utils/card-signals";
import {
  buildColumnDependencyForest,
  flattenForest,
} from "../utils/dependency-tree";
import { boardDragAccessibility } from "../utils/drag-announcements";
import { computeColumnMove } from "../utils/list-move";
import { CardDependencyWords, CardPriorityLabel, CardTypeLabel } from "./CardFacets";
import type { BoardDependencyEdge, Card, Column } from "@/types/kanban";

interface KanbanTableViewProps {
  columns: Column[];
  columnCounts: Record<string, { visible: number; total: number }>;
  onCardClick: (card: Card) => void;
  slug: string;
  boardId: string;
  /** Frozen board: row draggables are disabled and drag end is a no-op. */
  isFrozen?: boolean;
  /** When true, rows within each column nest by dependency (blockers first). */
  treeMode?: boolean;
  /** All board dependency edges — required for treeMode. */
  edges?: BoardDependencyEdge[];
}

// One fixed-layout table for the whole board: every column section shares the
// header row, so the tracks are set once here. Narrower screens draw fewer
// tracks (people first, then kind) and carry what they leave out in a facts
// line under the title. The tracks are left out of the markup, not hidden by
// CSS: a section row spanning more columns than are drawn makes phantom
// tracks in a fixed layout, and those squeezed the title to a syllable wide.
const KIND_TRACKS_QUERY = "(min-width: 640px)";
const PEOPLE_TRACKS_QUERY = "(min-width: 1024px)";

const TRACK = {
  type: "w-[128px]",
  priority: "w-[104px]",
  assignee: "w-[168px]",
  due: "w-[112px]",
  actions: "w-[44px]",
} as const;

// The title keeps 16rem; the table is that plus the drawn tracks, and the
// labelled scroller takes over below it.
const TABLE_MIN_WIDTH = {
  titleAndDependencies: "min-w-[356px]",
  withKind: "min-w-[628px]",
  withPeople: "min-w-[908px]",
} as const;

const HEADER_CELL = "pt-[10px] pb-[7px] pr-[12px] text-left align-bottom text-fine font-semibold text-ink-2";
const BODY_CELL = "overflow-hidden py-[10px] pr-[12px] align-top text-small";
// Pixels of indent per level of the dependency tree.
const TREE_INDENT_PX = 16;

// The scroller joins the tab order only while there is something to scroll sideways.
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

// Frames (about three seconds) to wait for a row to leave: a move re-renders a
// beat later, a delete only once the server confirms it.
const ROW_REMOVAL_WAIT_FRAMES = 180;

/**
 * Once `row` leaves the table, put focus on the next card row of its section,
 * else the previous one, else the section's toggle, never on the page body.
 * Focus that already moved somewhere else was put there by the person.
 */
function keepFocusWhenRowLeaves(row: HTMLElement) {
  const section = row.closest("tbody");
  if (!section) return;
  const rows = [...section.querySelectorAll<HTMLElement>("tr[data-card-row]")];
  const index = rows.indexOf(row);
  const candidates = [...rows.slice(index + 1), ...rows.slice(0, Math.max(index, 0)).reverse()];
  const sectionToggle = section.querySelector<HTMLElement>("[data-section-toggle]");

  let framesLeft = ROW_REMOVAL_WAIT_FRAMES;
  const settle = () => {
    if (row.isConnected) {
      if (framesLeft > 0) {
        framesLeft -= 1;
        window.requestAnimationFrame(settle);
      }
      return;
    }
    const active = document.activeElement;
    const focusWasLost = !active || active === document.body || !active.isConnected;
    if (!focusWasLost) return;
    const nextRow = candidates.find((candidate) => candidate.isConnected);
    const target =
      nextRow?.querySelector<HTMLElement>("[data-card-title-link]")
      ?? (sectionToggle?.isConnected ? sectionToggle : null);
    target?.focus();
  };
  window.requestAnimationFrame(settle);
}

function initialsOf(name: string): string {
  return name
    .split(" ")
    .map((part) => part[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
}

export function KanbanTableView({
  columns,
  columnCounts,
  onCardClick,
  slug,
  boardId,
  isFrozen = false,
  treeMode = false,
  edges = [],
}: KanbanTableViewProps) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [activeCard, setActiveCard] = useState<Card | null>(null);
  const moveMutation = useOptimisticCardMove(slug, boardId);
  const [scrollerRef, overflowing] = useHorizontalOverflow();
  const tableCaption = t("kanban.boardTable.tableCaption");
  const dragAccessibility = useMemo(
    () => boardDragAccessibility(t, (columnId) => columns.find((column) => column.id === columnId)?.name ?? null),
    [t, columns],
  );
  const showsKindTracks = useMediaQuery(KIND_TRACKS_QUERY);
  const isWideEnoughForPeople = useMediaQuery(PEOPLE_TRACKS_QUERY);
  const showsPeopleTracks = showsKindTracks && isWideEnoughForPeople;
  const trackCount = 3 + (showsKindTracks ? 2 : 0) + (showsPeopleTracks ? 2 : 0);
  const dependenciesTrack = showsKindTracks ? "w-[128px]" : "w-[88px]";

  // A small activation distance keeps a plain click on a row opening the card;
  // only a 5px drag begins a column move. The sensor is passed unconditionally:
  // `useSensors` filters falsy entries INTERNALLY, so a conditional null
  // shortens the array, and the DndContext below (which stays mounted across a
  // freeze flip) spreads it into a hook dependency list — React then errors
  // that the final argument changed size between renders. Frozen boards
  // disable the row draggables instead.
  const pointerSensor = useSensor(PointerSensor, {
    activationConstraint: { distance: 5 },
  });
  const sensors = useSensors(pointerSensor);

  // Title lookup spanning the whole board so cross-column dependent references
  // can render a name rather than a bare id.
  const cardTitleById = useMemo(() => {
    const map = new Map<string, string | null>();
    for (const col of columns) for (const c of col.cards) map.set(c.id, c.title);
    return map;
  }, [columns]);

  function handleDragStart(event: DragStartEvent) {
    setActiveCard((event.active.data.current as Card | undefined) ?? null);
  }

  function handleDragEnd(event: DragEndEvent) {
    setActiveCard(null);
    if (isFrozen) return;
    const card = event.active.data.current as Card | undefined;
    const targetColumnId = event.over?.id as string | undefined;
    if (!card || !targetColumnId) return;
    const move = computeColumnMove(card.id, card.column_id, targetColumnId, columns);
    if (move) moveMutation.mutate(move);
  }

  return (
    <DndContext
      sensors={sensors}
      accessibility={dragAccessibility}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setActiveCard(null)}
    >
      <div
        ref={scrollerRef}
        role={overflowing ? "region" : undefined}
        aria-label={overflowing ? tableCaption : undefined}
        tabIndex={overflowing ? 0 : undefined}
        // `relative` keeps visually hidden text in the scrolled-away columns
        // inside this scroller instead of widening the page.
        className="relative flex-1 overflow-x-auto overflow-y-auto pb-[12px] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
      >
        <table
          className={cn(
            "w-full table-fixed border-collapse",
            showsPeopleTracks
              ? TABLE_MIN_WIDTH.withPeople
              : showsKindTracks
                ? TABLE_MIN_WIDTH.withKind
                : TABLE_MIN_WIDTH.titleAndDependencies,
          )}
        >
          <caption className="sr-only">{tableCaption}</caption>
          <thead>
            <tr className="border-b border-rule-strong">
              <th scope="col" className={cn(HEADER_CELL, "min-w-[16rem]")}>{t("kanban.table.headers.title")}</th>
              {showsKindTracks ? (
                <>
                  <th scope="col" className={cn(HEADER_CELL, TRACK.type)}>{t("kanban.table.headers.type")}</th>
                  <th scope="col" className={cn(HEADER_CELL, TRACK.priority)}>{t("kanban.table.headers.priority")}</th>
                </>
              ) : null}
              {showsPeopleTracks ? (
                <>
                  <th scope="col" className={cn(HEADER_CELL, TRACK.assignee)}>{t("kanban.table.headers.assignee")}</th>
                  <th scope="col" className={cn(HEADER_CELL, TRACK.due)}>{t("kanban.table.headers.due")}</th>
                </>
              ) : null}
              <th scope="col" className={cn(HEADER_CELL, dependenciesTrack)}>{t("kanban.table.headers.dependencies")}</th>
              <th scope="col" className={cn(HEADER_CELL, TRACK.actions, "pr-0")}>
                <span className="sr-only">{t("kanban.table.actions")}</span>
              </th>
            </tr>
          </thead>
          {columns.map((column) => {
            const isCollapsed = collapsed[column.id] === true;
            const count = columnCounts[column.id]?.visible ?? column.cards.length;
            const inDoneColumn = column.column_type === "done";
            const inActiveColumn = column.column_type === "active";
            const rowProps = {
              onClick: onCardClick,
              slug,
              boardId,
              isFrozen,
              inDoneColumn,
              inActiveColumn,
              showsKindTracks,
              showsPeopleTracks,
            };
            return (
              <ColumnSection key={column.id} columnId={column.id} isDragActive={activeCard != null}>
                <tr className="border-b border-border">
                  <th scope="rowgroup" colSpan={trackCount} className="p-0 text-left font-normal">
                    <button
                      type="button"
                      data-section-toggle
                      onClick={() =>
                        setCollapsed((prev) => ({ ...prev, [column.id]: !isCollapsed }))
                      }
                      aria-expanded={!isCollapsed}
                      className="flex min-h-[44px] w-full items-baseline gap-[8px] pt-[16px] pb-[8px] text-left focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                    >
                      {isCollapsed ? (
                        <ChevronRight aria-hidden className="size-[16px] shrink-0 self-center text-muted-foreground" />
                      ) : (
                        <ChevronDown aria-hidden className="size-[16px] shrink-0 self-center text-muted-foreground" />
                      )}
                      {/* A column is a named place in the board's head, so it keeps the display voice. */}
                      <span className="font-display text-[15px] leading-[20px] font-semibold text-foreground">
                        {column.name}
                      </span>
                      <Figure className="text-figure text-ink-2">
                        <span aria-hidden>{count}</span>
                      </Figure>
                      <span className="sr-only">{t("kanban.table.columnHeader", { count })}</span>
                      <span className="text-fine text-muted-foreground">
                        {t(`kanban.board.column.type.${column.column_type ?? "none"}`)}
                      </span>
                    </button>
                  </th>
                </tr>

                {isCollapsed ? null : column.cards.length === 0 ? (
                  <tr className="h-[44px] border-b border-border">
                    <td colSpan={trackCount} className="py-[10px] text-small text-muted-foreground">
                      {/* `column.cards` is the filtered list; the total tells a hidden card from none. */}
                      {(columnCounts[column.id]?.total ?? 0) > 0
                        ? t("kanban.filterBar.noMatchesInColumn")
                        : t("kanban.table.noCards")}
                    </td>
                  </tr>
                ) : treeMode ? (
                  flattenForest(
                    buildColumnDependencyForest(column.cards, edges, cardTitleById),
                  ).map((node) => (
                    <TableRow
                      // A multi-blocker card repeats across the forest; key on
                      // depth too so React keeps each occurrence as its own row.
                      key={`${node.card.id}:${node.depth}:${node.isRepeat ? "r" : ""}`}
                      card={node.card}
                      depth={node.depth}
                      crossColumnDependents={node.crossColumnDependents}
                      isRepeat={node.isRepeat}
                      otherBlockerTitles={node.otherBlockerTitles}
                      {...rowProps}
                    />
                  ))
                ) : (
                  column.cards.map((card) => <TableRow key={card.id} card={card} {...rowProps} />)
                )}
              </ColumnSection>
            );
          })}
        </table>
      </div>
      {createPortal(
        <DragOverlay dropAnimation={null}>
          {activeCard ? (
            <div className="max-w-[384px] truncate rounded-[var(--radius-cap)] border border-control bg-popover px-[12px] py-[8px] text-body font-semibold shadow-float">
              {activeCard.title}
            </div>
          ) : null}
        </DragOverlay>,
        document.body,
      )}
    </DndContext>
  );
}

function ColumnSection({
  columnId,
  isDragActive,
  children,
}: {
  columnId: string;
  isDragActive: boolean;
  children: React.ReactNode;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: columnId });
  return (
    <tbody
      ref={setNodeRef}
      data-drop-target={isDragActive && isOver ? "true" : undefined}
      // The drop target is told by a boundary, not by a tint alone.
      className={cn(isDragActive && isOver && "outline-2 -outline-offset-2 outline-control")}
    >
      {children}
    </tbody>
  );
}

function DueDate({ dueDate, overdue }: { dueDate: string; overdue: boolean }) {
  const date = formatShortDate(parseDueDate(dueDate));
  return overdue ? (
    <span className="inline-flex items-center gap-[6px] font-semibold text-failure tabular-nums">
      <Lamp kind="overdue" />
      {date}
    </span>
  ) : (
    <span className="text-ink-2 tabular-nums">{date}</span>
  );
}

function hasModifier(event: React.MouseEvent) {
  return event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0;
}

function TableRow({
  card,
  onClick,
  slug,
  boardId,
  depth = 0,
  crossColumnDependents = [],
  isRepeat = false,
  otherBlockerTitles = [],
  isFrozen = false,
  inDoneColumn,
  inActiveColumn,
  showsKindTracks,
  showsPeopleTracks,
}: {
  card: Card;
  onClick: (card: Card) => void;
  slug: string;
  boardId: string;
  depth?: number;
  crossColumnDependents?: { id: string; title: string | null }[];
  isRepeat?: boolean;
  otherBlockerTitles?: string[];
  isFrozen?: boolean;
  inDoneColumn: boolean;
  inActiveColumn: boolean;
  showsKindTracks: boolean;
  showsPeopleTracks: boolean;
}) {
  const { t } = useTranslation();
  const hero = card.participants?.find((p) => p.role === "hero");
  const overdue = isCardOverdue(card, inDoneColumn);

  // A multi-blocker card renders multiple times in tree mode; suffix the
  // draggable id with depth so dnd-kit ids stay unique across occurrences.
  // Only the pointer listeners are spread: dnd-kit's attributes would make the
  // whole row a focusable role="button" wrapped around the title link and the
  // row menu (nested interactive controls).
  const { listeners, setNodeRef, isDragging } = useDraggable({
    id: `${card.id}:${depth}`,
    data: card,
    disabled: isFrozen,
  });

  const rowRef = useRef<HTMLTableRowElement | null>(null);
  const setRowRef = useCallback(
    (node: HTMLTableRowElement | null) => {
      rowRef.current = node;
      setNodeRef(node);
    },
    [setNodeRef],
  );

  // Runs while the row is still in the document, so it can tell whether the
  // row being removed (moved to another section, deleted, filtered out) holds
  // the focus, and hand it to a neighbour before it falls to the page body.
  useLayoutEffect(() => {
    const row = rowRef.current;
    return () => {
      if (row?.contains(document.activeElement)) keepFocusWhenRowLeaves(row);
    };
  }, []);

  return (
    <tr
      ref={setRowRef}
      {...listeners}
      data-card-row
      // dnd-kit withholds the listeners from a disabled draggable.
      data-drag-enabled={listeners ? "true" : "false"}
      // A pointer convenience only: the title link is the keyboard and
      // assistive-technology way in, so the row itself never takes focus.
      // No stretched pseudo-element either: on a <tr> WebKit would anchor it
      // to the page, not the row.
      onClick={() => onClick(card)}
      className={cn(
        "h-[44px] cursor-pointer border-b border-border transition-colors duration-150 hover:bg-surface-1",
        isDragging && "opacity-40",
      )}
    >
      <td className={BODY_CELL}>
        <div className="flex min-w-0 items-start">
          {/* Indentation + connector glyph express the blocker→dependent
              nesting. depth 0 = root blocker; deeper = cards that depend on it. */}
          {depth > 0 ? (
            <span
              aria-hidden
              className="flex h-[19px] shrink-0 items-center text-muted-foreground"
              style={{ paddingLeft: `${(depth - 1) * TREE_INDENT_PX}px` }}
            >
              <CornerDownRight className="mr-[4px] size-[14px]" />
            </span>
          ) : null}
          <div className="min-w-0">
            <Link
              to={buildCardLink({ slug, boardId, cardId: card.id })}
              data-card-title-link
              draggable={false}
              title={card.title}
              onClick={(event) => {
                event.stopPropagation();
                if (hasModifier(event)) return;
                event.preventDefault();
                onClick(card);
              }}
              onKeyDown={(event) => {
                if (event.key !== " ") return;
                event.preventDefault();
                onClick(card);
              }}
              className={cn(
                "rounded-[var(--radius-cap)] text-row font-semibold [overflow-wrap:anywhere] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                isRepeat ? "text-muted-foreground" : "text-foreground",
              )}
            >
              {card.title}
            </Link>
            {showsPeopleTracks ? null : (
              // What the narrower table does not draw as columns, said in the row.
              <div
                data-row-facts
                className="mt-[2px] flex flex-wrap items-center gap-x-[12px] gap-y-[2px] text-fine text-ink-2"
              >
                {showsKindTracks ? null : (
                  <>
                    <CardTypeLabel type={card.card_type} />
                    <CardPriorityLabel priority={card.priority} />
                  </>
                )}
                <span className={hero ? undefined : "text-muted-foreground"}>
                  {hero ? hero.user.name || hero.user.email : t("kanban.table.unassigned")}
                </span>
                {card.due_date ? <DueDate dueDate={card.due_date} overdue={overdue} /> : null}
              </div>
            )}
            {isRepeat || crossColumnDependents.length > 0 ? (
              <div className="mt-[2px] flex flex-wrap items-center gap-x-[12px] text-fine text-muted-foreground">
                {isRepeat ? (
                  <span
                    className="inline-flex items-center gap-[4px]"
                    title={
                      otherBlockerTitles.length > 0
                        ? t("kanban.boardTable.repeatTooltip", { blockers: otherBlockerTitles.join(", ") })
                        : t("kanban.table.repeatTooltipGeneric")
                    }
                  >
                    <RotateCcw aria-hidden className="size-[12px]" />
                    {t("kanban.table.repeatBadge")}
                  </span>
                ) : null}
                {crossColumnDependents.length > 0 ? (
                  <span>
                    {t("kanban.table.crossColumnDeps", { count: crossColumnDependents.length })}
                  </span>
                ) : null}
              </div>
            ) : null}
          </div>
        </div>
      </td>

      {showsKindTracks ? (
        <>
          <td className={cn(BODY_CELL, TRACK.type, "text-ink-2")}>
            <CardTypeLabel type={card.card_type} className="max-w-full" />
          </td>

          <td className={cn(BODY_CELL, TRACK.priority, "text-ink-2")}>
            <CardPriorityLabel priority={card.priority} className="max-w-full" />
          </td>
        </>
      ) : null}

      {showsPeopleTracks ? (
        <>
          <td className={cn(BODY_CELL, TRACK.assignee)}>
            {hero ? (
              <span className="flex min-w-0 items-center gap-[6px]">
                <Avatar className="size-[24px] shrink-0">
                  {hero.user.avatar_url ? (
                    <AvatarImage src={hero.user.avatar_url} alt={hero.user.name} />
                  ) : null}
                  <AvatarFallback className="text-fine">{initialsOf(hero.user.name)}</AvatarFallback>
                </Avatar>
                <span className="truncate text-ink-2">{hero.user.name || hero.user.email}</span>
              </span>
            ) : (
              <span className="text-muted-foreground">{t("kanban.table.unassigned")}</span>
            )}
          </td>

          <td className={cn(BODY_CELL, TRACK.due, "tabular-nums")}>
            {card.due_date ? <DueDate dueDate={card.due_date} overdue={overdue} /> : null}
          </td>
        </>
      ) : null}

      <td className={BODY_CELL}>
        <span className="flex flex-col items-start gap-[2px]">
          <CardDependencyWords card={card} inActiveColumn={inActiveColumn} />
        </span>
      </td>

      <td className={cn(BODY_CELL, TRACK.actions, "py-[6px] pr-0")}>
        <RowActions card={card} slug={slug} boardId={boardId} rowRef={rowRef} />
      </td>
    </tr>
  );
}

function RowActions({
  card,
  slug,
  boardId,
  rowRef,
}: {
  card: Card;
  slug: string;
  boardId: string;
  rowRef: RefObject<HTMLTableRowElement | null>;
}) {
  const { t } = useTranslation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const deleteCard = useDeleteCard(slug, boardId);
  const bulkSetDeps = useBulkSetDependencies(slug, boardId);
  const hasDeps = (card.depends_on_count ?? 0) > 0;

  // The row opens the card on click, and the menu content is portaled but
  // still bubbles through the React tree; every handler here stops
  // propagation so the sheet never opens behind the menu or the dialog.
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  return (
    <div onClick={stop} onKeyDown={stop} onPointerDown={stop} className="flex justify-end">
      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label={t("kanban.board.card.actionsFor", { title: card.title })}
          className="flex size-[32px] items-center justify-center rounded-[var(--radius-cap)] text-ink-2 transition-colors hover:bg-surface-2 hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:size-[44px]"
        >
          <MoreVertical className="size-[16px]" aria-hidden />
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuItem
            aria-disabled={!hasDeps}
            className={cn(!hasDeps && "pointer-events-none opacity-50")}
            onClick={() => {
              if (hasDeps) {
                bulkSetDeps.mutate({ cardId: card.id, dependsOnCardIds: [] });
              }
            }}
          >
            <Unlink className="size-[16px]" aria-hidden />
            {t("kanban.table.removeDependencies")}
          </DropdownMenuItem>
          <DropdownMenuItem className="text-destructive" onClick={() => setConfirmOpen(true)}>
            <Trash2 className="size-[16px]" aria-hidden />
            {t("kanban.table.deleteCard")}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <DeleteCardConfirm
        open={confirmOpen}
        title={card.title}
        pending={deleteCard.isPending}
        onCancel={() => setConfirmOpen(false)}
        onConfirm={() => {
          // Focus sits in the dialog, outside the row, when the row goes.
          if (rowRef.current) keepFocusWhenRowLeaves(rowRef.current);
          deleteCard.mutate(card.id);
          setConfirmOpen(false);
        }}
      />
    </div>
  );
}

function DeleteCardConfirm({
  open,
  title,
  pending,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const { t } = useTranslation();
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? null : onCancel())}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{t("kanban.table.confirmDeleteTitle")}</DialogTitle>
          <DialogDescription>
            {t("kanban.table.confirmDeleteBody", { title: title ?? "" })}
          </DialogDescription>
        </DialogHeader>
        <DialogFooter>
          <Button variant="outline" onClick={onCancel} disabled={pending}>
            {t("common.cancel")}
          </Button>
          <Button variant="destructive" onClick={onConfirm} disabled={pending}>
            {pending ? t("common.saving") : t("common.delete")}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
