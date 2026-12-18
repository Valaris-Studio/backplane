// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { act, fireEvent } from "@testing-library/react";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import type { Card, Column, ColumnType } from "@/types/kanban";
import { useCardHasSkippedExecution } from "@/features/agents/hooks/useAgentMetrics";
import { BoardCardActionsProvider } from "../../hooks/board-card-actions";
import { KanbanCard } from "../KanbanCard";

vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useCardHasSkippedExecution: vi.fn(() => false),
}));

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-7",
    title: "Freeze the evidence contracts",
    description: "",
    card_type: "task",
    priority: "high",
    position: 1024,
    column_id: "col-planned",
    participants: [],
    due_date: null,
    status: null,
    labels: null,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    ...overrides,
  };
}

function makeColumn(id: string, name: string, column_type: ColumnType | null): Column {
  return {
    id,
    name,
    position: 0,
    board_id: "board-1",
    column_type,
    cards: [],
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  };
}

const COLUMNS = [
  makeColumn("col-planned", "Planned", null),
  makeColumn("col-doing", "Doing", "active"),
  makeColumn("col-done", "Done", "done"),
];

function renderCard(
  card: Card,
  {
    onClick = vi.fn(),
    columnType = null,
    moveCardToColumn = vi.fn(),
  }: { onClick?: () => void; columnType?: ColumnType | null; moveCardToColumn?: () => void } = {},
) {
  renderWithProviders(
    <Routes>
      <Route
        path="/:slug/boards/:boardId/kanban"
        element={
          <BoardCardActionsProvider value={{ columns: COLUMNS, moveCardToColumn }}>
            <KanbanCard card={card} boardId="board-1" onClick={onClick} columnType={columnType} />
          </BoardCardActionsProvider>
        }
      />
    </Routes>,
    { routerProps: { initialEntries: ["/acme/boards/board-1/kanban"] } },
  );
  return { onClick, moveCardToColumn };
}

function cardRoot() {
  return document.querySelector<HTMLElement>("[data-card-root]")!;
}

