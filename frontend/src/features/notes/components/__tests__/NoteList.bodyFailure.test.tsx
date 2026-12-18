// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, userEvent, waitFor } from "@/test/test-utils";
import { ApiError } from "@/lib/api-error";
import type { NoteSummary } from "@/types/note";

// A note opened from the list whose text request fails must say so and offer a way
// out, never sit on "Loading the note…".

const summary: NoteSummary = {
  id: "n1",
  workspace_id: "ws-1",
  board_id: null,
  card_id: null,
  title: "Retro",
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

const refetch = vi.fn();
let detailError: unknown = null;

vi.mock("../../api/use-notes", () => ({
  useCreateNote: () => ({ mutate: vi.fn(), isPending: false }),
  useUpdateNote: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteNote: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("../../api/use-notes-list", () => ({
  useNotesList: () => ({
    items: [summary],
    totalCount: 1,
    isLoading: false,
    isFetching: false,
    hasNextPage: false,
    isFetchingNextPage: false,
    fetchNextPage: vi.fn(),
  }),
}));
vi.mock("../../api/use-note-detail", () => ({
  useNote: (_slug: string, noteId?: string) => ({ data: undefined, error: noteId ? detailError : null, refetch }),
}));
vi.mock("@/features/members/api/use-members", () => ({ useMembers: () => ({ data: [] }) }));
vi.mock("@/components/shared/RichTextEditor", () => ({ RichTextEditor: () => null }));

import { NoteList } from "../NoteList";

async function openRetro() {
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  renderWithProviders(<NoteList slug="acme" />);
  await user.click(screen.getByText("Retro"));
  return user;
}

beforeEach(() => refetch.mockReset());

describe("NoteList: a note whose text fails to load", () => {
  it("says the text could not be loaded and retries on request, instead of loading forever", async () => {
    detailError = new ApiError("Server error", 500);
    const user = await openRetro();

    // The shared error shape: an alert with a heading naming what failed, the sentence, Retry.
    const failure = (await screen.findByText(/text of this note could not be loaded/i)).closest('[role="alert"]')!;
    expect(failure.querySelector("h2")).toHaveTextContent("The note did not load");
    expect(screen.queryByText(/loading the note/i)).not.toBeInTheDocument();
    await user.click(screen.getByText("Try again", { selector: "button" }));
    expect(refetch).toHaveBeenCalled();
  });

  it("says a note that is gone no longer exists and offers to close it", async () => {
    detailError = new ApiError("Not found", 404);
    const user = await openRetro();

    // No access is the default shape: a heading, the sentence and a way back, no alert.
    const missing = (await screen.findByText(/no longer exists/i)).closest("section")!;
    expect(missing.querySelector("h2")).toHaveTextContent("Note unavailable");
    expect(missing).not.toHaveAttribute("role", "alert");
    expect(screen.queryByText(/loading the note/i)).not.toBeInTheDocument();
    const close = screen.getAllByText("Close", { selector: "button" }).at(-1)!;
    await user.click(close);
    await waitFor(() => expect(screen.queryByText(/no longer exists/i)).not.toBeInTheDocument());
  });
});
