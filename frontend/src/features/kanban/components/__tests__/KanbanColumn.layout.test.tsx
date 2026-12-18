// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { act } from "@testing-library/react";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import en from "@/i18n/locales/en.json";
import type { Card, Column, ColumnType } from "@/types/kanban";

const staggerChildren = vi.fn();
const scaleIn = vi.fn();
vi.mock("@/lib/animations", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/animations")>()),
  staggerChildren: (...args: unknown[]) => staggerChildren(...args),
  scaleIn: (...args: unknown[]) => scaleIn(...args),
}));
vi.mock("@/features/kanban/api/use-cards", () => ({
  useCreateCard: () => ({ mutate: vi.fn(), isPending: false }),
  useAddParticipant: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteCard: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateCard: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/kanban/api/use-columns", () => ({
  useUpdateColumn: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/members/api/use-members", () => ({
  useMembers: () => ({ data: [] }),
}));
vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useCardHasSkippedExecution: () => false,
}));

import { KanbanColumn } from "../KanbanColumn";

function makeCard(id: string): Card {
  return {
    id,
    title: `Card ${id}`,
    description: "",
    card_type: "task",
    priority: "medium",
    position: 1024,
    column_id: "col-1",
    participants: [],
    due_date: null,
    status: null,
    labels: null,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  };
}

function makeColumn(cards: Card[], column_type: ColumnType | null = "backlog"): Column {
  return {
    id: "col-1",
    name: "To Do",
    position: 1024,
    board_id: "board-1",
    column_type,
    cards,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  };
}

function renderColumn(column: Column, props: Record<string, unknown> = {}) {
  return renderWithProviders(
    <KanbanColumn
      column={column}
      columns={[column]}
      slug="acme"
      boardId="board-1"
      onRenameColumn={vi.fn()}
      onDeleteColumn={vi.fn()}
      onCardClick={vi.fn()}
      {...props}
    />,
  );
}

