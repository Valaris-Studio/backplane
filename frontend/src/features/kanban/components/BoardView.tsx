// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DndContext, DragOverlay } from "@dnd-kit/core";
import { SortableContext, arrayMove, horizontalListSortingStrategy } from "@dnd-kit/sortable";
import { gsap } from "gsap";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import { useLocation, useParams, useSearchParams } from "react-router-dom";
import { Lock, Plus } from "lucide-react";
import { Figure, Lamp, playPlaneArrival } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/layout/EmptyState";
import { useNarrowBoard } from "../hooks/use-narrow-board";
import { BoardSkeleton } from "./BoardSkeleton";
import { useReducedMotion } from "@/hooks/use-reduced-motion";
import { useWorkspaceAdmin } from "@/hooks/useWorkspaceAdmin";
import { isApiError } from "@/lib/api-error";
import { cn } from "@/lib/utils";
import type { Card, Column } from "@/types/kanban";
import { useBoard, useUnfreezeBoard } from "../api/use-boards";
import { useCardDetail } from "../api/use-card-detail";
import { useDeleteColumn, useUpdateColumn } from "../api/use-columns";
import { useBoardDependencies, useBoardDependencyValidation } from "../api/use-dependencies";
import { BoardCardActionsProvider, type BoardCardActions } from "../hooks/board-card-actions";
import {
  BoardFiltersProvider,
  useSharedBoardFilters,
  type BoardFiltersState,
} from "../hooks/board-filters-context";
import { useCreateCardHotkey } from "../hooks/use-create-card-hotkey";
import { DependencyHighlightProvider } from "../hooks/use-dependency-highlight";
import { useKanbanDnd } from "../hooks/use-kanban-dnd";
import { useOptimisticCardMove } from "../hooks/use-optimistic-card-move";
import { useReorderColumns } from "../hooks/use-reorder-columns";
import { CARD_SEARCH_PARAM } from "../utils/card-link";
import { columnSortableId } from "../utils/column-sortable";
import { boardDragAccessibility } from "../utils/drag-announcements";
import { keepFocusWhenCardLeaves } from "../utils/focus-after-removal";
import { computeColumnMove } from "../utils/list-move";
import { BoardNoResults } from "./BoardNoResults";
import { CardDetailSheet } from "./CardDetailSheet";
import { CreateCardDialog } from "./CreateCardDialog";
import { CreateColumnDialog } from "./CreateColumnDialog";
import { DependencyValidationPanel } from "./DependencyValidationPanel";
import { KanbanCard, type CardDensity } from "./KanbanCard";
import { KanbanColumn } from "./KanbanColumn";
import { KanbanTableView } from "./KanbanTableView";

// The overlay ghost is not clickable; a module constant keeps KanbanCard's
// memo boundary intact instead of handing it a fresh arrow each frame.
function noop() {}

// Frames to wait for the optimistic move to render the card in its new
// column before the plane lands on the column's count instead.
const ARRIVAL_WAIT_FRAMES = 8;

// The drag-overlay "pick up": the card scales up and tilts into its carry
// angle while the shadow blooms. A floating thing is allowed its shadow.
// Exported for tests.
export function DragGhost({
  card,
  boardId,
  density = "comfortable",
}: {
  card: Card;
  boardId: string;
  density?: CardDensity;
}) {
  const reducedMotion = useReducedMotion();
  const ghostRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const element = ghostRef.current;
    if (!element || reducedMotion) return;
    // Only NUMBERS are tweened: gsap's complex-string interpolator would tween
    // every number inside a color-mix()/var() shadow string (including the 900
    // in the token name, emitting invalid CSS mid-tween), so the deep shadow
    // lives on a static overlay whose opacity rides the --pickup-shadow var.
    const tween = gsap.fromTo(
      element,
      { scale: 1, rotate: 0, "--pickup-shadow": 0 },
      {
        scale: 1.04,
        rotate: 1.5,
        "--pickup-shadow": 1,
        duration: 0.18,
        ease: "power2.out",
      },
    );
    return () => { tween.kill(); };
  }, [reducedMotion]);

  return (
    // Static tilt fallback when the tween is skipped (reduced motion).
    <div ref={ghostRef} className={reducedMotion ? "w-[262px] rotate-1" : "relative w-[262px]"}>
      {reducedMotion ? null : (
        <span
          aria-hidden
          className="pointer-events-none absolute inset-0 rounded-[4px] shadow-float"
          style={{ opacity: "var(--pickup-shadow, 0)" }}
        />
      )}
      <KanbanCard card={card} boardId={boardId} density={density} onClick={noop} />
    </div>
  );
}

