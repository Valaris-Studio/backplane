// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/react";
import { act, renderWithProviders, screen, stubReducedMotion, userEvent, waitFor, within } from "@/test/test-utils";
import type { Card, CardDependencyRead, CardParticipant, Column } from "@/types/kanban";
import type { Note } from "@/types/note";
import type { Execution } from "@/features/agents/api/agents";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import { TITLE_SEPARATOR, useDocumentTitle, useOpenItemName } from "@/features/goto/use-document-title";

const updateMutate = vi.fn();
const addParticipantMutate = vi.fn();
vi.mock("@/features/kanban/api/use-cards", () => ({
  useUpdateCard: () => ({ mutate: updateMutate, isPending: false }),
  useAddParticipant: () => ({ mutate: addParticipantMutate, isPending: false }),
  useRemoveParticipant: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteCard: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/kanban/hooks/use-optimistic-card-move", () => ({
  useOptimisticCardMove: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/members/api/use-members", () => ({
  useMembers: () => ({
    data: [{ user_id: "u2", name: "Bruno Reviewer", email: "bruno@example.com", role: "member" }],
  }),
}));
const cardExecutions = vi.fn();
vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useExecutions: () => ({ data: [] as Execution[] }),
  useCardExecutions: () => cardExecutions(),
}));
vi.mock("@/features/agents/hooks/usePipelineConfig", () => ({
  usePipelineConfig: () => ({ pipelineConfig: null }),
}));
vi.mock("@/features/notes/api/use-notes", () => ({
  useNotes: () => ({ data: [] as Note[] }),
  useUpdateNote: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/components/shared/RichTextEditor", () => ({
  RichTextEditor: ({ content, onChange, placeholder }: { content: string; onChange: (value: string) => void; placeholder?: string }) => (
    <textarea aria-label="Card description" placeholder={placeholder} value={content} onChange={(event) => onChange(event.target.value)} />
  ),
}));
const cardDependencies = vi.fn();
const dependencyReads = vi.fn();
vi.mock("@/features/kanban/api/use-dependencies", () => ({
  useCardDependencies: (_slug: string, _board: string, cardId: string | undefined) => {
    dependencyReads(cardId);
    return cardDependencies();
  },
  useRemoveDependency: () => ({ mutate: vi.fn(), isPending: false }),
  useBulkSetDependencies: () => ({ mutate: vi.fn(), isPending: false }),
  isCycleError: () => false,
}));
const copyTextToClipboard = vi.fn<(text: string) => Promise<boolean>>();
vi.mock("@/lib/clipboard", () => ({
  copyTextToClipboard: (text: string) => copyTextToClipboard(text),
}));

import { CardDetailSheet } from "../CardDetailSheet";

const MINUTE = 60_000;

// The property editors stay mounted (hidden) beside the facts they edit, so a word can appear twice.
function shownText(text: string, container: HTMLElement = document.body): HTMLElement {
  const shown = within(container).getAllByText(text).filter((element) => !element.closest("[hidden]"));
  expect(shown).toHaveLength(1);
  return shown[0]!;
}

function participant(overrides: Partial<CardParticipant> = {}): CardParticipant {
  return {
    user_id: "u1",
    agent_id: null,
    role: "hero",
    added_at: "2026-04-01T00:00:00Z",
    user: { id: "u1", name: "Ana Torres", email: "ana@example.com", avatar_url: null },
    agent: null,
    ...overrides,
  };
}

function makeCard(overrides: Partial<Card> = {}): Card {
  return {
    id: "card-1",
    title: "Freeze the evidence contracts",
    description: "",
    card_type: "task",
    priority: "high",
    position: 1024,
    column_id: "col-1",
    participants: [],
    due_date: null,
    status: null,
    labels: null,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: new Date(Date.now() - 2 * MINUTE).toISOString(),
    ...overrides,
  };
}

function column(id: string, name: string, columnType: Column["column_type"] = "backlog"): Column {
  return {
    id, name, position: 1024, board_id: "board-1", column_type: columnType, cards: [],
    created_at: "2026-04-01T00:00:00Z", updated_at: "2026-04-01T00:00:00Z",
  };
}

