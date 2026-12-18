// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { fireEvent } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { ApiError } from "@/lib/api-error";
import { resolutionKeys } from "@/lib/query-keys";
import { createTestQueryClient, renderWithProviders, screen, userEvent, waitFor } from "@/test/test-utils";
import { ResolutionCenter } from "../ResolutionCenter";

const a = {
  id: "a", workspace: "lab", board_id: null, source_scope: "workspace",
  source_id: "note", source_type: "note", source_title: "Project note",
  sender_id: "alex", sender_name: "Alex", responder_id: "ana", responder_name: "Ana",
  question: "When do we start?", board_frozen: false,
};
const b = { ...a, id: "b", source_type: "card", source_id: "card", source_scope: "board", board_id: "board", source_title: "My card", question: "Should we continue?" };
const entry = "/-/resolution-center?scope=lab&workspace=lab&source_scope=workspace&question=a";

function setup(initial = entry) {
  let revoked = false;
  const read = vi.spyOn(api, "get").mockImplementation(async (url) => {
    if (url === "/me") return { data: { id: "ana", name: "Ana" } };
    if (url === "/workspaces") return { data: [{ slug: "lab", id: "w", name: "Lab" }] };
    if (url === "/me/resolution-center") return { data: { questions: { status: "complete", items: revoked ? [b] : [a, b] } } };
    if (url === "/workspaces/lab/decision-requests/a" && !revoked) return { data: a };
    if (url === "/workspaces/lab/boards/board/decision-requests/b") return { data: b };
    if (url === "/workspaces/lab/notes/note" && !revoked) return { data: { id: "note", workspace_id: "w", board_id: null, title: "Note", content: "Authorized reference" } };
    if (url === "/workspaces/lab/boards/board/cards/card") return { data: { id: "card", board_id: "board", title: "Card", description: "Authorized description" } };
    throw new ApiError("Denied", 404);
  });
  const queryClient = createTestQueryClient();
  renderWithProviders(<ResolutionCenter />, { queryClient, routerProps: { initialEntries: [initial] } });
  return { queryClient, read, revoke: () => { revoked = true; } };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  window.sessionStorage.clear();
});

it("reopens the answer when choosing another question and keeps a collapsed reference and the right draft", async () => {
  const { read } = setup();
  const user = userEvent.setup();
  const answer = await screen.findByLabelText("Your answer");
  await user.type(answer, "Thursday");
  await user.click(screen.getByRole("button", { name: "Hide Reference" }));
  await user.click(screen.getByRole("button", { name: "Hide Answer" }));
  expect(answer).not.toBeVisible();
  await user.click(screen.getByRole("link", { name: /Should we continue/ }));
  expect(await screen.findByLabelText("Your answer")).toHaveValue("");
  expect(screen.getByRole("button", { name: "Show Reference" })).toBeVisible();
  await user.click(screen.getByRole("button", { name: "Show Reference" }));
  expect(await screen.findByText("Authorized description")).toBeVisible();
  expect(read).toHaveBeenCalledWith("/workspaces/lab/boards/board/cards/card", expect.objectContaining({ signal: expect.anything() }));
  await user.click(screen.getByRole("link", { name: /When do we start/ }));
  expect(await screen.findByLabelText("Your answer")).toHaveValue("Thursday");
  expect(await screen.findByText("Authorized reference")).toBeVisible();
  expect(screen.queryByText("Authorized description")).toBeNull();
});

it("removes an open document and the response when the source is revoked", async () => {
  const { revoke } = setup();
  const user = userEvent.setup();
  expect(await screen.findByText("Authorized reference")).toBeVisible();
  await user.type(screen.getByLabelText("Your answer"), "Private");
  revoke();
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  await waitFor(() => expect(screen.queryByText("Authorized reference")).toBeNull());
  expect(screen.queryByDisplayValue("Private")).toBeNull();
});

