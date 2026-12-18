// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent } from "@testing-library/react";
import { Route, Routes } from "react-router-dom";
import { act, renderWithProviders, screen, stubReducedMotion, waitFor, within } from "@/test/test-utils";
import { copyTextToClipboard } from "@/lib/clipboard";
import { WebSocketContext } from "@/providers/WebSocketProvider";
import { WorkspaceNotesPage } from "@/pages/WorkspaceNotesPage";
import { BoardNotesPage } from "@/pages/kanban/BoardNotesPage";
import {
  BOARD, OWNER, SLUG, clearHistoryFixtures, deferred, expectReadOnly, makeNote, mountHistory, openHistory,
  prepareHistoryFixture, revision, selectRevision, settled,
} from "./note-history-fixtures";

vi.mock("@/lib/clipboard", () => ({ copyTextToClipboard: vi.fn().mockResolvedValue(true) }));
vi.mock("@/components/shared/RichTextEditor", () => ({
  RichTextEditor: ({ content, onChange }: { content: string; onChange: (value: string) => void }) => (
    <textarea aria-label="Note content editor" value={content} onChange={(event) => onChange(event.target.value)} />
  ),
}));

beforeEach(() => {
  stubReducedMotion(true);
  vi.mocked(copyTextToClipboard).mockClear();
});
afterEach(() => {
  cleanup();
  clearHistoryFixtures();
  stubReducedMotion(false);
});

const boardUuid = "9a1bd893-f053-4013-b6c4-ea167fe55e8c";
const boardSlug = "release-engineering";
const noteUuid = "66e79e3f-8fda-4b1f-aac7-03fddea283a7";
const boardEntries = [
  { entry: "board slug", routeBoard: boardSlug },
  { entry: "workspace", routeBoard: null },
  { entry: "board UUID", routeBoard: boardUuid },
];

function mountRecipient(
  boardId: string | null, revisionQuery: string, options: {
    latest?: number; status?: number; ownerBoard?: string;
    meStatus?: number; currentStatus?: number; currentGate?: ReturnType<typeof deferred>; routeNote?: string;
  } = {},
) {
  const latest = options.latest ?? 3;
  const revisions = Array.from({ length: latest }, (_, index) => revision(latest - index));
  const note = makeNote({ id: noteUuid, board_id: options.ownerBoard ?? boardId, history_revision: latest, revision_digest: revisions[0]!.revision_digest,
    content: revisions[0]!.snapshot.content, title: revisions[0]!.snapshot.title });
  const fixture = prepareHistoryFixture({ note, revisions, boardSlug: options.ownerBoard ? boardSlug : undefined, meStatus: options.meStatus, validateNoteId: true });
  fixture.state.currentGate = options.currentGate ?? null;
  fixture.state.currentStatus = options.currentStatus ?? 200;
  fixture.state.detailStatus = options.status ?? 200;
  fixture.state.compareStatus = options.status ?? 200;
  const path = boardId ? `/${SLUG}/boards/${boardId}/notes` : `/${SLUG}/notes`;
  renderWithProviders(
    <WebSocketContext.Provider value={fixture.socket}>
      <Routes>
        <Route path="/:slug/boards/:boardId/notes" element={<BoardNotesPage />} />
        <Route path="/:slug/notes" element={<WorkspaceNotesPage />} />
      </Routes>
    </WebSocketContext.Provider>,
    { queryClient: fixture.client, routerProps: { initialEntries: [`${path}?note=${options.routeNote ?? note.id}&${revisionQuery}`] } },
  );
  return fixture;
}

