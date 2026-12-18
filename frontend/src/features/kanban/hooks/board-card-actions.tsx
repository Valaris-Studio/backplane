// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { createContext, useContext } from "react";
import type { Card, Column } from "@/types/kanban";

export interface BoardCardActions {
  columns: Column[];
  moveCardToColumn: (card: Card, columnId: string) => void;
}

// Read only by an OPEN card menu, so a board update never re-renders the
// closed cards through this context.
const BoardCardActionsContext = createContext<BoardCardActions | null>(null);

export const BoardCardActionsProvider = BoardCardActionsContext.Provider;

export function useBoardCardActions(): BoardCardActions | null {
  return useContext(BoardCardActionsContext);
}
