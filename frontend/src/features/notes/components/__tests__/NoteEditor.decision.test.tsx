// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { decisionLink } from "@/features/resolution/decision-links";
import { QueryClient } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { expect, it, vi } from "vitest";
import { meKeys } from "@/lib/query-keys";
import { server } from "@/test/msw-server";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";
import type { Note } from "@/types/note";
import { NoteEditor } from "../NoteEditor";

vi.mock("../NoteEditorMeta", () => ({ NoteOriginLine: () => null, NoteSignature: () => null, NoteFindings: () => null, NoteLinks: () => null }));
vi.mock("@/features/kanban/components/CompletionContextWarning", () => ({
  CompletionContextWarning: () => null,
}));
vi.mock("@/features/sessions/components/LinkedSessionsSection", () => ({
  NoteSessionsSection: () => null,
  useLinkedSessionsJump: () => ({}),
}));

const note: Note = {
  id: "note",
  workspace_id: "workspace",
  board_id: null,
  card_id: null,
  title: "Planning",
  content:
    '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"Can we ship?"}]}]}',
  pinned: false,
  kind: "user_note",
  failure_class: null,
  findings: null,
  source_execution_id: null,
  created_by: "alex",
  created_at: "2026-12-02T12:00:00Z",
  updated_at: "2026-12-02T12:00:00Z",
};

function mount(writer: boolean | undefined, record = note, role = "member") {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  client.setQueryData(meKeys.me(), {
    id: "alex",
    decision_requests_available: true,
    ...(writer === undefined
      ? {}
      : { workspace_note_decision_requests_available: writer }),
  });
  server.use(
    http.get("*/api/workspaces/team/members", () =>
      HttpResponse.json([
        { user_id: "alex", name: "Alex", email: "alex@example.test", role },
        {
          user_id: "ana",
          name: "Ana",
          email: "ana@example.test",
          role: "member",
        },
      ]),
    ),
  );
  const props = {
    note: record,
    slug: "team",
    open: true,
    onOpenChange: vi.fn(),
  };
  return {
    ...renderWithProviders(<NoteEditor initialMode="edit" {...props} />, { queryClient: client }),
    props,
  };
}

it("asks from a saved workspace note, links to the workspace receipt and protects unsaved edits", async () => {
  const base = "*/api/workspaces/team/decision-requests";
  const receipt = {
    id: "question",
    workspace: "team",
    board_id: null,
    source_id: note.id,
    source_type: "note",
    source_scope: "workspace",
    sender_id: "alex",
    responder_id: "ana",
    question: "Can we ship?",
  };
  const confirms = vi.fn();
  server.use(
    http.get(base, () => HttpResponse.json({ items: [] })),
    http.post(base + "/previews", async ({ request }) =>
      HttpResponse.json({
        ...((await request.json()) as object),
        id: "preview",
        source_title: note.title,
        board_id: null,
      }),
    ),
    http.post(base + "/previews/preview/confirm", () => {
      confirms();
      return HttpResponse.json(receipt);
    }),
    http.get(base + "/question", () => HttpResponse.json(receipt)),
  );
  const { rerender, props } = mount(true);
  const user = userEvent.setup({ pointerEventsCheck: 0 });
  const ask = () => screen.getByText("Request a decision").closest("button")!;
  expect(await screen.findByText("Request a decision")).toBeInTheDocument();
  rerender(<NoteEditor initialMode="edit" {...props} isBodyAuthoritative={false} />);
  expect(ask()).toBeDisabled();
  rerender(<NoteEditor initialMode="edit" {...props} />);
  await user.click(ask());
  await user.type(screen.getByLabelText("Question"), receipt.question);
  // The responder is the product Select: open it by its label, then choose the person.
  await user.click(screen.getByLabelText("Responder"));
  await user.click(await screen.findByRole("option", { name: "Ana (ana@example.test)" }));
  expect(confirms).not.toHaveBeenCalled();
  const send = screen.getByRole("button", { name: "Send request" });
  await vi.waitFor(() => expect(send).toBeEnabled());
  await user.click(send);
  expect(await screen.findByText("View request")).toHaveAttribute(
    "href",
    decisionLink("team", null, "question"),
  );
  expect(confirms).toHaveBeenCalledOnce();
  await user.type(screen.getByDisplayValue(note.title), "!");
  expect(ask()).toBeDisabled();
});

it.each([
  ["recovery reader", false, "member"],
  ["viewer", true, "viewer"],
] as const)(
  "keeps authorized workspace history readable for a %s",
  async (_, writer, role) => {
    const history = [
      {
        id: "q1",
        workspace: "team",
        board_id: null,
        source_scope: "workspace",
        source_id: "note",
        source_type: "note",
        sender_id: "ana",
        responder_id: "alex",
        question: "Release date?",
        outcome: "answered",
      },
      {
        id: "q2",
        workspace: "team",
        board_id: null,
        source_scope: "workspace",
        source_id: "note",
        source_type: "note",
        sender_id: "alex",
        responder_id: "ana",
        question: "Next build?",
      },
    ];
    server.use(
      http.get("*/api/workspaces/team/decision-requests", () =>
        HttpResponse.json({ items: history }),
      ),
    );
    mount(writer, note, role);
    expect(screen.queryByText("Request a decision")).not.toBeInTheDocument();
    await userEvent
      .setup({ pointerEventsCheck: 0 })
      .click(await screen.findByRole("button", { name: "View requests" }));
    expect(
      await screen.findByRole("link", { name: /Release date/ }),
    ).toHaveAttribute("href", decisionLink("team", null, "q1"));
    expect(screen.getByRole("link", { name: /Next build/ })).toHaveAttribute(
      "href",
      decisionLink("team", null, "q2"),
    );
  },
);

it("avoids sending workspace decision reads to a server that predates the capability", async () => {
  let calls = 0;
  server.use(
    http.get("*/api/workspaces/team/decision-requests", () => {
      calls++;
      return HttpResponse.json({ items: [] });
    }),
  );
  mount(undefined);
  await screen.findByDisplayValue(note.title);
  expect(screen.queryByText("Request a decision")).not.toBeInTheDocument();
  expect(calls).toBe(0);
});

it("uses the actual board for a board note opened from the workspace-wide reader", async () => {
  const record = { ...note, board_id: "board" };
  let workspaceReads = 0;
  server.use(
    http.get("*/api/workspaces/team/decision-requests", () => {
      workspaceReads++;
      return HttpResponse.json({ items: [] });
    }),
    http.get("*/api/workspaces/team/boards/board", () =>
      HttpResponse.json({ id: "board", is_frozen: true, columns: [] }),
    ),
    http.get("*/api/workspaces/team/boards/board/decision-requests", () =>
      HttpResponse.json({
        items: [
          {
            id: "q",
            workspace: "team",
            board_id: "board",
            source_type: "note",
            source_id: "note",
            sender_id: "alex",
            responder_id: "ana",
          },
        ],
      }),
    ),
  );
  mount(false, record);
  expect(await screen.findByText("View request")).toHaveAttribute(
    "href",
    decisionLink("team", "board", "q"),
  );
  expect(
    screen.getByText("Request a decision").closest("button"),
  ).toBeDisabled();
  expect(workspaceReads).toBe(0);
});
