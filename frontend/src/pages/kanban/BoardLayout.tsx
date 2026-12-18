// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { Suspense, useLayoutEffect, useRef, useState } from "react";
import { Link, Outlet, useLocation, useNavigate, useParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { Check, Ellipsis, Hash, HeartPulse, Link2, Settings, Snowflake } from "lucide-react";
import { useBoard } from "@/features/kanban/api/use-boards";
import {
  useBoardLoop,
  useBoardLoopSync,
} from "@/features/kanban/api/use-board-loop";
import {
  resolveLoopChipState,
  useBoardLoopStatus,
} from "@/features/kanban/api/use-board-loop-status";
import { useBoardAgentIds } from "@/features/kanban/hooks/use-board-agent-ids";
import {
  BoardFiltersProvider,
  useSharedBoardFilters,
  type BoardFiltersState,
} from "@/features/kanban/hooks/board-filters-context";
import { useViewportBoundHeight } from "@/hooks/use-viewport-bound-height";
import { useBoardHealth } from "@/features/kanban/api/use-board-health";
import { AgentStatusBar, WorkingRunners } from "@/features/kanban/components/AgentStatusBar";
import {
  BoardFilterPanel,
  BoardFiltersControl,
  BoardQuickFilters,
  BoardResultAnnouncer,
  BoardResultCount,
  BoardViewSwitch,
  QUICK_FILTER_ORDER,
  QuickFilterMeasure,
  useFilterPanelExpanded,
} from "@/features/kanban/components/BoardFilterBar";
import { BoardSkeleton } from "@/features/kanban/components/BoardSkeleton";
import { useNarrowBoard } from "@/features/kanban/hooks/use-narrow-board";
import { useQuickFilterFit } from "@/features/kanban/hooks/use-quick-filter-fit";
import type { ViewMode } from "@/components/collection";
import { BoardLoopPanel } from "@/features/kanban/components/loop-template/BoardLoopPanel";
import { BoardLoopStatusChip } from "@/features/kanban/components/BoardLoopStatusChip";
import { BoardSettingsDialog } from "@/features/kanban/components/BoardSettingsDialog";
import { Figure, Lamp, StatusSentence, type StatusClause } from "@/components/signal";
import { EmptyState } from "@/components/layout/EmptyState";
import { RouteFallback } from "@/components/layout/RouteFallback";
import { TabNav } from "@/components/layout/TabNav";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { RichTooltip } from "@/components/ui/rich-tooltip";
import { isApiError } from "@/lib/api-error";
import { copyTextToClipboard } from "@/lib/clipboard";
import { cn } from "@/lib/utils";
import type { BoardDetail } from "@/types/kanban";

const boardTabs = [
  { label: "boardTabs.kanban", path: "kanban", tooltipKey: "nav.boardTabs.kanban", tone: "primary" },
  { label: "boardTabs.definitions", path: "definitions", tooltipKey: "nav.boardTabs.definitions", tone: "primary" },
  { label: "boardTabs.resources", path: "resources", tooltipKey: "nav.boardTabs.resources", tone: "primary" },
  { label: "boardTabs.notes", path: "notes", tooltipKey: "nav.boardTabs.notes", tone: "primary" },
  { label: "boardTabs.history", path: "history", tooltipKey: "nav.boardTabs.history", tone: "primary" },
  { label: "boardTabs.timeline", path: "timeline", tooltipKey: "nav.boardTabs.timeline", tone: "secondary" },
  { label: "boardTabs.git", path: "git", tooltipKey: "nav.boardTabs.git", tone: "secondary" },
  { label: "boardTabs.alerts", path: "alerts", tooltipKey: "nav.boardTabs.alerts", tone: "secondary" },
] as const;

// Board tags shown inline before "+N"; every tag is in the board settings.
const INLINE_TAG_COUNT = 3;

// Below this the health figure is a failure and earns the failure lamp.
const HEALTH_FAILURE_BELOW = 50;

// The sentence's clauses are links inside a sentence, which ruling 29.6
// exempts from 44px: under a coarse pointer each gets the 24px inline hit area
// the panel's inline links have (INLINE_TOUCH_TARGET), here from a
// pseudo-element 2px above and below its 20px line, so the lines keep their
// spacing and one line's area never covers the next line's words.
const COARSE_HIT_AREAS =
  "pointer-coarse:[&_:is(a,button,[tabindex])]:relative pointer-coarse:[&_:is(a,button,[tabindex])]:after:absolute pointer-coarse:[&_:is(a,button,[tabindex])]:after:inset-x-0 pointer-coarse:[&_:is(a,button,[tabindex])]:after:-inset-y-[2px] pointer-coarse:[&_:is(a,button,[tabindex])]:after:content-['']";

const ICON_BUTTON =
  "inline-grid size-[32px] place-items-center rounded-[2px] text-ink-2 transition-colors duration-150 ease-out hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:size-[44px]";

export function BoardLayout() {
  const { slug = "", boardId = "" } = useParams();
  return (
    <BoardFiltersProvider slug={slug} boardId={boardId}>
      <BoardShell slug={slug} boardId={boardId} />
    </BoardFiltersProvider>
  );
}

function BoardShell({ slug, boardId }: { slug: string; boardId: string }) {
  const { t } = useTranslation();
  const location = useLocation();
  const filters = useSharedBoardFilters()!;
  const { data: board, isLoading, error, refetch } = useBoard(slug, boardId);
  const { data: health } = useBoardHealth(slug, boardId);
  const boardAgentIds = useBoardAgentIds(slug, board?.id ?? boardId);
  // The :boardId route param also accepts the board's slug, but /loop
  // resolves UUIDs only. `useBoardLoop`'s `enabled: !!boardId` gate means an
  // empty string cleanly holds the fetch until the board resolves, so the
  // raw route param never hits the wire even during the pre-load window —
  // unlike other hooks here, this is NOT `board?.id ?? boardId`.
  //
  // `loop_configured` gates the GET /loop request. Board still loading maps
  // to false (skip) so the pre-resolution tick never fires the fetch; flag
  // absent on a loaded board (old backend) keeps today's fetch behavior.
  //
  // Kept as a warm-up for the loop dialog even though the header itself now
  // reads /loop/status: the config is what the dialog edits, and prefetching
  // it here means opening the dialog shows the real values immediately rather
  // than an empty form that fills in a beat later.
  const loopBoardId = board?.id ?? "";
  useBoardLoop(slug, loopBoardId, board ? (board.loop_configured ?? true) : false);
  // Keeps that prefetched config live off board.loop_updated even with the
  // dialog closed (an agent or safety rail can flip the loop at any time).
  // Must key on the SAME loopBoardId as useBoardLoop above and the dialog's
  // own save/state mutations — a mismatched key silently stops matching the
  // active query, and the cache goes stale without anyone noticing.
  useBoardLoopSync(slug, loopBoardId, board?.id);
  // The loop clause is server-driven: GET /loop/status resolves off/waiting/
  // running/parked/unattended (plus bound-vs-alive presence) in one payload,
  // so the head never recomputes loop state from iteration timestamps.
  const { data: loopStatus } = useBoardLoopStatus(slug, loopBoardId, board?.id);
  const loopChipState = resolveLoopChipState(loopStatus);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [loopOpen, setLoopOpen] = useState(false);
  const [panelExpanded, toggleFilterPanel] = useFilterPanelExpanded();
  const boundRef = useViewportBoundHeight<HTMLDivElement>();
  const isNarrow = useNarrowBoard();

  const basePath = `/${slug}/boards/${boardId}`;
  const activeTab = boardTabs.find((tab) => location.pathname.startsWith(`${basePath}/${tab.path}`));
  const isKanbanTab = activeTab?.path === "kanban";
  const quickFilterFit = useQuickFilterFit(isKanbanTab && !isNarrow && board != null);
  // On a phone every quick filter lives behind the head's filter control.
  const foldedQuickFilters = isNarrow ? QUICK_FILTER_ORDER : QUICK_FILTER_ORDER.slice(quickFilterFit.inlineCount);

  if (isLoading) return <BoardSkeleton withHead />;

  if (!board) {
    // A failed request (not a 404) offers a retry; a missing board offers the
    // way back to the workspace's boards.
    const failedToLoad = error != null && !(isApiError(error) && error.status === 404);
    return failedToLoad ? (
      <BoardUnavailable slug={slug} onRetry={() => void refetch()} />
    ) : (
      <BoardMissing slug={slug} />
    );
  }

  // One runner driving N concurrent stages is ONE working runner, not N — see
  // useBoardAgentIds for why this is a union of two signals. AgentStatusBar is
  // scoped with this same hook, so the head's runner words always describe
  // the same set of runners.
  return (
    // Viewport-bound (see useViewportBoundHeight): the shell page is
    // window-scrolled by design, so without an explicit bound the columns grow
    // to content, the window scrolls, and the column headers ride off-screen.
    // Bounding here makes the per-column ScrollArea the real card scroller.
    // The board is a workbench: it sits closer to the bar than other pages
    // (the comp's 14px instead of the shell's 28px), so cards start higher.
    <div ref={boundRef} className="flex h-full min-h-0 flex-col -mt-[10px] md:-mt-[14px]">
      {isNarrow ? (
        // On phones the bar above already names the board, with its own way
        // back; the description and tags are one tap away, read-only, at the
        // top of the head's ⋯.
        <h1 className="sr-only">{board.name}</h1>
      ) : (
        <div className="flex flex-wrap items-baseline gap-x-[14px] gap-y-[4px]">
          <h1 className="min-w-0 font-display text-[24px] font-semibold leading-[30px] tracking-[-0.015em] text-foreground [text-wrap:balance]">
            {board.name}
          </h1>
          <BoardDescription board={board} definitionsHref={`${basePath}/definitions`} />
          <div className="ml-auto flex items-center gap-[8px] self-center">
            {isKanbanTab ? (
              <>
                <ResultCountAndRestore filters={filters} />
                <BoardViewSwitch viewMode={filters.view.viewMode} onViewModeChange={filters.view.setViewMode} />
              </>
            ) : null}
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              aria-label={t("boardSettings.title")}
              className={ICON_BUTTON}
            >
              <Settings aria-hidden className="size-[16px]" />
            </button>
            <BoardActionsMenu board={board} slug={slug} />
          </div>
        </div>
      )}

      <BoardStatusLine
        board={board}
        slug={slug}
        filters={filters}
        isKanbanTab={isKanbanTab}
        basePath={basePath}
        loopChipState={loopChipState}
        loopStatus={loopStatus}
        onOpenLoop={() => setLoopOpen(true)}
        boardAgentIds={boardAgentIds}
        healthScore={health?.health_score}
        short={isNarrow}
      />
      {isNarrow && isKanbanTab && (filters.visibleCount < filters.totalCount || filters.previousFilters) ? (
        <div className="mt-[2px]">
          <ResultCountAndRestore filters={filters} />
        </div>
      ) : null}

      <div ref={quickFilterFit.rowRef} className="relative mt-[6px] flex items-end gap-x-[12px] border-b border-border">
        {/* The row draws the rule, so the tabs' own rule is dropped. */}
        <div ref={quickFilterFit.tabsRef} className="min-w-0 [&>nav]:border-0">
          <TabNav
            tabs={boardTabs.map((tab) => ({ ...tab, label: t(tab.label) }))}
            basePath={basePath}
          />
        </div>
        {isNarrow ? (
          // Comp 07: one filter control and one ⋯ stand for the desktop's
          // view switch, settings and "More filters", at the end of the tabs
          // so the sentence keeps the full width.
          <div className="ml-auto flex shrink-0 items-center self-center">
            {isKanbanTab ? (
              <BoardFiltersControl
                controls={filters.view.controls}
                expanded={panelExpanded}
                onToggleExpanded={toggleFilterPanel}
              />
            ) : null}
            <BoardActionsMenu
              board={board}
              slug={slug}
              showSummary
              totalCount={filters.totalCount}
              onOpenSettings={() => setSettingsOpen(true)}
              view={isKanbanTab ? { mode: filters.view.viewMode, onChange: filters.view.setViewMode } : undefined}
            />
          </div>
        ) : null}
        {isKanbanTab && !isNarrow ? (
          <>
            {/* Chips that would wrap fold into "More filters": the row never
                takes a second line. */}
            <div className="mb-[4px] ml-auto shrink-0">
              <BoardQuickFilters
                controls={filters.view.controls}
                quickCounts={filters.quickCounts}
                inlineCount={quickFilterFit.inlineCount}
                expanded={panelExpanded}
                onToggleExpanded={toggleFilterPanel}
              />
            </div>
            <QuickFilterMeasure ref={quickFilterFit.measureRef} quickCounts={filters.quickCounts} />
          </>
        ) : null}
      </div>
      {isKanbanTab ? (
        <BoardResultAnnouncer
          visibleCount={filters.visibleCount}
          totalCount={filters.totalCount}
          filterSignature={JSON.stringify([filters.view.controls.filterValues, filters.view.controls.search])}
        />
      ) : null}
      {isKanbanTab && panelExpanded ? (
        <BoardFilterPanel
          controls={filters.view.controls}
          labelOptions={filters.labelOptions}
          assigneeOptions={filters.assigneeOptions}
          quickCounts={filters.quickCounts}
          quickFilterIds={foldedQuickFilters}
        />
      ) : null}

      {/* overflow-y-AUTO, not hidden: the layout is viewport-bound, so a tab
          taller than the slot (definitions, history) must scroll here, hidden
          would clip it unreachably. The kanban tab fills exactly (h-full) and
          scrolls per column, so no scrollbar appears for it. */}
      <div className="mt-[6px] min-h-0 flex-1 overflow-y-auto">
        {/* Per-tab boundary: a lazy board tab suspends HERE, keeping the
            board head and tabs mounted while the chunk loads. */}
        <Suspense fallback={<RouteFallback />}>
          <Outlet />
        </Suspense>
      </div>

      <BoardSettingsDialog board={board} open={settingsOpen} onOpenChange={setSettingsOpen} />
      <BoardLoopPanel board={board} open={loopOpen} onOpenChange={setLoopOpen} />
    </div>
  );
}

function BoardDescription({ board, definitionsHref }: { board: BoardDetail; definitionsHref: string }) {
  const { t } = useTranslation();
  const textRef = useRef<HTMLSpanElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [truncated, setTruncated] = useState(false);
  const description = board.description.trim();
  const tags = board.tags ?? [];
  const inlineTags = tags.slice(0, INLINE_TAG_COUNT);

  useLayoutEffect(() => {
    const element = textRef.current;
    if (!element || expanded) return;
    const measure = () => setTruncated(element.scrollWidth > element.clientWidth + 1);
    measure();
    window.addEventListener("resize", measure);
    return () => window.removeEventListener("resize", measure);
  }, [description, expanded]);

  return (
    <p className="flex min-w-0 flex-1 basis-[16rem] items-baseline gap-[6px] text-small">
      {description ? (
        <span ref={textRef} className={cn("min-w-0 text-ink-2", expanded ? "whitespace-normal" : "truncate")}>
          {description}
        </span>
      ) : null}
      {description && (truncated || expanded) ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((open) => !open)}
          className="shrink-0 font-semibold text-foreground underline decoration-control underline-offset-4 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          {expanded ? t("kanban.board.head.showLessDescription") : t("kanban.board.head.showFullDescription")}
        </button>
      ) : null}
      {inlineTags.length > 0 ? (
        <span className="shrink-0 whitespace-nowrap text-muted-foreground" title={tags.join(" · ")}>
          {inlineTags.join(" · ")}
          {tags.length > INLINE_TAG_COUNT
            ? ` ${t("kanban.board.head.moreTags", { count: tags.length - INLINE_TAG_COUNT })}`
            : null}
        </span>
      ) : null}
      <Link
        to={definitionsHref}
        className="shrink-0 whitespace-nowrap text-foreground underline decoration-control underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
      >
        {t("kanban.board.head.seeDefinition")}
      </Link>
    </p>
  );
}