// Overlay ghost for column reorder: just the header strip (name + count).
// Rendering the whole card list in the overlay would be heavy and noisy; the
// in-flow columns already move to preview the new order.
function ColumnDragGhost({ column }: { column: Column }) {
  return (
    <div className="flex w-[262px] items-baseline gap-[8px] rounded-[2px] bg-background px-[8px] py-[4px] shadow-float outline-2 outline-control">
      <span className="truncate font-display text-[15px] font-semibold text-foreground">{column.name}</span>
      <Figure className="text-[12.5px] text-ink-2">{column.cards.length}</Figure>
    </div>
  );
}

// Shown whenever the board is frozen (columns view AND empty state). The only
// action is Unfreeze, and only the workspace OWNER gets it: freezing is an
// ownership-level control, so `role === "owner"` deliberately, not `isAdmin`
// (which collapses admin+owner).
function FrozenNotice({ slug, boardId }: { slug: string; boardId: string }) {
  const { t } = useTranslation();
  const { role, isLoading } = useWorkspaceAdmin(slug);
  const unfreezeMutation = useUnfreezeBoard(slug, boardId);
  const canUnfreeze = !isLoading && role === "owner";

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-[12px] gap-y-[4px] rounded-[4px] bg-card px-[14px] py-[9px] text-body ring-1 ring-inset ring-control"
    >
      <Lock aria-hidden className="size-[16px] shrink-0 text-ink-2" />
      <span className="font-semibold text-foreground">{t("kanban.frozen.bannerTitle")}</span>
      <span className="text-ink-2">{t("kanban.frozen.bannerBody")}</span>
      {canUnfreeze ? (
        <Button
          size="sm"
          variant="outline"
          className="ml-auto"
          onClick={() => unfreezeMutation.mutate()}
          disabled={unfreezeMutation.isPending}
        >
          {t("kanban.frozen.unfreeze")}
        </Button>
      ) : null}
    </div>
  );
}

// Why the server refused a move, in the product's words where it gave a
// reason we know.
function moveRefusalReason(t: TFunction, error: unknown): string {
  if (isApiError(error) && error.errorCode === "completion_acceptance_required") {
    return t("kanban.board.card.moveRefusedReason.completionAcceptance");
  }
  return t("kanban.board.card.moveRefusedReason.generic");
}

function MoveRefusalNotice({ message, onDismiss }: { message: string; onDismiss: () => void }) {
  const { t } = useTranslation();
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-x-[12px] gap-y-[4px] rounded-[4px] bg-card px-[14px] py-[9px] text-body ring-1 ring-inset ring-control"
    >
      <Lamp kind="failure" />
      <span className="min-w-0 flex-1 text-foreground">{message}</span>
      <button
        type="button"
        onClick={onDismiss}
        className="rounded-sm text-small font-semibold text-foreground underline decoration-control underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-[44px]"
      >
        {t("common.close")}
      </button>
    </div>
  );
}

/**
 * The kanban surface. Inside the board layout it shares that layout's filter
 * state (the head's status sentence and quick filters act on these columns);
 * mounted on its own it keeps a filter state of its own.
 */
export function BoardView() {
  const shared = useSharedBoardFilters();
  const { slug = "", boardId = "" } = useParams();
  if (shared) return <BoardSurface filters={shared} />;
  return (
    <BoardFiltersProvider slug={slug} boardId={boardId}>
      <BoardView />
    </BoardFiltersProvider>
  );
}

