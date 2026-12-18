// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import type { Board } from "@/types/kanban";
import type { BoardSortMode } from "../../hooks/use-board-sort";
import { BoardRow } from "../BoardRow";

function makeBoard(overrides: Partial<Board> = {}): Board {
  return {
    id: "board-1",
    slug: "delivery-lane",
    name: "Delivery Lane",
    description: "Ship the Q3 roadmap",
    tags: [],
    workspace_id: "ws-1",
    created_at: "2026-05-01T00:00:00Z",
    updated_at: new Date().toISOString(),
    card_count: 42,
    column_count: 5,
    last_activity_at: new Date().toISOString(),
    ...overrides,
  };
}

function renderRow(board: Board, sortMode?: BoardSortMode) {
  return renderWithProviders(
    <table>
      <tbody>
        <BoardRow board={board} workspaceSlug="acme" sortMode={sortMode} />
      </tbody>
    </table>,
  );
}

describe("BoardRow", () => {
  it("is a table row whose name is the open link, with the description beside it", () => {
    renderRow(makeBoard());
    const row = screen.getByRole("row");
    expect(within(row).getByRole("link", { name: "Delivery Lane" })).toBeInTheDocument();
    expect(within(row).getByText("Ship the Q3 roadmap")).toBeInTheDocument();
  });

  it("makes the whole row the board's link, on a row that is its own containing block in every engine", () => {
    renderRow(makeBoard());
    const row = screen.getByRole("row");
    // A grid row, not a table-row box: WebKit does not contain a stretched
    // link in a <tr> (ruling 29.1). The roles stay explicit.
    expect(row.className.split(/\s+/)).toEqual(expect.arrayContaining(["grid", "relative"]));
    expect(within(row).getAllByRole("cell").length).toBeGreaterThanOrEqual(3);
    const link = within(row).getByRole("link", { name: "Delivery Lane" });
    expect(link.className.split(/\s+/)).toEqual(expect.arrayContaining(["after:absolute", "after:inset-0"]));
  });

  it("gives each time its exact moment as hidden text and on hover, above the row's link", () => {
    renderRow(makeBoard({ created_at: "2026-05-01T12:00:00Z" }));
    const created = screen.getByTestId("board-created");
    expect(created).not.toHaveAttribute("aria-label");
    expect(created).toHaveAttribute("title", expect.stringMatching(/2026/));
    expect(created.querySelector(".sr-only")).toHaveTextContent(/2026/);
    expect(created.className.split(/\s+/)).toEqual(expect.arrayContaining(["relative", "z-[1]"]));
  });

  it("names the board in the row voice, not the display face or a monogram tile", () => {
    renderRow(makeBoard());
    const classes = screen.getByRole("link", { name: "Delivery Lane" }).className.split(/\s+/);
    expect(classes).toContain("text-row");
    expect(classes).toContain("font-semibold");
    expect(classes).not.toContain("font-display");
    expect(screen.queryByText("DE")).toBeNull();
  });

  it("is at least a 44px row, sized in pixels rather than the 14px-root spacing steps", () => {
    renderRow(makeBoard());
    const nameCell = screen.getByRole("link", { name: "Delivery Lane" }).closest("td")!;
    expect(screen.getByRole("row").className).toContain("h-[44px]");
    expect(nameCell.className).toContain("py-[10px]");
  });

  it("falls back to the slug path when the description is empty", () => {
    renderRow(makeBoard({ description: "" }));
    expect(screen.getByText("/delivery-lane")).toBeInTheDocument();
  });

  it("links to the board using slug when present, id otherwise", () => {
    const { unmount } = renderRow(makeBoard());
    expect(screen.getByRole("link")).toHaveAttribute("href", "/acme/boards/delivery-lane");
    unmount();

    renderRow(makeBoard({ slug: null }));
    expect(screen.getByRole("link")).toHaveAttribute("href", "/acme/boards/board-1");
  });

  it("shows card and column counts as figures when present", () => {
    renderRow(makeBoard());
    const cards = screen.getByTestId("board-card-count");
    const columns = screen.getByTestId("board-column-count");
    expect(cards).toHaveTextContent(/^42$/);
    expect(columns).toHaveTextContent(/^5$/);
    expect(cards.querySelector(".font-data")).toHaveTextContent("42");
  });

  it("omits the figures entirely when counts are missing (detail responses)", () => {
    renderRow(makeBoard({ card_count: null, column_count: null }));
    expect(screen.queryByTestId("board-card-count")).toBeNull();
    expect(screen.queryByTestId("board-column-count")).toBeNull();
  });

  it("states the last activity in words with the absolute date as hidden text, falling back to updated_at", () => {
    // An aria-label on <time> is ignored by assistive technology; the exact
    // moment is hidden text inside it (section 27).
    renderRow(makeBoard({ last_activity_at: null, updated_at: "2024-01-15T12:00:00Z" }));
    const activity = screen.getByTestId("board-activity");
    expect(activity).not.toHaveAttribute("aria-label");
    expect(activity.querySelector(".sr-only")).toHaveTextContent(/2024/);
  });

  it("draws the recency track next to the activity time", () => {
    const { container } = renderRow(makeBoard());
    expect(container.querySelector("[data-recency-dot]")).not.toBeNull();
  });

  it("shows distinct last-activity and created date fields", () => {
    renderRow(makeBoard());
    // Each sits in its own column, which its header names.
    expect(screen.getByTestId("board-activity").closest("td")).not.toBe(screen.getByTestId("board-created").closest("td"));
    expect(screen.getByTestId("board-created")).toHaveAttribute("dateTime", "2026-05-01T00:00:00Z");
  });

  it("says a frozen board is frozen in words, with the snowflake as a shape", () => {
    renderRow(makeBoard({ is_frozen: true }));
    const frozen = screen.getByTestId("board-frozen");
    expect(frozen).toHaveTextContent(/frozen/i);
    expect(frozen.querySelector("svg")).not.toBeNull();
    expect(frozen.className).not.toMatch(/sky-/);
  });

  it("shows no frozen indicator on a normal board", () => {
    renderRow(makeBoard());
    expect(screen.queryByTestId("board-frozen")).toBeNull();
    expect(screen.queryByText(/frozen/i)).toBeNull();
  });

  it("emphasizes the field the list is currently sorted on by weight", () => {
    const fieldFor = (mode: BoardSortMode) => {
      const { container, unmount } = renderRow(makeBoard(), mode);
      const active = Array.from(container.querySelectorAll('[data-sort-active="true"]'));
      const fields = active.map((el) => el.getAttribute("data-sort-field"));
      const weighted = active.every((el) => el.className.includes("font-semibold"));
      unmount();
      return { fields: [...new Set(fields)], weighted };
    };
    expect(fieldFor("activity")).toEqual({ fields: ["activity"], weighted: true });
    expect(fieldFor("created")).toEqual({ fields: ["created"], weighted: true });
    expect(fieldFor("cards")).toEqual({ fields: ["cards"], weighted: true });
    expect(fieldFor("name")).toEqual({ fields: ["name"], weighted: true });
  });
});