describe("links to saved note revisions", () => {
  it.each([null, BOARD])("copies the selected saved revision at its note's scope (%s)", async (boardId) => {
    const note = makeNote({ board_id: boardId });
    const { state } = mountHistory({ note });
    const editor = screen.getByRole("textbox", { name: "Note content editor" });
    fireEvent.change(editor, { target: { value: "Unsaved working copy" } });
    const { dialog } = await openHistory();
    await selectRevision(dialog, 2);
    expect(await within(dialog).findByText("Saved revision 2 body")).toBeVisible();
    fireEvent.click(within(dialog).getByRole("button", { name: /copy.*link.*revision|copy.*revision.*link/i }));
    const path = boardId ? `/${SLUG}/boards/${boardId}/notes` : `/${SLUG}/notes`;
    await waitFor(() => expect(copyTextToClipboard).toHaveBeenCalledTimes(1));
    const url = new URL(vi.mocked(copyTextToClipboard).mock.calls[0]![0]);
    expect(url.origin).toBe(window.location.origin);
    expect(url.pathname).toBe(path);
    expect(Object.fromEntries(url.searchParams)).toEqual({ note: note.id, revision: "2" });
    expect(editor).toHaveValue("Unsaved working copy");
    expectReadOnly(state);
  });

  it.each([null, BOARD])("opens an old revision outside the first history page and compares only on request (%s)", async (boardId) => {
    const { state } = mountRecipient(boardId, "revision=2", { latest: 53 });
    expect(await screen.findByText("Saved revision 2 body")).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Note content editor" })).not.toBeInTheDocument();
    expect(screen.queryByText("Saved revision 53 body")).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /current saved|compare.*(?:current|latest)/i }));
    expect(await screen.findByText("Saved revision 53 body")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /copy.*revision 2\b/i }));
    await waitFor(() => expect(copyTextToClipboard).toHaveBeenCalledTimes(1));
    const url = new URL(vi.mocked(copyTextToClipboard).mock.calls[0]![0]);
    expect(url.searchParams.get("revision")).toBe("2");
    expectReadOnly(state);
  });

  it("keeps the previous comparison visible until the reader selects the refreshed current revision", async () => {
    const { socket, state, note } = mountRecipient(null, "revision=2");
    fireEvent.click(await screen.findByRole("button", { name: /current saved.*revision 3/i }));
    expect(await screen.findByRole("heading", { name: /after.*revision 3/i })).toBeVisible();
    const latest = revision(4);
    state.revisions = [latest, ...state.revisions];
    state.savedNote = { ...note, history_revision: 4, revision_digest: latest.revision_digest,
      title: latest.snapshot.title, content: latest.snapshot.content };
    act(() => socket.emit("activity.note.updated", note.id));
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    const current = await screen.findByRole("button", { name: /current saved.*revision 4/i });
    expect(screen.getByRole("heading", { name: /before.*revision 2/i })).toBeVisible();
    expect(screen.getByRole("heading", { name: /after.*revision 3/i })).toBeVisible();
    expect(current).toHaveAttribute("aria-pressed", "false");
    fireEvent.click(current);
    expect(await screen.findByRole("heading", { name: /after.*revision 4/i })).toBeVisible();
    expect(screen.getByRole("heading", { name: /before.*revision 2/i })).toBeVisible();
    expect(current).toHaveAttribute("aria-pressed", "true");
    expectReadOnly(state);
  });

  it.each([
    { query: "revision=2abc", status: 200 },
    { query: "revision=99", status: 404 },
    { query: "revision=2", status: 403 },
  ])("reports an unavailable revision without opening the current editor ($query, $status)", async ({ query, status }) => {
    mountRecipient(null, query, { status });
    expect((await screen.findAllByText(/unavailable|no longer have access|no longer available/i))[0]).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Note content editor" })).not.toBeInTheDocument();
    expect(screen.queryByText("Saved revision 3 body")).not.toBeInTheDocument();
  });

  it.each(boardEntries)("copies a board-owned revision from the $entry entry using its stable board ID", async ({ routeBoard }) => {
    const { state, note } = mountRecipient(routeBoard, "revision=2", { ownerBoard: boardUuid });
    expect(await screen.findByText("Saved revision 2 body")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /copy.*link.*revision|copy.*revision.*link/i }));
    await waitFor(() => expect(copyTextToClipboard).toHaveBeenCalledTimes(1));
    const url = new URL(vi.mocked(copyTextToClipboard).mock.calls[0]![0]);
    expect(url.pathname).toBe(`/${SLUG}/boards/${boardUuid}/notes`);
    expect(Object.fromEntries(url.searchParams)).toEqual({ note: note.id, revision: "2" });
    expectReadOnly(state);
  });

  describe.each(boardEntries)("board-owned revision opened from $entry", ({ routeBoard }) => {
    it.each(["note", "board"])("withdraws the saved body when its %s is deleted", async (entity) => {
      const { socket, state, client, note } = mountRecipient(routeBoard, "revision=2", { ownerBoard: boardUuid });
      expect(await screen.findByText("Saved revision 2 body")).toBeVisible();
      await settled(client);
      state.currentStatus = state.listStatus = state.detailStatus = state.compareStatus = 404;
      act(() => socket.emit(`activity.${entity}.deleted`, entity === "note" ? note.id : boardUuid));
      await waitFor(() => expect(screen.queryByText("Saved revision 2 body")).not.toBeInTheDocument());
      expect((await screen.findAllByText(/unavailable|no longer have access|no longer available/i))[0]).toBeVisible();
      expect(screen.queryByRole("textbox", { name: "Note content editor" })).not.toBeInTheDocument();
      expectReadOnly(state);
    });
  });

  it.each([
    { failing: "viewer", options: { meStatus: 503 } },
    { failing: "note", options: { currentStatus: 503 } },
  ])("lets the reader retry a temporary $failing lookup failure", async ({ options }) => {
    const { state } = mountRecipient(null, "revision=2", { ownerBoard: boardUuid, ...options });
    const retry = await screen.findByRole("button", { name: /retry|try again/i });
    expect(screen.queryByText("Saved revision 2 body")).not.toBeInTheDocument();
    expect(screen.queryByText(/no longer have access|no longer available/i)).not.toBeInTheDocument();
    state.meStatus = 200;
    state.currentStatus = 200;
    fireEvent.click(retry);
    expect(await screen.findByText("Saved revision 2 body")).toBeVisible();
    fireEvent.click(screen.getByRole("button", { name: /copy.*link.*revision|copy.*revision.*link/i }));
    await waitFor(() => expect(copyTextToClipboard).toHaveBeenCalledTimes(1));
    const url = new URL(vi.mocked(copyTextToClipboard).mock.calls[0]![0]);
    expect(url.pathname).toBe(`/${SLUG}/boards/${boardUuid}/notes`);
    expect(url.searchParams.get("revision")).toBe("2");
    expectReadOnly(state);
  });

  describe.each([noteUuid.toUpperCase(), noteUuid.replaceAll("-", "")])("note ID spelling %s", (routeNote) => {
    it("copies the canonical ID returned by the note API", async () => {
      const { state } = mountRecipient(null, "revision=2", { routeNote });
      expect(await screen.findByText("Saved revision 2 body")).toBeVisible();
      fireEvent.click(screen.getByRole("button", { name: /copy.*link.*revision|copy.*revision.*link/i }));
      await waitFor(() => expect(copyTextToClipboard).toHaveBeenCalledTimes(1));
      const url = new URL(vi.mocked(copyTextToClipboard).mock.calls[0]![0]);
      expect(Object.fromEntries(url.searchParams)).toEqual({ note: noteUuid, revision: "2" });
      expectReadOnly(state);
    });

    it("withdraws the linked revision on deletion of the canonical note ID", async () => {
      const { state, socket, client } = mountRecipient(null, "revision=2", { routeNote });
      expect(await screen.findByText("Saved revision 2 body")).toBeVisible();
      await settled(client);
      state.currentStatus = state.listStatus = state.detailStatus = state.compareStatus = 404;
      act(() => socket.emit("activity.note.deleted", noteUuid));
      expect((await screen.findAllByText(/unavailable|no longer have access|no longer available/i))[0]).toBeVisible();
      expect(screen.queryByText("Saved revision 2 body")).not.toBeInTheDocument();
      expectReadOnly(state);
    });
  });

  it("reports a malformed note ID as unavailable", async () => {
    mountRecipient(null, "revision=2", { routeNote: "not-a-uuid" });
    expect((await screen.findAllByText(/unavailable|no longer have access|no longer available/i))[0]).toBeVisible();
    expect(screen.queryByRole("button", { name: /retry|try again/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Note content editor" })).not.toBeInTheDocument();
  });

  it("shows an unavailable revision when the viewer lookup denies access", async () => {
    const { state } = mountRecipient(null, "revision=2", { meStatus: 403 });
    expect((await screen.findAllByText(/unavailable|no longer have access|no longer available/i))[0]).toBeVisible();
    expect(screen.queryByRole("button", { name: /retry|try again/i })).not.toBeInTheDocument();
    expect(screen.queryByText("Saved revision 2 body")).not.toBeInTheDocument();
    expectReadOnly(state);
  });

  it.each([
    { deleted: "owning board", deletedId: boardUuid },
    { deleted: "an unrelated board", deletedId: "7b3b2d31-4a19-43cd-92c7-98156fb207a8" },
  ])("honors a deletion of $deleted while waiting for the linked note's scope", async ({ deletedId }) => {
    const currentGate = deferred();
    const { state, socket } = mountRecipient(null, "revision=2", { ownerBoard: boardUuid, currentGate });
    await waitFor(() => expect(state.currentRequests.length).toBeGreaterThan(0));
    act(() => socket.emit("activity.board.deleted", deletedId));
    expect(screen.queryByText("Saved revision 2 body")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /copy.*link.*revision|copy.*revision.*link/i })).not.toBeInTheDocument();
    await act(async () => currentGate.release());
    if (deletedId === boardUuid) {
      expect((await screen.findAllByText(/unavailable|no longer have access|no longer available/i))[0]).toBeVisible();
      expect(screen.queryByText("Saved revision 2 body")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: /copy.*link.*revision|copy.*revision.*link/i })).not.toBeInTheDocument();
    } else {
      expect(await screen.findByText("Saved revision 2 body")).toBeVisible();
    }
    expectReadOnly(state);
  });

  it("removes a linked revision's content if the reader loses access while it is open", async () => {
    const { socket, state, client } = mountRecipient(BOARD, "revision=2");
    expect(await screen.findByText("Saved revision 2 body")).toBeVisible();
    await settled(client);
    state.currentStatus = 403;
    state.detailStatus = 403;
    state.compareStatus = 403;
    state.listStatus = 403;
    act(() => socket.emit("activity.member.removed_member", OWNER.id));
    await waitFor(() => expect(screen.queryByText("Saved revision 2 body")).not.toBeInTheDocument());
    expect((await screen.findAllByText(/unavailable|no longer have access|no longer available/i))[0]).toBeVisible();
    expect(screen.queryByRole("textbox", { name: "Note content editor" })).not.toBeInTheDocument();
  });
});
