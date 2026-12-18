// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { WorkspaceHistoryPage } from "@/pages/WorkspaceHistoryPage";
import { http, HttpResponse, server } from "@/test/msw-server";
import { renderBrowserNavigationRouter } from "@/test/navigation-router";
import { screen, stubReducedMotion, userEvent, waitFor } from "@/test/test-utils";
import type { Activity } from "@/types/activity";

const SUMMARY = "updated card Evidence for the day";

const row: Activity = {
  id: "activity-1",
  workspace_id: "workspace-acme",
  board_id: "41000000-0000-4000-8000-000000000001",
  actor_id: "user-me",
  actor_name: "Owner",
  actor_email: "owner@example.test",
  agent_id: null,
  entity_type: "card",
  entity_id: "card-41",
  action: "updated",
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
    http.get("/api/workspaces/acme/history", ({ request }) => {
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

function renderHistoryAt(path: string) {
  const view = renderBrowserNavigationRouter(
    [{ path: "/:slug/history", element: <WorkspaceHistoryPage /> }],
    path,
  );
  views.push(view);
  return view;
}

function cursorOf(request: URL) {
  const before = request.searchParams.get("before");
  return before === null ? null : Date.parse(before);
}

describe("WorkspaceHistoryPage ?until=<day>", () => {
  it("starts the list at the end of that day in the viewer's own zone", async () => {
    renderHistoryAt("/acme/history?until=2026-11-14");
    await screen.findByText(SUMMARY, { exact: false });

    // The trend's days are the viewer's local days, so the cursor is local too.
    // Built with the local-time Date constructor on both sides, this holds in
    // whichever zone the suite runs. Either the day's last instant or the next
    // midnight is a correct exclusive bound.
    const lastSecond = new Date(2026, 10, 14, 23, 59, 59).getTime();
    const nextMidnight = new Date(2026, 10, 15, 0, 0, 0).getTime();
    const cursor = cursorOf(historyRequests[0]!);
    expect(cursor).not.toBeNull();
    expect(cursor!).toBeGreaterThanOrEqual(lastSecond);
    expect(cursor!).toBeLessThanOrEqual(nextMidnight);
  });

  it("never asks for the newest page first when a day was requested", async () => {
    const view = renderHistoryAt("/acme/history?until=2026-11-14");
    await screen.findByText(SUMMARY, { exact: false });
    await waitFor(() => expect(view.client.isFetching()).toBe(0));

    expect(historyRequests.length).toBeGreaterThan(0);
    for (const request of historyRequests) {
      expect(request.searchParams.has("before")).toBe(true);
      expect(request.searchParams.get("limit")).toBe("50");
      expect(request.searchParams.get("summary")).toBe("true");
    }
  });

  it("says which day the list runs up to", async () => {
    renderHistoryAt("/acme/history?until=2026-11-14");

    expect(await screen.findByText("Up to Nov 14")).toBeInTheDocument();
  });

  it("returns to the latest activity when the day is dismissed", async () => {
    const user = userEvent.setup();
    const view = renderHistoryAt("/acme/history?until=2026-11-14");
    await screen.findByText("Up to Nov 14");
    await waitFor(() => expect(view.client.isFetching()).toBe(0));
    const seeded = historyRequests.length;

    await user.click(screen.getByRole("button", { name: "Show latest" }));

    await waitFor(() => expect(screen.queryByText("Up to Nov 14")).toBeNull());
    expect(view.router.state.location.pathname).toBe("/acme/history");
    expect(view.router.state.location.search).toBe("");
    await waitFor(() =>
      expect(historyRequests.length).toBeGreaterThan(seeded),
    );
    expect(historyRequests.at(-1)!.searchParams.has("before")).toBe(false);
  });

  it("is unchanged without the parameter", async () => {
    const view = renderHistoryAt("/acme/history");
    await screen.findByText(SUMMARY, { exact: false });
    await waitFor(() => expect(view.client.isFetching()).toBe(0));

    expect(historyRequests[0]!.searchParams.has("before")).toBe(false);
    expect(screen.queryByText(/^Up to /)).toBeNull();
    expect(screen.queryByRole("button", { name: "Show latest" })).toBeNull();
  });

  // A real calendar day is not enough: the API takes no cursor past year
  // 2999 or before 1970, and 9999-12-31 would ask for "+010000-01-01".
  it.each([
    "yesterday",
    "2026-13-45",
    "",
    "9999-12-31",
    "3000-01-01",
    "1969-12-31",
    "0001-01-01",
  ])(
    "ignores an unusable day (%j) rather than sending a broken cursor",
    async (value) => {
      const view = renderHistoryAt(`/acme/history?until=${value}`);
      await screen.findByText(SUMMARY, { exact: false });
      await waitFor(() => expect(view.client.isFetching()).toBe(0));

      expect(historyRequests[0]!.searchParams.has("before")).toBe(false);
      expect(screen.queryByText(/^Up to /)).toBeNull();
    },
  );

  it.each(["1970-01-01", "2999-12-31"])(
    "still takes a day at the edge of the range (%j)",
    async (value) => {
      renderHistoryAt(`/acme/history?until=${value}`);
      await screen.findByText(SUMMARY, { exact: false });

      expect(historyRequests[0]!.searchParams.has("before")).toBe(true);
    },
  );

  it("titles the page with the place's name and no eyebrow above it", async () => {
    renderHistoryAt("/acme/history");

    const title = await screen.findByRole("heading", { level: 1, name: "Workspace history" });
    expect(title.previousElementSibling).toBeNull();
  });

  it("keeps the type, action and search filters working alongside the day", async () => {
    const user = userEvent.setup();
    renderHistoryAt("/acme/history?until=2026-11-14");
    await screen.findByText("Up to Nov 14");

    await user.type(screen.getByPlaceholderText("Search activity..."), "evidence");

    await waitFor(() =>
      expect(
        historyRequests.some(
          (request) =>
            request.searchParams.get("search") === "evidence" &&
            request.searchParams.has("before"),
        ),
      ).toBe(true),
    );
    expect(screen.getByText("Up to Nov 14")).toBeInTheDocument();
  });
});
