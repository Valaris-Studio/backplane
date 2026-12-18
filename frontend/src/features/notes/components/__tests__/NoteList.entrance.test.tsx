// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import type { NoteSummary } from "@/types/note";

// The redesign removed staggered entrances: notes are on screen the moment the
// list renders, and nothing moves on its own. Observed through the animation
// module, which is where the old entrance ran.
const staggerChildren = vi.fn();
const scaleIn = vi.fn();
vi.mock("@/lib/animations", async () => {
  const actual = await vi.importActual<typeof import("@/lib/animations")>("@/lib/animations");
  return {
    ...actual,
    staggerChildren: (...args: unknown[]) => staggerChildren(...args),
    scaleIn: (...args: unknown[]) => scaleIn(...args),
  };
});

function makeNote(id: string, title: string): NoteSummary {
  return {
    id,
    workspace_id: "ws-1",
    board_id: null,
    card_id: null,
    title,
    preview: "",
    pinned: false,
    kind: "user_note",
    failure_class: null,
    findings: null,
    source_execution_id: null,
    created_by: "u1",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  };
}

let notes: NoteSummary[] = [];

vi.mock("../../api/use-notes", () => ({
  useCreateNote: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateNote: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteNote: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("../../api/use-notes-list", () => ({
  useNotesList: () => ({
    items: notes,
    totalCount: notes.length,
    isLoading: false,
    isFetching: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
  }),
}));
vi.mock("@/features/members/api/use-members", () => ({
  useMembers: () => ({ data: [{ user_id: "u1", name: "Ana Torres", email: "ana@acme.dev" }] }),
}));
vi.mock("@/components/shared/RichTextEditor", () => ({
  RichTextEditor: () => null,
}));

import { NoteList } from "../NoteList";

beforeEach(() => {
  window.localStorage.clear();
  staggerChildren.mockClear();
  scaleIn.mockClear();
});

describe("NoteList as rows", () => {
  it("lists notes as rows by default, each a link to the note's address with its author beside it", () => {
    notes = [makeNote("n1", "Alpha"), makeNote("n2", "Beta")];

    renderWithProviders(<NoteList slug="acme" />);

    const list = screen.getByRole("list");
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(within(rows[0]!).getByRole("link", { name: "Alpha" })).toHaveAttribute("href", "/acme/notes?note=n1");
    expect(rows[0]).toHaveTextContent("Ana Torres");
  });

  it("keeps the grid view one toggle away", async () => {
    notes = [makeNote("n1", "Alpha")];
    const user = userEvent.setup();

    renderWithProviders(<NoteList slug="acme" />);
    await user.click(screen.getByRole("button", { name: /grid/i }));

    expect(screen.queryByRole("list")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Alpha" })).toBeInTheDocument();
  });

  it("runs no entrance animation on first render, on a new page, or in the grid", async () => {
    notes = [makeNote("n1", "Alpha")];
    const user = userEvent.setup();
    const { rerender } = renderWithProviders(<NoteList slug="acme" />);

    notes = [...notes, makeNote("n2", "Beta")];
    rerender(<NoteList slug="acme" />);
    await waitFor(() => expect(screen.getByText("Beta")).toBeInTheDocument());
    await user.click(screen.getByRole("button", { name: /grid/i }));

    expect(staggerChildren).not.toHaveBeenCalled();
    expect(scaleIn).not.toHaveBeenCalled();
  });

  it("offers to clear the filters when they match nothing", async () => {
    notes = [makeNote("n1", "Alpha")];
    const user = userEvent.setup();
    const { rerender } = renderWithProviders(<NoteList slug="acme" />);

    await user.click(screen.getByRole("button", { name: /pinned only/i }));
    notes = [];
    rerender(<NoteList slug="acme" />);

    expect(await screen.findByText(/no items match/i)).toBeInTheDocument();
    notes = [makeNote("n1", "Alpha")];
    const clearButtons = screen.getAllByRole("button", { name: /^clear$/i });
    await user.click(clearButtons.at(-1)!);
    expect(screen.getByRole("button", { name: /pinned only/i })).toHaveAttribute("aria-pressed", "false");
    expect(screen.getByText("Alpha")).toBeInTheDocument();
  });
});
