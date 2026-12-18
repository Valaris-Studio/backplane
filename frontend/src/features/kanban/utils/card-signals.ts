// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { Card, Column } from "@/types/kanban";

const CALENDAR_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// `new Date("2026-12-11")` is UTC midnight, which west of Greenwich is the
// previous local evening: a card due today would read as overdue. A bare
// calendar date is a local day.
export function parseDueDate(dueDate: string): Date {
  const calendar = CALENDAR_DATE.exec(dueDate);
  if (!calendar) return new Date(dueDate);
  const [, year, month, day] = calendar;
  return new Date(Number(year), Number(month) - 1, Number(day));
}

function startOfLocalDay(now: Date): Date {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

export function isCardOverdue(card: Card, isInDoneColumn: boolean, now: Date = new Date()): boolean {
  if (!card.due_date || isInDoneColumn) return false;
  return parseDueDate(card.due_date) < startOfLocalDay(now);
}

export function isCardBlocked(card: Card): boolean {
  return card.dependency_status === "blocked";
}

export function isCardMine(card: Card, userId: string | null | undefined): boolean {
  if (!userId) return false;
  return card.participants.some(
    (participant) => participant.user_id === userId || participant.user?.id === userId,
  );
}

export function isCardExecuting(card: Card): boolean {
  return card.agent_presence === "active";
}

export function doneColumnIdsOf(columns: Pick<Column, "id" | "column_type">[]): Set<string> {
  return new Set(columns.filter((column) => column.column_type === "done").map((column) => column.id));
}
