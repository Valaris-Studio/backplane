// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, createTestQueryClient, renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { agentKeys } from "@/lib/query-keys";
import type { Card, CardParticipant } from "@/types/kanban";
import type { Note } from "@/types/note";
import type { Execution } from "@/features/agents/api/agents";

// Module mocks — kanban hooks hit the network; agent + notes hooks are what we
// actually want to control per test. Default returns keep everything quiet so a
// test that doesn't care about a section still renders.
vi.mock("@/features/kanban/api/use-cards", () => ({
  useUpdateCard: () => ({ mutate: vi.fn(), isPending: false }),
  useAddParticipant: () => ({ mutate: vi.fn(), isPending: false }),
  useRemoveParticipant: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteCard: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/members/api/use-members", () => ({
  useMembers: () => ({ data: [] }),
}));

const useExecutionsMock = vi.fn();
vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  // The sheet now reads card-scoped executions; keep the legacy export too so
  // any other consumer of this mock keeps working.
  useExecutions: (...args: unknown[]) => useExecutionsMock(...args),
  useCardExecutions: (...args: unknown[]) => useExecutionsMock(...args),
}));

const useNotesMock = vi.fn();
vi.mock("@/features/notes/api/use-notes", () => ({
  useNotes: (...args: unknown[]) => useNotesMock(...args),
  useUpdateNote: () => ({ mutate: vi.fn(), isPending: false }),
}));

const copyTextToClipboard = vi.fn<(text: string) => Promise<boolean>>();
vi.mock("@/lib/clipboard", () => ({
  copyTextToClipboard: (text: string) => copyTextToClipboard(text),
}));

import { CardDetailSheet } from "../CardDetailSheet";

function makeParticipant(overrides: Partial<CardParticipant> = {}): CardParticipant {
  return {
    user_id: "u1",
    agent_id: null,
    role: "hero",
    added_at: "2026-04-01T00:00:00Z",
    user: { id: "u1", name: "Alice Builder", email: "alice@example.com", avatar_url: null },
    agent: null,
    ...overrides,
  };
}

function makeCard(overrides: Partial<Card> = {}): Card {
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
    ...overrides,
  };
}

function sheet(card: Card) {
  return (
    <CardDetailSheet
      card={card}
      columns={[{
        id: "col-1",
        name: "To Do",
        position: 1024,
        board_id: "board-1",
        column_type: "backlog",
        cards: [],
        created_at: "2026-04-01T00:00:00Z",
        updated_at: "2026-04-01T00:00:00Z",
      }]}
      slug="acme"
      boardId="board-1"
      open
      onOpenChange={() => {}}
    />
  );
}

function renderSheet(card: Card) {
  return renderWithProviders(sheet(card));
}

beforeEach(() => {
  useExecutionsMock.mockReturnValue({ data: [] as Execution[] });
  useNotesMock.mockReturnValue({ data: [] as Note[] });
});

describe("CardDetailSheet — description editor", () => {
  it("names the editing surface after its visible heading", async () => {
    renderSheet(makeCard());
    expect(await screen.findByRole("textbox", { name: "Description" })).toHaveAttribute("contenteditable", "true");
  });
});