function BoardSurface({ filters }: { filters: BoardFiltersState }) {
  const { t } = useTranslation();
  const { slug = "", boardId = "" } = useParams();
  const location = useLocation();
  const { data: board, isLoading } = useBoard(slug, boardId);
  const [selectedCardId, setSelectedCardId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const cardParam = searchParams.get(CARD_SEARCH_PARAM);
  const isNarrow = useNarrowBoard();
  const [narrowColumnId, setNarrowColumnId] = useState<string | null>(null);
  // Where the shown column's sort and menu render on a phone (see ColumnPicker).
  const [pickerControlsSlot, setPickerControlsSlot] = useState<HTMLElement | null>(null);
  const [moveAnnouncement, setMoveAnnouncement] = useState("");
  const [moveRefusal, setMoveRefusal] = useState<string | null>(null);

  // Keep the requested identity even when the board's summary omits it. Only
  // the exact detail endpoint can resolve it or explain current unavailability.
  // Retain the selection during close animation, after explicit URL removal.
  useEffect(() => {
    if (!cardParam) {
      setSheetOpen(false);
      return;
    }
    if (!board) return;
    setSelectedCardId(cardParam);
    setSheetOpen(true);
  }, [cardParam, board]);
  const selectedCard = useMemo<Card | null>(() => {
    if (!selectedCardId || !board) return null;
    for (const column of board.columns) {
      const hit = column.cards.find((c) => c.id === selectedCardId);
      if (hit) return hit;
    }
    return null;
  }, [selectedCardId, board]);
  // The board payload carries description EXCERPTS (summary mode), so the sheet
  // reads the one open card in full before handing it to the rich-text editor.
  const {
    card: hydratedCard, isDetailLoaded, detailFailure, isDetailFetching, retryDetail,
  } = useCardDetail(
    slug,
    boardId,
    selectedCard,
    sheetOpen,
    cardParam ?? selectedCardId,
  );
  const [columnDialogOpen, setColumnDialogOpen] = useState(false);
  const [boardCreateColumnId, setBoardCreateColumnId] = useState<string | null>(null);

  const updateColumn = useUpdateColumn(slug, boardId);
  const deleteColumn = useDeleteColumn(slug, boardId);
  const moveMutation = useOptimisticCardMove(slug, boardId);
  const reorderColumns = useReorderColumns(slug, boardId);

  const {
    filteredColumns,
    visibleCount,
    totalCount,
    boardSortActive,
    view,
    columnCounts,
  } = filters;

  // Compact is the board layout at a smaller card size: same columns, same
  // dnd, same WS updates, so it flows through every board branch below.
  const density: CardDensity = view.viewMode === "compact" ? "compact" : "comfortable";

  // The dependency tree only renders in the table view under the dependency
  // sort. Fetch the edges lazily for exactly that case.
  const treeMode = view.viewMode === "list" && view.controls.sortId === "dependency";
  const { data: dependencyEdges } = useBoardDependencies(slug, boardId, treeMode);

  // Validation surfaces in the table view only.
  const validationEnabled = view.viewMode === "list";
  const { data: validation } = useBoardDependencyValidation(slug, boardId, validationEnabled);

  // The plane lands where the card went: on the card once the optimistic move
  // has rendered it, else on the destination column's count (or its tab in
  // the narrow column picker). Only ever called for the signed-in person's
  // own moves, never for moves arriving over the websocket.
  const celebrateDoneArrival = useCallback((cardId: string, columnId: string, from?: DOMRect) => {
    let framesLeft = ARRIVAL_WAIT_FRAMES;
    const land = () => {
      const column = [...document.querySelectorAll<HTMLElement>("[data-kanban-column]")].find(
        (element) => element.dataset.columnId === columnId,
      );
      const card = column
        ? [...column.querySelectorAll<HTMLElement>("[data-card-root]")].find(
            (element) => element.dataset.cardId === cardId,
          )
        : undefined;
      if (card) {
        card.scrollIntoView?.({ block: "nearest", inline: "nearest" });
        playPlaneArrival(card, { from });
        return;
      }
      if (framesLeft > 0) {
        framesLeft -= 1;
        window.requestAnimationFrame(land);
        return;
      }
      const fallback =
        column?.querySelector<HTMLElement>("[data-column-count]")
        ?? [...document.querySelectorAll<HTMLElement>("[data-column-tab]")].find(
          (element) => element.dataset.columnTab === columnId,
        );
      if (fallback) playPlaneArrival(fallback, { from });
    };
    window.requestAnimationFrame(land);
  }, []);

  const columnNameOf = useCallback(
    (columnId: string) => board?.columns.find((column) => column.id === columnId)?.name ?? "",
    [board?.columns],
  );
  const dragAccessibility = useMemo(
    () => boardDragAccessibility(t, (columnId) => columnNameOf(columnId) || null),
    [t, columnNameOf],
  );

  // Both outcomes are told only once the server has answered: an arrival
  // decorates a move that happened, and a refusal says why the card stayed.
  const handleCardMoved = useCallback(
    (card: Card, targetColumnId: string, from?: DOMRect) => {
      setMoveRefusal(null);
      const target = board?.columns.find((column) => column.id === targetColumnId);
      if (target?.column_type === "done" && card.column_id !== targetColumnId) {
        celebrateDoneArrival(card.id, targetColumnId, from);
      }
    },
    [board?.columns, celebrateDoneArrival],
  );

  const handleCardMoveRefused = useCallback(
    (card: Card, targetColumnId: string, error: unknown) => {
      setMoveAnnouncement("");
      setMoveRefusal(
        t("kanban.board.card.moveRefused", {
          to: columnNameOf(targetColumnId),
          from: columnNameOf(card.column_id),
          reason: moveRefusalReason(t, error),
        }),
      );
    },
    [columnNameOf, t],
  );

  const {
    sensors,
    collisionDetection,
    activeCard,
    activeColumn,
    overColumnId,
    handleDragStart,
    handleDragOver,
    handleDragEnd,
    handleDragCancel,
  } = useKanbanDnd(slug, boardId, board, {
    onCardMoved: handleCardMoved,
    onCardMoveRefused: handleCardMoveRefused,
  });

  // "Move to…" from a card menu: the same mutation and the same landing rule
  // as dropping a card on a column's empty space (end of the column).
  const moveCardToColumn = useCallback(
    (card: Card, columnId: string) => {
      if (!board || board.is_frozen) return;
      const move = computeColumnMove(card.id, card.column_id, columnId, board.columns);
      if (!move) return;
      const origin = [...document.querySelectorAll<HTMLElement>("[data-card-root]")]
        .find((element) => element.dataset.cardId === card.id)
        ?.getBoundingClientRect();
      keepFocusWhenCardLeaves(card.id);
      setMoveAnnouncement("");
      moveMutation.mutateAsync(move).then(
        () => {
          setMoveAnnouncement(t("kanban.board.card.moved", { name: columnNameOf(columnId) }));
          handleCardMoved(card, columnId, origin);
        },
        (error: unknown) => handleCardMoveRefused(card, columnId, error),
      );
    },
    [board, moveMutation, handleCardMoved, handleCardMoveRefused, columnNameOf, t],
  );

  // The column menu's move left/right: the same reorder, and the same order
  // rule, as dragging a column header.
  const columnOrder = useMemo(
    () => (board ? [...board.columns].sort((a, b) => a.position - b.position).map((column) => column.id) : []),
    [board],
  );
  const handleMoveColumn = useCallback(
    (columnId: string, offset: -1 | 1) => {
      const from = columnOrder.indexOf(columnId);
      const to = from + offset;
      if (from === -1 || to < 0 || to >= columnOrder.length) return;
      reorderColumns.mutate({ column_ids: arrayMove(columnOrder, from, to) });
    },
    [columnOrder, reorderColumns],
  );

  const cardActions = useMemo<BoardCardActions>(
    () => ({ columns: board?.columns ?? [], moveCardToColumn }),
    [board?.columns, moveCardToColumn],
  );

  // List view reads best sorted by dependency. Switch the still-default
  // `manual` sort to `dependency` on first entry; leave any deliberate user
  // choice untouched.
  useEffect(() => {
    if (view.viewMode === "list" && view.controls.sortId === "manual") {
      view.controls.setSortId("dependency");
    }
  }, [view.viewMode, view.controls]);

  // The `n` shortcut targets the board's leftmost column, NOT the leftmost
  // VISIBLE one: a filter that hides the first column shouldn't silently
  // retarget a shortcut whose hint sits on the leftmost column.
  const hotkeyTargetColumn = useMemo(() => {
    if (!board || board.columns.length === 0) return null;
    return [...board.columns].sort((a, b) => a.position - b.position)[0];
  }, [board]);

  // Matches the add-card button's own availability: it is REMOVED on a frozen
  // board, so the keyboard must not offer the mutation either.
  const hotkeyTargetColumnId = hotkeyTargetColumn?.id ?? null;
  const openHotkeyCardDialog = useCallback(
    () => setBoardCreateColumnId(hotkeyTargetColumnId),
    [hotkeyTargetColumnId],
  );
  useCreateCardHotkey(hotkeyTargetColumn !== null && board?.is_frozen !== true, openHotkeyCardDialog);
  const boardCreateColumn = board?.columns.find((column) => column.id === boardCreateColumnId) ?? null;

  // Sheet → URL: opening pushes ?card=<id> (back button closes the sheet),
  // closing strips it with replace so dismissals don't pile up in history.
  // Memoized because KanbanColumn hands these straight to KanbanCard's memo
  // boundary: a fresh identity per render would re-render every card.
  const focusCardById = useCallback(
    (cardId: string) => {
      // The route guard must approve departure before the URL effect selects
      // another card; changing local selection here discards the current draft.
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set(CARD_SEARCH_PARAM, cardId);
        return next;
      }, { state: location.state });
    },
    [setSearchParams, location.state],
  );

  const handleCardClick = useCallback((card: Card) => focusCardById(card.id), [focusCardById]);

  const handleSheetOpenChange = useCallback(
    (open: boolean) => {
      if (open) setSheetOpen(true);
      if (!open) {
        // Keep the editor visible until its URL departure is approved.
        setSearchParams(
          (prev) => {
            const next = new URLSearchParams(prev);
            next.delete(CARD_SEARCH_PARAM);
            return next;
          },
          { replace: true, state: location.state },
        );
      }
    },
    [setSearchParams, location.state],
  );

  const handleRenameColumn = useCallback(
    (columnId: string, name: string) => updateColumn.mutate({ columnId, name }),
    [updateColumn],
  );

  const handleDeleteColumn = useCallback(
    (columnId: string) => deleteColumn.mutate(columnId),
    [deleteColumn],
  );

  // Sorting in the render body handed every column a new array identity on
  // each of dnd-kit's per-pointer-move re-renders.
  const sortedColumns = useMemo(
    () => [...filteredColumns].sort((a, b) => a.position - b.position),
    [filteredColumns],
  );

  const narrowColumn = isNarrow
    ? (sortedColumns.find((column) => column.id === narrowColumnId) ?? sortedColumns[0] ?? null)
    : null;

  if (isLoading) return <BoardSkeleton />;

  if (!board) {
    return <p className="text-muted-foreground">{t("boards.notFound")}</p>;
  }

  const isFrozen = board.is_frozen === true;
  const openCardId = sheetOpen ? selectedCardId : null;
  const filtersNarrowEverything =
    totalCount > 0 && visibleCount === 0 && (view.controls.activeFilterCount > 0 || view.controls.search.length > 0);
  const visibleColumns = narrowColumn ? [narrowColumn] : sortedColumns;

  return (
    // data-frozen is the CSS hook for the frozen card treatment (see index.css).
    <div
      data-frozen={isFrozen ? "true" : undefined}
      className={cn(
        "flex h-full min-h-0 flex-col gap-[6px]",
        // On phones the column foot must clear the fixed bottom navigation.
        isNarrow && "pb-[calc(64px+env(safe-area-inset-bottom))]",
      )}
    >
      {isFrozen ? <FrozenNotice slug={slug} boardId={boardId} /> : null}
      {moveRefusal ? <MoveRefusalNotice message={moveRefusal} onDismiss={() => setMoveRefusal(null)} /> : null}
      {validationEnabled ? (
        <DependencyValidationPanel validation={validation} onFocusCard={focusCardById} />
      ) : null}
      {/* Said above the board, never instead of it: the columns, their menus,
          Add card and New column all stay where the person expects them. */}
      {filtersNarrowEverything ? <BoardNoResults filters={filters} /> : null}
      <BoardCardActionsProvider value={cardActions}>
      <DependencyHighlightProvider slug={slug} boardId={boardId}>
      {view.viewMode === "list" ? (
        <KanbanTableView
          columns={sortedColumns}
          columnCounts={columnCounts}
          onCardClick={handleCardClick}
          slug={slug}
          boardId={boardId}
          isFrozen={isFrozen}
          treeMode={treeMode}
          edges={dependencyEdges ?? []}
        />
      ) : board.columns.length === 0 ? (
        // A board starts with no columns, and a bare drag surface gives a
        // first-time person nothing to act on: name the next step instead.
        <div data-testid="board-empty-state">
          <EmptyState
            title={t("kanban.emptyBoard.title")}
            description={t("kanban.board.states.emptyBoardDescription")}
            action={
              !isFrozen ? (
                <Button type="button" className="gap-[8px]" onClick={() => setColumnDialogOpen(true)}>
                  <Plus aria-hidden className="size-[16px]" />
                  {t("kanban.emptyBoard.action")}
                </Button>
              ) : undefined
            }
          />
        </div>
      ) : (
      <DndContext
        sensors={sensors}
        collisionDetection={collisionDetection}
        accessibility={dragAccessibility}
        onDragStart={handleDragStart}
        onDragOver={handleDragOver}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        {narrowColumn ? (
          <ColumnPicker
            columns={sortedColumns}
            currentColumnId={narrowColumn.id}
            columnCounts={columnCounts}
            controlsSlotRef={setPickerControlsSlot}
            onSelect={setNarrowColumnId}
            onAddCard={isFrozen ? undefined : () => setBoardCreateColumnId(narrowColumn.id)}
            onAddColumn={isFrozen ? undefined : () => setColumnDialogOpen(true)}
          />
        ) : null}
        <div className={cn("flex min-h-0 flex-1 gap-[12px]", narrowColumn ? "overflow-hidden" : "overflow-x-auto")}>
          <SortableContext
            items={visibleColumns.map((column) => columnSortableId(column.id))}
            strategy={horizontalListSortingStrategy}
          >
          {visibleColumns.map((column) => (
            <KanbanColumn
              key={column.id}
              column={column}
              columns={board.columns}
              slug={slug}
              boardId={boardId}
              onRenameColumn={handleRenameColumn}
              onDeleteColumn={handleDeleteColumn}
              onCardClick={handleCardClick}
              isFrozen={isFrozen}
              isDropTarget={overColumnId === column.id}
              isDragActive={activeCard != null}
              boardSortActive={boardSortActive}
              density={density}
              doneGateOverride={board.enforce_done_merge_gate}
              visibleCount={columnCounts[column.id]?.visible ?? 0}
              totalCount={columnCounts[column.id]?.total ?? 0}
              isHotkeyTarget={column.id === hotkeyTargetColumn?.id}
              openCardId={openCardId}
              fullWidth={narrowColumn !== null}
              headFoldedInto={pickerControlsSlot}
              onMoveColumn={isFrozen ? undefined : handleMoveColumn}
              canMoveLeft={columnOrder.indexOf(column.id) > 0}
              canMoveRight={columnOrder.indexOf(column.id) < columnOrder.length - 1}
            />
          ))}
          </SortableContext>
          {!isFrozen && !narrowColumn ? (
            <div className="w-[200px] shrink-0">
              <button
                type="button"
                onClick={() => setColumnDialogOpen(true)}
                className="flex h-[28px] items-center gap-[7px] px-[2px] text-small font-semibold text-ink-2 transition-colors duration-150 ease-out hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              >
                <Plus aria-hidden className="size-[14px]" />
                {t("columns.createTitle")}
              </button>
            </div>
          ) : null}
        </div>
        {createPortal(
          <DragOverlay dropAnimation={null}>
            {activeCard ? (
              <DragGhost card={activeCard} boardId={boardId} density={density} />
            ) : activeColumn ? (
              <ColumnDragGhost column={activeColumn} />
            ) : null}
          </DragOverlay>,
          document.body,
        )}
      </DndContext>
      )}
      </DependencyHighlightProvider>
      </BoardCardActionsProvider>
      <p role="status" aria-live="polite" className="sr-only">
        {moveAnnouncement}
      </p>
      <CardDetailSheet
        boardName={board?.name}
        card={hydratedCard}
        columns={board.columns}
        slug={slug}
        boardId={boardId}
        open={sheetOpen}
        onOpenChange={handleSheetOpenChange}
        onOpenCard={focusCardById}
        isFrozen={isFrozen}
        isDetailLoaded={isDetailLoaded}
        detailFailure={detailFailure}
        isDetailFetching={isDetailFetching}
        onRetryDetail={retryDetail}
      />
      <CreateColumnDialog
        slug={slug}
        boardId={boardId}
        existingColumns={sortedColumns}
        open={columnDialogOpen}
        onOpenChange={setColumnDialogOpen}
      />
      {/* The board's own "Add card" dialog: opened by the `n` shortcut on the
          leftmost column, and by the narrow picker's Card button on the column
          shown. Each KanbanColumn owns one for its own foot button; reaching
          into a column's private state from here would be a longer wire for
          the same dialog. Mounted only while open so the board isn't carrying
          a second card form on every render. */}
      {boardCreateColumn ? (
        <CreateCardDialog
          slug={slug}
          boardId={boardId}
          columnId={boardCreateColumn.id}
          columns={board.columns}
          existingCards={boardCreateColumn.cards}
          open
          onOpenChange={(open) => {
            if (!open) setBoardCreateColumnId(null);
          }}
        />
      ) : null}
    </div>
  );
}

