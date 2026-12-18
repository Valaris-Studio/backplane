// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, screen, within } from "@testing-library/react";
import i18n from "@/i18n/config";
import { renderWithProviders, userEvent } from "@/test/test-utils";
import type { BoardStats } from "@/types/dashboard";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import { BoardStatsPanel } from "../BoardStatsPanel";

function makeStats(overrides: Partial<BoardStats> = {}): BoardStats {
  return {
    board_id: "b1",
    name: "Delivery",
    slug: "delivery",
    card_count: 10,
    overdue_count: 0,
    distribution: {
      backlog: 4,
      active: 3,
      review: 1,
      done: 2,
      blocked: 0,
      untyped: 0,
    },
    ...overrides,
  };
}

function manyBoards(count: number) {
  return Array.from({ length: count }, (_, index) =>
    makeStats({ board_id: `b${index + 1}`, slug: `board-${index + 1}`, name: `Board ${index + 1}` }),
  );
}

function rowFor(name: string) {
  return screen.getByRole("link", { name }).closest<HTMLElement>("[data-testid='board-stat-row']")!;
}

afterEach(async () => {
  await i18n.changeLanguage("en");
});

describe("BoardStatsPanel", () => {
  it("renders a row per board with its total and its open cards", () => {
    renderWithProviders(
      <BoardStatsPanel
        slug="acme"
        boardStats={[
          makeStats({ board_id: "b1", name: "Delivery", card_count: 10 }),
          makeStats({ board_id: "b2", name: "Research", card_count: 4, distribution: { backlog: 4, active: 0, review: 0, done: 0, blocked: 0, untyped: 0 } }),
        ]}
      />,
    );

    expect(screen.getAllByTestId("board-stat-row")).toHaveLength(2);
    const delivery = rowFor("Delivery");
    expect(within(delivery).getByTestId("board-total")).toHaveTextContent("10 cards");
    expect(within(delivery).getByTestId("board-open")).toHaveTextContent("8 open");
    expect(within(rowFor("Research")).getByTestId("board-open")).toHaveTextContent("4 open");
  });

  it("links each board by slug, and the link covers the whole row, Safari included", () => {
    renderWithProviders(<BoardStatsPanel slug="acme" boardStats={[makeStats({ slug: "delivery" })]} />);

    const link = screen.getByRole("link", { name: "Delivery" });
    expect(link).toHaveAttribute("href", "/acme/boards/delivery");
    expect(link.className).toContain("after:absolute");
    expect(link.className).toContain("after:inset-0");
    // Accessibility review F1 (ENCARGO 29.1): WebKit 26.4 does not contain the overlay in a
    // table-row, transform or not. The row is a positioned grid item at every width, which
    // every engine treats as a containing block; the roles stay explicit.
    const row = link.closest("tr")!;
    expect(row.className).toMatch(/(^|\s)relative(\s|$)/);
    expect(row.className).toMatch(/(^|\s)grid(\s|$)/);
    expect(row.className).toContain("@min-[610px]:grid-cols-subgrid");
    expect(row.className).not.toMatch(/table-row/);
    expect(row).toHaveAttribute("role", "row");
    const table = link.closest("table")!;
    expect(table.className).not.toMatch(/@min-\[610px\]:table(\s|$)/);
    expect(table.className).toContain("@min-[610px]:grid");
  });

  it("is a real table named by its heading, with every column header scoped to its column", () => {
    renderWithProviders(
      <BoardStatsPanel slug="acme" boardStats={[makeStats(), makeStats({ board_id: "b2", name: "Research" })]} />,
    );

    const table = screen.getByRole("table", { name: "Boards" });
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((header) => header.textContent)).toEqual(["Board", "Cards by column type", "Cards", "Activity"]);
    for (const header of headers) expect(header).toHaveAttribute("scope", "col");
    expect(within(table).getAllByRole("row")).toHaveLength(3);
    expect(within(rowFor("Research")).getAllByRole("cell")).toHaveLength(5);
  });

  it("falls back to the board id when the board has no slug", () => {
    renderWithProviders(<BoardStatsPanel slug="acme" boardStats={[makeStats({ slug: null, board_id: "b9" })]} />);

    expect(screen.getByRole("link", { name: "Delivery" })).toHaveAttribute("href", "/acme/boards/b9");
  });

  it("shows the board's distribution by column type as a bar named in words", () => {
    renderWithProviders(<BoardStatsPanel slug="acme" boardStats={[makeStats()]} />);

    expect(within(rowFor("Delivery")).getByRole("img")).toHaveAccessibleName(
      "Backlog: 4 (40%), Active: 3 (30%), Review: 1 (10%), Done: 2 (20%)",
    );
  });

  it("says when a board has overdue cards, with the overdue lamp, ahead of any other state", () => {
    renderWithProviders(
      <BoardStatsPanel
        slug="acme"
        boardStats={[makeStats({ overdue_count: 3, distribution: { backlog: 1, active: 1, review: 4, done: 2, blocked: 2, untyped: 0 } })]}
        runningByBoard={new Map([["b1", 1]])}
      />,
    );

    const state = within(rowFor("Delivery")).getByTestId("overdue-badge");
    expect(state).toHaveTextContent("3 overdue");
    expect(state.querySelector('[data-lamp="overdue"]')).not.toBeNull();
    expect(within(rowFor("Delivery")).queryByText(/blocked/)).not.toBeInTheDocument();
  });

  it("falls back to cards in blocked columns, then executions in progress, then cards in review", () => {
    renderWithProviders(
      <BoardStatsPanel
        slug="acme"
        boardStats={[
          makeStats({ board_id: "b1", name: "Blocked board", distribution: { backlog: 1, active: 0, review: 3, done: 0, blocked: 2, untyped: 0 } }),
          makeStats({ board_id: "b2", name: "Running board", distribution: { backlog: 1, active: 1, review: 3, done: 0, blocked: 0, untyped: 0 } }),
          makeStats({ board_id: "b3", name: "Review board", distribution: { backlog: 1, active: 0, review: 3, done: 0, blocked: 0, untyped: 0 } }),
          makeStats({ board_id: "b4", name: "Quiet board" }),
        ]}
        runningByBoard={new Map([["b1", 1], ["b2", 2]])}
      />,
    );

    expect(within(rowFor("Blocked board")).getByTestId("board-state")).toHaveTextContent("2 in blocked columns");
    expect(within(rowFor("Blocked board")).getByTestId("board-state").querySelector('[data-lamp="failure"]')).not.toBeNull();
    expect(within(rowFor("Running board")).getByTestId("board-state")).toHaveTextContent("2 running");
    expect(within(rowFor("Running board")).getByTestId("board-state").querySelector('[data-lamp="live"]')).not.toBeNull();
    expect(within(rowFor("Review board")).getByTestId("board-state")).toHaveTextContent("3 in review");
    expect(within(rowFor("Quiet board")).getByTestId("board-state")).toHaveTextContent("1 in review");
  });

  it("says nothing when a board has nothing to report", () => {
    renderWithProviders(
      <BoardStatsPanel
        slug="acme"
        boardStats={[makeStats({ distribution: { backlog: 8, active: 0, review: 0, done: 2, blocked: 0, untyped: 0 } })]}
      />,
    );

    expect(screen.queryByTestId("board-state")).not.toBeInTheDocument();
    expect(screen.queryByTestId("overdue-badge")).not.toBeInTheDocument();
  });

  it("states the last activity in words, from the board list", () => {
    const fiveMinutesAgo = new Date(Date.now() - 5 * 60_000).toISOString();
    renderWithProviders(
      <BoardStatsPanel
        slug="acme"
        boardStats={[makeStats({ board_id: "b1", name: "Delivery" }), makeStats({ board_id: "b2", name: "Silent" })]}
        lastActivityByBoard={new Map([["b1", fiveMinutesAgo]])}
      />,
    );

    const activity = within(rowFor("Delivery")).getByTestId("board-activity");
    const time = activity.querySelector("time")!;
    expect(time).toHaveAttribute("datetime", fiveMinutesAgo);
    expect(time.querySelector("[aria-hidden='true']")).toHaveTextContent("5 min. ago");
    // Ruling 1: the exact moment stays available, for screen readers and on hover,
    // above the row's stretched link.
    expect(time.querySelector(".sr-only")!.textContent).toMatch(/\d{1,2}:\d{2}/);
    expect(time.getAttribute("title")).toBe(time.querySelector(".sr-only")!.textContent);
    expect(time.className).toMatch(/\brelative\b/);
    expect(time.className).toContain("z-[1]");
    expect(within(rowFor("Silent")).getByTestId("board-activity")).toHaveTextContent("No activity yet");
  });

  // Accessibility review F14 (ENCARGO 29.6): a standalone link is 44px tall to a finger.
  it("makes the link to the boards page a full touch target", () => {
    renderWithProviders(<BoardStatsPanel slug="acme" boardStats={[makeStats()]} />);

    const seeAll = screen.getAllByRole("link").find((link) => link.getAttribute("href") === "/acme/boards")!;
    expect(seeAll.className).toContain("pointer-coarse:min-h-[44px]");
  });

  it("lists every board, as the panel always did, and links to the boards page", () => {
    renderWithProviders(<BoardStatsPanel slug="acme" boardStats={manyBoards(17)} boardCount={17} />);

    expect(screen.getAllByTestId("board-stat-row")).toHaveLength(17);
    expect(screen.queryByRole("button", { name: /more board/ })).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "See all 17" })).toHaveAttribute("href", "/acme/boards");
  });

  it("never cuts a board name to an ellipsis: long names wrap and the row grows", () => {
    renderWithProviders(
      <BoardStatsPanel
        slug="acme"
        boardStats={[makeStats({ name: "Migración del sistema de facturación electrónica" })]}
      />,
    );

    const link = screen.getByRole("link", { name: "Migración del sistema de facturación electrónica" });
    expect(link.className).not.toContain("truncate");
    expect(link.className).toContain("[overflow-wrap:anywhere]");
  });

  it("keeps the name column wide enough to tell boards apart when the panel is narrow", () => {
    renderWithProviders(<BoardStatsPanel slug="acme" boardStats={[makeStats()]} />);

    // Below 720px of container the other columns give way, so the name keeps about 205px at 1280.
    const table = screen.getByRole("table");
    expect(table.className).toContain("@min-[610px]:grid-cols-[minmax(0,1fr)_88px_180px_52px_78px]");
    expect(table.className).toContain("@min-[720px]:grid-cols-[minmax(0,1fr)_102px_262px_58px_84px]");
  });

  it("renders an empty state with one action when the workspace has no boards", async () => {
    const onCreateBoard = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<BoardStatsPanel slug="acme" boardStats={[]} onCreateBoard={onCreateBoard} />);

    expect(screen.getByTestId("board-stats-empty")).toHaveTextContent(en.dashboard.boardStats.empty);
    expect(screen.queryAllByTestId("board-stat-row")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Create a board" }));
    expect(onCreateBoard).toHaveBeenCalledTimes(1);
  });

  it("renders row-shaped placeholders while the summary is loading, and names what is loading after two seconds", () => {
    vi.useFakeTimers();
    try {
      renderWithProviders(<BoardStatsPanel slug="acme" boardStats={undefined} isLoading />);

      const skeleton = screen.getByTestId("board-stats-skeleton");
      expect(skeleton.closest("[aria-busy='true']")).not.toBeNull();
      expect(skeleton.querySelectorAll("[data-skeleton-row]").length).toBeGreaterThan(1);
      expect(screen.queryByText("Loading the boards…")).not.toBeInTheDocument();

      act(() => vi.advanceTimersByTime(2000));
      expect(screen.getByRole("status")).toHaveTextContent("Loading the boards…");
    } finally {
      vi.useRealTimers();
    }
  });

  it("treats a summary without board_stats as empty rather than crashing", () => {
    renderWithProviders(<BoardStatsPanel slug="acme" boardStats={undefined} />);

    expect(screen.getByTestId("board-stats-empty")).toBeInTheDocument();
  });

  it("names every segment type shown, with a swatch painted like its segment", () => {
    renderWithProviders(
      <BoardStatsPanel
        slug="acme"
        boardStats={[
          makeStats({ board_id: "b1", card_count: 7, distribution: { backlog: 4, active: 3, review: 0, done: 0, blocked: 0, untyped: 0 } }),
          makeStats({ board_id: "b2", name: "Shipped", card_count: 2, distribution: { backlog: 0, active: 0, review: 0, done: 2, blocked: 0, untyped: 0 } }),
        ]}
      />,
    );

    const legend = screen.getByTestId("board-stats-legend");
    expect(within(legend).getAllByTestId("board-stats-legend-entry").map((entry) => entry.textContent)).toEqual([
      "Backlog",
      "Active",
      "Done",
    ]);
    const paint = (className: string) =>
      className.split(/\s+/).filter((token) => token.startsWith("bg-")).join(" ");
    const swatches = within(legend).getAllByTestId("board-stats-legend-swatch");
    for (const [index, bucket] of ["backlog", "active", "done"].entries()) {
      const segment = document.querySelector<HTMLElement>(`[data-bucket="${bucket}"]`)!;
      expect(paint(swatches[index]!.className)).toBe(paint(segment.className));
    }
  });

  it("omits the legend entirely when no board has any cards", () => {
    renderWithProviders(
      <BoardStatsPanel
        slug="acme"
        boardStats={[makeStats({ card_count: 0, distribution: { backlog: 0, active: 0, review: 0, done: 0, blocked: 0, untyped: 0 } })]}
      />,
    );

    expect(screen.queryByTestId("board-stats-legend")).not.toBeInTheDocument();
  });

  it("writes the table natively in Spanish", async () => {
    await i18n.changeLanguage("es");
    renderWithProviders(
      <BoardStatsPanel slug="acme" boardStats={[makeStats({ overdue_count: 2 })]} boardCount={1} />,
    );

    expect(screen.getByRole("heading", { name: "Tableros" })).toBeInTheDocument();
    expect(within(rowFor("Delivery")).getByTestId("board-open")).toHaveTextContent("8 abiertas");
    expect(within(rowFor("Delivery")).getByTestId("overdue-badge")).toHaveTextContent("2 vencidas");
    expect(es.dashboard.boardStats.empty).not.toBe(en.dashboard.boardStats.empty);
  });
});