describe("KanbanColumn layout", () => {
  it("heads the column with its name as a heading, its count as a figure and its type in a word", () => {
    renderColumn(makeColumn([makeCard("a"), makeCard("b")]));
    const heading = screen.getByRole("heading", { level: 2, name: "To Do" });
    expect(heading.className).toMatch(/font-display/);
    const header = heading.closest("[data-column-header]") as HTMLElement;
    expect(within(header).getByText("2").className).toMatch(/font-data/);
    expect(within(header).getByText("backlog")).toBeInTheDocument();
  });

  it("calls an untyped column untyped", () => {
    renderColumn(makeColumn([], null));
    expect(screen.getByText("untyped")).toBeInTheDocument();
  });

  it("shows visible of total when a board filter hides cards", () => {
    renderColumn(makeColumn([makeCard("a")]), { visibleCount: 1, totalCount: 4 });
    expect(screen.getByText("1/4")).toBeInTheDocument();
    expect(screen.getByText("1 of 4 cards shown")).toHaveClass("sr-only");
  });

  it("is not a boxed lane: no border, no shadow, no rounded container", () => {
    const { container } = renderColumn(makeColumn([makeCard("a")]));
    const column = container.querySelector("[data-kanban-column]") as HTMLElement;
    expect(column.className).not.toMatch(/\bborder\b|shadow-|rounded-/);
  });

  it("keeps the header draggable without making it a focusable button around other buttons", () => {
    const { container } = renderColumn(makeColumn([]));
    const handle = container.querySelector("[data-column-drag-handle]") as HTMLElement;
    expect(handle).toHaveTextContent("To Do");
    expect(handle).not.toHaveAttribute("role");
    expect(handle).not.toHaveAttribute("tabindex");
  });

  it("puts Add card at the foot and shows the n hint only on the column the shortcut targets", () => {
    const { unmount } = renderColumn(makeColumn([]), { isHotkeyTarget: true });
    const add = screen.getByRole("button", { name: "Add card" });
    expect(add).toHaveAttribute("aria-keyshortcuts", "n");
    expect(within(add).getByText("n").tagName).toBe("KBD");
    unmount();

    renderColumn(makeColumn([]), { isHotkeyTarget: false });
    const plain = screen.getByRole("button", { name: "Add card" });
    expect(plain).not.toHaveAttribute("aria-keyshortcuts");
    expect(plain.querySelector("kbd")).toBeNull();
  });

  it("says the column is empty in words and offers Add card right under the sentence", () => {
    renderColumn(makeColumn([]));
    const sentence = screen.getByText("No cards in To Do.");
    const add = screen.getAllByRole("button", { name: "Add card" });
    expect(add).toHaveLength(1);
    expect(sentence.nextElementSibling).toContainElement(add[0]!);
  });

  // The column's foot row: a direct child of the column, outside the card scroller.
  function footRowOf(add: HTMLElement) {
    return add.closest("[data-column-foot]");
  }

  it("explains adding cards from the Add card button itself, with no help stop of its own (ruling 29.2)", async () => {
    renderColumn(makeColumn([makeCard("a")]));
    expect(screen.queryByText("About adding cards")).toBeNull();
    const add = screen.getByRole("button", { name: "Add card" });
    expect(footRowOf(add)!.querySelectorAll('button, [tabindex="0"]')).toHaveLength(1);
    act(() => add.focus());
    expect(await screen.findByRole("tooltip")).toHaveTextContent(en.ui.tooltips.kanban.addCardButton.summary);
  });

  it("warns, on a blocked or done column's Add card, that the scheduler passes cards there by", async () => {
    renderColumn(makeColumn([makeCard("a")], "done"));
    act(() => screen.getByRole("button", { name: "Add card" }).focus());
    const scheduleNote = en.ui.tooltips.kanban.addCardButton.callouts.find((callout) => callout.variant === "note")!.text;
    expect(await screen.findByRole("tooltip")).toHaveTextContent(scheduleNote);
  });

  it("tells a column whose cards a filter hides apart from an empty one, and keeps Add card at the foot", () => {
    // `column.cards` is the filtered list; the column's total says it is not empty.
    renderColumn(makeColumn([]), { visibleCount: 0, totalCount: 7 });
    expect(screen.getByText("No cards match the current filters")).toBeInTheDocument();
    expect(screen.queryByText("No cards in To Do.")).toBeNull();
    const add = screen.getByRole("button", { name: "Add card" });
    expect(footRowOf(add)?.parentElement).toHaveAttribute("data-kanban-column");
  });

  it("keeps Add card at the column foot once the column holds cards", () => {
    renderColumn(makeColumn([makeCard("a")]));
    const add = screen.getByRole("button", { name: "Add card" });
    expect(add.closest("[data-radix-scroll-area-viewport], [data-slot=scroll-area]")).toBeNull();
    expect(footRowOf(add)?.parentElement).toHaveAttribute("data-kanban-column");
  });

  it("shows the drop target with a boundary, not a tint", () => {
    const { container } = renderColumn(makeColumn([makeCard("a")]), { isDropTarget: true, isDragActive: true });
    const column = container.querySelector("[data-kanban-column]") as HTMLElement;
    expect(column).toHaveAttribute("data-drop-target", "true");
    expect(column.className).toMatch(/outline-control/);
    expect(column.className).not.toMatch(/bg-\[linear-gradient|shadow-glow/);
  });

  it("never animates cards in: they are visible on mount and when one arrives", () => {
    const { rerender } = renderColumn(makeColumn([makeCard("a")]));
    rerender(
      <KanbanColumn
        column={makeColumn([makeCard("a"), makeCard("b")])}
        columns={[]}
        slug="acme"
        boardId="board-1"
        onRenameColumn={vi.fn()}
        onDeleteColumn={vi.fn()}
        onCardClick={vi.fn()}
      />,
    );
    expect(staggerChildren).not.toHaveBeenCalled();
    expect(scaleIn).not.toHaveBeenCalled();
    expect(screen.getByText("Card b")).toBeVisible();
  });

  it("passes the column type down so cards can read their state", () => {
    renderColumn({ ...makeColumn([{ ...makeCard("a"), due_date: "2020-01-01" }], "done") });
    expect(document.querySelector('[data-lamp="overdue"]')).toBeNull();
  });
});
