// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";
import { Snowflake } from "lucide-react";
import { Figure, RecencyTrack } from "@/components/signal";
import { formatExactDateTime, formatShortDate, formatWhen } from "@/lib/format";
import { cn } from "@/lib/utils";
import type { Board } from "@/types/kanban";
import type { BoardSortMode } from "../hooks/use-board-sort";

interface BoardRowProps {
  board: Board;
  workspaceSlug: string;
  /** The list's sort mode: the field it orders by reads heavier, so the order explains itself. */
  sortMode?: BoardSortMode;
}

function sortWeight(active: boolean) {
  return active ? "font-semibold text-foreground" : "text-ink-2";
}

const CELL = "py-[10px] pr-[16px]";

// The boards list lays each row out as a grid (roles kept explicit), so a row
// is the containing block of its stretched name link in every engine; a
// table-row box is not one in WebKit (ruling 29.1). Header and body rows share
// these tracks: name, cards, columns (from 640px), activity, created (from 640px).
export const BOARD_ROW_GRID =
  "grid grid-cols-[minmax(0,1fr)_80px_112px] sm:grid-cols-[minmax(0,1fr)_80px_96px_112px_128px] md:grid-cols-[minmax(0,1fr)_80px_96px_136px_128px] xl:grid-cols-[minmax(0,1fr)_80px_96px_388px_128px]";

// Times sit above the row's stretched link so their exact-moment title shows on hover.
const TIME = "relative z-[1] whitespace-nowrap text-small tabular-nums";

// The recency scale needs 240px for its five labels (see RecencyTrackScale),
// so track and scale are drawn only where the activity column has that room
// (xl). The time takes a fixed track so every row's recency track starts
// under the scale in the header, which shares this grid.
export const BOARD_TRACK_WIDTH = "w-[240px]";
// 120px holds the column's own label ("Última actividad") on one line.
export const ACTIVITY_GRID = "grid grid-cols-[minmax(0,1fr)] gap-x-[12px] xl:grid-cols-[120px_240px]";

export function BoardRow({ board, workspaceSlug, sortMode }: BoardRowProps) {
  const { t } = useTranslation();

  // The SAME key the list sorts on, so the activity column explains the order.
  const activityAt = board.last_activity_at ?? board.updated_at;
  const hasCardCount = board.card_count !== null && board.card_count !== undefined;
  const hasColumnCount = board.column_count !== null && board.column_count !== undefined;
  const activityAbsolute = formatExactDateTime(activityAt);
  const createdAbsolute = formatExactDateTime(board.created_at);

  return (
    <tr
      role="row"
      data-board-row
      className={cn(BOARD_ROW_GRID, "relative min-h-[44px] border-b border-border transition-colors duration-150 ease-out hover:bg-surface-1")}
    >
      <td role="cell" className={cn(CELL, "min-w-0")}>
        <div className="flex flex-wrap items-baseline gap-x-[12px] gap-y-[2px]">
          {/* The whole row opens the board: the link's box stretches over it. */}
          <Link
            to={`/${workspaceSlug}/boards/${board.slug ?? board.id}`}
            data-sort-field="name"
            data-sort-active={sortMode === "name"}
            className="rounded-[var(--radius-cap)] text-row font-semibold text-foreground underline-offset-4 after:absolute after:inset-0 after:content-[''] hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring [overflow-wrap:anywhere]"
          >
            {board.name}
          </Link>
          {board.is_frozen ? (
            <span
              data-testid="board-frozen"
              className="inline-flex items-center gap-[4px] text-fine font-semibold text-ink-2"
            >
              <Snowflake aria-hidden className="size-[14px]" />
              {t("kanban.frozen.badge")}
            </span>
          ) : null}
        </div>
        <p className="mt-[2px] truncate text-small text-muted-foreground">
          {board.description || `/${board.slug ?? board.id}`}
        </p>
        {/* Below 640px the columns and created cells collapse into this line, so nothing is lost on a phone. */}
        <p className="mt-[2px] text-small text-muted-foreground tabular-nums sm:hidden">
          {hasColumnCount ? `${t("boards.columnCount", { count: board.column_count ?? 0 })} · ` : null}
          {t("boards.createdLabel")} {formatShortDate(board.created_at)}
        </p>
      </td>
      <td role="cell" className={cn(CELL, "text-right")}>
        {hasCardCount ? (
          <span
            data-testid="board-card-count"
            data-sort-field="cards"
            data-sort-active={sortMode === "cards"}
            className={sortWeight(sortMode === "cards")}
          >
            <Figure className="text-figure">{board.card_count}</Figure>
          </span>
        ) : null}
      </td>
      <td role="cell" className={cn(CELL, "hidden text-right text-ink-2 sm:block")}>
        {hasColumnCount ? (
          <span data-testid="board-column-count">
            <Figure className="text-figure">{board.column_count}</Figure>
          </span>
        ) : null}
      </td>
      <td role="cell" className={CELL}>
        <div className={cn(ACTIVITY_GRID, "items-center")}>
          <time
            data-testid="board-activity"
            data-sort-field="activity"
            data-sort-active={sortMode === "activity"}
            dateTime={activityAt}
            title={activityAbsolute}
            className={cn(TIME, sortWeight(sortMode === "activity"))}
          >
            <span>{formatWhen(activityAt)}</span>
            <span className="sr-only">{activityAbsolute}</span>
          </time>
          <RecencyTrack at={activityAt} className={cn("hidden xl:block", BOARD_TRACK_WIDTH)} />
        </div>
      </td>
      <td role="cell" className={cn(CELL, "hidden pr-0 sm:block")}>
        <time
          data-testid="board-created"
          data-sort-field="created"
          data-sort-active={sortMode === "created"}
          dateTime={board.created_at}
          title={createdAbsolute}
          className={cn(TIME, sortWeight(sortMode === "created"))}
        >
          <span>{formatShortDate(board.created_at)}</span>
          <span className="sr-only">{createdAbsolute}</span>
        </time>
      </td>
    </tr>
  );
}
