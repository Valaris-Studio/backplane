// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import {
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
} from "@/test/test-utils";
import { DecisionRow } from "../DecisionRow";
import { ResolutionDraftContext, ResolutionDrafts } from "../drafts";
import type { Decision } from "../api";

afterEach(() => vi.restoreAllMocks());

it("lets Alex resolve his open request from its receipt and attributes the history to Alex", async () => {
  const question = {
    id: "request",
    workspace: "team",
    board_id: "board",
    board_frozen: false,
    source_id: "card",
    source_type: "card" as const,
    sender_id: "alex",
    responder_id: "ana",
    sender_name: "Alex",
    responder_name: "Ana",
    question: "Is Friday confirmed?",
    can_resolve: true,
  };
  const drafts = new ResolutionDrafts();
  const row = (owner: string, item: Decision) => (
    <ResolutionDraftContext.Provider value={drafts}>
      <DecisionRow owner={owner} item={item} />
    </ResolutionDraftContext.Provider>
  );
  const send = vi.spyOn(api, "post").mockResolvedValue({ data: {} });
  const user = userEvent.setup();
  const { rerender } = renderWithProviders(row("alex", question));
  rerender(row("alex", { ...question, can_resolve: undefined }));
  expect(
    screen.queryByRole("button", { name: "Resolve request" }),
  ).not.toBeInTheDocument();
  rerender(row("alex", question));
  expect(
    screen.queryByRole("button", { name: "Answer" }),
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Resolve request" }));
  expect(send).not.toHaveBeenCalled();
  await user.type(
    screen.getByLabelText("Resolution note (optional)"),
    "Agreed in planning.",
  );
  await user.click(screen.getByRole("button", { name: "Mark resolved" }));
  await waitFor(() =>
    expect(send).toHaveBeenCalledWith(
      "/workspaces/team/boards/board/decision-requests/request/resolve",
      { note: "Agreed in planning." },
    ),
  );
  rerender(row("ana", question));
  expect(
    screen.queryByRole("button", { name: "Resolve request" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Answer" })).toBeVisible();
  rerender(
    row("ana", {
      ...question,
      outcome: "resolved",
      resolution_note: "Agreed in planning.",
    }),
  );
  expect(screen.getByText("Resolved by Alex")).toBeVisible();
  expect(screen.getByText("Agreed in planning.")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Answer" }),
  ).not.toBeInTheDocument();
});