function dependency(overrides: Partial<CardDependencyRead>): CardDependencyRead {
  return {
    card_id: "card-1",
    depends_on_card_id: "card-up",
    depends_on_title: "Upstream work",
    depends_on_status: null,
    depends_on_column_type: "active",
    satisfied: false,
    created_at: "2026-04-01T00:00:00Z",
    created_by: "u1",
    ...overrides,
  };
}

function renderSheet(card: Card = makeCard(), props: Partial<Parameters<typeof CardDetailSheet>[0]> = {}) {
  const onOpenChange = vi.fn();
  const view = renderWithProviders(
    <CardDetailSheet
      card={card}
      columns={[column("col-1", "Planned"), column("col-2", "Done", "done")]}
      boardName="Channel Platform"
      slug="acme"
      boardId="board-1"
      open
      onOpenChange={onOpenChange}
      {...props}
    />,
  );
  return { ...view, onOpenChange };
}

beforeEach(() => {
  stubReducedMotion(true);
  updateMutate.mockReset();
  addParticipantMutate.mockReset();
  dependencyReads.mockReset();
  cardExecutions.mockReturnValue({ data: [] as Execution[] });
  cardDependencies.mockReturnValue({ data: { depends_on: [], blocks: [] } });
  copyTextToClipboard.mockReset();
  copyTextToClipboard.mockResolvedValue(true);
});

afterEach(() => stubReducedMotion(false));

// Stands in for the page's own title, composed the way the top bar composes it.
function PageTitle() {
  useDocumentTitle([useOpenItemName(), "Channel Platform"]);
  return null;
}

describe("browser tab title", () => {
  it("leads with the card's title while the sheet is open and drops it when it closes", () => {
    const card = makeCard();
    const sheet = (open: boolean) => (
      <>
        <PageTitle />
        <CardDetailSheet card={card} columns={[column("col-1", "Planned"), column("col-2", "Done", "done")]}
          boardName="Channel Platform" slug="acme" boardId="board-1" open={open} onOpenChange={() => {}} />
      </>
    );
    const view = renderWithProviders(sheet(true));
    expect(document.title.startsWith(`${card.title}${TITLE_SEPARATOR}`)).toBe(true);
    view.rerender(sheet(false));
    expect(document.title).not.toContain(card.title);
    expect(document.title.startsWith(`Channel Platform${TITLE_SEPARATOR}`)).toBe(true);
  });
});

describe("card sheet head", () => {
  it("names the dialog after the card and carries no page landmarks", () => {
    renderSheet();
    const dialog = screen.getByRole("dialog", { name: "Freeze the evidence contracts" });
    expect(within(dialog).queryByRole("banner")).toBeNull();
    expect(within(dialog).queryByRole("contentinfo")).toBeNull();
  });

  it("takes focus on the dialog itself on open, lighting no control and not the editor", () => {
    renderSheet();
    expect(screen.getByRole("dialog", { name: "Freeze the evidence contracts" })).toHaveFocus();
  });

  it("locates the card by board and column, the board being a way back", () => {
    renderSheet();
    const location = screen.getByRole("navigation", { name: "Card location" });
    expect(within(location).getByRole("link", { name: "Channel Platform" })).toHaveAttribute("href", "/acme/boards/board-1/kanban");
    expect(within(location).getByText("Planned column")).toBeVisible();
  });

  it("copies the card link from its own control and says so", async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.click(screen.getByRole("button", { name: "Copy card link" }));
    expect(copyTextToClipboard).toHaveBeenCalledWith(`${window.location.origin}/acme/boards/board-1/kanban?card=card-1`);
    expect(await screen.findByText("Link copied")).toBeInTheDocument();
  });

  it("keeps copy ID and delete in the more-actions menu", async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.click(screen.getByRole("button", { name: "Card actions" }));
    expect(screen.getByRole("menuitem", { name: "Copy ID" })).toBeInTheDocument();
    expect(screen.getByRole("menuitem", { name: "Delete card" })).toBeInTheDocument();
  });

  it("lets a long title wrap and keeps it to one line of text", async () => {
    const user = userEvent.setup();
    renderSheet();
    const title = screen.getByRole("textbox", { name: "Title" });
    expect(title.tagName).toBe("TEXTAREA");
    await user.type(title, "{Enter} now");
    expect(title).toHaveValue("Freeze the evidence contracts now");
  });

  it("states type and priority as words and links the primary owner to the people", async () => {
    const user = userEvent.setup();
    renderSheet(makeCard({ participants: [participant()] }));
    expect(shownText("Task")).toBeVisible();
    expect(shownText("High")).toBeVisible();
    await user.click(screen.getByRole("button", { name: "Ana Torres, primary owner" }));
    expect(screen.getByRole("group", { name: "Participants" })).toHaveFocus();
  });

  it("states the blocking count as a failure lamp with the way to the blockers", async () => {
    const user = userEvent.setup();
    cardDependencies.mockReturnValue({
      data: {
        depends_on: [
          dependency({ depends_on_card_id: "a", depends_on_title: "Rank the full search" }),
          dependency({ depends_on_card_id: "b", depends_on_title: "Settle the schema" }),
          dependency({ depends_on_card_id: "c", depends_on_title: "Already shipped", satisfied: true }),
        ],
        blocks: [],
      },
    });
    renderSheet(makeCard({ dependency_status: "blocked", depends_on_count: 3 }));
    const blocked = screen.getByText("Blocked by 2").closest("[data-status]");
    expect(blocked).toHaveAttribute("data-status", "failure");
    await user.click(screen.getByRole("button", { name: "View blockers" }));
    expect(screen.getByRole("tab", { name: "Related" })).toHaveAttribute("aria-selected", "true");
  });

  it("marks a pending approval as waiting on someone, next to its link", () => {
    renderSheet(makeCard({ has_pending_approval: true, pending_approval_id: "ap-1" }));
    expect(screen.getByText("Awaiting approval").closest("[data-status]")).toHaveAttribute("data-status", "waiting");
    expect(screen.getByRole("link", { name: "View approval" })).toHaveAttribute("href", "/acme/approvals?approval=ap-1");
  });
});

