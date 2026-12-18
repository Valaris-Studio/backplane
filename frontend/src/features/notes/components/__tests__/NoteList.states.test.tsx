// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderWithProviders, screen, userEvent, waitFor } from "@/test/test-utils";
import type { NoteSummary } from "@/types/note";

// The list's loading, failure, empty and search states go through the shared shapes
// (ENCARGO 28), and a search says how many notes it left once typing pauses (F24).
const listHook = vi.fn();
const refetch = vi.fn();

vi.mock("../../api/use-notes-list", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useNotesList: (...args: unknown[]) => listHook(...args),
}));
vi.mock("@/features/members/api/use-members", () => ({ useMembers: () => ({ data: [] }) }));
vi.mock("@/components/shared/RichTextEditor", () => ({ RichTextEditor: () => null }));

import { NoteList } from "../NoteList";

function summary(id: string): NoteSummary {
  return {
    id, workspace_id: "ws-1", board_id: null, card_id: null, title: `Note ${id}`, preview: "", pinned: false,
    kind: "user_note", failure_class: null, findings: null, source_execution_id: null, created_by: "u1",
    created_at: "2026-04-01T00:00:00Z", updated_at: "2026-04-01T00:00:00Z",
  };
}

function stubList(overrides: Record<string, unknown> = {}) {
  listHook.mockReturnValue({
    items: [summary("n1"), summary("n2"), summary("n3")], totalCount: 3, isLoading: false, isFetching: false,
    isPlaceholderData: false, isError: false, hasNextPage: false, isFetchingNextPage: false, fetchNextPage: vi.fn(),
    refetch, ...overrides,
  });
}

beforeEach(() => {
  listHook.mockReset();
  refetch.mockReset();
  window.localStorage.clear();
  stubList();
});

describe("NoteList states", () => {
  it("holds the list's place while loading and says what is loading after two seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      stubList({ items: [], totalCount: 0, isLoading: true });
      renderWithProviders(<NoteList slug="acme" />);

      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(screen.queryByText("Loading notes…")).not.toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByText("Loading notes…")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says the list did not load and retries, instead of claiming there are no notes", async () => {
    const user = userEvent.setup();
    stubList({ items: [], totalCount: 0, isError: true });
    renderWithProviders(<NoteList slug="acme" />);

    const failure = screen.getByRole("alert");
    expect(screen.getByRole("heading", { level: 2, name: "Notes did not load" })).toBeInTheDocument();
    expect(screen.queryByText("No notes yet")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalled();
    expect(failure).toBeInTheDocument();
  });

  it("names what is missing when the workspace has no notes, leaving the page's one primary in the header", () => {
    stubList({ items: [], totalCount: 0 });
    renderWithProviders(<NoteList slug="acme" />);

    expect(screen.getByRole("heading", { level: 2, name: "No notes yet" })).toBeInTheDocument();
    const create = screen.getAllByRole("button", { name: /new note/i });
    expect(create).toHaveLength(2);
    expect(create[1]).toHaveClass("border-control");
  });

  it("announces how many notes a search leaves once typing pauses, and clears while typing", async () => {
    const user = userEvent.setup();
    renderWithProviders(<NoteList slug="acme" />);
    const status = screen.getByTestId("note-list-result-status");
    expect(status).toHaveTextContent("");

    stubList({ items: [summary("n2")], totalCount: 1 });
    await user.type(screen.getByPlaceholderText(/search notes/i), "plan");
    expect(status).toHaveTextContent("");
    await waitFor(() => expect(status).toHaveTextContent("1 note shown"), { timeout: 4000 });
  });
});
