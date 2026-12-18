// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderWithProviders, screen, stubReducedMotion, userEvent, waitFor, within } from "@/test/test-utils";
import type { Note } from "@/types/note";
import { useOpenItemName } from "@/features/goto/use-document-title";

const updateMutate = vi.fn();
const deleteMutate = vi.fn();
vi.mock("../../api/use-notes", () => ({
  useUpdateNote: () => ({ mutate: updateMutate, isPending: false }),
  useDeleteNote: () => ({ mutate: deleteMutate, isPending: false }),
}));
vi.mock("@/features/members/api/use-members", () => ({
  useMembers: () => ({ data: [{ user_id: "u1", name: "Ana Torres", email: "ana@acme.dev" }] }),
}));
vi.mock("@/features/kanban/api/use-boards", () => ({
  useBoard: () => ({
    data: { id: "board-1", columns: [{ id: "col-1", cards: [{ id: "card-1", title: "Fix login flow" }] }] },
  }),
}));
vi.mock("@/components/shared/RichTextEditor", () => ({
  RichTextEditor: ({ content, onChange, ariaLabel }: { content: string; onChange: (value: string) => void; ariaLabel?: string }) => (
    <textarea data-testid="rte" aria-label={ariaLabel} value={content} onChange={(e) => onChange(e.target.value)} />
  ),
}));

import { NoteEditor } from "../NoteEditor";

function makeNote(overrides: Partial<Note> = {}): Note {
  return {
    id: "note-1",
    workspace_id: "ws-1",
    board_id: "board-1",
    card_id: "card-1",
    title: "Deploy evidence",
    content: "<p>The merge started the build and it finished cleanly.</p>",
    pinned: true,
    kind: "user_note",
    failure_class: null,
    findings: null,
    source_execution_id: "exec-1",
    created_by: "u1",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-02T00:00:00Z",
    ...overrides,
  };
}

// The sheet's enter animation leaves content visibility:hidden in jsdom, so
// role queries skip it; buttons are found by their label text instead.
function buttonNamed(name: RegExp): HTMLButtonElement {
  const label = screen.getAllByText(name).find((el) => el.closest("button"));
  const button = label?.closest("button");
  if (!button) throw new Error(`No button labelled ${name}`);
  return button as HTMLButtonElement;
}

const paper = () => document.querySelector("article.bg-paper");

beforeEach(() => {
  updateMutate.mockReset();
  deleteMutate.mockReset();
});