describe("card tab", () => {
  it("sets the description on the reading paper in the prose voice", () => {
    renderSheet();
    const description = screen.getByRole("textbox", { name: "Card description" });
    expect(description.closest(".signal-prose")).not.toBeNull();
    expect(description.closest(".bg-paper")).not.toBeNull();
    expect(screen.getByRole("button", { name: "Edit" })).toBeVisible();
  });

  it("invites a description in one line when the card has none, instead of blank paper", () => {
    const view = renderSheet(makeCard({ description: "" }));
    const empty = screen.getByRole("textbox", { name: "Card description" });
    expect(empty).toHaveAttribute("placeholder", "Add a description: what needs doing and why.");
    expect(empty.closest("[data-empty-description]")).not.toBeNull();
    view.unmount();
    renderSheet(makeCard({ description: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Written" }] }] }) }));
    expect(screen.getByRole("textbox", { name: "Card description" }).closest("[data-empty-description]")).toBeNull();
  });

  it("says there is no description, in one line, where nobody can write one", () => {
    renderSheet(makeCard({ description: "" }), { isFrozen: true });
    expect(screen.getByText("No description.")).toBeVisible();
  });

  it("explains why a decision cannot be requested while edits are unsaved", () => {
    renderSheet();
    fireEvent.change(screen.getByRole("textbox", { name: "Card description" }), { target: { value: "Draft" } });
    expect(screen.getByText("Save your changes before asking for a decision.")).toBeVisible();
  });

  it("lists each person with their role in words, no click needed", () => {
    renderSheet(makeCard({
      participants: [
        participant(),
        participant({
          user_id: "agent-user", agent_id: "agent-1", role: "helper",
          user: { id: "agent-user", name: "Codex", email: "codex@agents", avatar_url: null },
          agent: { id: "agent-1", name: "Codex", agent_type: "coder" },
        }),
      ],
    }));
    const people = screen.getByRole("group", { name: "Participants" });
    expect(within(people).getByText("Ana Torres")).toBeVisible();
    expect(within(people).getByText("Primary owner")).toBeVisible();
    expect(within(people).getByText("Codex")).toBeVisible();
    expect(within(people).getByText("Collaborator")).toBeVisible();
    expect(within(people).getAllByRole("button", { name: "Remove participant" })).toHaveLength(2);
  });

  it("opens the add-participant form on demand and adds with a role", async () => {
    const user = userEvent.setup();
    renderSheet();
    const people = screen.getByRole("group", { name: "Participants" });
    const disclosure = within(people).getByRole("button", { name: "Add a participant" });
    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    await user.click(disclosure);
    // Each picker is named by its field, then the value it shows (ENCARGO section 29, ruling 3).
    await user.click(within(people).getByRole("button", { name: "Member Select member..." }));
    await user.click(await screen.findByRole("option", { name: "Bruno Reviewer" }));
    expect(within(people).getByRole("button", { name: "Member Bruno Reviewer" })).toBeInTheDocument();
    await user.click(within(people).getByRole("button", { name: "Role Choose a role" }));
    await user.click(await screen.findByRole("option", { name: "Collaborator" }));
    expect(within(people).getByRole("button", { name: "Role Collaborator" })).toBeInTheDocument();
    await user.click(within(people).getByRole("button", { name: "Add participant" }));
    expect(addParticipantMutate).toHaveBeenCalledWith(
      { cardId: "card-1", user_id: "u2", role: "helper" },
      expect.any(Object),
    );
  });

  it("names each unmet blocker as a link and counts what this card blocks", async () => {
    const user = userEvent.setup();
    cardDependencies.mockReturnValue({
      data: {
        depends_on: [dependency({ depends_on_card_id: "card-up", depends_on_title: "Rank the full search" })],
        blocks: [dependency({ card_id: "down-1" }), dependency({ card_id: "down-2" })],
      },
    });
    renderSheet(makeCard({ dependency_status: "blocked", depends_on_count: 1, blocks_count: 2 }));
    const blockers = screen.getByRole("group", { name: "Blockers" });
    expect(within(blockers).getByText("waits for 1").closest("[data-status]")).toHaveAttribute("data-status", "failure");
    expect(within(blockers).getByRole("link", { name: "Rank the full search" }))
      .toHaveAttribute("href", "/acme/boards/board-1/kanban?card=card-up");
    await user.click(within(blockers).getByRole("button", { name: "blocks 2" }));
    expect(screen.getByRole("tab", { name: "Related" })).toHaveAttribute("aria-selected", "true");
    // It lands on the list it names: what this card blocks, not what it depends on.
    expect(screen.getByRole("heading", { name: /^blocks/i })).toHaveFocus();
  });

  it("does not read dependencies for a card that has none", () => {
    renderSheet();
    expect(within(screen.getByRole("group", { name: "Blockers" })).getByText("No dependencies")).toBeVisible();
    expect(dependencyReads).not.toHaveBeenCalledWith("card-1");
  });

  it("shows column, date and labels as facts and edits them on demand", async () => {
    const user = userEvent.setup();
    renderSheet(makeCard({ due_date: "2999-12-15", labels: ["evidence", "contracts"] }));
    const properties = screen.getByRole("group", { name: "Properties" });
    expect(shownText("Planned", properties)).toBeVisible();
    expect(within(properties).getByText("evidence · contracts")).toBeVisible();
    const edit = within(properties).getByRole("button", { name: "Edit properties" });
    expect(edit).toHaveAttribute("aria-expanded", "false");
    await user.click(edit);
    expect(screen.getByLabelText("Priority")).toBeVisible();
    expect(screen.getByLabelText("Column")).toBeVisible();
    expect(screen.getByLabelText("Labels")).toHaveValue("evidence, contracts");
    // Open, the same control names its closing action, like the add-participant disclosure.
    const done = within(properties).getByRole("button", { name: "Done editing" });
    expect(done).toHaveAttribute("aria-expanded", "true");
    await user.click(done);
    expect(within(properties).getByRole("button", { name: "Edit properties" })).toHaveAttribute("aria-expanded", "false");
    expect(shownText("Planned", properties)).toBeVisible();
  });

  it("keeps every field label pure text naming its control, with the field's help beside it", async () => {
    const user = userEvent.setup();
    renderSheet(makeCard({ due_date: "2999-12-15" }));
    await user.click(screen.getByRole("button", { name: "Edit properties" }));
    expect(screen.getByLabelText("Due date")).toHaveAttribute("type", "date");
    expect(screen.getByLabelText("Status")).toHaveAttribute("id");
    const fieldset = screen.getByRole("group", { name: "Properties" }).querySelector("fieldset")!;
    expect(fieldset.querySelectorAll("label button, label [tabindex]")).toHaveLength(0);
    // Each help opens a panel, so it is a control of its own beside the label.
    for (const name of ["About the due date", "About the status"]) {
      const help = within(fieldset).getByRole("button", { name });
      expect(help).toHaveAttribute("aria-expanded", "false");
      expect(help.closest("label")).toBeNull();
    }
  });

  it("keeps participants read-only until the full card has loaded", () => {
    renderSheet(makeCard({ participants: [participant()] }), { isDetailLoaded: false });
    const people = screen.getByRole("group", { name: "Participants" });
    expect(within(people).getByRole("button", { name: "Remove participant" })).toBeDisabled();
    expect(within(people).getByRole("button", { name: "Add a participant" })).toBeDisabled();
  });

  it("flags an overdue date outside the done column only", () => {
    const view = renderSheet(makeCard({ due_date: "2020-01-03" }));
    const properties = () => screen.getByRole("group", { name: "Properties" });
    expect(within(properties()).getByText(/^overdue since/i).closest("[data-status]")).toHaveAttribute("data-status", "overdue");
    view.unmount();
    renderSheet(makeCard({ due_date: "2020-01-03", column_id: "col-2" }));
    expect(within(properties()).queryByText(/^overdue since/i)).toBeNull();
  });
});

describe("card sheet foot", () => {
  it("says when the card was last updated the product's one way, with the exact moment kept", () => {
    const card = makeCard();
    renderSheet(card);
    const moment = document.querySelector<HTMLTimeElement>("[data-save-state] time")!;
    expect(moment.textContent).toContain(`Updated ${formatWhen(card.updated_at)}`);
    expect(moment).toHaveAttribute("title", formatExactDateTime(card.updated_at));
    expect(moment.closest("[data-status]")).toHaveAttribute("data-status", "done");
    expect(screen.queryByText(/^Saved/)).toBeNull();
  });

  it("keeps the moving time out of the live region, so a tick of the clock announces nothing", () => {
    vi.useFakeTimers({ now: new Date("2026-04-01T12:00:00Z") });
    try {
      const updatedAt = "2026-04-01T11:58:40Z";
      renderSheet(makeCard({ updated_at: updatedAt }));
      const foot = document.querySelector<HTMLElement>("[data-save-state]")!;
      const live = foot.querySelector<HTMLElement>('[role="status"]')!;
      const announcedBefore = live.innerHTML;
      const shownBefore = foot.querySelector("time")!.textContent;
      expect(live).not.toHaveTextContent("Updated");

      act(() => { vi.advanceTimersByTime(60_000); });

      const shownAfter = foot.querySelector("time")!.textContent;
      expect(shownAfter).toContain(`Updated ${formatWhen(updatedAt)}`);
      expect(shownAfter).not.toBe(shownBefore);
      expect(live.innerHTML).toBe(announcedBefore);
    } finally {
      vi.useRealTimers();
    }
  });

  it("says Saved only after the person's own save in this sheet, until someone else changes the card", async () => {
    const user = userEvent.setup();
    const card = makeCard();
    const savedByMe = { ...card, title: `${card.title}!`, updated_at: "2026-12-11T10:00:00Z" };
    updateMutate.mockImplementation((_payload, options) => options?.onSuccess?.(savedByMe));
    const view = renderSheet(card);
    await user.type(screen.getByRole("textbox", { name: "Title" }), "!");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const sheet = (next: Card) => (
      <CardDetailSheet card={next} columns={[column("col-1", "Planned"), column("col-2", "Done", "done")]}
        boardName="Channel Platform" slug="acme" boardId="board-1" open onOpenChange={view.onOpenChange} />
    );
    view.rerender(sheet(savedByMe));
    expect(screen.getByText("Saved").closest("[data-status]")).toHaveAttribute("data-status", "done");
    const laterWrite = new Date(Date.now() - 60_000).toISOString();
    view.rerender(sheet({ ...savedByMe, updated_at: laterWrite }));
    expect(screen.queryByText("Saved")).toBeNull();
    expect(document.querySelector("[data-save-state] time")?.textContent).toContain(`Updated ${formatWhen(laterWrite)}`);
  });

  it("marks unsaved edits as waiting", async () => {
    const user = userEvent.setup();
    renderSheet();
    await user.type(screen.getByRole("textbox", { name: "Title" }), "!");
    expect(screen.getByText("Unsaved changes").closest("[data-status]")).toHaveAttribute("data-status", "waiting");
  });

  it("names a failed save and offers to save again", async () => {
    const user = userEvent.setup();
    updateMutate.mockImplementation((_payload, options) => options?.onError?.(new Error("boom")));
    renderSheet();
    await user.type(screen.getByRole("textbox", { name: "Title" }), "!");
    await user.click(screen.getByRole("button", { name: "Save" }));
    const failure = await screen.findByRole("alert");
    expect(failure.closest("[data-save-state]")).toHaveAttribute("data-save-state", "failed");
    await user.click(screen.getByRole("button", { name: "Save again" }));
    expect(updateMutate).toHaveBeenCalledTimes(2);
  });
});

describe("execution tab", () => {
  it("states the latest execution's status as lamp plus word", async () => {
    const user = userEvent.setup();
    cardExecutions.mockReturnValue({
      data: [{
        id: "run-1", action: "Compile", status: "running", role: "builder",
        started_at: "2026-04-01T09:00:00Z", completed_at: null, cards_affected: ["card-1"],
      } satisfies Partial<Execution>],
    });
    renderSheet(makeCard({ active_execution_id: "run-1" }));
    await user.click(screen.getByRole("tab", { name: "Execution" }));
    const summary = within(screen.getByRole("heading", { name: "Latest execution" }).parentElement!);
    expect(summary.getByText("Running").closest("[data-status]")).toHaveAttribute("data-status", "live");
  });
});

describe("card states", () => {
  it("names a card out of reach, says why, and offers the way back as its one action", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderSheet(makeCard(), { detailFailure: "unavailable" });
    const dialog = screen.getByRole("dialog");
    const heading = within(dialog).getByRole("heading", { level: 2, name: "Card not available" });
    const state = heading.closest("section")!;
    expect(state).toHaveAttribute("data-variant", "empty");
    expect(within(state).getByText("It may have been deleted, or you no longer have access to this board.")).toBeVisible();
    expect(within(dialog).queryByRole("alert")).toBeNull();
    expect(within(state).getAllByRole("button")).toHaveLength(1);
    await user.click(within(state).getByRole("button", { name: "Back to the board" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
  });

  it("announces a failed load, retries as the primary action and keeps the way back quieter", async () => {
    const user = userEvent.setup();
    const onRetryDetail = vi.fn();
    const { onOpenChange, rerender } = renderSheet(makeCard(), { detailFailure: "transient", onRetryDetail });
    const alert = screen.getByRole("alert");
    expect(within(alert).getByRole("heading", { level: 2, name: "The card didn't load" })).toBeVisible();
    expect(within(alert).getByText("It may be a passing network or server problem. Try again, or go back to the board.")).toBeVisible();
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(onRetryDetail).toHaveBeenCalledOnce();
    await user.click(within(alert).getByRole("button", { name: "Back to the board" }));
    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    rerender(
      <CardDetailSheet
        card={makeCard()}
        columns={[column("col-1", "Planned"), column("col-2", "Done", "done")]}
        boardName="Channel Platform"
        slug="acme"
        boardId="board-1"
        open
        onOpenChange={onOpenChange}
        detailFailure="transient"
        onRetryDetail={onRetryDetail}
        isDetailFetching
      />,
    );
    expect(within(screen.getByRole("alert")).getByRole("button", { name: "Try again" })).toBeDisabled();
  });

  it("holds the card's shape while it loads and says what is loading only after two seconds", () => {
    vi.useFakeTimers();
    try {
      renderSheet(undefined, { card: null });
      const dialog = screen.getByRole("dialog");
      expect(dialog.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(within(dialog).queryByText("Loading the card…")).toBeNull();
      act(() => { vi.advanceTimersByTime(2000); });
      expect(within(dialog).getByRole("status")).toHaveTextContent("Loading the card…");
    } finally {
      vi.useRealTimers();
    }
  });
});
