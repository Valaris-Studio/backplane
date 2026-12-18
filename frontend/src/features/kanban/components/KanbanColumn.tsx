// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useDroppable } from "@dnd-kit/core";
import { SortableContext, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Plus } from "lucide-react";
import { RichTooltip, useTooltipContent } from "@/components/ui/rich-tooltip";
import { ScrollArea } from "@/components/ui/scroll-area";
import { cn } from "@/lib/utils";
import type { Card, Column, ColumnType } from "@/types/kanban";
import { useUpdateColumn } from "../api/use-columns";
import { sortCards, useColumnSort } from "../hooks/use-column-sort";
import { CREATE_CARD_HOTKEY } from "../hooks/use-create-card-hotkey";
import { columnSortableId } from "../utils/column-sortable";
import { ColumnHeader } from "./ColumnHeader";
import { CreateCardDialog } from "./CreateCardDialog";
import { KanbanCard, type CardDensity } from "./KanbanCard";

interface Props {
  column: Column;
  columns: Column[];
  slug: string;
  boardId: string;
  onRenameColumn: (columnId: string, name: string) => void;
  onDeleteColumn: (columnId: string) => void;
  onCardClick: (card: Card) => void;
  // True when the board-level DnD hook has resolved this column as the drop
  // target. The column's own `isOver` only fires when the pointer is over the
  // column's droppable zone (not a card inside it), so we take the broader
  // signal from the hook so hovering a card still marks its parent column.
  isDropTarget?: boolean;
  // True while any card on the board is being dragged.
  isDragActive?: boolean;
  // When the board-level filter bar has selected a non-manual sort, the column
  // hands off ordering to the board: it renders cards in the (already-sorted)
  // order received and disables its own per-column sort so users aren't
  // fighting two sources of truth.
  boardSortActive?: boolean;
  // `visibleCount` is the post-filter card count for THIS column; `totalCount`
  // is the unfiltered count. When they differ the header reads "visible/total".
  visibleCount?: number;
  totalCount?: number;
  // Frozen board: the add-card affordance is REMOVED (the frozen notice says
  // why); column reorder AND card drags are disabled at their draggables,
  // which is what prevents drag activation now that the sensor list is
  // length-stable (see use-kanban-dnd).
  isFrozen?: boolean;
  density?: CardDensity;
  // Passed straight to ColumnHeader's done-gate mark.
  doneGateOverride?: boolean | null;
  // The column the `n` shortcut opens "Add card" on; it carries the key hint.
  isHotkeyTarget?: boolean;
  // The card whose sheet is open, marked on its card.
  openCardId?: string | null;
  // Narrow screens show one column at a time at full width, its head folded
  // into the column picker's row (`headFoldedInto`).
  fullWidth?: boolean;
  headFoldedInto?: HTMLElement | null;
  // Moves this column one place left (-1) or right (1) without dragging.
  // Absent on a frozen board.
  onMoveColumn?: (columnId: string, offset: -1 | 1) => void;
  canMoveLeft?: boolean;
  canMoveRight?: boolean;
}

