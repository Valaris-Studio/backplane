// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, it, expect, vi } from "vitest";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import type { Card, Column } from "@/types/kanban";
import { KanbanTableView } from "../KanbanTableView";
import { computeColumnMove } from "../../utils/list-move";

const mockDelete = vi.fn();
const mockBulkSet = vi.fn();
const mockMove = vi.fn();

vi.mock("../../api/use-cards", () => ({
  useDeleteCard: () => ({ mutate: mockDelete }),
}));
vi.mock("../../api/use-dependencies", () => ({
  useBulkSetDependencies: () => ({ mutate: mockBulkSet }),
}));
vi.mock("../../hooks/use-optimistic-card-move", () => ({
  useOptimisticCardMove: () => ({ mutate: mockMove }),
}));

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-1",
    title: "Build the thing",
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
    ...overrides,
  };
}

function makeColumn(overrides: Partial<Column> = {}): Column {
  return {
    id: "col-1",
    name: "To Do",
    position: 0,
    board_id: "b1",
    column_type: "backlog",
    cards: [],
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    ...overrides,
  };
}

const originalMatchMedia = window.matchMedia;

// The table draws every column from 1024px; jsdom's stub otherwise reads as a phone.
function viewportAtLeast1024px() {
  window.matchMedia = ((query: string) => ({
    matches: /min-width/.test(query),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

function setup(columns: Column[], onCardClick = vi.fn()) {
  const columnCounts = Object.fromEntries(
    columns.map((c) => [c.id, { visible: c.cards.length, total: c.cards.length }]),
  );
  return {
    onCardClick,
    ...renderWithProviders(
      <KanbanTableView
        columns={columns}
        columnCounts={columnCounts}
        onCardClick={onCardClick}
        slug="ws"
        boardId="b1"
      />,
    ),
  };
}

describe("KanbanTableView", () => {
  it("renders a group header per column with its card count", () => {
    setup([
      makeColumn({ id: "col-1", name: "To Do", cards: [makeCard()] }),
      makeColumn({ id: "col-2", name: "Done", cards: [] }),
    ]);
    expect(screen.getByText("To Do")).toBeInTheDocument();
    expect(screen.getByText("Done")).toBeInTheDocument();
    expect(screen.getByText("1 card")).toBeInTheDocument();
    expect(screen.getByText("0 cards")).toBeInTheDocument();
  });

  it("heads each section with the name in the display voice, the count as a figure and the type as a word", () => {
    setup([
      makeColumn({ id: "col-1", name: "To Do", column_type: "backlog", cards: [makeCard()] }),
      makeColumn({ id: "col-2", name: "Loose", column_type: null, cards: [] }),
    ]);
    const todo = screen.getByRole("button", { name: /to do/i });
    expect(within(todo).getByText("To Do").className).toContain("font-display");
    expect(todo.querySelector(".font-data")).toHaveTextContent(/^1$/);
    expect(within(todo).getByText("backlog")).toBeInTheDocument();
    expect(within(screen.getByRole("button", { name: /loose/i })).getByText("untyped")).toBeInTheDocument();
  });

  it("is one table with a single shared header row", () => {
    viewportAtLeast1024px();
    setup([
      makeColumn({ id: "col-1", name: "To Do", cards: [makeCard()] }),
      makeColumn({ id: "col-2", name: "Done", cards: [makeCard({ id: "z", column_id: "col-2" })] }),
    ]);
    expect(screen.getAllByRole("table")).toHaveLength(1);
    const headers = screen.getAllByRole("columnheader").map((th) => th.textContent);
    expect(headers.slice(0, 6)).toEqual(["Title", "Type", "Priority", "Assignee", "Due", "Deps"]);
  });

  it("renders a row per card", () => {
    setup([
      makeColumn({
        cards: [
          makeCard({ id: "a", title: "First card" }),
          makeCard({ id: "b", title: "Second card" }),
        ],
      }),
    ]);
    expect(screen.getByText("First card")).toBeInTheDocument();
    expect(screen.getByText("Second card")).toBeInTheDocument();
  });

  it("fires onCardClick when a row is clicked", async () => {
    const user = userEvent.setup();
    const { onCardClick } = setup([
      makeColumn({ cards: [makeCard({ id: "a", title: "Clickable card" })] }),
    ]);
    await user.click(screen.getByText("Clickable card"));
    expect(onCardClick).toHaveBeenCalledTimes(1);
    expect(onCardClick).toHaveBeenCalledWith(expect.objectContaining({ id: "a" }));
  });

  it("opens a card through a real link to its deep link, never a focusable row", () => {
    setup([makeColumn({ cards: [makeCard({ id: "a", title: "Linked card" })] })]);
    const link = screen.getByRole("link", { name: "Linked card" });
    expect(link).toHaveAttribute("href", "/ws/boards/b1/kanban?card=a");
    const row = link.closest("tr")!;
    expect(row).not.toHaveAttribute("tabindex");
    expect(row).not.toHaveAttribute("role", "button");
    // The menu is a sibling control, not nested inside the open control.
    expect(within(link).queryByRole("button")).toBeNull();
  });

  it("opens the card with Enter and with Space on its title", async () => {
    const user = userEvent.setup();
    const { onCardClick } = setup([
      makeColumn({ cards: [makeCard({ id: "a", title: "Keyboard card" })] }),
    ]);
    screen.getByRole("link", { name: "Keyboard card" }).focus();
    await user.keyboard("{Enter}");
    expect(onCardClick).toHaveBeenCalledTimes(1);
    await user.keyboard(" ");
    expect(onCardClick).toHaveBeenCalledTimes(2);
    expect(onCardClick).toHaveBeenLastCalledWith(expect.objectContaining({ id: "a" }));
  });

  it("still opens the card when the pointer clicks elsewhere in its row", async () => {
    const user = userEvent.setup();
    const { onCardClick } = setup([
      makeColumn({ cards: [makeCard({ id: "a", card_type: "bug" })] }),
    ]);
    await user.click(screen.getByText("Bug"));
    expect(onCardClick).toHaveBeenCalledTimes(1);
  });

  it("marks an overdue due date with the overdue lamp and the failure ink, but not in a done column", () => {
    setup([
      makeColumn({ id: "col-1", column_type: "active", cards: [makeCard({ id: "late", title: "Late", due_date: "2020-01-02" })] }),
      makeColumn({
        id: "col-2",
        name: "Shipped",
        column_type: "done",
        cards: [makeCard({ id: "shipped", title: "Shipped late", column_id: "col-2", due_date: "2020-01-02" })],
      }),
    ]);
    const lateRow = screen.getByRole("link", { name: "Late" }).closest("tr")!;
    const doneRow = screen.getByRole("link", { name: "Shipped late" }).closest("tr")!;
    expect(lateRow.querySelector('[data-lamp="overdue"]')).not.toBeNull();
    expect(lateRow.querySelector(".text-failure")).not.toBeNull();
    expect(doneRow.querySelector('[data-lamp="overdue"]')).toBeNull();
  });

  it("says a blocked card's dependencies in words", () => {
    setup([
      makeColumn({
        column_type: "active",
        cards: [makeCard({ dependency_status: "blocked", depends_on_count: 2, blocks_count: 1 })],
      }),
    ]);
    expect(screen.getByText("blocked by 2")).toBeInTheDocument();
    expect(screen.getByText("blocks 1")).toBeInTheDocument();
  });

  it("shows an empty-state line for columns with no cards", () => {
    setup([makeColumn({ name: "Empty", cards: [] })]);
    expect(screen.getByText("No cards in this column")).toBeInTheDocument();
  });

  it("collapses a group's rows when its header is toggled", async () => {
    const user = userEvent.setup();
    setup([makeColumn({ name: "To Do", cards: [makeCard({ title: "Hidden card" })] })]);
    expect(screen.getByText("Hidden card")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /to do/i }));
    expect(screen.queryByText("Hidden card")).not.toBeInTheDocument();
  });

  it("constrains the type/priority tags so long labels truncate instead of overflowing the cell", () => {
    // ES "Funcionalidad"/"Incidencia" (and wide letter-tracking on short words)
    // are wider than the fixed 5rem grid track; the tag must be allowed to
    // shrink and truncate within its cell rather than bleed into the neighbor.
    // From 640px type and priority are drawn as their own columns.
    viewportAtLeast1024px();
    setup([
      makeColumn({
        cards: [makeCard({ card_type: "feature", priority: "urgent" })],
      }),
    ]);
    const typeTag = screen.getByText("Feature");
    const priorityTag = screen.getByText("Urgent");
    // The word truncates inside a label capped at its cell, and the fixed-layout
    // cell clips rather than widening its track.
    for (const tag of [typeTag, priorityTag]) {
      expect(tag).toHaveClass("truncate");
      expect(tag.parentElement).toHaveClass("max-w-full");
      const cell = tag.closest("td");
      expect(cell).not.toBeNull();
      expect(cell).toHaveClass("overflow-hidden");
    }
  });

  it("flags a multi-blocker card as a repeat under its second blocker in tree mode", () => {
    // y depends on both x1 and x2 -> y nests under each; the 2nd is a repeat.
    const cards = [
      makeCard({ id: "x1", title: "X1" }),
      makeCard({ id: "x2", title: "X2" }),
      makeCard({ id: "y", title: "Y" }),
    ];
    const columns = [makeColumn({ cards })];
    renderWithProviders(
      <KanbanTableView
        columns={columns}
        columnCounts={{ "col-1": { visible: 3, total: 3 } }}
        onCardClick={vi.fn()}
        slug="ws"
        boardId="b1"
        treeMode
        edges={[
          { card_id: "y", depends_on_card_id: "x1" },
          { card_id: "y", depends_on_card_id: "x2" },
        ]}
      />,
    );
    // Y renders twice (once per blocker), and a repeat badge appears once.
    expect(screen.getAllByText("Y")).toHaveLength(2);
    const badge = screen.getByText("repeat");
    expect(badge).toBeInTheDocument();
    // The marker names the other blocker so the user reads it as one card.
    expect(badge.closest("[title]")?.getAttribute("title")).toContain("X1");
  });

  describe("table frame", () => {
    it("names the table, and leaves the scroller out of the tab order while nothing overflows", () => {
      setup([makeColumn({ cards: [makeCard()] })]);
      const table = screen.getByRole("table", { name: "Cards by column" });
      expect(table.parentElement).not.toHaveAttribute("tabindex");
    });

    it("makes the scroller a focusable, labelled region once the table overflows sideways", () => {
      const scrollWidth = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(900);
      const clientWidth = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(390);
      try {
        setup([makeColumn({ cards: [makeCard()] })]);
        expect(screen.getByRole("region", { name: "Cards by column" })).toHaveAttribute("tabindex", "0");
      } finally {
        scrollWidth.mockRestore();
        clientWidth.mockRestore();
      }
    });

    it("leads each row with the card title in the row voice on a 44px row", () => {
      setup([makeColumn({ cards: [makeCard({ title: "Row voice" })] })]);
      const link = screen.getByRole("link", { name: "Row voice" });
      expect(link.className.split(/\s+/)).toContain("text-row");
      expect(link.closest("tr")!.className).toContain("h-[44px]");
    });
  });

  describe("focus when a row leaves", () => {
    const A = makeCard({ id: "a", title: "Alpha" });
    const B = makeCard({ id: "b", title: "Bravo" });
    const C = makeCard({ id: "c", title: "Charlie" });

    function view(cards: Card[]) {
      return (
        <KanbanTableView
          columns={[makeColumn({ cards })]}
          columnCounts={{ "col-1": { visible: cards.length, total: cards.length } }}
          onCardClick={vi.fn()}
          slug="ws"
          boardId="b1"
        />
      );
    }

    it("moves focus to the next row when the focused row disappears", async () => {
      const { rerender } = renderWithProviders(view([A, B, C]));
      screen.getByRole("link", { name: "Alpha" }).focus();
      rerender(view([B, C]));
      await waitFor(() => expect(screen.getByRole("link", { name: "Bravo" })).toHaveFocus());
    });

    it("falls back to the previous row when the last row leaves, never to the page body", async () => {
      const { rerender } = renderWithProviders(view([A, B, C]));
      screen.getByRole("link", { name: "Charlie" }).focus();
      rerender(view([A, B]));
      await waitFor(() => expect(screen.getByRole("link", { name: "Bravo" })).toHaveFocus());
    });

    it("leaves focus alone when it was not on the row that left", async () => {
      const { rerender } = renderWithProviders(view([A, B, C]));
      screen.getByRole("link", { name: "Charlie" }).focus();
      rerender(view([B, C]));
      await new Promise((resolve) => window.requestAnimationFrame(() => resolve(null)));
      expect(screen.getByRole("link", { name: "Charlie" })).toHaveFocus();
    });
  });

  describe("actions menu", () => {
    function openMenu(user: ReturnType<typeof userEvent.setup>) {
      return user.click(screen.getByRole("button", { name: /card actions/i }));
    }

    it("renders an actions trigger per row", () => {
      setup([makeColumn({ cards: [makeCard()] })]);
      expect(
        screen.getByRole("button", { name: /card actions/i }),
      ).toBeInTheDocument();
    });

    it("names each row's actions after its card, beside the open link rather than inside it", () => {
      setup([makeColumn({ cards: [makeCard({ id: "a", title: "First" }), makeCard({ id: "b", title: "Second" })] })]);
      const trigger = screen.getByRole("button", { name: "Card actions: Second" });
      expect(trigger.closest("a")).toBeNull();
      expect(trigger.closest("tr")).toBe(screen.getByRole("link", { name: "Second" }).closest("tr"));
    });

    it("gives the actions trigger a 44px target on coarse pointers", () => {
      setup([makeColumn({ cards: [makeCard()] })]);
      expect(screen.getByRole("button", { name: /card actions/i }).className).toContain("pointer-coarse:size-[44px]");
    });

    it("does not open the card sheet when the actions trigger is clicked", async () => {
      const user = userEvent.setup();
      const { onCardClick } = setup([makeColumn({ cards: [makeCard()] })]);
      await openMenu(user);
      expect(onCardClick).not.toHaveBeenCalled();
    });

    it("deletes the card after confirming", async () => {
      mockDelete.mockClear();
      const user = userEvent.setup();
      setup([makeColumn({ cards: [makeCard({ id: "card-x" })] })]);
      await openMenu(user);
      await user.click(screen.getByRole("menuitem", { name: /delete card/i }));
      // Confirm dialog appears; nothing deleted yet.
      expect(mockDelete).not.toHaveBeenCalled();
      const confirmBtn = await screen.findByRole("button", {
        name: /^delete$/i,
      });
      await user.click(confirmBtn);
      expect(mockDelete).toHaveBeenCalledWith("card-x");
    });

    it("disables remove-dependencies when the card has none", async () => {
      const user = userEvent.setup();
      setup([makeColumn({ cards: [makeCard({ depends_on_count: 0 })] })]);
      await openMenu(user);
      const item = screen.getByRole("menuitem", {
        name: /remove dependencies/i,
      });
      expect(item).toHaveAttribute("aria-disabled", "true");
    });

    it("clears dependencies via bulk-set when the card has some", async () => {
      mockBulkSet.mockClear();
      const user = userEvent.setup();
      setup([
        makeColumn({ cards: [makeCard({ id: "card-y", depends_on_count: 2 })] }),
      ]);
      await openMenu(user);
      await user.click(
        screen.getByRole("menuitem", { name: /remove dependencies/i }),
      );
      expect(mockBulkSet).toHaveBeenCalledWith({
        cardId: "card-y",
        dependsOnCardIds: [],
      });
    });
  });
});

describe("computeColumnMove", () => {
  const cols: Column[] = [
    {
      id: "col-1",
      name: "To Do",
      position: 0,
      board_id: "b1",
      column_type: "backlog",
      cards: [
        {
          id: "a",
          title: "A",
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
        },
      ],
      created_at: "2026-04-01T00:00:00Z",
      updated_at: "2026-04-01T00:00:00Z",
    },
    {
      id: "col-2",
      name: "Doing",
      position: 1,
      board_id: "b1",
      column_type: "active",
      cards: [
        {
          id: "b",
          title: "B",
          description: "",
          card_type: "task",
          priority: "medium",
          position: 2048,
          column_id: "col-2",
          participants: [],
          due_date: null,
          status: null,
          labels: null,
          created_at: "2026-04-01T00:00:00Z",
          updated_at: "2026-04-01T00:00:00Z",
        },
      ],
      created_at: "2026-04-01T00:00:00Z",
      updated_at: "2026-04-01T00:00:00Z",
    },
    {
      id: "col-3",
      name: "Done",
      position: 2,
      board_id: "b1",
      column_type: "done",
      cards: [],
      created_at: "2026-04-01T00:00:00Z",
      updated_at: "2026-04-01T00:00:00Z",
    },
  ];

  it("no-ops when dropping onto the same column", () => {
    expect(computeColumnMove("a", "col-1", "col-1", cols)).toBeNull();
  });

  it("no-ops when the target column does not exist", () => {
    expect(computeColumnMove("a", "col-1", "ghost", cols)).toBeNull();
  });

  it("appends to a populated column at max + 1024", () => {
    expect(computeColumnMove("a", "col-1", "col-2", cols)).toEqual({
      cardId: "a",
      column_id: "col-2",
      position: 2048 + 1024,
    });
  });

  it("uses 1024 for an empty target column", () => {
    expect(computeColumnMove("a", "col-1", "col-3", cols)).toEqual({
      cardId: "a",
      column_id: "col-3",
      position: 1024,
    });
  });
});
