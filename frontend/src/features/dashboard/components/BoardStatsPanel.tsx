// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useId, type Ref } from "react";
import { Link } from "react-router-dom";
import { Trans, useTranslation } from "react-i18next";
import { Figure, SectionHeading, StatusLabel, type LampKind } from "@/components/signal";
import { Button } from "@/components/ui/button";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import type { BoardStats } from "@/types/dashboard";
import { BUCKETS, openCardCount } from "../utils/board-buckets";
import { INLINE_LINK, TOUCH_TARGET } from "../utils/link-styles";
import { BoardDistributionBar } from "./BoardDistributionBar";
import { WhenTime } from "./WhenTime";

// Trans fills its own children, so the figures it wraps carry the Figure voice as a class.
const FIGURE = "font-data tabular-nums tracking-[-0.01em]";
const SKELETON_ROWS = 4;

const HEADER_CELL = "pt-[10px] pr-[14px] pb-[7px] font-semibold";
// Cells pad on the right for the 14px column gap (the last column does not), and
// vertically so a row that grows around a wrapped name or state keeps air.
const TABLE_CELL = "@min-[610px]:py-[6px] @min-[610px]:pr-[14px]";
// From 610px of container every row and row group is a subgrid of the table's columns.
const SUBGRID_ROW = "@min-[610px]:col-span-full @min-[610px]:grid @min-[610px]:grid-cols-subgrid @min-[610px]:gap-0";

interface BoardStatsPanelProps {
  slug: string;
  boardStats: BoardStats[] | undefined;
  isLoading?: boolean;
  boardCount?: number;
  lastActivityByBoard?: ReadonlyMap<string, string | null | undefined>;
  runningByBoard?: ReadonlyMap<string, number>;
  onCreateBoard?: () => void;
  // Where the page sends focus from the overdue clause.
  tableRef?: Ref<HTMLTableElement>;
  className?: string;
}

export function BoardStatsPanel({
  slug,
  boardStats,
  isLoading = false,
  boardCount,
  lastActivityByBoard,
  runningByBoard,
  onCreateBoard,
  tableRef,
  className,
}: BoardStatsPanelProps) {
  const { t } = useTranslation();
  const headingId = useId();
  // Every board, as the panel always listed: the distribution per board lives nowhere else.
  const boards = boardStats ?? [];
  const total = boardCount ?? boards.length;

  return (
    <section aria-labelledby={headingId} className={cn("@container min-w-0", className)}>
      <SectionHeading
        id={headingId}
        title={t("nav.boards")}
        count={isLoading ? undefined : total}
        actions={
          total > 0 ? (
            <Link to={`/${slug}/boards`} className={cn(INLINE_LINK, TOUCH_TARGET)}>
              {t("workspacePanel.boards.seeAll", { count: total })}
            </Link>
          ) : undefined
        }
      />

      {isLoading ? (
        <BoardRowsSkeleton />
      ) : !boards.length ? (
        <div data-testid="board-stats-empty" className="flex flex-wrap items-center gap-x-[16px] gap-y-[8px] py-[14px] text-body text-ink-2">
          <p>{t("dashboard.boardStats.empty")}</p>
          {onCreateBoard && (
            <Button variant="outline" onClick={onCreateBoard} className="h-[36px]">
              {t("workspacePanel.boards.emptyAction")}
            </Button>
          )}
        </div>
      ) : (
        <>
          {/* A table in its semantics, a grid in its layout. Below 610px of container each
              row stacks on its own grid; from 610px the rows are subgrids of the table's
              five columns. No part is ever a table-row: WebKit does not contain a row-wide
              link's overlay in one (accessibility review F1, ENCARGO 29.1). The roles are
              explicit because changing a table part's display drops its implicit role.
              The name takes what is left. Under 720px of container (two columns at 1280)
              the other columns tighten and the state phrase wraps, so names keep about
              205px and wrap to two lines instead of being cut. */}
          <table
            ref={tableRef}
            tabIndex={-1}
            role="table"
            aria-labelledby={headingId}
            className="block w-full scroll-mt-[24px] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring @min-[610px]:grid @min-[610px]:grid-cols-[minmax(0,1fr)_88px_180px_52px_78px] @min-[720px]:grid-cols-[minmax(0,1fr)_102px_262px_58px_84px]"
          >
            <thead role="rowgroup" className={cn("sr-only @min-[610px]:not-sr-only", SUBGRID_ROW)}>
              <tr role="row" className={cn("border-b border-border text-fine font-semibold text-ink-2", SUBGRID_ROW)}>
                <th role="columnheader" scope="col" className={cn(HEADER_CELL, "text-left")}>
                  {t("workspacePanel.boards.columnBoard")}
                </th>
                <th role="columnheader" scope="col" colSpan={2} className={cn(HEADER_CELL, "col-span-2 text-left")}>
                  {t("workspacePanel.boards.columnDistribution")}
                </th>
                <th role="columnheader" scope="col" className={cn(HEADER_CELL, "text-right")}>
                  {t("workspacePanel.boards.columnCards")}
                </th>
                <th role="columnheader" scope="col" className="pt-[10px] pb-[7px] text-right font-semibold">
                  {t("workspacePanel.boards.columnActivity")}
                </th>
              </tr>
            </thead>
            <tbody role="rowgroup" className={cn("block", SUBGRID_ROW)}>
              {boards.map((board) => (
                <BoardRow
                  key={board.board_id}
                  slug={slug}
                  board={board}
                  lastActivityAt={lastActivityByBoard?.get(board.board_id) ?? null}
                  running={runningByBoard?.get(board.board_id) ?? 0}
                />
              ))}
            </tbody>
          </table>
          <div className="pt-[12px]">
            <DistributionLegend boardStats={boards} />
          </div>
        </>
      )}
    </section>
  );
}

