// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";
import type { Note, NoteSummary } from "@/types/note";

// The one switch for how a note opens. Flipped here to "edit", as the owner may flip it.
vi.mock("../../lib/note-view-mode", () => ({ DEFAULT_NOTE_VIEW_MODE: "edit" }));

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
const detail = { ...summary, content: "<p>Body</p>" } as Note;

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
  useNote: (_slug: string, noteId?: string) => ({ data: noteId ? detail : undefined }),
}));
vi.mock("@/features/members/api/use-members", () => ({ useMembers: () => ({ data: [] }) }));
vi.mock("@/components/shared/RichTextEditor", () => ({
  RichTextEditor: ({ content }: { content: string }) => <textarea data-testid="rte" defaultValue={content} />,
}));

import { NoteList } from "../NoteList";

describe("NoteList open mode", () => {
  it("opens a clicked note in the mode the single DEFAULT_NOTE_VIEW_MODE switch names", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<NoteList slug="acme" />);

    await user.click(screen.getByText("Retro"));

    expect(await screen.findByDisplayValue("Retro")).toBeInTheDocument();
    expect(screen.getByTestId("rte")).toBeInTheDocument();
  });
});