function ResultCountAndRestore({ filters }: { filters: BoardFiltersState }) {
  const { t } = useTranslation();
  return (
    <span className="inline-flex items-center gap-[10px]">
      <BoardResultCount visibleCount={filters.visibleCount} totalCount={filters.totalCount} />
      {/* A status clause replaced the person's own filters; this brings them
          back, next to the count the clause changed. */}
      {filters.previousFilters ? (
        <button
          type="button"
          onClick={filters.previousFilters.restore}
          className="whitespace-nowrap rounded-sm text-[12.5px] font-semibold text-foreground underline decoration-control underline-offset-4 hover:decoration-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring pointer-coarse:min-h-[44px]"
        >
          {t("kanban.board.head.restoreFilters")}
        </button>
      ) : null}
    </span>
  );
}

// Density runs left to right, as in the desktop view switch.
const VIEW_MENU_ITEMS: { mode: ViewMode; labelKey: string }[] = [
  { mode: "grid", labelKey: "kanban.viewMode.board" },
  { mode: "compact", labelKey: "kanban.viewMode.compact" },
  { mode: "list", labelKey: "kanban.viewMode.table" },
];

function BoardActionsMenu({
  board,
  slug,
  showSummary = false,
  totalCount = 0,
  onOpenSettings,
  view,
}: {
  board: BoardDetail;
  slug: string;
  /** On a phone the menu opens with the board's description, tags and total cards, read-only… */
  showSummary?: boolean;
  totalCount?: number;
  /** …and also holds the board settings… */
  onOpenSettings?: () => void;
  /** …and, on the kanban tab, the choice of view. */
  view?: { mode: ViewMode; onChange: (mode: ViewMode) => void };
}) {
  const { t } = useTranslation();
  const [idCopied, setIdCopied] = useState(false);
  const [linkCopied, setLinkCopied] = useState(false);
  const description = board.description.trim();
  const tags = board.tags ?? [];

  // The :boardId route param also accepts the board's slug, so both copy
  // actions use the fetched board's canonical id, never the raw param.
  function copyBoardId() {
    void copyTextToClipboard(board.id).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setIdCopied(true);
      window.setTimeout(() => setIdCopied(false), 1500);
    });
  }

  function copyBoardLink() {
    const url = `${window.location.origin}/${slug}/boards/${board.id}/kanban`;
    void copyTextToClipboard(url).then((copiedSuccessfully) => {
      if (!copiedSuccessfully) return;
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 1500);
    });
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger aria-label={t("boards.actions.more")} className={ICON_BUTTON}>
        <Ellipsis aria-hidden className="size-[16px]" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        {showSummary ? (
          <>
            {/* Plain text, not items: the arrows pass it by, and a touch
                screen reader reads it on the way to the actions. The total is
                the whole board's, whatever the filters show. */}
            <div data-board-summary className="grid max-h-[40vh] max-w-[20rem] gap-[4px] overflow-y-auto px-2.5 pb-[8px] pt-[6px]">
              {description ? <p className="whitespace-pre-line text-small text-ink-2">{description}</p> : null}
              {tags.length > 0 ? (
                <p className="text-fine text-muted-foreground">
                  {tags.map((tag, index) => (
                    <span key={tag}>
                      {index > 0 ? " · " : null}
                      <span>{tag}</span>
                    </span>
                  ))}
                </p>
              ) : null}
              <p className="text-small text-ink-2">
                <Figure className="font-bold text-foreground">{totalCount}</Figure>{" "}
                <span>{t("kanban.board.head.cardTotal", { count: totalCount })}</span>
              </p>
            </div>
            <DropdownMenuSeparator />
          </>
        ) : null}
        {view ? (
          <>
            <DropdownMenuLabel>{t("collection.viewMode")}</DropdownMenuLabel>
            {VIEW_MENU_ITEMS.map(({ mode, labelKey }) => (
              <DropdownMenuItem
                key={mode}
                role="menuitemradio"
                aria-checked={view.mode === mode}
                onClick={() => view.onChange(mode)}
              >
                <Check aria-hidden className={cn("size-[16px]", view.mode !== mode && "invisible")} />
                {t(labelKey)}
              </DropdownMenuItem>
            ))}
            <DropdownMenuSeparator />
          </>
        ) : null}
        {onOpenSettings ? (
          <DropdownMenuItem onClick={onOpenSettings}>
            <Settings aria-hidden className="size-[16px]" />
            {t("boardSettings.title")}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={copyBoardId} closeOnClick={false}>
          {idCopied ? <Check aria-hidden className="size-[16px] text-live" /> : <Hash aria-hidden className="size-[16px]" />}
          {idCopied ? t("boards.actions.idCopied") : t("boards.actions.copyId")}
        </DropdownMenuItem>
        <DropdownMenuItem onClick={copyBoardLink} closeOnClick={false}>
          {linkCopied ? <Check aria-hidden className="size-[16px] text-live" /> : <Link2 aria-hidden className="size-[16px]" />}
          {linkCopied ? t("boards.actions.linkCopied") : t("boards.actions.copyLink")}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function BoardStatusLine({
  board,
  slug,
  filters,
  isKanbanTab,
  basePath,
  loopChipState,
  loopStatus,
  onOpenLoop,
  boardAgentIds,
  healthScore,
  short = false,
}: {
  board: BoardDetail;
  slug: string;
  filters: BoardFiltersState;
  isKanbanTab: boolean;
  basePath: string;
  loopChipState: ReturnType<typeof resolveLoopChipState>;
  loopStatus: ReturnType<typeof useBoardLoopStatus>["data"];
  onOpenLoop: () => void;
  boardAgentIds: string[] | undefined;
  healthScore: number | undefined;
  /** A phone's clauses in their short form, so the sentence takes as few lines as it can. */
  short?: boolean;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { quickCounts, showOnly } = filters;

  // Each clause shows exactly the cards it counts: it clears every other
  // filter, applies its own, and brings the kanban into view.
  function showOnlyOnKanban(filterId: string, value: unknown) {
    showOnly(filterId, value);
    if (!isKanbanTab) navigate(`${basePath}/kanban`);
  }

  const clauses: StatusClause[] = [
    {
      key: "blocked",
      count: quickCounts.blocked,
      kind: "failure",
      label: t(short ? "kanban.board.clause.blockedShort" : "kanban.board.clause.blocked", { count: quickCounts.blocked }),
      onClick: () => showOnlyOnKanban("blocked", true),
    },
    {
      key: "approval",
      count: quickCounts.pendingApproval,
      kind: "waiting",
      label: t("kanban.board.clause.awaitingApproval", { count: quickCounts.pendingApproval }),
      onClick: () => showOnlyOnKanban("pendingApproval", true),
    },
    {
      key: "executing",
      count: quickCounts.executing,
      kind: "live",
      label: t(short ? "kanban.board.clause.executingShort" : "kanban.board.clause.executing", {
        count: quickCounts.executing,
      }),
      onClick: () => showOnlyOnKanban("agentPresence", ["active"]),
    },
    {
      key: "overdue",
      count: quickCounts.overdue,
      kind: "overdue",
      label: t("kanban.board.clause.overdue", { count: quickCounts.overdue }),
      onClick: () => showOnlyOnKanban("overdue", true),
    },
  ];

  return (
    <div
      data-testid="board-status-line"
      className={cn(
        "mt-[4px] flex flex-wrap items-center text-[13.5px] font-medium leading-[20px] text-ink-2",
        COARSE_HIT_AREAS,
        // Each clause opens with its lamp or glyph, which still sets clauses
        // apart at a phone's narrower gap.
        // 4px between wrapped lines: each line's 2px touch band stays its own.
        short ? "gap-x-[10px] gap-y-[4px]" : "gap-x-[18px] gap-y-[4px]",
      )}
    >
      <StatusSentence
        clauses={clauses}
        quiet={t("kanban.board.quiet")}
        label={t("kanban.board.statusLabel")}
        className={cn(
          "text-[13.5px] leading-[20px] [&_ul]:text-[13.5px] [&_ul]:leading-[20px]",
          short ? "[&_ul]:gap-x-[10px]" : "[&_ul]:gap-x-[18px]",
        )}
      />
      {board.is_frozen ? (
        <span className="inline-flex items-center gap-[6px] font-semibold text-foreground">
          <Snowflake aria-hidden className="size-[14px]" />
          {t("kanban.frozen.badge")}
        </span>
      ) : null}
      <BoardLoopStatusChip state={loopChipState} status={loopStatus} onClick={onOpenLoop} />
      {isKanbanTab ? (
        <AgentStatusBar slug={slug} boardId={board.id} boardAgentIds={boardAgentIds} />
      ) : boardAgentIds && boardAgentIds.length > 0 ? (
        // Other tabs say only how many runners work the board, from the
        // in-flight executions already read here, without the metrics read.
        <WorkingRunners slug={slug} agentIds={boardAgentIds} />
      ) : null}
      {healthScore !== undefined ? (
        <RichTooltip i18nKey="kanban.boardHealthBadge" side="bottom">
          <span data-testid="board-health" className="inline-flex items-center gap-[6px]">
            {healthScore < HEALTH_FAILURE_BELOW ? <Lamp kind="failure" /> : <HeartPulse aria-hidden className="size-[14px]" />}
            {t("kanban.board.clause.health")}
            <Figure className="font-bold text-foreground">{healthScore}</Figure>
          </span>
        </RichTooltip>
      ) : null}
    </div>
  );
}

// With no board there is no board name for the page's h1; the place stays
// named for assistive technology above the state's own heading.
function BoardMissing({ slug }: { slug: string }) {
  const { t } = useTranslation();
  return (
    <>
      <h1 className="sr-only">{t("boards.title")}</h1>
      <EmptyState
        title={t("kanban.board.states.notFound.title")}
        description={t("kanban.board.states.notFound.body")}
        action={
          <Link to={`/${slug}/boards`} className={buttonVariants({ variant: "outline" })}>
            {t("kanban.board.states.notFound.action")}
          </Link>
        }
      />
    </>
  );
}

function BoardUnavailable({ slug, onRetry }: { slug: string; onRetry: () => void }) {
  const { t } = useTranslation();
  return (
    <>
      <h1 className="sr-only">{t("boards.title")}</h1>
      <EmptyState
        variant="error"
        title={t("kanban.board.states.loadError.title")}
        description={t("kanban.board.states.loadError.body")}
        action={<Button onClick={onRetry}>{t("kanban.board.states.loadError.retry")}</Button>}
        secondaryAction={
          <Link to={`/${slug}/boards`} className={buttonVariants({ variant: "outline" })}>
            {t("kanban.board.states.loadError.back")}
          </Link>
        }
      />
    </>
  );
}
