// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import type { Card, Column } from "@/types/kanban";
import { KanbanTableView } from "../KanbanTableView";

vi.mock("../../api/use-cards", () => ({ useDeleteCard: () => ({ mutate: vi.fn() }) }));
vi.mock("../../api/use-dependencies", () => ({ useBulkSetDependencies: () => ({ mutate: vi.fn() }) }));
vi.mock("../../hooks/use-optimistic-card-move", () => ({ useOptimisticCardMove: () => ({ mutate: vi.fn() }) }));

const originalMatchMedia = window.matchMedia;

// Pretends the viewport is `width` px wide for min-width media queries.
function viewportWidth(width: number) {
  window.matchMedia = ((query: string) => {
    const minWidth = /min-width:\s*(\d+)px/.exec(query);
    return {
      matches: minWidth ? width >= Number(minWidth[1]) : false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    };
  }) as typeof window.matchMedia;
}

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

const card: Card = {
  id: "card-1",
  title: "Rotate the agent keys shipped in the repository",
  description: "",
  card_type: "bug",
  priority: "urgent",
  position: 1024,
  column_id: "col-1",
  participants: [
    {
      user_id: "u1",
      agent_id: null,
      role: "hero",
      added_at: "2026-04-01T00:00:00Z",
      user: { id: "u1", name: "Ana Torres", email: "ana@example.com", avatar_url: null },
      agent: null,
    },
  ],
  due_date: "2999-03-04",
  status: null,
  labels: null,
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
};

const column: Column = {
  id: "col-1",
  name: "To Do",
  position: 0,
  board_id: "b1",
  column_type: "backlog",
  cards: [card],
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
};

function renderTable() {
  return renderWithProviders(
    <KanbanTableView
      columns={[column, { ...column, id: "col-2", name: "Done", cards: [] }]}
      columnCounts={{ "col-1": { visible: 1, total: 1 }, "col-2": { visible: 0, total: 0 } }}
      onCardClick={vi.fn()}
      slug="ws"
      boardId="b1"
    />,
  );
}

function headerCells() {
  return within(screen.getAllByRole("rowgroup")[0]!).getAllByRole("columnheader");
}

describe("KanbanTableView at every width", () => {
  it.each([
    [390, 3],
    [820, 5],
    [1280, 7],
  ])("at %ipx spans section rows over exactly the %i columns it draws, so no phantom track squeezes the title", (width, tracks) => {
    viewportWidth(width);
    const { container } = renderTable();
    expect(headerCells()).toHaveLength(tracks);
    for (const spanning of container.querySelectorAll("[colspan]")) {
      expect(spanning).toHaveAttribute("colspan", String(tracks));
    }
  });

  it("keeps the title column readable and lets the table scroll sideways instead of crushing it", () => {
    viewportWidth(390);
    const { container } = renderTable();
    const table = container.querySelector("table")!;
    expect(table.className).toMatch(/min-w-\[/);
    expect(headerCells()[0]!.className).toMatch(/min-w-\[16rem\]|w-\[16rem\]/);
  });

  it("below 640px carries type, priority, lead and due date in the row, under the title", () => {
    viewportWidth(390);
    renderTable();
    const row = screen.getByRole("link", { name: card.title }).closest("tr")!;
    const facts = row.querySelector("[data-row-facts]") as HTMLElement;
    expect(within(facts).getByText("Bug")).toBeInTheDocument();
    expect(within(facts).getByText("Urgent")).toBeInTheDocument();
    expect(within(facts).getByText("Ana Torres")).toBeInTheDocument();
    expect(within(facts).getByText(/2999/)).toBeInTheDocument();
  });

  it("between 640 and 1023px carries only the lead and due date in the row", () => {
    viewportWidth(820);
    renderTable();
    const row = screen.getByRole("link", { name: card.title }).closest("tr")!;
    const facts = row.querySelector("[data-row-facts]") as HTMLElement;
    expect(within(facts).getByText("Ana Torres")).toBeInTheDocument();
    expect(within(facts).queryByText("Bug")).toBeNull();
    expect(within(row).getByText("Bug")).toBeInTheDocument();
  });

  it("from 1024px draws every column and needs no facts line", () => {
    viewportWidth(1280);
    renderTable();
    const row = screen.getByRole("link", { name: card.title }).closest("tr")!;
    expect(row.querySelector("[data-row-facts]")).toBeNull();
  });
});
