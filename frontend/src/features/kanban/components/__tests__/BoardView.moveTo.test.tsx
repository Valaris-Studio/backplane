// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { ApiError } from "@/lib/api-error";
import type { BoardDetail, Card, Column, ColumnType } from "@/types/kanban";

const playPlaneArrival = vi.fn();
vi.mock("@/components/signal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/signal")>()),
  playPlaneArrival: (...args: unknown[]) => playPlaneArrival(...args),
}));
// The move is reported from the server's answer: resolve to accept, reject to refuse.
const moveMutate = vi.fn((..._args: unknown[]): Promise<unknown> => Promise.resolve({}));
vi.mock("../../hooks/use-optimistic-card-move", () => ({
  useOptimisticCardMove: () => ({ mutate: vi.fn(), mutateAsync: moveMutate, isPending: false }),
}));
vi.mock("../../api/use-columns", () => ({
  useCreateColumn: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateColumn: () => ({ mutate: vi.fn() }),
  useDeleteColumn: () => ({ mutate: vi.fn() }),
}));
vi.mock("../../api/use-dependencies", () => ({
  useBoardDependencies: () => ({ data: [] }),
  useBoardDependencyValidation: () => ({ data: undefined }),
  useBulkSetDependencies: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("../../api/use-cards", () => ({
  useCreateCard: () => ({ mutate: vi.fn(), isPending: false }),
  useAddParticipant: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteCard: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateCard: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useCardHasSkippedExecution: () => false,
}));
vi.mock("../CardDetailSheet", () => ({ CardDetailSheet: () => null }));

function makeCard(id: string, column_id: string, position: number, overrides: Partial<Card> = {}): Card {
  return {
    id,
    title: `Card ${id}`,
    description: "",
    card_type: "task",
    priority: "medium",
    position,
    column_id,
    participants: [],
    due_date: null,
    status: null,
    labels: null,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    ...overrides,
  };
}

function makeColumn(id: string, name: string, position: number, column_type: ColumnType | null, cards: Card[]): Column {
  return {
    id,
    name,
    position,
    board_id: "board-1",
    column_type,
    cards,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  };
}

const board: BoardDetail = {
  id: "board-1",
  slug: null,
  name: "Delivery",
  description: "",
  tags: [],
  workspace_id: "ws-1",
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
  columns: [
    makeColumn("col-todo", "To do", 1024, "backlog", [makeCard("a", "col-todo", 1024)]),
    makeColumn("col-doing", "Doing", 2048, "active", [makeCard("b", "col-doing", 1024)]),
    makeColumn("col-done", "Done", 3072, "done", [makeCard("c", "col-done", 4096)]),
  ],
};

const boardState = { frozen: false };
vi.mock("../../api/use-boards", () => ({
  useBoard: () => ({ data: { ...board, is_frozen: boardState.frozen }, isLoading: false }),
  useUnfreezeBoard: () => ({ mutate: vi.fn(), isPending: false }),
}));
const reorderMutate = vi.fn();
vi.mock("../../hooks/use-reorder-columns", () => ({
  useReorderColumns: () => ({ mutate: reorderMutate, isPending: false }),
}));

const originalMatchMedia = window.matchMedia;

// A phone: only max-width queries up to 767px match.
function phoneViewport() {
  window.matchMedia = ((query: string) => ({
    matches: /max-width:\s*767px/.test(query),
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

import { BoardView } from "../BoardView";

function renderBoard() {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug/boards/:boardId/kanban" element={<BoardView />} />
    </Routes>,
    { routerProps: { initialEntries: ["/acme/boards/board-1/kanban"] } },
  );
}

async function moveCardA(user: ReturnType<typeof userEvent.setup>, columnName: string) {
  const card = screen.getByRole("link", { name: "Card a" }).closest("[data-card-root]") as HTMLElement;
  await user.click(within(card).getByRole("button", { name: "Card actions: Card a" }));
  await user.click(screen.getByRole("menuitem", { name: columnName }));
}

beforeEach(() => {
  window.localStorage.clear();
  playPlaneArrival.mockClear();
  moveMutate.mockClear();
  reorderMutate.mockClear();
  boardState.frozen = false;
  window.matchMedia = originalMatchMedia;
});

describe("BoardView: Move to… on a frozen board", () => {
  it("offers no destination and says why, instead of a move that silently does nothing", async () => {
    const user = userEvent.setup();
    boardState.frozen = true;
    renderBoard();

    const card = screen.getByRole("link", { name: "Card a" }).closest("[data-card-root]") as HTMLElement;
    await user.click(within(card).getByRole("button", { name: "Card actions: Card a" }));

    expect(screen.queryByRole("menuitem", { name: "Doing" })).toBeNull();
    expect(within(screen.getByRole("menu")).getByText("This board is frozen")).toBeInTheDocument();
    expect(moveMutate).not.toHaveBeenCalled();
  });
});

describe("BoardView: moving columns without dragging", () => {
  async function openColumnMenu(user: ReturnType<typeof userEvent.setup>, columnName: string) {
    await user.click(screen.getByRole("button", { name: `Column actions: ${columnName}` }));
  }

  it("moves a column one place right with the same reorder drag uses", async () => {
    const user = userEvent.setup();
    renderBoard();
    await openColumnMenu(user, "To do");
    await user.click(screen.getByRole("menuitem", { name: "Move column right" }));
    expect(reorderMutate).toHaveBeenCalledWith({ column_ids: ["col-doing", "col-todo", "col-done"] });
  });

  it("moves a column one place left", async () => {
    const user = userEvent.setup();
    renderBoard();
    await openColumnMenu(user, "Done");
    await user.click(screen.getByRole("menuitem", { name: "Move column left" }));
    expect(reorderMutate).toHaveBeenCalledWith({ column_ids: ["col-todo", "col-done", "col-doing"] });
  });

  it("offers no move past either end, and none on a frozen board", async () => {
    const user = userEvent.setup();
    const { unmount } = renderBoard();
    await openColumnMenu(user, "To do");
    expect(screen.queryByRole("menuitem", { name: "Move column left" })).toBeNull();
    unmount();

    boardState.frozen = true;
    renderBoard();
    await openColumnMenu(user, "Doing");
    expect(screen.queryByRole("menuitem", { name: "Move column left" })).toBeNull();
    expect(screen.queryByRole("menuitem", { name: "Move column right" })).toBeNull();
  });
});

describe("BoardView drag instructions", () => {
  it("gives dnd-kit's screen reader instructions in the product's words, board and table alike", () => {
    const { unmount } = renderBoard();
    const instructions = () => document.querySelector('[id^="DndDescribedBy"]')?.textContent ?? "";
    expect(instructions()).toMatch(/Move to…/);
    expect(instructions()).not.toMatch(/space bar/i);
    unmount();

    window.localStorage.setItem(
      "collection-view:kanban:board-1",
      JSON.stringify({ viewMode: "list", sortId: "manual", sortDirection: "asc", filters: {} }),
    );
    renderBoard();
    expect(instructions()).toMatch(/Move to…/);
  });
});

describe("BoardView when the filters match no card", () => {
  function persistFilters(filters: Record<string, unknown>, viewMode = "grid") {
    window.localStorage.setItem(
      "collection-view:kanban:board-1",
      JSON.stringify({ viewMode, sortId: "manual", sortDirection: "asc", filters }),
    );
  }

  it("keeps every column and its controls, and says so above the board with a way to clear", async () => {
    const user = userEvent.setup();
    persistFilters({ pendingApproval: true });
    renderBoard();

    const summary = screen.getByTestId("board-no-results");
    expect(summary).toHaveTextContent("No card matches these filters");
    expect(document.querySelectorAll("[data-kanban-column]")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "Column actions: To do" })).toBeInTheDocument();
    expect(screen.getAllByText("No cards match the current filters")).toHaveLength(3);
    expect(screen.getByRole("button", { name: "New column" })).toBeInTheDocument();

    await user.click(within(summary).getByRole("button", { name: "Clear filters" }));
    expect(screen.queryByTestId("board-no-results")).toBeNull();
    expect(screen.getByRole("link", { name: "Card a" })).toBeInTheDocument();
  });

  it("keeps the table view's sections too", () => {
    persistFilters({ pendingApproval: true }, "list");
    renderBoard();
    expect(screen.getByTestId("board-no-results")).toBeInTheDocument();
    expect(screen.getByRole("table")).toBeInTheDocument();
    expect(screen.getAllByText("No cards match the current filters").length).toBeGreaterThan(0);
  });
});

describe("BoardView on a phone", () => {
  it("offers New column beside the column picker once the board has columns", async () => {
    const user = userEvent.setup();
    phoneViewport();
    renderBoard();
    const picker = screen.getByRole("navigation", { name: /Columns, 1 of 3/ });
    expect(picker).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "New column" }));
    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("folds the column head into the picker row: name, count and type, then sort and menu, all visible", () => {
    phoneViewport();
    renderBoard();
    const picker = screen.getByRole("navigation", { name: /Columns, 1 of 3/ });
    const row = picker.parentElement!;
    expect(within(picker).getByRole("button", { name: /^To do\s*1\s*backlog$/ })).toHaveAttribute("aria-current", "true");
    expect(within(row).getByRole("button", { name: "Sort by" })).toBeInTheDocument();
    expect(within(row).getByRole("button", { name: "Column actions: To do" })).toBeInTheDocument();
    // No second head above the cards.
    expect(document.querySelector("[data-kanban-column] h2")).toBeNull();
  });

  it("renames the shown column from the picker row's menu, with the field in the column", async () => {
    const user = userEvent.setup();
    phoneViewport();
    renderBoard();
    await user.click(screen.getByRole("button", { name: "Column actions: To do" }));
    await user.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Rename" }));
    const field = screen.getByRole("textbox", { name: "Column name" });
    expect(document.querySelector("[data-kanban-column]")).toContainElement(field);
  });

  it("offers no New column on a frozen board", () => {
    phoneViewport();
    boardState.frozen = true;
    renderBoard();
    expect(screen.queryByRole("button", { name: "New column" })).toBeNull();
  });
});

describe("BoardView: Move to…", () => {
  it("moves the card to the end of the chosen column with the same mutation drag and drop uses", async () => {
    const user = userEvent.setup();
    renderBoard();

    await moveCardA(user, "Doing");

    expect(moveMutate).toHaveBeenCalledWith({ cardId: "a", column_id: "col-doing", position: 2048 });
  });

  it("lands the plane in the done column when the person moves a card to done", async () => {
    const user = userEvent.setup();
    renderBoard();

    await moveCardA(user, "Done");

    expect(moveMutate).toHaveBeenCalledWith({ cardId: "a", column_id: "col-done", position: 5120 });
    await waitFor(() => expect(playPlaneArrival).toHaveBeenCalledTimes(1));
    const [target] = playPlaneArrival.mock.calls[0] as [HTMLElement];
    expect(target.closest("[data-kanban-column]")).toHaveAttribute("data-column-id", "col-done");
  });

  it("keeps the plane grounded for a move to a column that is not done", async () => {
    const user = userEvent.setup();
    renderBoard();

    await moveCardA(user, "Doing");
    await new Promise((resolve) => setTimeout(resolve, 250));

    expect(playPlaneArrival).not.toHaveBeenCalled();
  });

  it("says nothing of a move, and flies no plane, while the server has not answered", async () => {
    const user = userEvent.setup();
    moveMutate.mockImplementationOnce(() => new Promise(() => {}));
    renderBoard();

    await moveCardA(user, "Done");
    await new Promise((resolve) => setTimeout(resolve, 250));

    expect(playPlaneArrival).not.toHaveBeenCalled();
    expect(screen.queryByText("Moved to Done.")).toBeNull();
  });

  it("says why a refused move did not happen and that the card stayed, with no plane", async () => {
    const user = userEvent.setup();
    moveMutate.mockImplementationOnce(() =>
      Promise.reject(
        new ApiError("Completion acceptance is required before Done", 409, undefined, {
          errorCode: "completion_acceptance_required",
        }),
      ),
    );
    renderBoard();

    await moveCardA(user, "Done");

    const refusal = await screen.findByRole("alert");
    expect(refusal).toHaveTextContent("Not moved to Done. The card stays in To do.");
    expect(refusal).toHaveTextContent(/completion to be accepted/i);
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(playPlaneArrival).not.toHaveBeenCalled();
    expect(screen.queryByText("Moved to Done.")).toBeNull();
  });

  it("names a refusal it has no words for in general terms", async () => {
    const user = userEvent.setup();
    moveMutate.mockImplementationOnce(() => Promise.reject(new ApiError("boom", 500)));
    renderBoard();

    await moveCardA(user, "Doing");

    expect(await screen.findByRole("alert")).toHaveTextContent(
      "Not moved to Doing. The card stays in To do. The server refused the move.",
    );
  });

  it("announces where the card went for people who cannot see it leave", async () => {
    const user = userEvent.setup();
    renderBoard();

    await moveCardA(user, "Doing");

    const announcement = await screen.findByText("Moved to Doing.");
    expect(announcement).toHaveAttribute("aria-live", "polite");
  });
});

describe("BoardView: columns and states", () => {
  it("puts the n hint on the leftmost column only", () => {
    renderBoard();
    const hinted = screen
      .getAllByRole("button", { name: "Add card" })
      .filter((button) => button.getAttribute("aria-keyshortcuts") === "n");
    expect(hinted).toHaveLength(1);
    expect(hinted[0]!.closest("[data-kanban-column]")).toHaveAttribute("data-column-id", "col-todo");
  });
});
