// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { act, renderWithProviders, screen, userEvent } from "@/test/test-utils";
import { CreateNoteDialog } from "../CreateNoteDialog";

const create = vi.fn();
vi.mock("../../api/use-notes", () => ({
  useCreateNote: () => ({ mutate: create, isPending: false }),
}));
vi.mock("@/components/shared/RichTextEditor", () => ({ RichTextEditor: () => null }));

describe("creating a board note", () => {
  for (const button of ["Create", "Create & close"]) {
    it(`${button} completes the intended next action once the note exists`, async () => {
      create.mockReset();
      const user = userEvent.setup({ pointerEventsCheck: 0 });
      const close = vi.fn();
      const openSaved = vi.fn();
      renderWithProviders(<CreateNoteDialog slug="acme" boardId="b" open onOpenChange={close} onContinue={openSaved} />);
      await user.type(screen.getByRole("textbox", { hidden: true }), "Check shipment");
      await user.click(screen.getByText(button, { selector: "button", exact: true }));
      expect(openSaved).not.toHaveBeenCalled();
      expect(close).not.toHaveBeenCalled();
      const note = { id: "saved-note", board_id: "b", title: "Check shipment", content: "" };
      act(() => { create.mock.calls[0]![1].onSuccess(note); });
      expect(close).toHaveBeenCalledWith(false);
      if (button === "Create") expect(openSaved).toHaveBeenCalledWith(note);
      else expect(openSaved).not.toHaveBeenCalled();
    });
  }
});
