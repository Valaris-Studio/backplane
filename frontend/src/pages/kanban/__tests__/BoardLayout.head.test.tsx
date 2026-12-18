// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes, useLocation } from "react-router-dom";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { ApiError } from "@/lib/api-error";
import type { BoardDetail, Card, Column } from "@/types/kanban";

const boardState = {
  current: null as BoardDetail | null,
  loading: false,
  error: null as unknown,
  refetch: vi.fn(),
};
vi.mock("@/features/kanban/api/use-boards", async (importOriginal) => {
  const actual = await importOriginal<object>();
  return {
    ...actual,
    useBoard: () => ({
      data: boardState.current,
      isLoading: boardState.loading,
      error: boardState.error,
      refetch: boardState.refetch,
    }),
  };
});
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({ role: "member", isAdmin: false, isLoading: false, isError: false }),
}));
vi.mock("@/features/kanban/api/use-board-health", () => ({
  useBoardHealth: () => ({ data: { health_score: 42 } }),
}));
vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useAgentMetrics: () => ({ data: [] }),
  useInFlightExecutions: () => ({ data: [] }),
}));
vi.mock("@/features/kanban/components/BoardSettingsDialog", () => ({
  BoardSettingsDialog: () => null,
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

function makeColumn(cards: Card[]): Column {
  return {
    id: "col-1",
    name: "To do",
    position: 1024,
    board_id: "board-1",
    column_type: "backlog",
    cards,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  };
}

function makeBoard(overrides: Partial<BoardDetail> = {}): BoardDetail {
  return {
    id: "board-1",
    slug: null,
    name: "Cauce",
    description: "Coordination platform for the studio.",
    tags: ["platform", "internal", "fullstack", "ops"],
    workspace_id: "ws-1",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    columns: [
      makeColumn([
        makeCard("blocked-1", { dependency_status: "blocked", depends_on_count: 1 }),
        makeCard("blocked-2", { dependency_status: "blocked", depends_on_count: 2 }),
        makeCard("running", { agent_presence: "active" }),
        makeCard("plain"),
      ]),
    ],
    ...overrides,
  } as BoardDetail;
}

function PathProbe() {
  const location = useLocation();
  return <span data-testid="path">{location.pathname}</span>;
}

function renderLayout(tab = "kanban") {
  return renderWithProviders(
    <Routes>
      <Route
        path="/:slug/boards/:boardId/*"
        element={
          <>
            <BoardLayout />
            <PathProbe />
          </>
        }
      />
    </Routes>,
    { routerProps: { initialEntries: [`/acme/boards/board-1/${tab}`] } },
  );
}

beforeEach(() => {
  window.localStorage.clear();
  boardState.current = makeBoard();
  boardState.loading = false;
  boardState.error = null;
  boardState.refetch.mockReset();
});

describe("BoardLayout head", () => {
  it("titles the page with the board name and leaves the document title to the shell", () => {
    document.title = "set by the shell";
    renderLayout();
    expect(screen.getByRole("heading", { level: 1, name: "Cauce" })).toBeInTheDocument();
    // The workspace shell names every workspace route (workspace, board,
    // section); a second writer here would fight it.
    expect(document.title).toBe("set by the shell");
  });

  it("sets the description, three tags and +N, and a link to the definition on one line", () => {
    renderLayout();
    expect(screen.getByText("Coordination platform for the studio.")).toBeInTheDocument();
    expect(screen.getByText(/platform · internal · fullstack/)).toHaveTextContent("+1");
    expect(screen.getByRole("link", { name: "See definition" })).toHaveAttribute(
      "href",
      "/acme/boards/board-1/definitions",
    );
  });

  it("keeps all eight tabs one click away, secondary ones after the primary ones", () => {
    renderLayout();
    const names = screen
      .getAllByRole("link")
      .map((link) => link.textContent)
      .filter((name) => ["Kanban", "Definitions", "Resources", "Notes", "History", "Timeline", "Git", "Alerts"].includes(name ?? ""));
    expect(names).toEqual(["Kanban", "Definitions", "Resources", "Notes", "History", "Timeline", "Git", "Alerts"]);
  });

  it("says what needs attention in one sentence whose clauses filter the board", async () => {
    const user = userEvent.setup();
    renderLayout();
    const sentence = screen.getByRole("navigation", { name: "Board status" });
    const blocked = within(sentence).getByRole("button", { name: "2 blocked by dependencies" });
    expect(within(sentence).getByRole("button", { name: "1 card in execution" })).toBeInTheDocument();
    expect(within(sentence).queryByRole("button", { name: /overdue/ })).toBeNull();

    await user.click(blocked);

    expect(screen.getByRole("button", { name: /^Blocked/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("board-result-count")).toHaveTextContent("2 of 4");
  });

  it("offers the way back to the filters a clause replaced, right beside the result count", async () => {
    const user = userEvent.setup();
    renderLayout();
    await user.click(screen.getByRole("button", { name: /^Overdue/ }));
    expect(screen.queryByRole("button", { name: "Back to your filters" })).toBeNull();

    await user.click(screen.getByRole("button", { name: "2 blocked by dependencies" }));
    const back = screen.getByRole("button", { name: "Back to your filters" });
    expect(back.parentElement).toContainElement(screen.getByTestId("board-result-count"));

    await user.click(back);
    expect(screen.getByRole("button", { name: /^Overdue/ })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: /^Blocked/ })).toHaveAttribute("aria-pressed", "false");
    expect(screen.queryByRole("button", { name: "Back to your filters" })).toBeNull();
  });

  it("brings the kanban into view when a clause is pressed on another tab", async () => {
    const user = userEvent.setup();
    renderLayout("notes");
    await user.click(screen.getByRole("button", { name: "2 blocked by dependencies" }));
    expect(screen.getByTestId("path")).toHaveTextContent("/acme/boards/board-1/kanban");
  });

  it("says the board is calm when nothing is blocked, overdue or waiting", () => {
    boardState.current = makeBoard({ columns: [makeColumn([makeCard("plain")])] });
    renderLayout();
    expect(screen.getByText("Nothing blocked, overdue or waiting.")).toBeInTheDocument();
  });

  it("shows health as a word and a figure, with the failure lamp when it is low", () => {
    renderLayout();
    const health = screen.getByTestId("board-health");
    expect(health).toHaveTextContent("health42");
    expect(health.querySelector('[data-lamp="failure"]')).not.toBeNull();
  });

  it("makes each tab its own help trigger: no wrapper stop around a tab link", () => {
    renderLayout();
    const scroller = document.querySelector("[data-tab-scroller]")!;
    expect(scroller.querySelectorAll('[role="button"], [tabindex="0"]')).toHaveLength(0);
  });

  it("gives the sentence's inline clauses the 24px inline hit area under a coarse pointer, with normal line spacing", () => {
    renderLayout();
    const statusLine = screen.getByTestId("board-status-line");
    // Clauses are links inside a sentence (ruling 29.6 exempts them from
    // 44px): a pseudo-element 2px above and below each 20px line gives 24px
    // without moving the text or spreading the lines.
    expect(statusLine.className).toMatch(/pointer-coarse:\[&_:is\(a,button,\[tabindex\]\)\]:after:-inset-y-\[2px\]/);
    expect(statusLine.className).toMatch(/pointer-coarse:\[&_:is\(a,button,\[tabindex\]\)\]:relative/);
    expect(statusLine.className).not.toMatch(/pointer-coarse:(\[&_ul\]:)?gap-y-/);
  });

  it("offers the quick filters, the count and the view switch only on the kanban tab", () => {
    const { unmount } = renderLayout();
    expect(screen.getByRole("group", { name: "Quick filters" })).toBeInTheDocument();
    expect(screen.getByRole("group", { name: /view mode/i })).toBeInTheDocument();
    unmount();

    renderLayout("notes");
    expect(screen.queryByRole("group", { name: "Quick filters" })).toBeNull();
    expect(screen.queryByRole("group", { name: /view mode/i })).toBeNull();
    expect(screen.getByRole("button", { name: /board settings/i })).toBeInTheDocument();
  });
});

describe("BoardLayout states", () => {
  it("holds the shape of the head and the columns while the board loads", () => {
    boardState.current = null;
    boardState.loading = true;
    const { container } = renderLayout();
    expect(container.querySelector("[data-skeleton-head]")).not.toBeNull();
    expect(container.querySelectorAll("[data-skeleton-column]").length).toBeGreaterThanOrEqual(3);
  });

  it("never leaves a dead end when the board does not exist", () => {
    boardState.current = null;
    boardState.error = new ApiError("Not found", 404);
    renderLayout();
    const heading = screen.getByRole("heading", { level: 2, name: "This board doesn't exist or was deleted" });
    expect(heading.closest("section[data-variant='empty']")).not.toBeNull();
    expect(screen.getByRole("link", { name: "See the boards in this workspace" })).toHaveAttribute("href", "/acme/boards");
    // The page keeps one h1 above the state's heading.
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });

  it("names the failure and offers a retry when the board could not load", async () => {
    const user = userEvent.setup();
    boardState.current = null;
    boardState.error = new Error("Network Error");
    renderLayout();
    const heading = screen.getByRole("heading", { level: 2, name: "We couldn't load the board" });
    expect(heading.closest("section[data-variant='error']")).toHaveAttribute("role", "alert");
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(boardState.refetch).toHaveBeenCalled();
  });
});
