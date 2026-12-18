// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Active, Announcements, Over, ScreenReaderInstructions } from "@dnd-kit/core";
import type { TFunction } from "i18next";

type ColumnName = (columnId: string) => string | null;

// Board cards carry `{ type: "card", ...card }`, column heads
// `{ type: "column-reorder", column }`, and table rows the bare card.
function draggedName(dragged: Active): string {
  const data = dragged.data.current;
  if (data?.type === "column-reorder") return String(data.column?.name ?? dragged.id);
  return typeof data?.title === "string" ? data.title : String(dragged.id);
}

// Over a card, the card's column; over a column head, that column; otherwise
// the droppable's own id is the column's (board lanes and table sections).
function targetColumnName(target: Over, columnName: ColumnName): string {
  const data = target.data.current;
  if (data?.type === "column-reorder") return String(data.column?.name ?? target.id);
  const columnId = typeof data?.column_id === "string" ? data.column_id : String(target.id);
  return columnName(columnId) ?? String(target.id);
}

// The board drags with a pointer only (keyboard moves go through the card's
// "Move to…" and the column's move items), so the instructions say that
// instead of dnd-kit's default "press the space bar", and in the product's language.
export function boardDragAccessibility(
  t: TFunction,
  columnName: ColumnName,
): { screenReaderInstructions: ScreenReaderInstructions; announcements: Announcements } {
  return {
    screenReaderInstructions: {
      draggable: t("kanban.board.drag.instructions", {
        moveTo: t("kanban.board.card.moveTo"),
        moveLeft: t("kanban.board.column.moveLeft"),
        moveRight: t("kanban.board.column.moveRight"),
      }),
    },
    announcements: {
      onDragStart: ({ active }) => t("kanban.board.drag.pickedUp", { name: draggedName(active) }),
      onDragOver: ({ active, over }) =>
        over ? t("kanban.board.drag.over", { name: draggedName(active), column: targetColumnName(over, columnName) }) : undefined,
      onDragEnd: ({ active, over }) =>
        over
          ? t("kanban.board.drag.dropped", { name: draggedName(active), column: targetColumnName(over, columnName) })
          : t("kanban.board.drag.droppedOutside", { name: draggedName(active) }),
      onDragCancel: ({ active }) => t("kanban.board.drag.cancelled", { name: draggedName(active) }),
    },
  };
}
