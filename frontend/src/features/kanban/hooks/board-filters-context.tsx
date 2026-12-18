// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createContext, useContext, type ReactNode } from "react";
import { useCurrentUserIdentity } from "@/features/notifications/api/use-current-user";
import type { Column } from "@/types/kanban";
import { useBoard } from "../api/use-boards";
import { useBoardFilters } from "./use-board-filters";

export type BoardFiltersState = ReturnType<typeof useBoardFilters>;

const BoardFiltersContext = createContext<BoardFiltersState | null>(null);

const NO_COLUMNS: Column[] = [];

// One filter state per board, shared by the board head (status sentence,
// quick filters, view switch) and the kanban surface below it, so a clause
// in the head filters the very cards the columns show.
export function BoardFiltersProvider({
  slug,
  boardId,
  children,
}: {
  slug: string;
  boardId: string;
  children: ReactNode;
}) {
  const { data: board } = useBoard(slug, boardId);
  // Passive: the shell's account menu owns the /me request.
  const currentUserId = useCurrentUserIdentity();
  const filters = useBoardFilters({
    boardId,
    columns: board?.columns ?? NO_COLUMNS,
    currentUserId,
  });
  return <BoardFiltersContext.Provider value={filters}>{children}</BoardFiltersContext.Provider>;
}

export function useSharedBoardFilters(): BoardFiltersState | null {
  return useContext(BoardFiltersContext);
}
