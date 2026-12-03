// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { BoardHistoryPage } from "@/pages/kanban/BoardHistoryPage";
import { http, HttpResponse, server } from "@/test/msw-server";
import { renderBrowserNavigationRouter } from "@/test/navigation-router";
import { screen, stubReducedMotion, userEvent, waitFor } from "@/test/test-utils";
import type { Activity } from "@/types/activity";

// The dashboard's activity trend links a bar to this page when a board filter
// is set: `?until=<day>` means the same here as on workspace History.

const BOARD_ID = "41000000-0000-4000-8000-000000000001";
const SUMMARY = "moved card Evidence for the day";

const row: Activity = {
  id: "activity-1",
  workspace_id: "workspace-acme",
  board_id: BOARD_ID,
  actor_id: "user-me",
  actor_name: "Owner",
  actor_email: "owner@example.test",
  agent_id: null,
  entity_type: "card",
  entity_id: "card-41",
  action: "moved",
  summary: SUMMARY,
  entity_title: null,
  via_api_key: null,
  created_at: "2026-11-14T15:00:00Z",
};

let historyRequests: URL[] = [];
const views: ReturnType<typeof renderBrowserNavigationRouter>[] = [];

beforeEach(() => {
  historyRequests = [];
  stubReducedMotion(true);
  server.use(
    http.get("/api/workspaces/acme/boards/:boardId/history", ({ request }) => {
      historyRequests.push(new URL(request.url));
      return HttpResponse.json([row]);
    }),
  );
});

afterEach(() => {
  for (const view of views.splice(0)) {
    view.unmount();
    view.router.dispose();
    view.client.clear();
  }
  stubReducedMotion(false);
});

function renderBoardHistoryAt(path: string) {
  const view = renderBrowserNavigationRouter(
    [{ path: "/:slug/boards/:boardId/history", element: <BoardHistoryPage /> }],
    path,
  );
  views.push(view);
  return view;
}

function cursorOf(request: URL) {
  const before = request.searchParams.get("before");
  return before === null ? null : Date.parse(before);
}

describe("BoardHistoryPage ?until=<day>", () => {
  it("starts the board's list at the end of that day in the viewer's own zone", async () => {
    renderBoardHistoryAt(`/acme/boards/${BOARD_ID}/history?until=2026-11-14`);
    await screen.findByText(SUMMARY, { exact: false });

    // Local-time Date constructor on both sides, as on workspace History.
    const lastSecond = new Date(2026, 10, 14, 23, 59, 59).getTime();
    const nextMidnight = new Date(2026, 10, 15, 0, 0, 0).getTime();
    expect(historyRequests[0]!.pathname).toBe(
      `/api/workspaces/acme/boards/${BOARD_ID}/history`,
    );
    const cursor = cursorOf(historyRequests[0]!);
    expect(cursor).not.toBeNull();
    expect(cursor!).toBeGreaterThanOrEqual(lastSecond);
    expect(cursor!).toBeLessThanOrEqual(nextMidnight);
  });

  it("says which day the list runs up to", async () => {
    renderBoardHistoryAt(`/acme/boards/${BOARD_ID}/history?until=2026-11-14`);

    expect(await screen.findByText("Up to Nov 14")).toBeInTheDocument();
  });

  it("returns to the board's latest activity when the day is dismissed", async () => {
    const user = userEvent.setup();
    const view = renderBoardHistoryAt(
      `/acme/boards/${BOARD_ID}/history?until=2026-11-14`,
    );
    await screen.findByText("Up to Nov 14");
    await waitFor(() => expect(view.client.isFetching()).toBe(0));
    const seeded = historyRequests.length;

    await user.click(screen.getByRole("button", { name: "Show latest" }));

    await waitFor(() => expect(screen.queryByText("Up to Nov 14")).toBeNull());
    expect(view.router.state.location.pathname).toBe(
      `/acme/boards/${BOARD_ID}/history`,
    );
    expect(view.router.state.location.search).toBe("");
    await waitFor(() =>
      expect(historyRequests.length).toBeGreaterThan(seeded),
    );
    expect(historyRequests.at(-1)!.searchParams.has("before")).toBe(false);
  });

  it("is unchanged without the parameter", async () => {
    // Guard: the board's history as it reads today.
    const view = renderBoardHistoryAt(`/acme/boards/${BOARD_ID}/history`);
    await screen.findByText(SUMMARY, { exact: false });
    await waitFor(() => expect(view.client.isFetching()).toBe(0));

    expect(historyRequests[0]!.searchParams.has("before")).toBe(false);
    expect(screen.queryByText(/^Up to /)).toBeNull();
  });

  // A real calendar day is not enough: the API takes no cursor past year
  // 2999 or before 1970, and 9999-12-31 would ask for "+010000-01-01".
  it.each(["2026-13-45", "9999-12-31", "3000-01-01", "1969-12-31", "0001-01-01"])(
    "ignores an unusable day (%j) rather than sending a broken cursor",
    async (value) => {
      const view = renderBoardHistoryAt(
        `/acme/boards/${BOARD_ID}/history?until=${value}`,
      );
      await screen.findByText(SUMMARY, { exact: false });
      await waitFor(() => expect(view.client.isFetching()).toBe(0));

      expect(historyRequests[0]!.searchParams.has("before")).toBe(false);
      expect(screen.queryByText(/^Up to /)).toBeNull();
    },
  );

  it.each(["1970-01-01", "2999-12-31"])(
    "still takes a day at the edge of the range (%j)",
    async (value) => {
      renderBoardHistoryAt(`/acme/boards/${BOARD_ID}/history?until=${value}`);
      await screen.findByText(SUMMARY, { exact: false });

      expect(historyRequests[0]!.searchParams.has("before")).toBe(true);
    },
  );
});
