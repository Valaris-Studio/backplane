// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { meKeys } from "@/lib/query-keys";
import {
  act,
  createTestQueryClient,
  renderWithProviders,
  screen,
  userEvent,
  within,
} from "@/test/test-utils";
import { ResolutionCenter } from "../ResolutionCenter";

afterEach(() => vi.restoreAllMocks());

// The workspace scope is the product's Select: a labelled button that opens a
// listbox, named by its label and the scope it shows.
const scope = () => screen.getByRole("button", { name: /^Workspace\b/ });
async function chooseScope(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(scope());
  await user.click(await screen.findByRole("option", { name }));
}

const request = {
  id: "request",
  workspace: "team",
  board_id: "board",
  board_frozen: false,
  source_id: "note",
  source_type: "note",
  source_title: "Release dates",
  sender_id: "alex",
  responder_id: "ana",
  sender_name: "Alex",
  responder_name: "Ana",
  question: "Do we release on Friday?",
  can_resolve: true,
  sent_at: "2026-12-10T10:30:00Z",
};
function page(items: unknown[]) {
  return { status: "complete", items, total: items.length };
}

it("opens with all workspaces and Alex's previously sent questions even when his inbox is empty", async () => {
  const closed = {
    ...request,
    id: "closed",
    question: "Is Monday confirmed?",
    outcome: "answered",
    answer: "Yes, Monday.",
    responded_at: "2026-12-10T15:00:00Z",
    can_resolve: false,
  };
  const read = vi.spyOn(api, "get").mockImplementation(async (url) => {
    if (url === "/me")
      return { data: { id: "alex", name: "Alex", email: "alex@example.test" } };
    if (url === "/workspaces")
      return { data: [{ id: "team", slug: "team", name: "Project team" }] };
    if (url === "/me/resolution-center")
      return {
        data: {
          questions: page([]),
          sent_questions: page([request]),
          question_history: page([closed]),
          paused_questions: page([]),
          watches: page([]),
          approvals: page([]),
        },
      };
    if (url.endsWith("/decision-requests/closed")) return { data: closed };
    return { data: {} };
  });
  const user = userEvent.setup();
  renderWithProviders(<ResolutionCenter />);
  const sent = await screen.findByRole("link", { name: request.question });
  expect(scope()).toHaveTextContent("All workspaces");
  expect(screen.getByText("No decisions need your answer")).toBeVisible();
  expect(within(sent.closest("li")!).getByText("To Ana")).toBeVisible();
  expect(within(sent.closest("li")!).getByText("Project team")).toBeVisible();
  await chooseScope(user, "Project team");
  await user.click(await screen.findByRole("link", { name: "History" }));
  await user.click(await screen.findByRole("link", { name: closed.question }));
  expect(await screen.findByText(closed.answer)).toBeVisible();
  expect(screen.getByText("Ana answered")).toBeVisible();
  await user.click(screen.getByRole("link", { name: "Back to decisions" }));
  expect(
    await screen.findByRole("link", { name: closed.question }),
  ).toBeVisible();
  expect(scope()).toHaveTextContent("Project team");
  expect(
    read.mock.calls.some(([url]) => url.endsWith("/decision-requests/closed")),
  ).toBe(true);
});

it("changes the navigation count with the workspace and hides zero even when there are sent requests", async () => {
  const read = vi.spyOn(api, "get").mockImplementation(async (url, config) => {
    if (url === "/me")
      return {
        data: { id: "alex", name: "Alex", decision_requests_available: true },
      };
    if (url === "/workspaces")
      return { data: [{ id: "team", slug: "team", name: "Project team" }] };
    if (url.endsWith("/question-count")) {
      const { workspace } = (config?.params ?? {}) as { workspace?: string };
      return { data: { count: workspace ? 0 : 2, workspace } };
    }
    return {
      data: {
        questions: page([]),
        sent_questions: page([request]),
        paused_questions: page([]),
      },
    };
  });
  renderWithProviders(<ResolutionCenter />);
  const link = await screen.findByRole("link", { name: /Decisions/ });
  expect(await within(link).findByText("2")).toBeVisible();
  await chooseScope(userEvent.setup(), "Project team");
  await screen.findByRole("link", { name: request.question });
  expect(read).toHaveBeenCalledWith(
    "/me/resolution-center/question-count",
    expect.objectContaining({ params: { workspace: "team" } }),
  );
  expect(within(link).queryByText(/^[0-9]+$/)).not.toBeInTheDocument();
});