describe("KanbanCard face", () => {
  it("states type and priority as words with their own glyphs, never as tinted corners", () => {
    renderCard(makeCard({ card_type: "bug", priority: "urgent" }));
    const root = cardRoot();
    expect(within(root).getByText("Bug").closest("[data-card-type]")?.querySelector("svg")).not.toBeNull();
    expect(within(root).getByText("Urgent").closest("[data-card-priority]")?.querySelector("svg")).not.toBeNull();
    expect(root.innerHTML).not.toMatch(/linear-gradient/);
    expect(root.className).not.toMatch(/border-l-2|hover:-translate-y/);
  });

  it("titles the card with a real link to its ?card= deep link", () => {
    renderCard(makeCard());
    const link = screen.getByRole("link", { name: "Freeze the evidence contracts" });
    expect(link).toHaveAttribute("href", "/acme/boards/board-1/kanban?card=card-7");
  });

  it("opens with a click, with Enter and with Space", async () => {
    const user = userEvent.setup();
    const { onClick } = renderCard(makeCard());
    const link = screen.getByRole("link", { name: "Freeze the evidence contracts" });

    await user.click(link);
    link.focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onClick).toHaveBeenCalledTimes(3);
  });

  it("leaves a modified click to the browser so the card opens in a new tab", () => {
    const { onClick } = renderCard(makeCard());
    const link = screen.getByRole("link", { name: "Freeze the evidence contracts" });
    const event = fireEvent.click(link, { metaKey: true });
    expect(event).toBe(true);
    expect(onClick).not.toHaveBeenCalled();
  });

  it("nests no control inside another: the root is not a button and the menu sits beside the title", () => {
    renderCard(makeCard());
    const root = cardRoot();
    expect(root).not.toHaveAttribute("role");
    expect(root).not.toHaveAttribute("tabindex");
    const menu = screen.getByRole("button", { name: "Card actions: Freeze the evidence contracts" });
    expect(menu.closest("a")).toBeNull();
    expect(menu.className).not.toMatch(/opacity-0/);
    expect(menu.parentElement?.className ?? "").not.toMatch(/opacity-0/);
  });

  it("says nothing on the state line when there is nothing to say", () => {
    renderCard(makeCard());
    expect(document.querySelector("[data-card-state]")).toBeNull();
  });

  it("reads a blocked card in an active column as a failure, elsewhere as waiting", () => {
    renderCard(
      makeCard({ dependency_status: "blocked", depends_on_count: 2, blocks_count: 1 }),
      { columnType: "active" },
    );
    const state = document.querySelector("[data-card-state]")!;
    expect(within(state as HTMLElement).getByText("blocked by 2")).toBeInTheDocument();
    expect(state.querySelector('[data-lamp="failure"]')).not.toBeNull();
    expect(within(state as HTMLElement).getByText("blocks 1")).toBeInTheDocument();
  });

  it("keeps the count of dependencies once they are met", () => {
    renderCard(makeCard({ dependency_status: "unblocked", depends_on_count: 2 }));
    expect(screen.getByText("2 dependencies met")).toBeInTheDocument();
  });

  it("explains a skipped execution behind a named help control that sits beside, not inside, the title link", async () => {
    vi.mocked(useCardHasSkippedExecution).mockReturnValue(true);
    renderCard(makeCard());
    // Plain content that opens a detail panel is one named button (ruling 29.2, corrected).
    const help = screen.getByRole("button", { name: "About skipped executions" });
    expect(help).toHaveAttribute("aria-haspopup", "dialog");
    expect(help.closest("a")).toBeNull();
    expect(help.closest(".relative.z-10")).not.toBeNull();
    vi.mocked(useCardHasSkippedExecution).mockReturnValue(false);
  });

  it("reads a blocked card outside an active column as waiting on its blockers", () => {
    renderCard(makeCard({ dependency_status: "blocked", depends_on_count: 3 }));
    expect(screen.getByText("waits on 3")).toBeInTheDocument();
    expect(document.querySelector('[data-lamp="failure"]')).toBeNull();
  });

  it("marks an overdue card with the overdue lamp and the date it fell due", () => {
    renderCard(makeCard({ due_date: "2020-03-04" }));
    const state = document.querySelector<HTMLElement>("[data-card-state]")!;
    expect(state.querySelector('[data-lamp="overdue"]')).not.toBeNull();
    expect(within(state).getByText(/^overdue since /)).toBeInTheDocument();
  });

  it("explains a running pipeline stage when its execution link takes keyboard focus, with no extra stop", async () => {
    renderCard(makeCard({ agent_presence: "active", active_execution_id: "exec-1" }));
    const link = screen.getByRole("link", { name: "execution in progress" });
    act(() => link.focus());
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/pipeline stage/i);
    // The link is the tip's trigger: nothing around it is a control or a Tab stop of its own.
    expect(link.parentElement?.closest('button, [role="button"], [tabindex="0"]')).toBeNull();
  });

  it("keeps the live indicator and help when only a runner overview is available", async () => {
    const user = userEvent.setup();
    renderCard(makeCard({ agent_presence: "active", active_execution_id: null }));
    const link = screen.getByRole("link", { name: "execution in progress" });
    expect(link).toHaveAttribute("href", "/acme/runner/overview");
    expect(link.querySelector('[data-lamp="live"]')).not.toBeNull();
    await user.hover(link);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/pipeline stage/i);
  });

  it("says every date on the face in the product's one form", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-15T12:00:00Z"));
    try {
      renderCard(
        makeCard({
          due_date: "2027-01-10",
          agent_presence: "touched",
          last_agent_activity_at: "2026-07-12T12:00:00Z",
        }),
      );
      // A short date, with the year only when it is not this year…
      expect(screen.getByText("due Jan 10, 2027")).toBeInTheDocument();
      // …and a relative time within a month, never a numeric date.
      expect(screen.getByText("an agent worked on it 3 days ago")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("keeps a future due date visible as quiet text", () => {
    renderCard(makeCard({ due_date: "2999-03-04" }));
    expect(screen.getByText(/^due /)).toBeInTheDocument();
    expect(document.querySelector('[data-lamp="overdue"]')).toBeNull();
  });

  it("never calls a card in a done column overdue", () => {
    renderCard(makeCard({ due_date: "2020-03-04" }), { columnType: "done" });
    expect(document.querySelector('[data-lamp="overdue"]')).toBeNull();
  });

  it("says approval pending with the waiting lamp", () => {
    renderCard(makeCard({ has_pending_approval: true }));
    const label = screen.getByText("approval pending").closest("[data-status]");
    expect(label).toHaveAttribute("data-status", "waiting");
  });

  it("links an execution in progress to its execution with the live lamp", () => {
    renderCard(makeCard({ agent_presence: "active", active_execution_id: "exec-42" }));
    const link = screen.getByRole("link", { name: /execution in progress|open active runner execution/i });
    expect(link).toHaveAttribute("href", "/acme/runner/executions/exec-42");
    expect(link.querySelector('[data-lamp="live"]')).not.toBeNull();
    expect(link.className).not.toMatch(/animate-pulse/);
  });

  it("names an assigned agent in words", () => {
    renderCard(makeCard({ agent_presence: "eligible" }));
    expect(screen.getByText("agent assigned")).toBeInTheDocument();
  });

  it("sets the labels as quiet text separated by middle dots", () => {
    renderCard(makeCard({ labels: ["backend", "frontend", "ux"] }));
    expect(screen.getByText("backend · frontend · ux")).toBeInTheDocument();
  });

  it("marks the card the sheet has open", () => {
    renderWithProviders(
      <Routes>
        <Route
          path="/:slug/boards/:boardId/kanban"
          element={<KanbanCard card={makeCard()} boardId="board-1" onClick={vi.fn()} isOpen />}
        />
      </Routes>,
      { routerProps: { initialEntries: ["/acme/boards/board-1/kanban"] } },
    );
    expect(cardRoot()).toHaveAttribute("data-open", "true");
  });
});

describe("KanbanCard menu: Move to…", () => {
  it("lists the board's columns and moves the card with the board's move action", async () => {
    const user = userEvent.setup();
    const { moveCardToColumn } = renderCard(makeCard());

    await user.click(screen.getByRole("button", { name: "Card actions: Freeze the evidence contracts" }));
    expect(screen.getByText("Move to…")).toBeInTheDocument();
    await user.click(screen.getByRole("menuitem", { name: "Done" }));

    expect(moveCardToColumn).toHaveBeenCalledWith(
      expect.objectContaining({ id: "card-7" }),
      "col-done",
    );
  });

  it("marks the card's own column as current and does not move it there", async () => {
    const user = userEvent.setup();
    const { moveCardToColumn } = renderCard(makeCard());

    await user.click(screen.getByRole("button", { name: "Card actions: Freeze the evidence contracts" }));
    const current = screen.getByRole("menuitem", { name: "Planned (current)" });
    expect(current).toHaveAttribute("aria-disabled", "true");
    await user.click(current);

    expect(moveCardToColumn).not.toHaveBeenCalled();
  });

  it("gives the menu a 44px target on touch screens at every density", () => {
    renderWithProviders(
      <Routes>
        <Route
          path="/:slug/boards/:boardId/kanban"
          element={<KanbanCard card={makeCard()} boardId="board-1" onClick={vi.fn()} density="compact" />}
        />
      </Routes>,
      { routerProps: { initialEntries: ["/acme/boards/board-1/kanban"] } },
    );
    const menu = screen.getByRole("button", { name: "Card actions: Freeze the evidence contracts" });
    expect(menu.className).toContain("pointer-coarse:size-[44px]");
  });

  it("weights only the selected priority in the list, so Urgent does not read as chosen", async () => {
    const user = userEvent.setup();
    renderCard(makeCard({ priority: "low" }));
    await user.click(screen.getByRole("button", { name: "Card actions: Freeze the evidence contracts" }));
    const urgent = screen.getByRole("menuitem", { name: "Urgent" });
    expect(urgent.querySelector("[data-card-priority]")?.className).not.toMatch(/font-bold/);
    expect(urgent.className).not.toMatch(/font-semibold/);
    expect(screen.getByRole("menuitem", { name: "Low" }).className).toMatch(/font-semibold/);
  });

  it("reaches Move to… from the keyboard", async () => {
    const user = userEvent.setup();
    const { moveCardToColumn } = renderCard(makeCard());

    screen.getByRole("button", { name: "Card actions: Freeze the evidence contracts" }).focus();
    await user.keyboard("{Enter}");
    const doing = await screen.findByRole("menuitem", { name: "Doing" });
    doing.focus();
    await user.keyboard("{Enter}");

    expect(moveCardToColumn).toHaveBeenCalledWith(expect.objectContaining({ id: "card-7" }), "col-doing");
  });
});