// Narrow screens: the columns as a horizontally scrollable segmented control
// with counts; one column is shown at a time.
/**
 * A phone's column head and column switch in one row (comp 07): the segments
 * name each column with its count, the shown one also with its type; then the
 * shown column's own controls (rendered into `controlsSlotRef` by its
 * ColumnHeader), then "+ Card".
 */
function ColumnPicker({
  columns,
  currentColumnId,
  columnCounts,
  controlsSlotRef,
  onSelect,
  onAddCard,
  onAddColumn,
}: {
  columns: Column[];
  currentColumnId: string;
  columnCounts: Record<string, { visible: number; total: number }>;
  controlsSlotRef: (element: HTMLElement | null) => void;
  onSelect: (columnId: string) => void;
  // Both absent on a frozen board, where nothing can be added.
  onAddCard?: () => void;
  onAddColumn?: () => void;
}) {
  const { t } = useTranslation();
  const currentIndex = columns.findIndex((column) => column.id === currentColumnId);
  const current = columns[currentIndex];
  return (
    <div className="flex shrink-0 items-center gap-[8px]">
    <nav
      aria-label={t("kanban.board.column.picker", { current: currentIndex + 1, total: columns.length })}
      className="no-scrollbar -mx-[4px] flex min-w-0 flex-1 gap-[6px] overflow-x-auto px-[4px] py-[2px]"
    >
      {columns.map((column) => {
        const isCurrent = column.id === currentColumnId;
        const counts = columnCounts[column.id];
        return (
          <button
            key={column.id}
            type="button"
            data-column-tab={column.id}
            aria-current={isCurrent ? "true" : undefined}
            onClick={() => onSelect(column.id)}
            className={cn(
              "inline-flex h-[44px] shrink-0 items-center gap-[7px] rounded-[2px] px-[10px] text-body",
              "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
              isCurrent
                ? "bg-card font-bold text-foreground ring-1 ring-inset ring-control"
                : "font-medium text-ink-2 ring-1 ring-inset ring-border",
            )}
          >
            {column.name}
            <Figure className="text-figure">
              {counts && counts.visible !== counts.total ? `${counts.visible}/${counts.total}` : (counts?.total ?? column.cards.length)}
            </Figure>
            {isCurrent ? (
              <span className="text-fine font-normal text-muted-foreground">
                {t(`kanban.board.column.type.${column.column_type ?? "none"}`)}
              </span>
            ) : null}
          </button>
        );
      })}
      {/* The strip's last segment: on a phone the trailing "New column" of
          the wide board would sit beside a column that is not drawn. */}
      {onAddColumn ? (
        <button
          type="button"
          onClick={onAddColumn}
          className="inline-flex h-[44px] shrink-0 items-center gap-[6px] rounded-[2px] px-[10px] text-body font-semibold text-ink-2 ring-1 ring-inset ring-border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <Plus aria-hidden className="size-[16px]" />
          {t("columns.createTitle")}
        </button>
      ) : null}
    </nav>
    <span ref={controlsSlotRef} data-column-controls className="flex shrink-0 items-center" />
    {onAddCard && current ? (
      <button
        type="button"
        onClick={onAddCard}
        aria-label={t("kanban.board.column.addCardIn", { name: current.name })}
        className="inline-flex h-[44px] shrink-0 items-center gap-[6px] rounded-[2px] bg-background px-[12px] text-body font-semibold text-foreground ring-1 ring-inset ring-control focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        <Plus aria-hidden className="size-[16px]" />
        {t("kanban.board.column.addCardShort")}
      </button>
    ) : null}
    </div>
  );
}