describe("NoteEditor reading view", () => {
  it("opens the note for reading: title as a heading and the body in the prose voice on paper", async () => {
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    expect(screen.getByText("Deploy evidence", { selector: "h2" })).toBeInTheDocument();
    expect(screen.queryByDisplayValue("Deploy evidence")).not.toBeInTheDocument();
    expect(screen.queryByTestId("rte")).not.toBeInTheDocument();
    const body = await screen.findByText(/finished cleanly/);
    expect(body.closest(".signal-prose")).not.toBeNull();
    expect(paper()?.contains(body)).toBe(true);
  });

  it("keeps the note's facts beside the text: author, dates, pinned state, linked card and source execution", () => {
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    expect(screen.getByText(/Ana Torres/)).toBeInTheDocument();
    expect(screen.getByText(/^updated/i)).toBeInTheDocument();
    expect(screen.getByText(/^pinned$/i)).toBeInTheDocument();
    expect(screen.getByText("Fix login flow").closest("a")?.getAttribute("href")).toBe(
      "/acme/boards/board-1/kanban?card=card-1",
    );
    expect(screen.getByText(/source execution/i).closest("a")?.getAttribute("href")).toBe(
      "/acme/runner/executions/exec-1",
    );
    const margin = document.querySelector("aside");
    expect(margin).not.toBeNull();
    expect(within(margin as HTMLElement).getByText("Fix login flow")).toBeInTheDocument();
  });

  it("offers every note action while reading, without a save bar", () => {
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    for (const name of [/^edit$/i, /^unpin$/i, /^copy link$/i, /^copy id$/i, /^export$/i, /^delete$/i]) {
      expect(buttonNamed(name)).toBeInTheDocument();
    }
    expect(screen.queryByText(/^save$/i)).not.toBeInTheDocument();
  });

  it("keeps every note action in the pinned footer while the margin is stacked under the body", () => {
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    const scrollBody = document.querySelector(".flex-1.overflow-y-auto") as HTMLElement;
    // (History renders only once the viewer is known, which this fixture does not load.)
    for (const name of [/^unpin$/i, /^copy link$/i, /^copy id$/i, /^export$/i, /^delete$/i]) {
      const action = buttonNamed(name);
      expect(scrollBody.contains(action), String(name)).toBe(false);
      expect(action.closest("aside"), String(name)).toBeNull();
    }
    // The links are facts: they may stack under the body.
    expect(within(document.querySelector("aside") as HTMLElement).getByText("Fix login flow")).toBeInTheDocument();
  });

  it("keeps the actions in the margin once it sits beside the paper", () => {
    const rect = HTMLElement.prototype.getBoundingClientRect;
    HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
      if (this.tagName === "ARTICLE") return { top: 0, bottom: 1200, left: 0, right: 646, width: 646, height: 1200, x: 0, y: 0, toJSON() {} } as DOMRect;
      if (this.tagName === "ASIDE") return { top: 44, bottom: 600, left: 686, right: 986, width: 300, height: 556, x: 686, y: 44, toJSON() {} } as DOMRect;
      return rect.call(this);
    };
    try {
      renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

      for (const name of [/^unpin$/i, /^copy link$/i, /^copy id$/i, /^export$/i, /^delete$/i]) {
        expect(buttonNamed(name).closest("aside"), String(name)).not.toBeNull();
      }
    } finally {
      HTMLElement.prototype.getBoundingClientRect = rect;
    }
  });

  describe("the In this note outline", () => {
    const sections = "<h2>Who takes what</h2><p>One.</p><h2>Reviews</h2><p>Two.</p>";

    it("is offered from the pinned footer while the margin is stacked, and moves focus to the chosen heading", async () => {
      const user = userEvent.setup({ pointerEventsCheck: 0 });
      renderWithProviders(<NoteEditor note={makeNote({ content: sections })} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

      await screen.findByText("Reviews", { selector: "h2" });
      await user.click(await waitFor(() => buttonNamed(/^in this note$/i)));
      await user.click(await screen.findByRole("menuitem", { name: "Reviews" }));

      await waitFor(() => expect(screen.getByText("Reviews", { selector: "h2" })).toHaveFocus());
    });

    it("sits in the margin once it is beside the paper", async () => {
      const rect = HTMLElement.prototype.getBoundingClientRect;
      HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
        if (this.tagName === "ARTICLE") return { top: 0, bottom: 1200, left: 0, right: 646, width: 646, height: 1200, x: 0, y: 0, toJSON() {} } as DOMRect;
        if (this.tagName === "ASIDE") return { top: 44, bottom: 600, left: 686, right: 986, width: 300, height: 556, x: 686, y: 44, toJSON() {} } as DOMRect;
        return rect.call(this);
      };
      try {
        const user = userEvent.setup({ pointerEventsCheck: 0 });
        renderWithProviders(<NoteEditor note={makeNote({ content: sections })} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

        const outline = await screen.findByRole("navigation", { name: "In this note", hidden: true });
        expect(outline.closest("aside")).not.toBeNull();
        await user.click(within(outline).getByText("Who takes what").closest("button")!);
        await waitFor(() => expect(screen.getByText("Who takes what", { selector: "h2" })).toHaveFocus());
      } finally {
        HTMLElement.prototype.getBoundingClientRect = rect;
      }
    });

    it("is not offered for a note with fewer than two headings", async () => {
      renderWithProviders(
        <NoteEditor note={makeNote({ content: "<h2>Only one</h2><p>Text.</p>" })} slug="acme" boardId="board-1" open onOpenChange={() => {}} />,
      );

      await screen.findByText("Only one", { selector: "h2" });
      expect(screen.queryByText(/^in this note$/i)).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "In this note", hidden: true })).not.toBeInTheDocument();
    });
  });

  it("pins straight from the reading view", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    await user.click(buttonNamed(/^unpin$/i));
    expect(updateMutate).toHaveBeenCalledWith({ noteId: "note-1", pinned: false }, expect.anything());
  });

  describe("dialog accessibility", () => {
    beforeEach(() => stubReducedMotion(true));
    afterEach(() => stubReducedMotion(false));

    it("names the reading dialog after the open note", async () => {
      renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);
      expect(await screen.findByRole("dialog")).toHaveAccessibleName("Note Deploy evidence");
    });

    it("asks first, naming the note with the safe choice focused, and deletes only on confirm", async () => {
      deleteMutate.mockImplementation((_id: string, options: { onSuccess: () => void }) => options.onSuccess());
      const onOpenChange = vi.fn();
      const user = userEvent.setup({ pointerEventsCheck: 0 });
      renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={onOpenChange} />);

      await user.click(buttonNamed(/^delete$/i));

      const dialog = await screen.findByRole("dialog", { name: "Delete note?" });
      expect(dialog).toHaveTextContent("Deploy evidence");
      expect(deleteMutate).not.toHaveBeenCalled();
      await waitFor(() => expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus());
      await user.click(within(dialog).getByRole("button", { name: "Delete note" }));

      expect(deleteMutate).toHaveBeenCalledWith("note-1", expect.anything());
      expect(onOpenChange).toHaveBeenCalledWith(false);
    });

    it.each(["Cancel", "Escape"])("keeps the note on %s and returns focus to Delete", async (way) => {
      const user = userEvent.setup({ pointerEventsCheck: 0 });
      renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);
      const trigger = buttonNamed(/^delete$/i);

      await user.click(trigger);
      const dialog = await screen.findByRole("dialog", { name: "Delete note?" });
      if (way === "Cancel") await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
      else await user.keyboard("{Escape}");

      await waitFor(() => expect(screen.queryByRole("dialog", { name: "Delete note?" })).not.toBeInTheDocument());
      expect(deleteMutate).not.toHaveBeenCalled();
      await waitFor(() => expect(trigger).toHaveFocus());
    });
  });

  it("sets Delete apart from the benign actions", () => {
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    const remove = buttonNamed(/^delete$/i);
    const exportAction = buttonNamed(/^export$/i);
    expect(remove.parentElement).not.toBe(exportAction.parentElement);
    expect(remove.closest("[data-destructive-actions]")).not.toBeNull();
  });

  it("Edit puts the title and the editor on the same paper, with the save bar", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    await user.click(buttonNamed(/^edit$/i));

    const title = screen.getByDisplayValue("Deploy evidence");
    const editor = screen.getByTestId("rte");
    expect(paper()?.contains(title)).toBe(true);
    expect(paper()?.contains(editor)).toBe(true);
    expect(editor.closest(".signal-prose")).not.toBeNull();
    expect(buttonNamed(/^save$/i)).toBeDisabled();
  });

  it("makes Edit the reading view's first control, ahead of the note's explanations and links", () => {
    renderWithProviders(
      <NoteEditor
        note={makeNote({ kind: "plan", content: '<p>See <a href="https://example.test/spec">the spec</a>.</p>' })}
        slug="acme"
        boardId="board-1"
        open
        onOpenChange={() => {}}
      />,
    );

    const view = paper()?.parentElement as HTMLElement;
    const firstControl = view.querySelector<HTMLElement>(
      'a[href], button:not([disabled]), input, textarea, [tabindex]:not([tabindex^="-"])',
    );
    expect(firstControl).toBe(buttonNamed(/^edit$/i));
    expect(screen.getAllByText(/^edit$/i).filter((el) => el.closest("button"))).toHaveLength(1);
  });

  it("shows the plain focus outline on Edit, not the button's heavy offset ring, when the note opens", () => {
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    const edit = buttonNamed(/^edit$/i);
    expect(edit).toHaveClass("focus-visible:outline-2", "focus-visible:ring-0", "focus-visible:ring-offset-0");
    expect(edit).not.toHaveClass("focus-visible:ring-2", "focus-visible:ring-offset-2");
    // F27: the button's own outline-none set the style to none, so the 2px outline never drew.
    // The style must be solid, and the none must be gone (tailwind-merge keeps the last style).
    expect(edit).toHaveClass("focus-visible:outline-solid");
    expect(edit).not.toHaveClass("focus-visible:outline-none");
  });

  it("puts the caret in the body when Edit is pressed, and focus back on Edit when reading again", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    await user.click(buttonNamed(/^edit$/i));
    await waitFor(() => expect(screen.getByTestId("rte")).toHaveFocus());

    await user.click(buttonNamed(/^back to reading$/i));
    await waitFor(() => expect(buttonNamed(/^edit$/i)).toHaveFocus());
  });

  it("returns to reading when nothing changed", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    await user.click(buttonNamed(/^edit$/i));
    await user.click(buttonNamed(/^back to reading$/i));

    expect(screen.queryByDisplayValue("Deploy evidence")).not.toBeInTheDocument();
    expect(screen.getByText("Deploy evidence", { selector: "h2" })).toBeInTheDocument();
  });

  it("asks before leaving the editor with unsaved changes, and discarding restores the saved note", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    await user.click(buttonNamed(/^edit$/i));
    await user.type(screen.getByDisplayValue("Deploy evidence"), " draft");
    await user.click(buttonNamed(/^back to reading$/i));

    expect(await screen.findByTestId("unsaved-changes-prompt")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Deploy evidence draft")).toBeInTheDocument();
    await user.click(screen.getByTestId("unsaved-changes-discard"));

    await waitFor(() => expect(screen.queryByDisplayValue(/draft/)).not.toBeInTheDocument());
    expect(screen.getByText("Deploy evidence", { selector: "h2" })).toBeInTheDocument();
    expect(updateMutate).not.toHaveBeenCalled();
  });

  it("saves from the prompt and then reads the saved note", async () => {
    updateMutate.mockImplementation((vars: { title: string; content: string }, options: { onSuccess: (saved: Note) => void }) =>
      options.onSuccess(makeNote({ title: vars.title, content: vars.content })),
    );
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    await user.click(buttonNamed(/^edit$/i));
    await user.type(screen.getByDisplayValue("Deploy evidence"), " v2");
    await user.click(buttonNamed(/^back to reading$/i));
    await screen.findByTestId("unsaved-changes-prompt");
    await user.click(screen.getByTestId("unsaved-changes-save"));

    expect(updateMutate).toHaveBeenCalledWith(expect.objectContaining({ title: "Deploy evidence v2" }), expect.anything());
    await waitFor(() => expect(screen.getByText("Deploy evidence v2", { selector: "h2" })).toBeInTheDocument());
  });

  it("opens straight into the editor when asked to", () => {
    renderWithProviders(
      <NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} initialMode="edit" />,
    );

    expect(screen.getByDisplayValue("Deploy evidence")).toBeInTheDocument();
    expect(screen.getByTestId("rte")).toBeInTheDocument();
  });

  it("says when a note has no text yet and starts writing from there", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(
      <NoteEditor note={makeNote({ content: "" })} slug="acme" boardId="board-1" open onOpenChange={() => {}} />,
    );

    expect(screen.getByText(/no text yet/i)).toBeInTheDocument();
    await user.click(buttonNamed(/^start writing$/i));
    expect(screen.getByTestId("rte")).toBeInTheDocument();
  });

  it("holds the body's place while it is in flight and says what is loading after two seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      renderWithProviders(
        <NoteEditor note={makeNote({ content: "" })} isBodyAuthoritative={false} slug="acme" boardId="board-1" open onOpenChange={() => {}} />,
      );

      expect(paper()!.querySelector('[aria-busy="true"]')).not.toBeNull();
      expect(screen.queryByText(/loading the note/i)).not.toBeInTheDocument();
      expect(screen.queryByText(/no text yet/i)).not.toBeInTheDocument();
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByText(/loading the note/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("names the browser tab after the open note, and gives the name back when it closes (F21)", async () => {
    function OpenItem() {
      return <output data-testid="open-item">{useOpenItemName() ?? ""}</output>;
    }
    const { rerender } = renderWithProviders(
      <>
        <NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />
        <OpenItem />
      </>,
    );
    await waitFor(() => expect(screen.getByTestId("open-item")).toHaveTextContent("Deploy evidence"));

    rerender(
      <>
        <NoteEditor note={makeNote()} slug="acme" boardId="board-1" open={false} onOpenChange={() => {}} />
        <OpenItem />
      </>,
    );
    await waitFor(() => expect(screen.getByTestId("open-item")).toHaveTextContent(""));
  });

  it("opens below the top bar, so the bar stays in reach while a note is open", () => {
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    const sheet = paper()!.closest('[role="dialog"]');
    expect(sheet).toHaveClass("sm:top-[var(--topbar-height)]");
  });

  it("names the note's text surface when reading and when editing", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderWithProviders(<NoteEditor note={makeNote()} slug="acme" boardId="board-1" open onOpenChange={() => {}} />);

    const reading = await waitFor(() => {
      const surface = paper()!.querySelector('[role="textbox"]');
      expect(surface).not.toBeNull();
      return surface!;
    });
    expect(reading).toHaveAttribute("aria-label", "Note text");

    await user.click(buttonNamed(/^edit$/i));
    expect(screen.getByTestId("rte")).toHaveAttribute("aria-label", "Note text");
  });

  it("lists reviewer findings with their severity in words", () => {
    renderWithProviders(
      <NoteEditor
        note={makeNote({
          kind: "review_verdict",
          failure_class: "LOGIC",
          findings: [{ severity: "BLOCKING", message: "SQL injection in login handler", file: "auth.py" }],
        })}
        slug="acme"
        boardId="board-1"
        open
        onOpenChange={() => {}}
      />,
    );

    const finding = screen.getByText("SQL injection in login handler");
    expect(paper()?.contains(finding)).toBe(true);
    expect(screen.getByText(/^blocking$/i).closest("[data-status]")?.getAttribute("data-status")).toBe("failure");
  });
});
