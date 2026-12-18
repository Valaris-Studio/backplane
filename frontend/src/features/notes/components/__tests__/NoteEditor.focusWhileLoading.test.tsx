// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useEffect, useState } from "react";
import { describe, it, expect, vi } from "vitest";
import { act, renderWithProviders, screen, userEvent } from "@/test/test-utils";
import type { Note } from "@/types/note";

vi.mock("../../api/use-notes", () => ({
  useUpdateNote: () => ({ mutate: vi.fn(), isPending: false }),
  useDeleteNote: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("@/features/members/api/use-members", () => ({ useMembers: () => ({ data: [] }) }));
vi.mock("@/features/kanban/api/use-boards", () => ({ useBoard: () => ({ data: undefined }) }));

// The real editor is lazy and mounts its field after the mode flips; this stand-in
// does the same, on a signal the test controls.
let mountEditorField: () => void = () => {};
vi.mock("@/components/shared/RichTextEditor", () => ({
  RichTextEditor: ({ content }: { content: string }) => {
    const [ready, setReady] = useState(false);
    useEffect(() => {
      mountEditorField = () => setReady(true);
    }, []);
    return ready ? <textarea data-testid="rte" defaultValue={content} /> : null;
  },
}));

import { NoteEditor } from "../NoteEditor";

const note = {
  id: "note-1",
  workspace_id: "ws-1",
  board_id: null,
  card_id: null,
  title: "Retro",
  content: "<p>Body</p>",
  pinned: false,
  kind: "user_note",
  failure_class: null,
  findings: null,
  source_execution_id: null,
  created_by: "u1",
  created_at: "2026-04-01T00:00:00Z",
  updated_at: "2026-04-01T00:00:00Z",
} as Note;

function editButton() {
  return screen.getAllByText(/^edit$/i).map((el) => el.closest("button")).find(Boolean) as HTMLButtonElement;
}

describe("NoteEditor focus while the editor loads", () => {
  it("lands in the body once the editor's field exists", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<NoteEditor note={note} slug="acme" open onOpenChange={() => {}} />);

    await user.click(editButton());
    // Async act: the field is found by a MutationObserver, whose callback runs as a microtask.
    await act(async () => mountEditorField());

    expect(screen.getByTestId("rte")).toHaveFocus();
  });

  it("does not take focus back from the title the person moved to before the field appeared", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<NoteEditor note={note} slug="acme" open onOpenChange={() => {}} />);

    await user.click(editButton());
    const title = screen.getByDisplayValue("Retro");
    title.focus();
    await act(async () => mountEditorField());

    expect(screen.getByTestId("rte")).toBeInTheDocument();
    expect(title).toHaveFocus();
  });
});