it("keeps the page that led to the selected question, including after returning to the list", async () => {
  const { read } = setup();
  const user = userEvent.setup();
  await screen.findByLabelText("Your answer");
  const otherReads = read.getMockImplementation()!;
  read.mockImplementation(async (url, config) => {
    if (url !== "/me/resolution-center") return otherReads(url, config);
    return { data: {
      questions: (config?.params as { cursor?: string } | undefined)?.cursor === "more"
        ? { status: "complete", items: [b] }
        : { status: "truncated", items: [a], next_cursor: "more" },
      sent_questions: { status: "complete", items: [] },
      paused_questions: { status: "complete", items: [] },
    } };
  });
  await user.click(screen.getByRole("link", { name: "Back to decisions" }));
  await user.click(await screen.findByRole("button", { name: "Next page" }));
  await user.click(await screen.findByRole("link", { name: b.question }));
  expect(await screen.findByText("Authorized description")).toBeVisible();
  expect(await screen.findByRole("button", { name: "First page" })).toBeVisible();
  await user.click(screen.getByRole("link", { name: "Back to decisions" }));
  expect(await screen.findByRole("link", { name: b.question })).toBeVisible();
});

it("keeps keyboard focus on the selected question, then preserves the draft at phone width", async () => {
  setup();
  const user = userEvent.setup();
  const next = await screen.findByRole("link", { name: /Should we continue/ });
  next.focus();
  await user.keyboard("{Enter}");
  await screen.findByText("Authorized description");
  expect(next).toHaveFocus();
  const answer = screen.getByLabelText("Your answer");
  await user.type(answer, "New draft");
  vi.stubGlobal("innerWidth", 390);
  fireEvent(window, new Event("resize"));
  expect(answer).toHaveFocus();
  expect(screen.getByLabelText("Your answer")).toHaveValue("New draft");
  expect(screen.getByRole("combobox", { name: "Choose a question" })).toHaveValue("b");
  const body = await screen.findByText("Authorized description");
  expect(body.compareDocumentPosition(answer) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
});

it("clears the private draft after a denied reference read even if the request is still cached", async () => {
  const { read, queryClient } = setup();
  const user = userEvent.setup();
  await screen.findByText("Authorized reference");
  await user.type(screen.getByLabelText("Your answer"), "Private");
  const allowed = read.getMockImplementation()!;
  read.mockImplementation(async (url, config) => {
    if (url === "/workspaces/lab/notes/note") throw new ApiError("Denied", 403);
    return allowed(url, config);
  });
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText(/no longer available or you don’t have access/);
  expect(screen.queryByText("Authorized reference")).toBeNull();
  expect(screen.queryByDisplayValue("Private")).toBeNull();
  const key = resolutionKeys.reference("ana", "w", null, "note", "note", "a");
  expect(queryClient.getQueryData(key)).toBeNull();
  read.mockImplementation(allowed);
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  expect(await screen.findByLabelText("Your answer")).toHaveValue("");
});

it("closing the only visible reference brings the answer back and returns focus", async () => {
  setup();
  const user = userEvent.setup();
  await screen.findByText("Authorized reference");
  await user.click(screen.getByRole("button", { name: "Hide Inbox" }));
  await user.click(screen.getByRole("button", { name: "Hide Answer" }));
  await user.click(screen.getByRole("button", { name: "Hide note" }));
  expect(screen.getByLabelText("Your answer")).toBeVisible();
  await waitFor(() => expect(screen.getByLabelText("Your answer")).toHaveFocus());
  expect(screen.getByText("Authorized reference")).not.toBeVisible();
});

it("keeps ordinary source navigation and protects a draft when opening the original", async () => {
  setup();
  const user = userEvent.setup();
  const title = await screen.findByRole("link", { name: a.source_title });
  expect(title).toHaveAttribute("href", "/lab/notes?note=note");
  expect(title).not.toHaveAttribute("target");
  await user.type(screen.getByLabelText("Your answer"), "First draft");
  expect(title).toHaveAttribute("target", "_blank");
  expect(screen.getByRole("link", { name: "Open original in a new tab" })).toHaveAttribute("target", "_blank");
});

it.each([1440, 390])("returns to the first page when the last decision on page two closes at %i px", async width => {
  vi.stubGlobal("innerWidth", width);
  const { read } = setup();
  const user = userEvent.setup();
  let answered = false;
  const otherReads = read.getMockImplementation()!;
  read.mockImplementation(async (url, config) => {
    if (url === "/workspaces/lab/boards/board/decision-requests/b" && answered)
      return { data: { ...b, outcome: "answered", answer: "Yes" } };
    if (url !== "/me/resolution-center") return otherReads(url, config);
    const cursor = (config?.params as { cursor?: string } | undefined)?.cursor;
    const first = Array.from({ length: 20 }, (_, i) => ({ ...a, id: String(i), question: "Decision " + i }));
    const page = cursor === "more"
      ? { status: "complete", items: answered ? [] : [b] }
      : { status: answered ? "complete" : "truncated", items: first, next_cursor: "more" };
    return { data: { questions: { ...page, total: answered ? 20 : 21 } } };
  });
  await user.click(await screen.findByRole("button", { name: "Next page" }));
  if (width === 390)
    await user.selectOptions(await screen.findByLabelText("Choose a question"), "b");
  else await user.click(await screen.findByRole("link", { name: /Should we continue/ }));
  await screen.findByText("Authorized description");
  answered = true;
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  expect(await screen.findByText("Yes")).toBeVisible();
  const role = width === 390 ? "option" : "link";
  expect(await screen.findByRole(role, { name: /Decision 0$/ })).toBeInTheDocument();
  expect(screen.queryByText("No decisions need your answer")).toBeNull();
  expect(screen.queryByRole("button", { name: "First page" })).toBeNull();
});

it.each([
  ["frozen, sent to someone else", "alex", true],
  ["asked by my own agent", "ana", false],
] as const)("returns to sent requests for a question %s", async (_, responder, frozen) => {
  const { read } = setup("/-/resolution-center?scope=lab");
  const user = userEvent.setup();
  const sent = { ...b, sender_id: "ana", origin: "agent", responder_id: responder, board_frozen: frozen };
  const otherReads = read.getMockImplementation()!;
  read.mockImplementation(async (url, config) => {
    if (url === "/workspaces/lab/boards/board/decision-requests/b") return { data: sent };
    if (url !== "/me/resolution-center") return otherReads(url, config);
    const cursor = (config?.params as { cursor?: string } | undefined)?.cursor;
    return { data: {
      questions: { status: "complete", items: [a] },
      paused_questions: { status: "complete", items: [] },
      sent_questions: cursor === "sent"
        ? { status: "complete", items: [sent] }
        : { status: "truncated", items: [], next_cursor: "sent" },
    } };
  });
  await user.click(await screen.findByRole("button", { name: "Next page" }));
  await user.click(await screen.findByRole("link", { name: b.question }));
  await screen.findByText("Authorized description");
  expect(await screen.findByRole("heading", { name: "Requested by me" })).toBeVisible();
  expect(screen.getByRole("button", { name: "First page" })).toBeVisible();
});

it.each([
  ["sent_questions", "No requests sent in this scope", false],
  ["question_history", "No closed decisions in this scope", true],
] as const)("uses the empty state for %s in an open detail", async (section, message, history) => {
  const { read } = setup(entry + (history ? "&view=history" : ""));
  const otherReads = read.getMockImplementation()!;
  read.mockImplementation(async (url, config) => {
    if (url === "/workspaces/lab/decision-requests/a") return { data: {
      ...a, sender_id: "ana", responder_id: "alex", outcome: "answered", answer: "Yes",
    } };
    if (url === "/me/resolution-center") return { data: { [section]: { status: "complete", items: [], total: 0 } } };
    return otherReads(url, config);
  });
  expect(await screen.findByText(message)).toBeVisible();
  expect(screen.queryByText("No decisions need your answer")).toBeNull();
});

it.each([
  ["card", "board_id", "other-board", "/-/resolution-center?scope=lab&workspace=lab&board=board&question=b"],
  ["note", "workspace_id", "other-workspace", entry],
  ["note", "board_id", "other-board", entry],
] as const)("withdraws a %s when a refresh returns the same id in the wrong %s", async (kind, field, wrong, url) => {
  const { read } = setup(url);
  const user = userEvent.setup();
  const original = kind === "card" ? "Authorized description" : "Authorized reference";
  await screen.findByText(original);
  await user.type(screen.getByLabelText("Your answer"), "Draft");
  const permitted = read.getMockImplementation()!;
  read.mockImplementation(async (path, config) => {
    const result = await permitted(path, config);
    if (path.endsWith("/" + kind + "s/" + kind)) {
      return { data: { ...(result as { data: object }).data, [field]: wrong, title: "Wrong scope" } };
    }
    return result;
  });
  await user.click(screen.getByRole("button", { name: "Refresh" }));
  await screen.findByText(/no longer available or you don’t have access/);
  expect(screen.queryByText("Wrong scope")).toBeNull();
  expect(screen.queryByText(original)).toBeNull();
  expect(screen.queryByDisplayValue("Draft")).toBeNull();
});

it("locks only the submitted question through navigation until the delayed answer settles", async () => {
  const { read } = setup();
  const user = userEvent.setup();
  let finish!: (value: { data: object }) => void;
  const post = vi.spyOn(api, "post").mockImplementation(() => new Promise(resolve => { finish = resolve; }));
  await user.type(await screen.findByLabelText("Your answer"), "Thursday");
  await user.click(screen.getByRole("button", { name: "Answer" }));
  expect(post).toHaveBeenCalledWith("/workspaces/lab/decision-requests/a/response", { outcome: "answered", answer: "Thursday" });
  expect.soft(screen.getByLabelText("Your answer")).toBeDisabled();

  await user.click(screen.getByRole("link", { name: /Should we continue/ }));
  await screen.findByText("Authorized description");
  await user.type(screen.getByLabelText("Your answer"), "Keep this");
  await user.click(screen.getByRole("link", { name: /When do we start/ }));
  await screen.findByText("Authorized reference");
  expect(screen.getByLabelText("Your answer")).toHaveValue("Thursday");
  expect.soft(screen.getByLabelText("Your answer")).toBeDisabled();
  expect.soft(screen.getByRole("button", { name: "Answer" })).toBeDisabled();
  expect.soft(screen.getByRole("button", { name: "Decline" })).toBeDisabled();
  await user.click(screen.getByRole("button", { name: "Answer" }));
  expect(post).toHaveBeenCalledTimes(1);

  const previous = read.getMockImplementation()!;
  const answered = { ...a, outcome: "answered", answer: "Thursday" };
  read.mockImplementation(async (url, config) => {
    if (url === "/workspaces/lab/decision-requests/a") return { data: answered };
    if (url === "/me/resolution-center") return { data: { questions: { status: "complete", items: [b] } } };
    return previous(url, config);
  });
  finish({ data: answered });
  await screen.findByText("Ana answered");
  await user.click(screen.getByRole("link", { name: /Should we continue/ }));
  expect(await screen.findByLabelText("Your answer")).toHaveValue("Keep this");
});

it("adds and removes the selected draft marker as the answer changes without navigating", async () => {
  setup();
  const user = userEvent.setup();
  await screen.findByText("Authorized reference");
  const row = screen.getByRole("link", { name: /When do we start/ });
  const field = screen.getByLabelText("Your answer");
  expect(row).not.toHaveTextContent("Draft");
  await user.type(field, "Maybe");
  expect(row).toHaveTextContent("Draft");
  await user.clear(field);
  expect(row).not.toHaveTextContent("Draft");
});

it("re-enables the same draft for retry after a delayed network failure", async () => {
  setup();
  const user = userEvent.setup();
  let fail!: (error: Error) => void;
  vi.spyOn(api, "post").mockImplementation(() => new Promise((_, reject) => { fail = reject; }));
  const field = await screen.findByLabelText("Your answer");
  await user.type(field, "Thursday");
  await user.click(screen.getByRole("button", { name: "Answer" }));
  expect(field).toBeDisabled();
  fail(new Error("Disconnected"));
  await waitFor(() => expect(field).toBeEnabled());
  expect(field).toHaveValue("Thursday");
  expect(screen.getByRole("button", { name: "Answer" })).toBeEnabled();
  expect(screen.getByRole("link", { name: /When do we start/ })).toHaveTextContent("Draft");
});
