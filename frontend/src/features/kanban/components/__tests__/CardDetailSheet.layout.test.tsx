// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import i18n from "@/i18n/config";
import userEvent from "@testing-library/user-event";
import type { Card } from "@/types/kanban";
import type { Note } from "@/types/note";
import type { Execution } from "@/features/agents/api/agents";

const updateMutate = vi.fn();
vi.mock("@/features/kanban/api/use-cards", () => ({
  useUpdateCard: () => ({ mutate: updateMutate, isPending: false }),
  useAddParticipant: () => ({ mutate: vi.fn(), isPending: false }),
  useRemoveParticipant: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteCard: () => ({ mutate: vi.fn(), isPending: false }),
}));
const moveMutate = vi.fn();
vi.mock("@/features/kanban/hooks/use-optimistic-card-move", () => ({
  useOptimisticCardMove: () => ({ mutate: moveMutate, isPending: false }),
}));
vi.mock("@/features/members/api/use-members", () => ({
  useMembers: () => ({ data: [] }),
}));
const cardExecutionHistory = vi.fn();
vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useExecutions: () => ({ data: [] as Execution[] }),
  useCardExecutions: () => cardExecutionHistory(),
}));
vi.mock("@/features/notes/api/use-notes", () => ({
  useNotes: () => ({ data: [] as Note[] }),
  useUpdateNote: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { CardDetailSheet } from "../CardDetailSheet";

function makeCard(): Card {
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
  };
}

function makeColumn(id: string, name: string, cards: Card[] = []) {
  return {
    id,
    name,
    position: 1024,
    board_id: "board-1",
    column_type: "backlog" as const,
    cards,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  };
}

function renderSheet(onOpenChange = () => {}, card = makeCard()) {
  return renderWithProviders(
    <CardDetailSheet
      card={card}
      columns={[
        makeColumn("col-1", "To Do", [card]),
        makeColumn("col-2", "Done"),
      ]}
      slug="acme"
      boardId="board-1"
      open
      onOpenChange={onOpenChange}
    />,
  );
}

beforeEach(() => {
  updateMutate.mockReset();
  moveMutate.mockReset();
  cardExecutionHistory.mockReturnValue({ data: [] });
});

describe("CardDetailSheet — single pinned footer action bar", () => {
  // GSAP enter animation starts the sheet at visibility:hidden, so getByRole
  // (which skips inaccessible nodes) finds nothing mid-animation. Match on the
  // button label text instead — same approach the sibling CardDetailSheet
  // tests use.
  const saveButtons = (): HTMLButtonElement[] =>
    screen.getAllByText(/^save$/i).map((el) => {
      const btn = el.closest("button");
      if (!btn) throw new Error("Save text not inside a button");
      return btn;
    });
  it("keeps a single Save action alongside its saved state", async () => {
    renderSheet();
    expect(saveButtons()).toHaveLength(1);
    // Untouched in this sheet, the foot states the card's last update (long ago here), never "Saved".
    expect(await screen.findByText(/^Updated /)).toBeVisible();
    expect(screen.queryByText(/^Saved/)).toBeNull();
  });

  it("names the dialog after the card in a heading kept for screen readers only", () => {
    renderSheet();
    // The visible title is the editable field; the heading survives only as the dialog's name.
    // Match by text + selector: the GSAP enter animation leaves the sheet
    // visibility:hidden, which zeroes getByRole's computed accessible name.
    const heading = screen.getByText("Build the thing", { selector: "h2" });
    expect(heading.className).toContain("sr-only");
  });

  it("changes card sections with arrow keys and preserves the editing draft", async () => {
    const user = userEvent.setup();
    renderSheet();
    const cardTab = await screen.findByRole("tab", { name: "Card" });
    const title = screen.getByRole("textbox", { name: "Title" });
    await user.type(title, " now");
    await user.click(cardTab);
    await user.keyboard("{ArrowRight}");
    expect(screen.getByRole("tab", { name: "Related" })).toHaveFocus();
    expect(screen.getByRole("tabpanel", { name: "Related" })).toBeVisible();
    expect(screen.queryByRole("heading", { name: "Description" })).toBeNull();
    await user.keyboard("{End}");
    expect(screen.getByRole("tabpanel", { name: "Execution" })).toBeVisible();
    await user.keyboard("{Home}");
    expect(title).toBeVisible();
    expect(title).toHaveValue("Build the thing now");
  });

  it("focuses the people from the unassigned owner, one click from adding someone", async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.click(await screen.findByRole("button", { name: /no primary owner/i }));
    const people = screen.getByRole("group", { name: "Participants" });
    expect(people).toHaveFocus();
    expect(within(people).getByRole("button", { name: "Add a participant" })).toBeVisible();
  });

  it("puts a blocker jump on the upstream dependencies heading", async () => {
    const user = userEvent.setup();
    renderSheet(undefined, { ...makeCard(), dependency_status: "blocked" });
    await user.click(await screen.findByRole("button", { name: "View blockers" }));
    expect(screen.getByRole("tab", { name: "Related" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: /depends on/i })).toHaveFocus();
  });

  // Devops UX round 2 (#1): rich-content cards opened with Save already
  // enabled — the editor's external sync re-serialized the stored PM JSON
  // through onChange, and a blind Save then rewrote the row. Reproduces
  // BoardView's hydration: the sheet mounts on the board-summary excerpt,
  // then the detail query swaps in the canonical rich description.
  it("keeps Save disabled when the detail fetch swaps in rich content (no user edit)", async () => {
    const richDescription = JSON.stringify({
      type: "doc",
      content: [
        {
          type: "heading",
          attrs: { level: 2 },
          content: [{ type: "text", text: "Rich heading" }],
        },
        { type: "codeBlock", content: [{ type: "text", text: "print(1)" }] },
      ],
    });
    const excerptCard = { ...makeCard(), description: "Rich heading" };
    const columns = [
      makeColumn("col-1", "To Do", [excerptCard]),
      makeColumn("col-2", "Done"),
    ];
    const sheet = (card: Card) => (
      <CardDetailSheet
        card={card}
        columns={columns}
        slug="acme"
        boardId="board-1"
        open
        onOpenChange={() => {}}
      />
    );
    const utils = renderWithProviders(sheet(excerptCard));
    // The lazy editor must be MOUNTED before the swap, or there is no
    // external sync to regress.
    await screen.findByText("Rich heading", undefined, { timeout: 5000 });

    utils.rerender(sheet({ ...excerptCard, description: richDescription }));
    await screen.findByText("Rich heading");

    for (const btn of saveButtons()) expect(btn).toBeDisabled();
  });

  it("disables Save until a field changes, then enables it", async () => {
    const user = userEvent.setup();
    renderSheet();
    // Pristine: Save disabled.
    for (const btn of saveButtons()) expect(btn).toBeDisabled();
    // Edit the title → Save enables.
    const titleInput = screen.getByDisplayValue("Build the thing");
    await user.type(titleInput, " more");
    for (const btn of saveButtons()) expect(btn).toBeEnabled();
  });

  it("footer Save triggers the card update once a field is dirty", async () => {
    const user = userEvent.setup();
    renderSheet();
    const titleInput = screen.getByDisplayValue("Build the thing");
    await user.type(titleInput, " more");
    await user.click(saveButtons()[0]!);
    expect(updateMutate).toHaveBeenCalledTimes(1);
  });

  it("header Close closes the sheet", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    renderSheet(onOpenChange);
    await user.click(await screen.findByRole("button", { name: "Close" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("CardDetailSheet — column change persistence", () => {
  const saveButtons = (): HTMLButtonElement[] =>
    screen.getAllByText(/^save$/i).map((el) => {
      const btn = el.closest("button");
      if (!btn) throw new Error("Save text not inside a button");
      return btn;
    });

  it("routes a column change through the move endpoint, not the field PATCH", async () => {
    const user = userEvent.setup();
    renderSheet();

    // Open the column Select (its trigger carries the id ending in "-column")
    // and pick the other column.
    await user.click(await screen.findByRole("button", { name: "Edit properties" }));
    const triggers = document.querySelectorAll<HTMLButtonElement>(
      'button[id$="-column"]',
    );
    expect(triggers).toHaveLength(1);
    await user.click(triggers[0]!);
    await user.click(await screen.findByRole("option", { name: "Done" }));

    await user.click(saveButtons()[0]!);

    // Move carries the new column + an appended position.
    expect(moveMutate).toHaveBeenCalledTimes(1);
    expect(moveMutate.mock.calls[0]![0]).toMatchObject({
      cardId: "card-1",
      column_id: "col-2",
    });
    // A column-only move has no field changes to persist.
    expect(updateMutate).not.toHaveBeenCalled();
  });

  it("does not call move when the column is unchanged", async () => {
    const user = userEvent.setup();
    renderSheet();
    const titleInput = screen.getByDisplayValue("Build the thing");
    await user.type(titleInput, " more");
    await user.click(saveButtons()[0]!);
    expect(moveMutate).not.toHaveBeenCalled();
    expect(updateMutate).toHaveBeenCalledTimes(1);
  });
});

it.each([
  ["en", "Execution", "Skipped"],
  ["es", "Ejecución", "Omitida"],
  ["pt-BR", "Execução", "Ignorada"],
])("labels a skipped execution in the %s card sheet", async (locale, tab, label) => {
  const previousLanguage = i18n.language;
  await i18n.changeLanguage(locale);
  cardExecutionHistory.mockReturnValue({
    isSuccess: true,
    data: [{
      id: "execution-1",
      status: "skipped",
      action: "review",
      started_at: "2026-04-01T00:00:00Z",
      cards_affected: ["card-1"],
    } satisfies Partial<Execution>],
  });
  const view = renderSheet();
  try {
    await userEvent.click(await screen.findByRole("tab", { name: tab }));
    const panel = screen.getByRole("tabpanel", { name: tab });
    expect(within(panel).getByText(label, { exact: true })).toBeVisible();
  } finally {
    view.unmount();
    await i18n.changeLanguage(previousLanguage);
  }
});