interface BoardState {
  kind: LampKind;
  label: string;
  testId: string;
}

// One phrase per row, the most urgent first: overdue leads so the overdue clause of the
// status sentence always adds up to the phrases shown here.
function boardState(board: BoardStats, running: number, t: ReturnType<typeof useTranslation>["t"]): BoardState | null {
  if (board.overdue_count > 0)
    return { kind: "overdue", label: t("workspacePanel.boards.overdue", { count: board.overdue_count }), testId: "overdue-badge" };
  if (board.distribution.blocked > 0)
    return { kind: "failure", label: t("workspacePanel.boards.blocked", { count: board.distribution.blocked }), testId: "board-state" };
  if (running > 0)
    return { kind: "live", label: t("workspacePanel.boards.running", { count: running }), testId: "board-state" };
  if (board.distribution.review > 0)
    return { kind: "review", label: t("workspacePanel.boards.review", { count: board.distribution.review }), testId: "board-state" };
  return null;
}

function BoardRow({
  slug,
  board,
  lastActivityAt,
  running,
}: {
  slug: string;
  board: BoardStats;
  lastActivityAt: string | null;
  running: number;
}) {
  const { t } = useTranslation();
  // The route accepts a slug or an id; boards created before slug identity have no slug.
  const boardPath = `/${slug}/boards/${board.slug ?? board.board_id}`;
  const open = openCardCount(board.distribution, board.card_count);
  const state = boardState(board, running, t);

  // The name's link covers the row: the row is a positioned grid item at every width,
  // which every engine (WebKit included) takes as the overlay's containing block.
  return (
    <tr
      role="row"
      data-testid="board-stat-row"
      className={cn(
        "relative grid grid-cols-[96px_minmax(0,1fr)_auto] gap-x-[12px] gap-y-[6px] border-b border-border py-[10px] transition-colors duration-150 ease-out hover:bg-surface-1 has-[:focus-visible]:bg-surface-1 @min-[610px]:min-h-[44px] @min-[610px]:items-center @min-[610px]:py-0",
        SUBGRID_ROW,
      )}
    >
      <td role="cell" className={cn("col-span-2 min-w-0 @min-[610px]:col-span-1 @min-[610px]:col-start-1", TABLE_CELL)}>
        <Link
          to={boardPath}
          className="block text-row font-semibold text-foreground outline-none [overflow-wrap:anywhere] after:absolute after:inset-0 focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring"
        >
          {board.name}
        </Link>
      </td>
      <td
        role="cell"
        className={cn("col-start-1 row-start-2 self-center @min-[610px]:col-start-2 @min-[610px]:row-start-1", TABLE_CELL)}
      >
        <BoardDistributionBar distribution={board.distribution} total={board.card_count} className="w-full" />
      </td>
      <td
        role="cell"
        className={cn(
          "col-span-2 col-start-2 row-start-2 text-small text-ink-2 @min-[610px]:col-span-1 @min-[610px]:col-start-3 @min-[610px]:row-start-1",
          TABLE_CELL,
        )}
      >
        <span className="flex min-w-0 flex-wrap items-center gap-x-[10px] gap-y-[4px]">
          <span data-testid="board-open">
            <span className="@min-[610px]:hidden">
              <Trans
                i18nKey="workspacePanel.boards.openOfTotal"
                count={open}
                values={{ total: board.card_count }}
                components={[<span key="open" className={FIGURE} />, <span key="total" className={FIGURE} />]}
              />
            </span>
            <span className="hidden @min-[610px]:inline">
              <Figure className="text-figure">{open}</Figure> {t("workspacePanel.boards.open", { count: open })}
            </span>
          </span>
          {state && (
            <span data-testid={state.testId}>
              <StatusLabel kind={state.kind} className="text-small whitespace-nowrap">
                {state.label}
              </StatusLabel>
            </span>
          )}
        </span>
      </td>
      <td
        role="cell"
        data-testid="board-total"
        className={cn(
          "hidden text-right text-foreground @min-[610px]:col-start-4 @min-[610px]:row-start-1 @min-[610px]:block",
          TABLE_CELL,
        )}
      >
        <Figure className="text-figure">{board.card_count}</Figure>
        <span className="sr-only"> {t("workspacePanel.totals.cards", { count: board.card_count })}</span>
      </td>
      <td
        role="cell"
        data-testid="board-activity"
        className="col-start-3 row-start-1 text-right text-small whitespace-nowrap text-ink-2 @min-[610px]:col-start-5 @min-[610px]:py-[6px]"
      >
        {lastActivityAt ? (
          // Positioned above the row's stretched link, so its exact moment shows on hover.
          <WhenTime value={lastActivityAt} className="relative z-[1]" />
        ) : (
          <span className="text-muted-foreground">{t("workspacePanel.boards.noActivity")}</span>
        )}
      </td>
    </tr>
  );
}

