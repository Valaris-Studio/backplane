// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { Route, Routes, useLocation } from "react-router-dom";
import { act, renderWithProviders, screen, userEvent, waitFor } from "@/test/test-utils";
import { ApiError } from "@/lib/api-error";
import type { Note, NoteSummary } from "@/types/note";

function makeNote(id: string, title: string): Note {
  return {
    id,
    workspace_id: "ws-1",
    board_id: null,
    card_id: null,
    title,
    content: "",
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

function makeSummary(id: string, title: string): NoteSummary {
  const note: Record<string, unknown> = { ...makeNote(id, title) };
  delete note.content;
  return { ...note, preview: "" } as NoteSummary;
}

const notes = [makeSummary("n1", "First note"), makeSummary("n2", "Second note")];

// The deep link resolves through the DETAIL endpoint, not through the loaded
// page — with the list paginated, the target is often on a page nobody fetched.
// A known id answers with the note; anything else 404s, which the list reports
// as unavailable while keeping the link.
const detailQuery = vi.fn((_slug: string, noteId?: string, _boardId?: string) => {
  if (!noteId) return { data: undefined, isFetching: false, isError: false };
  const found = notes.find((n) => n.id === noteId);
  return found
    ? { data: makeNote(found.id, found.title), isFetching: false, isError: false }
    : { data: undefined, isFetching: false, isError: true, error: new ApiError("Not found", 404) };
});

vi.mock("../../api/use-note-detail", () => ({
  useNote: (...args: [string, string | undefined, string?]) => detailQuery(...args),
}));
const create = vi.fn();
vi.mock("../../api/use-notes", () => ({
  useCreateNote: () => ({ mutate: create, isPending: false }),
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
  useMembers: () => ({ data: [] }),
}));
vi.mock("@/features/kanban/api/use-boards", () => ({
  useBoard: () => ({ data: undefined }),
}));
vi.mock("@/components/shared/RichTextEditor", () => ({
  RichTextEditor: () => null,
}));
vi.mock("@/lib/clipboard", () => ({
  copyTextToClipboard: vi.fn().mockResolvedValue(true),
}));

import { NoteList } from "../NoteList";

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

function renderList(initialEntry: string) {
  return renderWithProviders(
    <Routes>
      <Route
        path="/:slug/notes"
        element={
          <>
            <NoteList slug="acme" />
            <LocationProbe />
          </>
        }
      />
    </Routes>,
    { routerProps: { initialEntries: [initialEntry] } },
  );
}

describe("NoteList — ?note= deep-linking", () => {
  it.each(["Create", "Create & close"])("respects %s for a workspace note", async (action) => {
    create.mockReset();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderList("/acme/notes");
    await user.click(screen.getByText(/^new note$/i, { selector: "button" }));
    await user.type(screen.getByPlaceholderText("Note title"), "Second note");
    await user.click(screen.getByText(action, { selector: "button", exact: true }));
    expect(create).toHaveBeenCalledOnce();
    act(() => create.mock.calls[0]![1].onSuccess(makeNote("n2", "Second note")));
    if (action === "Create") {
      expect(await screen.findByDisplayValue("Second note")).toBeInTheDocument();
      expect(screen.getByTestId("location")).toHaveTextContent("/acme/notes?note=n2");
      expect(screen.queryByText("Request a decision", { selector: "button" })).not.toBeInTheDocument();
    } else {
      expect(screen.queryByDisplayValue("Second note")).not.toBeInTheDocument();
      expect(screen.getByTestId("location")).toHaveTextContent(/^\/acme\/notes$/);
    }
  });

  it("opens the referenced note for reading from a ?note= param", async () => {
    renderList("/acme/notes?note=n2");
    expect(await screen.findByText("Second note", { selector: "h2" })).toBeInTheDocument();
  });

  it("clears the ?note= param when the editor sheet closes", async () => {
    renderList("/acme/notes?note=n2");
    await screen.findByText("Second note", { selector: "h2" });

    // Match the close control by its label text, not by role: the sheet's GSAP
    // entrance holds the panel at `visibility: hidden`, which drops it out of
    // the accessibility tree for as long as the tween runs (same reason the
    // NoteEditor suites reach this button through getAllByText).
    const closeButton = screen.getAllByText("Close")[0]?.closest("button");
    if (!closeButton) throw new Error("Close label not inside a button");
    await userEvent.click(closeButton);

    await waitFor(() => {
      expect(screen.getByTestId("location")).toHaveTextContent(
        /\/acme\/notes$/,
      );
    });
  });

  it("keeps a ?note= the detail endpoint cannot resolve, states it is unavailable, and keeps the editor closed", async () => {
    renderList("/acme/notes?note=ghost-note");
    expect(
      await screen.findByText("This note is unavailable or you no longer have access."),
    ).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent(
      /\/acme\/notes\?note=ghost-note$/,
    );
    // The shared no-access shape: a heading naming it, the sentence, and the way back.
    expect(screen.getByRole("heading", { level: 2, name: "Note unavailable" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Back to notes" })).toBeInTheDocument();
    expect(screen.queryByText("First note", { selector: "h2" })).not.toBeInTheDocument();
    expect(screen.queryByText("Second note", { selector: "h2" })).not.toBeInTheDocument();
  });
});
