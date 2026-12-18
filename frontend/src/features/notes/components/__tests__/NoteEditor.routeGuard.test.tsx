// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fireEvent } from "@testing-library/react";
import { useNavigate } from "react-router-dom";
import { act, screen, stubReducedMotion, userEvent } from "@/test/test-utils";
import { renderNavigationRouter } from "@/test/navigation-router";
import type { Note } from "@/types/note";

const update = vi.fn();
vi.mock("../../api/use-notes", () => ({
  useUpdateNote: () => ({ mutate: update, isPending: false }),
  useDeleteNote: () => ({ mutate: vi.fn(), isPending: false }),
}));
vi.mock("../NoteEditorMeta", () => ({ NoteOriginLine: () => null, NoteSignature: () => null, NoteFindings: () => null, NoteLinks: () => null }));
vi.mock("@/features/kanban/components/CompletionContextWarning", () => ({ CompletionContextWarning: () => null }));
vi.mock("@/features/sessions/components/LinkedSessionsSection", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/features/sessions/components/LinkedSessionsSection")>(),
  NoteSessionsSection: () => null,
}));
// The latest body onChange, so a test can call it the way tiptap does: from its own native
// listener, outside React's event handling.
const bodyEditor = vi.hoisted(() => ({ onChange: undefined as ((value: string) => void) | undefined }));
vi.mock("@/components/shared/RichTextEditor", () => ({
  RichTextEditor: ({ content, onChange }: { content: string; onChange: (value: string) => void }) => {
    bodyEditor.onChange = onChange;
    return <textarea aria-label="Note body" value={content} onChange={(event) => onChange(event.target.value)} />;
  },
}));
import { NoteEditor } from "../NoteEditor";

const note: Note = {
  id: "note-1", workspace_id: "workspace-1", board_id: "board-1", card_id: null,
  title: "Saved title", content: "<p>Saved body</p>", pinned: false, kind: "user_note",
  failure_class: null, findings: null, source_execution_id: null, created_by: "owner-1",
  created_at: "2026-10-18T04:00:00Z", updated_at: "2026-10-18T04:00:00Z",
};
const origin = "/acme/boards/board-1/notes?note=note-1&sort=updated";
function EditorRoute() {
  const navigate = useNavigate();
  return <NoteEditor initialMode="edit" note={note} slug="acme" boardId="board-1" open onOpenChange={(open) => { if (!open) void navigate("/acme/boards/board-1/notes"); }} />;
}
function mount(forward = false) {
  return renderNavigationRouter([
    { path: "/acme/boards/board-1/notes", element: <EditorRoute /> },
    { path: "/acme/sessions/session-1", element: <h1>Related evidence</h1> },
  ], { initialEntries: forward ? [origin, "/acme/sessions/session-1"] : ["/acme/sessions/session-1", origin], initialIndex: forward ? 0 : 1 });
}
function edit() {
  fireEvent.change(screen.getByDisplayValue("Saved title"), { target: { value: "Unsaved title" } });
  fireEvent.change(screen.getByRole("textbox", { name: "Note body" }), { target: { value: "<p>Unsaved body</p>" } });
}
beforeEach(() => { update.mockReset(); stubReducedMotion(true); });
afterEach(() => stubReducedMotion(false));

