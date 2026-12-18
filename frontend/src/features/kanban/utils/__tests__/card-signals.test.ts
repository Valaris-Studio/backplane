// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import {
  doneColumnIdsOf,
  isCardBlocked,
  isCardMine,
  isCardOverdue,
  parseDueDate,
} from "../card-signals";
import type { Card, CardParticipant, Column } from "@/types/kanban";

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-1",
    title: "Card",
    description: "",
    card_type: "task",
    priority: "medium",
    position: 1024,
    column_id: "col-todo",
    participants: [],
    due_date: null,
    status: null,
    labels: null,
    created_at: "2026-12-01T00:00:00Z",
    updated_at: "2026-12-01T00:00:00Z",
    ...overrides,
  };
}

function participant(userId: string, role: CardParticipant["role"]): CardParticipant {
  return {
    user_id: userId,
    agent_id: null,
    role,
    added_at: "2026-12-01T00:00:00Z",
    user: { id: userId, name: userId, email: `${userId}@example.com`, avatar_url: null },
    agent: null,
  };
}

const NOON_DEC_11 = new Date(2026, 11, 11, 12, 0, 0);

describe("parseDueDate", () => {
  it("reads a bare calendar date as that local day, never the UTC day before", () => {
    const due = parseDueDate("2026-12-11");
    expect(due.getFullYear()).toBe(2026);
    expect(due.getMonth()).toBe(11);
    expect(due.getDate()).toBe(11);
  });

  it("still accepts a full ISO timestamp", () => {
    expect(parseDueDate("2026-12-03T15:00:00Z").getTime()).toBe(Date.parse("2026-12-03T15:00:00Z"));
  });
});

describe("isCardOverdue", () => {
  it("is overdue when the due date is before today and the card is not done", () => {
    expect(isCardOverdue(makeCard({ due_date: "2026-12-10" }), false, NOON_DEC_11)).toBe(true);
  });

  it("is not overdue on the due day itself", () => {
    expect(isCardOverdue(makeCard({ due_date: "2026-12-11" }), false, NOON_DEC_11)).toBe(false);
  });

  it("is never overdue in a done column", () => {
    expect(isCardOverdue(makeCard({ due_date: "2026-12-01" }), true, NOON_DEC_11)).toBe(false);
  });

  it("is not overdue without a due date", () => {
    expect(isCardOverdue(makeCard({ due_date: null }), false, NOON_DEC_11)).toBe(false);
  });
});

describe("isCardBlocked", () => {
  it("counts only dependency_status === blocked", () => {
    expect(isCardBlocked(makeCard({ dependency_status: "blocked" }))).toBe(true);
    expect(isCardBlocked(makeCard({ dependency_status: "unblocked" }))).toBe(false);
    expect(isCardBlocked(makeCard({ dependency_status: "ready" }))).toBe(false);
    expect(isCardBlocked(makeCard())).toBe(false);
  });
});

describe("isCardMine", () => {
  it("matches the signed-in person in any participant role", () => {
    for (const role of ["hero", "viewer", "stakeholder", "helper"] as const) {
      expect(isCardMine(makeCard({ participants: [participant("me", role)] }), "me")).toBe(true);
    }
  });

  it("does not match someone else's card or an unknown person", () => {
    const card = makeCard({ participants: [participant("other", "hero")] });
    expect(isCardMine(card, "me")).toBe(false);
    expect(isCardMine(card, null)).toBe(false);
  });
});

describe("doneColumnIdsOf", () => {
  it("collects the ids of columns typed done", () => {
    const columns = [
      { id: "a", column_type: "backlog" },
      { id: "b", column_type: "done" },
      { id: "c", column_type: null },
      { id: "d", column_type: "done" },
    ] as Column[];
    expect([...doneColumnIdsOf(columns)].sort()).toEqual(["b", "d"]);
  });
});