it("rechecks the profile with the badge mounted and clears the previous owner's reply draft", async () => {
  const client = createTestQueryClient();
  let owner = "ana";
  const read = vi.spyOn(api, "get").mockImplementation(async (url) => {
    if (url === "/me") {
      return {
        data: { id: owner, name: owner, decision_requests_available: true },
      };
    }
    if (url === "/workspaces") {
      const slug = owner === "ana" ? "team" : "another-team";
      return { data: [{ id: slug, slug, name: slug }] };
    }
    if (url.endsWith("/decision-requests/request")) return { data: request };
    if (url.endsWith("/question-count")) return { data: { count: 1 } };
    return { data: {} };
  });
  renderWithProviders(<ResolutionCenter />, {
    queryClient: client,
    routerProps: {
      initialEntries: ["/-/resolution-center?workspace=team&board=board&question=request"],
    },
  });
  await userEvent
    .setup()
    .type(await screen.findByRole("textbox"), "Draft for my review");
  const decisions = screen.getByRole("link", { name: /Decisions/ });
  expect(await within(decisions).findByText("1")).toBeVisible();

  async function switchOwner(id: string) {
    owner = id;
    read.mockClear();
    await act(() =>
      client.refetchQueries({ queryKey: meKeys.me(), exact: true }),
    );
    expect(read).toHaveBeenCalledWith("/me");
  }
  await switchOwner("blair");
  // Blair's inventory has loaded once the old owner's question reads as unavailable; only then
  // does opening the scope list show Blair's workspaces.
  await screen.findByText(/no longer available or you don’t have access/i);
  await userEvent.click(scope());
  expect(
    await screen.findByRole("option", { name: "another-team" }),
  ).toBeVisible();
  await userEvent.keyboard("{Escape}");
  expect(screen.queryByText(request.question)).toBeNull();
  expect(screen.queryByRole("textbox")).toBeNull();
  await switchOwner("ana");
  expect(await screen.findByRole("textbox")).toHaveValue("");
});

it("keeps an authorized reply draft while its board is paused, and drops it after closure", async () => {
  const current = { ...request, outcome: null as string | null };
  vi.spyOn(api, "get").mockImplementation(async (url) => {
    if (url === "/me") return { data: { id: "ana", name: "Ana" } };
    if (url === "/workspaces")
      return { data: [{ id: "team", slug: "team", name: "Project team" }] };
    if (url.endsWith("/decision-requests/request"))
      return { data: { ...current } };
    return {
      data: {
        questions: page(
          !current.board_frozen && !current.outcome ? [{ ...current }] : [],
        ),
        paused_questions: page(
          current.board_frozen && !current.outcome ? [{ ...current }] : [],
        ),
        sent_questions: page([]),
        question_history: page(current.outcome ? [{ ...current }] : []),
      },
    };
  });
  const user = userEvent.setup();
  renderWithProviders(<ResolutionCenter />);
  const open = async () =>
    user.click(await screen.findByRole("link", { name: request.question }));
  const back = async () =>
    user.click(screen.getByRole("link", { name: "Back to decisions" }));
  await open();
  await user.type(
    await screen.findByRole("textbox"),
    "Keep this answer while I check",
  );
  current.board_frozen = true;
  await back();
  await open();
  expect(within(await screen.findByRole("article")).getByText(request.question)).toBeVisible();
  expect(screen.queryByRole("textbox")).toBeNull();
  current.board_frozen = false;
  await back();
  await open();
  expect(await screen.findByRole("textbox")).toHaveValue(
    "Keep this answer while I check",
  );
  current.outcome = "declined";
  await back();
  await user.click(await screen.findByRole("link", { name: "History" }));
  await open();
  expect(await screen.findByText("Ana declined")).toBeVisible();
  current.outcome = null;
  await user.click(screen.getByRole("link", { name: "Back to decisions" }));
  await user.click(await screen.findByRole("link", { name: "Pending" }));
  await open();
  expect(await screen.findByRole("textbox")).toHaveValue("");
});