describe("CardDetailSheet — execution tab", () => {
  it("renders the execution tab section", async () => {
    renderSheet(makeCard());
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    expect(screen.getByRole("tabpanel", { name: "Execution" })).toBeInTheDocument();
  });

  it("shows agent participants when the card has an agent participant", async () => {
    const card = makeCard({
      participants: [
        makeParticipant({
          user_id: "agent-user-1",
          agent_id: "agent-1",
          role: "hero",
          user: { id: "agent-user-1", name: "Coder Bot", email: "bot@valaris.dev", avatar_url: null },
          agent: { id: "agent-1", name: "Coder Bot", agent_type: "coder" },
        }),
      ],
    });
    renderSheet(card);
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    // Agent name shows inside the participants subsection.
    const occurrences = screen.getAllByText("Coder Bot");
    expect(occurrences.length).toBeGreaterThan(0);
  });

  it("shows participantsEmpty text when there are no agent participants", async () => {
    const card = makeCard({
      participants: [makeParticipant()], // user-only participant, no agent_id
    });
    renderSheet(card);
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    // Agents, not runners: these rows are the card's agent participants (glossary: Runner is the process).
    expect(screen.getByText("No agents on this card.")).toBeInTheDocument();
  });

  it("extracts and shows a PR link when card.description contains a PR URL", async () => {
    const prUrl = "https://github.com/valaris/internal/pull/42";
    const card = makeCard({ description: `Implementation complete.\nPR: ${prUrl}` });
    renderSheet(card);
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    const link = screen.getByText(prUrl).closest("a");
    expect(link).not.toBeNull();
    expect(link).toHaveAttribute("href", prUrl);
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("shows prNone when no PR URL is in description", async () => {
    renderSheet(makeCard({ description: "Just some text, no PR here." }));
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    expect(screen.getByText("No pull request linked to this card.")).toBeInTheDocument();
  });

  it("prefers card.pr_url over the description footer when both are set", async () => {
    const columnPR = "https://github.com/valaris/internal/pull/100";
    const footerPR = "https://github.com/valaris/internal/pull/7";
    const card = makeCard({
      pr_url: columnPR,
      description: `Older shipping footer.\nPR: ${footerPR}`,
    });
    renderSheet(card);
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    const link = screen.getByText(columnPR).closest("a");
    expect(link).not.toBeNull();
    expect(link).toHaveAttribute("href", columnPR);
    expect(screen.queryByText(footerPR)).toBeNull();
  });

  it("shows latestReviewApprove when the newest card note is a Review: approve note", async () => {
    const notes: Note[] = [
      {
        id: "note-1",
        workspace_id: "ws-1",
        board_id: "board-1",
        card_id: "card-1",
        title: "Review: card-1 — approve",
        content: "Looks good.",
        pinned: false,
        kind: "review_verdict",
        failure_class: null,
        findings: null,
        source_execution_id: null,
        created_by: "agent-1",
        created_at: "2026-04-02T00:00:00Z",
        updated_at: "2026-04-02T00:00:00Z",
      },
    ];
    useNotesMock.mockReturnValue({ data: notes });
    renderSheet(makeCard());
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    expect(screen.getByText("Approved")).toBeInTheDocument();
  });

  it("shows latestReviewNone when there are no review notes", async () => {
    renderSheet(makeCard());
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    expect(screen.getByText("No review decision recorded yet.")).toBeInTheDocument();
  });

  it("moves the live summary from A to B when only the execution history refreshes", async () => {
    const card = makeCard({ active_execution_id: "run-a" });
    const activeA = {
      id: "run-a", action: "Compile", cards_affected: [card.id], status: "running",
      started_at: "2026-04-01T09:00:00Z", completed_at: null,
    };
    const abandoned = { ...activeA, id: "orphan", action: "Disconnected runner", started_at: "2026-04-01T09:02:00Z" };
    useExecutionsMock.mockReturnValue({ data: [activeA, abandoned] });
    const view = renderSheet(card);
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    const summary = within(screen.getByRole("heading", { name: "Latest execution" }).parentElement!);
    expect(summary.getByRole("link", { name: "Compile" })).toHaveAttribute("href", "/acme/runner/executions/run-a");
    expect(summary.getByText("Running")).toBeVisible();

    const finishedA = { ...activeA, status: "completed", completed_at: "2026-04-01T09:00:00.005000Z" };
    const startedB = { ...activeA, id: "run-b", action: "Validate", status: "started", started_at: "2026-04-01T09:00:00.010000Z" };
    const unrelated = { ...startedB, id: "foreign-run", action: "Other card", cards_affected: ["another-card"], started_at: "2026-04-01T13:00:00Z" };
    // The current run can start before the five most recent history entries.
    // A completed timestamp rules out a stale running flag on these rows.
    const newerClosed = Array.from({ length: 5 }, (_, index) => ({
      ...activeA, id: `closed-${index}`, action: `Archived ${index}`,
      started_at: `2026-04-01T11:0${index}:00Z`, completed_at: "2026-04-01T12:00:00Z",
    }));
    useExecutionsMock.mockReturnValue({ data: [unrelated, finishedA, ...newerClosed, startedB] });
    view.rerender(sheet(card));
    expect(summary.getByRole("link", { name: "Validate" })).toHaveAttribute("href", "/acme/runner/executions/run-b");
    expect(summary.getByText("Started")).toBeVisible();

    const finishedB = { ...startedB, status: "completed", completed_at: "2026-04-01T13:00:00Z" };
    useExecutionsMock.mockReturnValue({ data: [finishedA, finishedB, unrelated] });
    view.rerender(sheet(card));
    expect(summary.getByRole("link", { name: "Validate" })).toHaveAttribute("href", "/acme/runner/executions/run-b");
    expect(summary.getByText("Completed")).toBeVisible();

    // A run absent from this page can still be active according to the card.
    view.rerender(sheet({ ...card, active_execution_id: "off-page" }));
    expect(summary.getByRole("link", { name: "Active execution" })).toHaveAttribute("href", "/acme/runner/executions/off-page");
    expect(summary.queryByText("Completed")).toBeNull();

    // The server may exclude an abandoned runner when computing card presence.
    // With no active pointer, show the newest result instead of reviving that row.
    useExecutionsMock.mockReturnValue({ data: [activeA, finishedB] });
    view.rerender(sheet({ ...card, active_execution_id: null }));
    expect(summary.getByRole("link", { name: "Validate" })).toHaveAttribute("href", "/acme/runner/executions/run-b");
    expect(summary.getByText("Completed")).toBeVisible();
  });

  it.each([401, 403, 404])("withdraws execution evidence after %s and restores it only on authorized success", async (denial) => {
    const hooks = await vi.importActual<typeof import("@/features/agents/hooks/useAgentMetrics")>("@/features/agents/hooks/useAgentMetrics");
    useExecutionsMock.mockImplementation(hooks.useCardExecutions);
    const client = createTestQueryClient();
    const card = makeCard({ active_execution_id: "private-run" });
    const run = { id: "private-run", action: "Restricted task", role: "private-role", started_at: "2026-12-01T00:00:00Z",
      status: "running", completed_at: null, cards_affected: [card.id] };
    const skipped = { ...run, id: "skipped-run", action: "Restricted stage", status: "skipped", completed_at: run.started_at };
    let status = 200;
    let resumeResponse: (() => void) | undefined;
    let heldResponse: Promise<void> | undefined;
    server.use(http.get("/api/workspaces/acme/executions", async () => {
      await heldResponse;
      return status === 200 ? HttpResponse.json([run, skipped]) : HttpResponse.json({ detail: "Unavailable" }, { status });
    }));
    async function refresh(nextStatus: number) {
      status = nextStatus;
      await act(async () => { await client.invalidateQueries({ queryKey: agentKeys.executions("acme", { card_id: card.id }) }); });
    }
    const mount = () => renderWithProviders(sheet(card), { queryClient: client });
    let view = mount();
    try {
      await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
      expect(await screen.findByRole("link", { name: "Restricted task" })).toBeVisible();
      expect(screen.getByRole("link", { name: "Author prompt" })).toBeVisible();
      await refresh(denial);
      expect(await screen.findByRole("heading", { level: 3, name: "Execution history not available" })).toBeVisible();
      expect(screen.getByText("You may no longer have access to this board's executions.")).toBeVisible();
      expect(screen.queryAllByText("Restricted task")).toHaveLength(0);
      expect(screen.queryAllByText("Restricted stage")).toHaveLength(0);
      expect(screen.queryByRole("link", { name: "Author prompt" })).toBeNull();
      expect(document.querySelector('a[href*="private-run"]')).toBeNull();
      expect(screen.queryByText("No execution yet")).toBeNull();
      expect(screen.queryByText("The execution history didn't load")).toBeNull();
      expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
      const rowQueries = client.getQueriesData({ queryKey: agentKeys.executions("acme", { card_id: card.id }) });
      expect(rowQueries.map(([, data]) => data)).toEqual([null]);
      // Remounting against a later transient error must not resurrect the last OK rows.
      view.unmount();
      status = 503;
      view = mount();
      await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
      await refresh(503);
      const retry = await screen.findByRole("button", { name: "Try again" });
      expect(within(screen.getByRole("alert")).getByRole("heading", { level: 3, name: "The execution history didn't load" })).toBeVisible();
      expect(document.querySelector('a[href*="private-run"]')).toBeNull();
      expect(screen.queryAllByText("Restricted stage")).toHaveLength(0);

      status = 200;
      heldResponse = new Promise<void>((resolve) => { resumeResponse = resolve; });
      await userEvent.click(retry);
      expect(retry).toBeDisabled();
      expect(document.querySelector('a[href*="private-run"]')).toBeNull();
      expect(screen.queryAllByText("Restricted stage")).toHaveLength(0);
      resumeResponse?.();
      expect(await screen.findByRole("link", { name: "Restricted task" })).toBeVisible();
      expect(screen.getByRole("link", { name: "Author prompt" })).toBeVisible();
    } finally {
      resumeResponse?.();
      view.unmount();
      client.clear();
    }
  });

  it.each(["loading", "error"] as const)("distinguishes %s from empty history and retains the active run link", async (state) => {
    const retry = vi.fn();
    useExecutionsMock.mockReturnValue({ isPending: state === "loading", isError: state === "error", refetch: retry });
    renderSheet(makeCard({ active_execution_id: "run-42" }));
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    expect(screen.getByRole("link", { name: "Active execution" })).toHaveAttribute("href", "/acme/runner/executions/run-42");
    expect(screen.queryByText("No execution yet")).toBeNull();
    expect(screen.queryByText("No executions recorded for this card yet.")).toBeNull();
    const latest = screen.getByRole("heading", { name: "Latest execution" }).parentElement!;
    if (state === "error") {
      const alert = within(latest).getByRole("alert");
      expect(within(alert).getByRole("heading", { level: 3, name: "The execution history didn't load" })).toBeVisible();
      expect(within(alert).getByText("It may be a passing network or server problem. Try again.")).toBeVisible();
      await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
      expect(retry).toHaveBeenCalledOnce();
    } else {
      // Placeholders shaped like the rows; the sentence appears only past two seconds.
      expect(latest.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(within(latest).getByRole("status")).toBeInTheDocument();
    }
  });

  it("links the latest execution for this card when there is no active execution", async () => {
    useExecutionsMock.mockReturnValue({
      data: [
        { id: "older", action: "Plan the change", cards_affected: ["card-1"], started_at: "2026-04-01T12:00:00Z", status: "completed" },
        { id: "other", action: "Unrelated work", cards_affected: ["another-card"], started_at: "2026-04-03T12:00:00Z", status: "completed" },
        { id: "newer", action: "Verify the change", cards_affected: ["card-1"], started_at: "2026-04-02T12:00:00Z", status: "completed" },
      ],
    });
    renderSheet(makeCard({ active_execution_id: null }));
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    expect(screen.getByRole("link", { name: "Verify the change" })).toHaveAttribute("href", "/acme/runner/executions/newer");
  });

  it("renders the execution history title and empty state when the hook returns []", async () => {
    renderSheet(makeCard());
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    expect(screen.getByText("Execution history")).toBeInTheDocument();
    expect(screen.getByText("No execution yet")).toBeVisible();
    expect(screen.getByText("No executions recorded for this card yet.")).toBeInTheDocument();
  });

  it("shows the card's branch_name in monospace next to the PR and copies it", async () => {
    copyTextToClipboard.mockResolvedValue(true);
    const user = userEvent.setup();
    renderSheet(makeCard({ branch_name: "feat/login-fix" }));
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));

    const branch = screen.getByText("feat/login-fix");
    expect(branch.tagName).toBe("CODE");
    expect(branch.closest('[role="tabpanel"]')).not.toBeNull();

    await user.click(screen.getByLabelText("Copy branch name"));
    expect(copyTextToClipboard).toHaveBeenCalledWith("feat/login-fix");
  });

  it("renders no branch row when the card has no branch_name", async () => {
    renderSheet(makeCard({ branch_name: null }));
    await userEvent.click(await screen.findByRole("tab", { name: "Execution" }));
    expect(screen.queryByLabelText("Copy branch name")).toBeNull();
  });
});

describe("CardDetailSheet — linked notes", () => {
  const sessionNote: Note = {
    id: "note-s",
    workspace_id: "ws-1",
    board_id: "board-1",
    card_id: "card-1",
    title: "Session handoff",
    content: "<p>Picked up over MCP.</p>",
    pinned: false,
    kind: "user_note",
    failure_class: null,
    findings: null,
    source_execution_id: null,
    created_by: "u1",
    created_at: "2026-04-02T00:00:00Z",
    updated_at: "2026-04-02T00:00:00Z",
  };

  it("lists linked notes in a card-level section, not under Runner activity", async () => {
    useNotesMock.mockReturnValue({ data: [sessionNote] });
    renderSheet(makeCard());
    await userEvent.click(await screen.findByRole("tab", { name: "Related" }));

    expect(screen.getByText("Linked notes")).toBeInTheDocument();
    const noteLink = screen.getByText("Session handoff");
    expect(noteLink.closest('[role="tabpanel"]')).toBe(screen.getByRole("tabpanel", { name: "Related" }));
    expect(screen.queryByText("Review & platform notes")).toBeNull();
  });

  it("states the empty case without attributing notes to a runner", async () => {
    renderSheet(makeCard());
    await userEvent.click(await screen.findByRole("tab", { name: "Related" }));
    expect(screen.getByText("No notes linked to this card.")).toBeInTheDocument();
    expect(screen.queryByText(/runner-authored/i)).toBeNull();
  });
});

describe("CardDetailSheet — accessibility", () => {
  beforeEach(() => {
    useExecutionsMock.mockReturnValue({ data: [] as Execution[] });
    useNotesMock.mockReturnValue({ data: [] as Note[] });
  });

  it("remove-participant icon button exposes an accessible name", () => {
    const card = makeCard({ participants: [makeParticipant()] });
    const { baseElement } = renderSheet(card);
    const removeButtons = baseElement.querySelectorAll(
      'button[aria-label="Remove participant"]',
    );
    expect(removeButtons.length).toBeGreaterThan(0);
  });

  it("add-participant icon button exposes an accessible name", () => {
    const { baseElement } = renderSheet(makeCard());
    const addButtons = baseElement.querySelectorAll(
      'button[aria-label="Add participant"]',
    );
    expect(addButtons.length).toBeGreaterThan(0);
  });

  it("associates the title input with its label", () => {
    renderSheet(makeCard());
    // Scoped to a control: SheetContent carries aria-labelledby, so an
    // unscoped label query can match the sheet container itself.
    expect(
      screen.getByLabelText(/title/i, { selector: "input, textarea" }),
    ).toBeInTheDocument();
  });
});
