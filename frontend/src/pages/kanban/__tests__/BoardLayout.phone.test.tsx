// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import type { BoardDetail, Card } from "@/types/kanban";

const boardState = { current: null as BoardDetail | null };
vi.mock("@/features/kanban/api/use-boards", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useBoard: () => ({ data: boardState.current, isLoading: false, error: null, refetch: vi.fn() }),
}));
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({ role: "member", isAdmin: false, isLoading: false, isError: false }),
}));
vi.mock("@/features/kanban/api/use-board-health", () => ({
  useBoardHealth: () => ({ data: { health_score: 80 } }),
}));
vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useAgentMetrics: () => ({ data: [] }),
  useInFlightExecutions: () => ({ data: [] }),
}));
vi.mock("@/features/kanban/components/BoardSettingsDialog", () => ({
  BoardSettingsDialog: ({ open }: { open: boolean }) => (open ? <div role="dialog" aria-label="Settings open" /> : null),
}));

import { BoardLayout } from "../BoardLayout";

function makeCard(id: string, overrides: Partial<Card> = {}): Card {
  return {
    id,
    title: id,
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

function makeBoard(): BoardDetail {
  return {
    id: "board-1",
    slug: null,
    name: "Cauce",
    description: "Coordination platform for the studio.",
    tags: ["platform"],
    workspace_id: "ws-1",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    columns: [
      {
        id: "col-1",
        name: "To do",
        position: 1024,
        board_id: "board-1",
        column_type: "backlog",
        cards: [
          makeCard("blocked-1", { dependency_status: "blocked", depends_on_count: 1 }),
          makeCard("blocked-2", { dependency_status: "blocked", depends_on_count: 2 }),
          makeCard("plain"),
        ],
        created_at: "2026-04-01T00:00:00Z",
        updated_at: "2026-04-01T00:00:00Z",
      },
    ],
  } as BoardDetail;
}

function renderLayout(tab = "kanban") {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug/boards/:boardId/*" element={<BoardLayout />} />
    </Routes>,
    { routerProps: { initialEntries: [`/acme/boards/board-1/${tab}`] } },
  );
}

const originalMatchMedia = window.matchMedia;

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

beforeEach(() => {
  window.localStorage.clear();
  boardState.current = makeBoard();
  phoneViewport();
});

afterEach(() => {
  window.matchMedia = originalMatchMedia;
});

describe("BoardLayout head on a phone", () => {
  it("leaves out the description row; description and tags are one tap away, first in the head's ⋯", async () => {
    const user = userEvent.setup();
    renderLayout();
    expect(screen.queryByText("Coordination platform for the studio.")).toBeNull();

    await user.click(screen.getByRole("button", { name: "Board actions" }));
    const menu = screen.getByRole("menu");
    const summary = within(menu).getByText("Coordination platform for the studio.");
    expect(within(menu).getByText("platform")).toBeInTheDocument();
    // Read-only, and above every action.
    expect(summary.closest("[role='menuitem'], [role='menuitemradio'], button, a")).toBeNull();
    const firstAction = within(menu).getByRole("menuitemradio", { name: "Board view" });
    expect(summary.compareDocumentPosition(firstAction) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("states the board's total cards in the ⋯ block, after the description and tags, filters or not", async () => {
    const user = userEvent.setup();
    renderLayout();
    await user.click(screen.getByRole("button", { name: "2 blocked" }));
    await user.click(screen.getByRole("button", { name: "Board actions" }));
    const summary = screen.getByRole("menu").querySelector<HTMLElement>("[data-board-summary]")!;
    const total = within(summary).getByText("cards").parentElement!;
    expect(total).toHaveTextContent(/^3\s*cards$/);
    expect(total.querySelector(".font-data")).toHaveTextContent("3");
    expect(within(summary).getByText("platform").compareDocumentPosition(total) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("keeps only the total in the ⋯ block of a board with neither description nor tags", async () => {
    const user = userEvent.setup();
    boardState.current = { ...makeBoard(), description: "", tags: [] };
    renderLayout();
    await user.click(screen.getByRole("button", { name: "Board actions" }));
    const summary = screen.getByRole("menu").querySelector<HTMLElement>("[data-board-summary]")!;
    expect(summary).toHaveTextContent(/^3\s*cards$/);
  });

  it("says each clause in its short form so the sentence takes as few lines as it can", () => {
    renderLayout();
    const sentence = screen.getByRole("navigation", { name: "Board status" });
    expect(within(sentence).getByRole("button", { name: "2 blocked" })).toBeInTheDocument();
  });

  it("puts every filter behind one control beside the sentence, one tap away", async () => {
    const user = userEvent.setup();
    renderLayout();
    expect(screen.queryByRole("group", { name: "Quick filters" })).toBeNull();
    expect(screen.queryByRole("button", { name: /^More filters/ })).toBeNull();

    const filtersControl = screen.getByRole("button", { name: "Filters" });
    expect(filtersControl).toHaveAttribute("aria-expanded", "false");
    await user.click(filtersControl);

    expect(filtersControl).toHaveAttribute("aria-expanded", "true");
    const chips = within(screen.getByRole("group", { name: "Quick filters" })).getAllByRole("button", { pressed: false });
    expect(chips.map((chip) => chip.textContent)).toEqual(["Blocked2", "Overdue0", "Mine0", "Awaiting approval0"]);
    expect(screen.getByRole("searchbox")).toBeInTheDocument();
  });

  it("says how many filters are on, on the filter control, and the result count only while filtering", async () => {
    const user = userEvent.setup();
    renderLayout();
    expect(screen.queryByTestId("board-result-count")).toBeNull();

    await user.click(screen.getByRole("button", { name: "2 blocked" }));

    expect(screen.getByRole("button", { name: "Filters, 1 on" })).toBeInTheDocument();
    expect(screen.getByTestId("board-result-count")).toHaveTextContent("2 of 3");
  });

  it("keeps the view switch, settings and the copy actions behind the head's ⋯", async () => {
    const user = userEvent.setup();
    renderLayout();
    expect(screen.queryByRole("group", { name: /view mode/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /board settings/i })).toBeNull();

    await user.click(screen.getByRole("button", { name: "Board actions" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).getByRole("menuitemradio", { name: "Board view" })).toHaveAttribute("aria-checked", "true");
    await user.click(within(menu).getByRole("menuitemradio", { name: "Table view" }));

    await user.click(screen.getByRole("button", { name: "Board actions" }));
    expect(within(screen.getByRole("menu")).getByRole("menuitemradio", { name: "Table view" })).toHaveAttribute("aria-checked", "true");
    expect(within(screen.getByRole("menu")).getByRole("menuitem", { name: "Copy ID" })).toBeInTheDocument();
    await user.click(within(screen.getByRole("menu")).getByRole("menuitem", { name: /board settings/i }));
    expect(screen.getByRole("dialog", { name: "Settings open" })).toBeInTheDocument();
  });

  it("offers no view choice on tabs that are not the kanban, and settings still", async () => {
    const user = userEvent.setup();
    renderLayout("notes");
    expect(screen.queryByRole("button", { name: /^Filters/ })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Board actions" }));
    const menu = screen.getByRole("menu");
    expect(within(menu).queryByRole("menuitemradio")).toBeNull();
    expect(within(menu).getByRole("menuitem", { name: /board settings/i })).toBeInTheDocument();
  });
});