function DistributionLegend({ boardStats }: { boardStats: BoardStats[] }) {
  const { t } = useTranslation();
  const present = BUCKETS.filter(({ key }) => boardStats.some((board) => board.distribution[key] > 0));
  if (!present.length) return null;

  return (
    <ul
      data-testid="board-stats-legend"
      aria-label={t("dashboard.boardStats.legendLabel")}
      role="list"
      className="flex flex-wrap items-center gap-x-[16px] gap-y-[6px] text-fine text-ink-2"
    >
      {present.map(({ key, label, swatchClassName }) => (
        <li key={key} data-testid="board-stats-legend-entry" className="inline-flex items-center gap-[6px]">
          <span aria-hidden="true" data-testid="board-stats-legend-swatch" className={cn("h-[8px] w-[12px]", swatchClassName)} />
          {t(label)}
        </li>
      ))}
    </ul>
  );
}

function BoardRowsSkeleton() {
  const { t } = useTranslation();
  return (
    <SkeletonRegion label={t("workspacePanel.boards.loading")}>
      <div data-testid="board-stats-skeleton" className="grid">
        {Array.from({ length: SKELETON_ROWS }, (_, row) => (
        <div
          key={row}
          data-skeleton-row
          className="grid min-h-[44px] grid-cols-[minmax(0,1fr)_auto] items-center gap-x-[14px] gap-y-[6px] border-b border-border py-[6px] @min-[610px]:grid-cols-[minmax(0,1fr)_88px_248px_44px_84px]"
        >
          <Skeleton className="h-[14px] w-2/3" />
          <Skeleton className="h-[12px] w-[56px] justify-self-end @min-[610px]:order-last" />
          <Skeleton className="col-span-2 h-[8px] w-[96px] @min-[610px]:col-span-1 @min-[610px]:w-full" />
          <Skeleton className="hidden h-[12px] w-[96px] @min-[610px]:block" />
          <Skeleton className="hidden h-[12px] w-[32px] justify-self-end @min-[610px]:block" />
        </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}