it.each([403, 404, 503])(
  "explains error %i in both the list and detail without disclosing the question",
  async (status) => {
    const { ApiError } = await import("@/lib/api-error");
    const message =
      status === 503
        ? "Couldn't load this information. Try again."
        : "This information is no longer available or you don’t have access.";
    vi.spyOn(api, "get").mockImplementation(async (url) => {
      if (url === "/me") return { data: { id: "ana", name: "Ana" } };
      if (url === "/workspaces")
        return { data: [{ id: "team", slug: "team", name: "Team" }] };
      throw new ApiError("private detail", status);
    });
    const renderCenter = (entry: string) =>
      renderWithProviders(<ResolutionCenter />, {
        routerProps: { initialEntries: [entry] },
      });
    const list = renderCenter("/-/resolution-center");
    expect((await screen.findAllByText(message)).length).toBeGreaterThan(0);
    list.unmount();
    renderCenter(
      "/-/resolution-center?workspace=team&board=board&question=request",
    );
    expect(await screen.findByText(message)).toBeVisible();
    expect(screen.queryByText("private detail")).toBeNull();
  },
);

it("reads a workspace-note history row with the explicit scope when the center omits its null board", async () => {
  const closed = {
    ...request,
    board_id: undefined,
    source_scope: "workspace",
    outcome: "resolved",
    resolution_note: "Already agreed",
  };
  const read = vi.spyOn(api, "get").mockImplementation(async (url) => {
    if (url === "/me") return { data: { id: "alex", name: "Alex" } };
    if (url === "/workspaces")
      return { data: [{ id: "team", slug: "team", name: "Project team" }] };
    if (url === "/me/resolution-center")
      return { data: { question_history: page([closed]) } };
    if (url === "/workspaces/team/decision-requests/request")
      return { data: { ...closed, board_id: null } };
    return { data: {} };
  });
  renderWithProviders(<ResolutionCenter />, {
    routerProps: { initialEntries: ["/-/resolution-center?view=history"] },
  });
  await userEvent
    .setup()
    .click(await screen.findByRole("link", { name: request.question }));
  expect(await screen.findByText("Already agreed")).toBeVisible();
  expect(
    screen.getByRole("link", { name: request.source_title }),
  ).toHaveAttribute("href", "/team/notes?note=note");
  expect(
    read.mock.calls.some(
      ([url]) =>
        url.includes("boards/undefined") || url.includes("boards/null"),
    ),
  ).toBe(false);
});

it("rechecks a workspace-note draft off screen and clears it when access is revoked", async () => {
  const { ApiError } = await import("@/lib/api-error");
  const workspaceQuestion = {
    ...request,
    board_id: null,
    source_scope: "workspace",
  };
  let accessible = true;
  let deniedReads = 0;
  vi.spyOn(api, "get").mockImplementation(async (url) => {
    if (url === "/me") return { data: { id: "ana", name: "Ana" } };
    if (url === "/workspaces")
      return { data: [{ id: "team", slug: "team", name: "Team" }] };
    if (url === "/workspaces/team/decision-requests/request") {
      if (!accessible) {
        deniedReads++;
        throw new ApiError("Decision unavailable", 404);
      }
      return { data: workspaceQuestion };
    }
    return {
      data: {
        questions: page([workspaceQuestion]),
        sent_questions: page([]),
        paused_questions: page([]),
      },
    };
  });
  const user = userEvent.setup();
  renderWithProviders(<ResolutionCenter />);
  const open = async () =>
    user.click(await screen.findByRole("link", { name: request.question }));
  const back = () =>
    user.click(screen.getByRole("link", { name: "Back to decisions" }));
  await open();
  await user.type(await screen.findByRole("textbox"), "A private draft");
  await back();
  await open();
  expect(await screen.findByRole("textbox")).toHaveValue("A private draft");
  accessible = false;
  await back();
  await vi.waitFor(() => expect(deniedReads).toBeGreaterThan(0));
  accessible = true;
  await open();
  expect(await screen.findByRole("textbox")).toHaveValue("");
});
