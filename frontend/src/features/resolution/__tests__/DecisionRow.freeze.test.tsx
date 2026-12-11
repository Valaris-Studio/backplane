// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, it } from "vitest";
import { renderWithProviders, screen } from "@/test/test-utils";
import { ResolutionDraftContext, ResolutionDrafts } from "../drafts";
import { DecisionRow } from "../DecisionRow";

it("keeps the source and question visible while response controls follow the board freeze", () => {
  const question = {
    id: "question",
    workspace: "test-workspace",
    board_id: "board",
    source_id: "card",
    source_type: "card" as const,
    sender_id: "sender",
    responder_id: "recipient",
    sender_name: "Sender",
    responder_name: "Recipient",
    question: "Should we ship?",
  };
  const drafts = new ResolutionDrafts();
  const row = (boardFrozen: boolean) => (
    <ResolutionDraftContext.Provider value={drafts}>
      <DecisionRow owner="recipient" item={{ ...question, board_frozen: boardFrozen }} />
    </ResolutionDraftContext.Provider>
  );
  const { rerender } = renderWithProviders(row(false));
  expect(screen.getByRole("textbox", { name: "Your answer" })).toBeVisible();
  rerender(row(true));
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Answer" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
  expect(screen.getByText(question.question)).toBeVisible();
  expect(screen.getByRole("link", { name: "Open source" })).toBeVisible();
  expect(screen.getByText(/board is frozen/i)).toBeVisible();
  rerender(row(false));
  expect(screen.getByRole("textbox", { name: "Your answer" })).toBeVisible();
  expect(screen.getByRole("button", { name: "Decline" })).toBeEnabled();
});