export function KanbanColumn({
  column,
  columns,
  slug,
  boardId,
  onRenameColumn,
  onDeleteColumn,
  onCardClick,
  isDropTarget = false,
  isDragActive = false,
  boardSortActive = false,
  visibleCount,
  totalCount,
  isFrozen = false,
  density = "comfortable",
  doneGateOverride,
  isHotkeyTarget = false,
  openCardId = null,
  fullWidth = false,
  headFoldedInto = null,
  onMoveColumn,
  canMoveLeft = false,
  canMoveRight = false,
}: Props) {
  const updateColumn = useUpdateColumn(slug, boardId);
  const { t } = useTranslation();
  const [createOpen, setCreateOpen] = useState(false);
  const [sortMode, setSortMode] = useColumnSort(boardId, column.id);
  const { setNodeRef, isOver } = useDroppable({
    id: column.id,
    data: { type: "column" },
  });
  // Column reorder: the WRAPPER is the sortable node (it translates while
  // siblings reorder), but activation listeners live on the header only so
  // card drags inside the body never start a column drag. The sortable
  // attributes are deliberately NOT spread: they would turn the header into a
  // focusable button wrapping the sort and menu buttons.
  const {
    listeners: sortableListeners,
    setNodeRef: setSortableNodeRef,
    setActivatorNodeRef,
    transform,
    transition,
  } = useSortable({
    id: columnSortableId(column.id),
    data: { type: "column-reorder", column },
    disabled: isFrozen,
  });

  // Dedupe by id as a seatbelt: optimistic updates + WS refetches can briefly
  // deliver a cache where the same card appears twice (e.g. a 429 partial
  // refetch arriving mid-mutation). A dup here would crash dnd-kit's
  // SortableContext and trigger React's "duplicate key" warning.
  // Memoized so the card array keeps its identity across the parent re-renders
  // dnd-kit fires on every pointer move.
  const sortedCards = useMemo(() => {
    const seen = new Set<string>();
    const deduped = column.cards.filter((c) => {
      if (seen.has(c.id)) return false;
      seen.add(c.id);
      return true;
    });
    return boardSortActive ? deduped : sortCards(deduped, sortMode);
  }, [column.cards, boardSortActive, sortMode]);

  // SortableContext rebuilds its context value whenever `items` changes
  // IDENTITY (not contents), and every useSortable consumer reads that value,
  // so a fresh array here re-renders every card in the column even when the
  // order is untouched. Reuse the previous array whenever the id sequence is
  // unchanged.
  const cardIdsRef = useRef<string[]>([]);
  const nextCardIds = sortedCards.map((card) => card.id);
  const cardIds =
    nextCardIds.length === cardIdsRef.current.length
    && nextCardIds.every((id, i) => id === cardIdsRef.current[i])
      ? cardIdsRef.current
      : (cardIdsRef.current = nextCardIds);

  // Read through a ref so a caller passing a fresh `onCardClick` each render
  // doesn't invalidate the handler map (and with it every card's memo).
  const onCardClickRef = useRef(onCardClick);
  onCardClickRef.current = onCardClick;

  // One stable callback per card id: KanbanCard's React.memo depends on it.
  // The card is read from a ref rather than captured, so a WS patch to ONE
  // card doesn't hand its untouched siblings new callbacks.
  const cardsByIdRef = useRef(new Map<string, Card>());
  cardsByIdRef.current = new Map(sortedCards.map((card) => [card.id, card]));

  const clickHandlersRef = useRef(new Map<string, () => void>());
  for (const id of clickHandlersRef.current.keys()) {
    if (!cardsByIdRef.current.has(id)) clickHandlersRef.current.delete(id);
  }
  for (const id of cardsByIdRef.current.keys()) {
    if (clickHandlersRef.current.has(id)) continue;
    clickHandlersRef.current.set(id, () => {
      const card = cardsByIdRef.current.get(id);
      if (card) onCardClickRef.current(card);
    });
  }
  const cardClickHandlers = clickHandlersRef.current;

  const highlightActive = isOver || isDropTarget;
  const columnType: ColumnType | null = column.column_type;
  // `column.cards` is the filtered list: whether the column itself is empty
  // is told by its unfiltered total.
  const isEmptyColumn = (totalCount ?? column.cards.length) === 0;

  // What adding a card does, said by the Add card button itself (it is the
  // tip's trigger: no help stop of its own). The scheduler's note only where
  // it applies: blocked and done columns, which the scheduler passes over.
  const addCardTip = useTooltipContent("kanban.addCardButton");
  const schedulerNote =
    columnType === "blocked" || columnType === "done"
      ? addCardTip.callouts?.find((callout) => callout.variant === "note")?.text
      : undefined;
  const addCardSummary = [addCardTip.summary, schedulerNote].filter(Boolean).join(" ");
  const withAddCardTip = (button: ReactNode, className?: string) => (
    <RichTooltip summary={addCardSummary} side="top" className={className}>
      {button}
    </RichTooltip>
  );

  const addCardContent = (
    <>
      <Plus aria-hidden className="size-[14px]" />
      {t("columns.addCard")}
      {isHotkeyTarget ? (
        <kbd
          aria-hidden="true"
          className="ml-auto rounded-[2px] border border-control px-[5px] font-data text-xs leading-[18px] text-ink-2 pointer-coarse:hidden"
        >
          {CREATE_CARD_HOTKEY}
        </kbd>
      ) : null}
    </>
  );

  return (
    <section
      ref={setSortableNodeRef}
      style={{
        transform: CSS.Translate.toString(transform) ?? undefined,
        transition,
      }}
      aria-label={column.name}
      aria-dropeffect={isDragActive ? "move" : undefined}
      data-kanban-column
      data-column-id={column.id}
      data-drop-target={highlightActive ? "true" : undefined}
      className={cn(
        // `relative` keeps visually hidden text (an sr-only count) inside the
        // horizontal scroller; without it a column scrolled out of view
        // positions that text against the page and widens the document.
        "relative flex h-full min-h-0 shrink-0 flex-col",
        fullWidth ? "w-full" : "w-[262px]",
        // The drop target is a drawn boundary around the lane (shape, not a
        // hue); outline keeps the cards from shifting under the pointer.
        "outline-offset-4 transition-[outline-color] duration-150 ease-out",
        highlightActive && "outline-2 outline-control",
      )}
    >
      <div
        ref={setActivatorNodeRef}
        {...sortableListeners}
        data-column-drag-handle
        className={cn(!isFrozen && "cursor-grab active:cursor-grabbing")}
      >
        <ColumnHeader
          name={column.name}
          columnType={column.column_type}
          cardCount={column.cards.length}
          slug={slug}
          visibleCount={visibleCount}
          totalCount={totalCount}
          onRename={(name) => onRenameColumn(column.id, name)}
          onTypeChange={(newType: ColumnType | null) =>
            updateColumn.mutate({ columnId: column.id, column_type: newType })
          }
          onDelete={() => onDeleteColumn(column.id)}
          sortMode={sortMode}
          onSortChange={setSortMode}
          sortDisabled={boardSortActive}
          doneGateOverride={doneGateOverride}
          onMoveLeft={onMoveColumn && canMoveLeft ? () => onMoveColumn(column.id, -1) : undefined}
          onMoveRight={onMoveColumn && canMoveRight ? () => onMoveColumn(column.id, 1) : undefined}
          folded={fullWidth}
          foldedInto={headFoldedInto}
        />
      </div>
      <ScrollArea ref={setNodeRef} className="min-h-0 flex-1">
        <SortableContext items={cardIds} strategy={verticalListSortingStrategy}>
          <div className={cn("grid content-start pb-[8px] pt-[2px]", density === "compact" ? "gap-[4px]" : "gap-[6px]")}>
            {sortedCards.map((card) => (
              <KanbanCard
                key={card.id}
                card={card}
                boardId={boardId}
                isFrozen={isFrozen}
                density={density}
                columnType={columnType}
                isOpen={card.id === openCardId}
                onClick={cardClickHandlers.get(card.id)!}
              />
            ))}
            {sortedCards.length === 0 ? (
              <p className="px-[2px] py-[8px] text-small text-muted-foreground">
                {isEmptyColumn
                  ? t("kanban.board.column.empty", { name: column.name })
                  : t("kanban.filterBar.noMatchesInColumn")}
              </p>
            ) : null}
            {/* An empty column offers its next step right under the sentence
                that says so, not at the far end of an empty lane. */}
            {isEmptyColumn && !isFrozen ? (
              <div className="flex items-center justify-self-start">
                {withAddCardTip(
                  <button
                    type="button"
                    onClick={() => setCreateOpen(true)}
                    aria-keyshortcuts={isHotkeyTarget ? CREATE_CARD_HOTKEY : undefined}
                    data-add-card
                    className={cn(
                      "inline-flex h-[36px] items-center gap-[8px] rounded-[2px] px-[14px] text-[13.5px] font-bold text-foreground ring-1 ring-inset ring-control",
                      "pointer-coarse:h-[48px]",
                      "transition-colors duration-150 ease-out hover:bg-card",
                      "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                    )}
                  >
                    {addCardContent}
                  </button>,
                )}
              </div>
            ) : null}
          </div>
        </SortableContext>
      </ScrollArea>
      {!isFrozen && !isEmptyColumn ? (
        <div data-column-foot className="flex shrink-0 items-center border-t border-border">
          {withAddCardTip(
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              aria-keyshortcuts={isHotkeyTarget ? CREATE_CARD_HOTKEY : undefined}
              data-add-card
              className={cn(
                "flex min-w-0 flex-1 items-center gap-[7px] px-[6px] text-left text-small font-semibold text-ink-2",
                "h-[34px] pointer-coarse:h-[48px]",
                "transition-colors duration-150 ease-out hover:text-foreground",
                "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              )}
            >
              {addCardContent}
            </button>,
            // The button spans the foot row through the tip's wrappers.
            "min-w-0 flex-1 [&>span]:min-w-0 [&>span]:flex-1",
          )}
        </div>
      ) : null}
      {createPortal(
        <CreateCardDialog
          slug={slug}
          boardId={boardId}
          columnId={column.id}
          columns={columns}
          existingCards={sortedCards}
          open={createOpen}
          onOpenChange={setCreateOpen}
        />,
        document.body,
      )}
    </section>
  );
}
