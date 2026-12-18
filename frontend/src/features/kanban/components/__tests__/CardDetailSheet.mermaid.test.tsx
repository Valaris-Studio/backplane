// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// The sheet shows the formatting toolbar on the first press inside the description. That
// press must still reach a control of the description itself, such as a diagram's
// "Edit diagram", and leave the diagram's source revealed for editing.
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from "vitest";
import { fireEvent } from "@testing-library/react";
import { act, renderWithProviders, screen, stubReducedMotion, userEvent, waitFor } from "@/test/test-utils";
import type { Card } from "@/types/kanban";
import type { Execution } from "@/features/agents/api/agents";

vi.mock("mermaid", () => ({
  default: { initialize: vi.fn(), render: vi.fn(async () => ({ svg: "<svg data-testid='diagram'></svg>" })) },
}));
vi.mock("@/features/kanban/api/use-cards", () => ({
  useUpdateCard: () => ({ mutate: vi.fn(), isPending: false }),
  useAddParticipant: () => ({ mutate: vi.fn(), isPending: false }),
  useRemoveParticipant: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteCard: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/members/api/use-members", () => ({ useMembers: () => ({ data: [] }) }));
vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useExecutions: () => ({ data: [] as Execution[] }),
  useCardExecutions: () => ({ data: [] as Execution[] }),
}));
vi.mock("@/features/notes/api/use-notes", () => ({
  useNotes: () => ({ data: [] }),
  useUpdateNote: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { CardDetailSheet } from "../CardDetailSheet";

// prosemirror-view probes DOM geometry APIs jsdom doesn't implement.
beforeAll(() => {
  const rect = { top: 0, right: 0, bottom: 0, left: 0, width: 0, height: 0, x: 0, y: 0, toJSON: () => ({}) } as DOMRect;
  Range.prototype.getBoundingClientRect = () => rect;
  Range.prototype.getClientRects = () =>
    ({ length: 0, item: () => null, [Symbol.iterator]: [][Symbol.iterator] }) as unknown as DOMRectList;
  document.elementFromPoint = () => null;
});
beforeEach(() => stubReducedMotion(true));
afterEach(() => stubReducedMotion(false));

const DIAGRAM = "graph TD\n  A[Start] --> B[Finish]";
const description = JSON.stringify({
  type: "doc",
  content: [{ type: "codeBlock", attrs: { language: "mermaid" }, content: [{ type: "text", text: DIAGRAM }] }, { type: "paragraph" }],
});

function makeCard(): Card {
  return {
    id: "card-1", title: "Diagram host", description, card_type: "task", priority: "medium", position: 1024,
    column_id: "col-1", participants: [], due_date: null, status: null, labels: null,
    created_at: "2026-04-24T00:00:00Z", updated_at: "2026-04-24T00:00:00Z",
  };
}

describe("CardDetailSheet — a diagram in the description", () => {
  it("opens the diagram's source on the first press of Edit diagram", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(
      <CardDetailSheet
        card={makeCard()}
        columns={[{ id: "col-1", name: "In Progress", position: 1024, board_id: "board-1", column_type: "active", cards: [], created_at: "2026-04-24T00:00:00Z", updated_at: "2026-04-24T00:00:00Z" }]}
        slug="acme"
        boardId="board-1"
        open
        onOpenChange={() => {}}
      />,
    );
    const edit = await screen.findByRole("button", { name: "Edit diagram" });
    await user.click(edit);
    await waitFor(() => expect(document.querySelector("[data-mermaid-source]")).not.toHaveAttribute("aria-hidden"));
    expect(document.querySelector("[data-mermaid-preview]")).toBeNull();
  });

  // The orders below are the ones Chromium produced on the pencil (probe at 1440 and 390).
  // Inserted mid-press, the toolbar pushes the content down under the pointer and the click
  // lands on the toolbar, so it may only appear once the press has finished.
  it.each([
    ["a mouse press", ["pointerdown", "focus-button", "focus-editor", "pointerup"]],
    ["a tap", ["pointerdown", "pointerup", "focus-button", "focus-editor"]],
  ] as const)("adds the formatting toolbar only after %s on Edit diagram has clicked", async (_name, order) => {
    renderSheet();
    const edit = await screen.findByRole("button", { name: "Edit diagram" });
    const editor = screen.getByRole("textbox", { name: "Description" });
    const toolbarShown = () => screen.queryByRole("toolbar", { name: "Formatting toolbar" }) !== null;
    for (const step of order) {
      if (step === "pointerdown") fireEvent.pointerDown(edit);
      if (step === "pointerup") fireEvent.pointerUp(edit);
      if (step === "focus-button") act(() => edit.focus());
      if (step === "focus-editor") act(() => editor.focus());
      expect(toolbarShown()).toBe(false);
    }
    fireEvent.click(edit);
    expect(document.querySelector("[data-mermaid-source]")).not.toHaveAttribute("aria-hidden");
    await waitFor(() => expect(toolbarShown()).toBe(true));
  });

  it("still adds the toolbar at once for keyboard focus and typing", async () => {
    renderSheet();
    const editor = await screen.findByRole("textbox", { name: "Description" });
    act(() => editor.focus());
    await waitFor(() => expect(screen.getByRole("toolbar", { name: "Formatting toolbar" })).toBeInTheDocument());
  });
});

function renderSheet() {
  return renderWithProviders(
    <CardDetailSheet
      card={makeCard()}
      columns={[{ id: "col-1", name: "In Progress", position: 1024, board_id: "board-1", column_type: "active", cards: [], created_at: "2026-04-24T00:00:00Z", updated_at: "2026-04-24T00:00:00Z" }]}
      slug="acme"
      boardId="board-1"
      open
      onOpenChange={() => {}}
    />,
  );
}
