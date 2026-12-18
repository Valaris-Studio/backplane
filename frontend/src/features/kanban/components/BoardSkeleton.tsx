// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useTranslation } from "react-i18next";
import { Skeleton, SkeletonRegion } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useNarrowBoard } from "../hooks/use-narrow-board";

// Card heights of a typical column, so the outlines read as cards of
// different lengths rather than a stack of bars.
const CARD_OUTLINE_HEIGHTS_PX = [83, 64, 76];
const WIDE_COLUMN_COUNT = 4;

/**
 * The board while it loads (comp 09): still placeholders in the board's own
 * shape (columns with a head and card outlines) and, after two seconds, a
 * sentence saying the board is loading.
 */
export function BoardSkeleton({ withHead = false }: { withHead?: boolean }) {
  const { t } = useTranslation();
  const isNarrow = useNarrowBoard();
  const columnCount = isNarrow ? 1 : WIDE_COLUMN_COUNT;

  return (
    <SkeletonRegion label={t("kanban.board.states.loading")} className="flex flex-col gap-[12px]">
      {withHead ? (
        <div data-skeleton-head className="flex flex-col gap-[8px]">
          {isNarrow ? null : <Skeleton className="h-[26px] w-[220px] rounded-[2px]" />}
          <Skeleton className="h-[16px] w-[28rem] max-w-full rounded-[2px]" />
          <div className="flex gap-[14px] border-b border-border pb-[10px] pt-[6px]">
            {[64, 96, 76, 52, 68].map((width) => (
              <Skeleton key={width} className="h-[16px] rounded-[2px]" style={{ width }} />
            ))}
          </div>
        </div>
      ) : null}
      <div className="flex gap-[12px] overflow-hidden">
        {Array.from({ length: columnCount }, (_, columnIndex) => (
          <div
            key={columnIndex}
            data-skeleton-column
            className={cn("flex shrink-0 flex-col gap-[8px]", isNarrow ? "w-full" : "w-[262px]")}
          >
            <Skeleton className="h-[20px] w-1/2 rounded-[2px]" />
            {CARD_OUTLINE_HEIGHTS_PX.map((height, cardIndex) => (
              <div
                key={cardIndex}
                data-skeleton-card
                aria-hidden
                className="flex flex-col gap-[8px] rounded-[4px] p-[10px] ring-1 ring-inset ring-border"
                style={{ height }}
              >
                <Skeleton className="h-[10px] w-1/3 rounded-[2px]" />
                <Skeleton className="h-[12px] w-4/5 rounded-[2px]" />
              </div>
            ))}
          </div>
        ))}
      </div>
    </SkeletonRegion>
  );
}