describe("NoteEditor route departure", () => {
  it.each(["Back", "Forward", "route push"])("blocks %s and lets Cancel keep the exact title and body without a write", async (departure) => {
    const { router } = mount(departure === "Forward");
    edit();
    await act(async () => { if (departure === "route push") await router.navigate("/acme/sessions/session-1"); else await router.navigate(departure === "Back" ? -1 : 1); });

    expect(router.state.location.pathname + router.state.location.search).toBe(origin);
    expect(screen.getByTestId("unsaved-changes-prompt")).toBeVisible();
    await userEvent.click(screen.getByTestId("unsaved-changes-keep-editing"));
    expect(screen.getByDisplayValue("Unsaved title")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("<p>Unsaved body</p>");
    expect(update).not.toHaveBeenCalled();
  });

  it("Save waits for success; failure retains edits and a retry can finish the original departure", async () => {
    const { router } = mount();
    edit();
    await act(async () => { await router.navigate("/acme/sessions/session-1"); });
    expect(router.state.location.pathname + router.state.location.search).toBe(origin);
    await userEvent.click(screen.getByTestId("unsaved-changes-save"));
    expect(update).toHaveBeenCalledTimes(1);
    expect(update.mock.calls[0]![0]).toEqual({ noteId: "note-1", title: "Unsaved title", content: "<p>Unsaved body</p>" });
    expect(router.state.location.pathname + router.state.location.search).toBe(origin);

    await act(async () => { update.mock.calls[0]![1]?.onError?.(new Error("save rejected")); });
    expect(screen.getByDisplayValue("Unsaved title")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("<p>Unsaved body</p>");
    expect(router.state.location.pathname + router.state.location.search).toBe(origin);

    await act(async () => { await router.navigate("/acme/sessions/session-1"); });
    await userEvent.click(screen.getByTestId("unsaved-changes-save"));
    expect(update).toHaveBeenCalledTimes(2);
    await act(async () => { update.mock.calls[1]![1].onSuccess({ ...note, title: "Unsaved title" }); });
    expect(router.state.location.pathname).toBe("/acme/sessions/session-1");
  });

  it("Discard completes the blocked POP and Forward reopens the saved note without a write", async () => {
    const { router } = mount();
    edit();
    await act(async () => { await router.navigate(-1); });
    expect(router.state.location.pathname + router.state.location.search).toBe(origin);
    await userEvent.click(screen.getByTestId("unsaved-changes-discard"));
    expect(router.state.location.pathname).toBe("/acme/sessions/session-1");
    expect(router.state.historyAction).toBe("POP");
    await act(async () => { await router.navigate(1); });
    expect(screen.getByDisplayValue("Saved title")).toBeVisible();
    expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("<p>Saved body</p>");
    expect(update).not.toHaveBeenCalled();
  });

  it("warns on reload while dirty without serializing note text", () => {
    mount();
    edit();
    const event = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(JSON.stringify(window.history.state)).not.toContain("Unsaved");
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain("Unsaved");
    expect(update).not.toHaveBeenCalled();
  });

  describe("after the note opens for reading and Edit turns it into the editor", () => {
    function ReaderRoute() {
      const navigate = useNavigate();
      return <NoteEditor note={note} slug="acme" boardId="board-1" open onOpenChange={(open) => { if (!open) void navigate("/acme/boards/board-1/notes"); }} />;
    }
    function mountReader() {
      return renderNavigationRouter([
        { path: "/acme/boards/board-1/notes", element: <ReaderRoute /> },
        { path: "/acme/sessions/session-1", element: <h1>Related evidence</h1> },
      ], { initialEntries: ["/acme/sessions/session-1", origin], initialIndex: 1 });
    }
    // Edit, type, and leave in the same tick: no timer is advanced and nothing is awaited between them.
    function editRightAway() {
      fireEvent.click(screen.getByRole("button", { name: /^edit$/i, hidden: true }));
      edit();
    }

    it.each([
      ["Back", -1],
      ["the rail or the go-to palette (a route push)", "/acme/sessions/session-1"],
      ["opening another note", "/acme/boards/board-1/notes?note=note-2"],
    ] as const)("asks before %s, keeping the edit", async (_exit, destination) => {
      const { router } = mountReader();
      editRightAway();
      await act(async () => { if (typeof destination === "number") await router.navigate(destination); else await router.navigate(destination); });

      expect(router.state.location.pathname + router.state.location.search).toBe(origin);
      expect(screen.getByTestId("unsaved-changes-prompt")).toBeVisible();
      await userEvent.click(screen.getByTestId("unsaved-changes-keep-editing"));
      expect(screen.getByDisplayValue("Unsaved title")).toBeVisible();
      expect(update).not.toHaveBeenCalled();
    });

    it("asks when the first change is in the body, reported outside React, and Back is the very next task", async () => {
      // tiptap reports an edit from its own native listener (ProseMirror), not through React's
      // events. A browser's popstate is always a later task than the input that caused the edit,
      // so the next task is the tightest Back a person can produce.
      const { router } = mountReader();
      fireEvent.click(screen.getByRole("button", { name: /^edit$/i, hidden: true }));
      const body = screen.getByRole("textbox", { name: "Note body" });
      body.addEventListener("input", () => bodyEditor.onChange?.("<p>Unsaved body</p>"), { once: true });
      const departed = new Promise<void>((resolve) => {
        body.dispatchEvent(new Event("input"));
        setTimeout(() => { void router.navigate(-1).then(resolve); }, 0);
      });
      await act(async () => { await departed; });

      expect(router.state.location.pathname + router.state.location.search).toBe(origin);
      expect(screen.getByTestId("unsaved-changes-prompt")).toBeVisible();
      expect(screen.getByRole("textbox", { name: "Note body" })).toHaveValue("<p>Unsaved body</p>");
    });

    it("warns on reload", () => {
      mountReader();
      editRightAway();
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      expect(event.defaultPrevented).toBe(true);
    });

    it("asks before closing the sheet", () => {
      mountReader();
      editRightAway();
      fireEvent.keyDown(document.activeElement ?? document.body, { key: "Escape" });
      expect(screen.getByText(/unsaved changes/i)).toBeInTheDocument();
      expect(screen.getByDisplayValue("Unsaved title")).toBeInTheDocument();
    });
  });

  it("leaves a clean editor through Back without asking or writing", async () => {
    const { router } = mount();
    await act(async () => { await router.navigate(-1); });
    expect(screen.getByRole("heading", { name: "Related evidence" })).toBeVisible();
    expect(screen.queryByTestId("unsaved-changes-prompt")).not.toBeInTheDocument();
    expect(update).not.toHaveBeenCalled();
  });
});
