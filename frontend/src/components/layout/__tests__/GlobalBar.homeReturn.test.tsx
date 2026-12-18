// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, expect, it } from "vitest";
import { fireEvent } from "@testing-library/react";
import { ContextLink } from "@/components/shared/ContextLink";
import { emptyResponse } from "@/features/dashboard/__tests__/activity-trend-fixtures";
import { WorkspacesPage } from "@/pages/WorkspacesPage";
import { renderBrowserNavigationRouter } from "@/test/navigation-router";
import { http, HttpResponse, server } from "@/test/msw-server";
import { act, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { GlobalBar } from "../GlobalBar";

const center = "/-/resolution-center";
const scope = center + "?scope=atlas";
const stamp = "2026-12-01T00:00:00Z";

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  server.use(
    http.get("/api/auth/modes", () => HttpResponse.json({ companion_enabled: false })),
    http.get("/api/me", () => HttpResponse.json({
      id: "user-me", name: "Reader", email: "reader@example.test", decision_requests_available: true,
    })),
    http.get("/api/workspaces", () => HttpResponse.json(["Atlas", "Orbit"].map(name => ({
      id: name, name, slug: name.toLowerCase(), created_at: stamp, updated_at: stamp,
      last_activity_at: stamp, board_count: 1, card_count: 0,
    })))),
    http.get("/api/workspaces/atlas/boards", () => HttpResponse.json([])),
    http.get("/api/me/activity-trend", () => HttpResponse.json(emptyResponse(30))),
    http.get("/api/me/resolution-center/question-count", () => HttpResponse.json({ count: 1 })),
    http.get("/api/me/resolution-center/question-counts", () => HttpResponse.json({
      counts: { atlas: 1, orbit: 0 }, total: 1, status: "complete", checked_at: stamp,
    })),
    http.get("/api/me/resolution-center", () => HttpResponse.json({
      checked_at: stamp,
      approvals: { status: "complete", items: [] },
      questions: { status: "complete", total: 1, items: [{
        id: "q-1", workspace: "atlas", source_type: "note", source_scope: "workspace", board_id: null,
        sender_id: "author", sender_name: "Alex", responder_id: "user-me",
        question: "Ready to review?", sent_at: stamp, source_title: "Journey",
      }] },
    })),
  );
});

function renderAt(path = "/") {
  return renderBrowserNavigationRouter([
    { path: "/", element: <WorkspacesPage /> },
    { path: center, element: <GlobalBar /> },
    { path: "/other", element: <ContextLink to={scope}>Open elsewhere</ContextLink> },
  ], path);
}

function brand() {
  return within(screen.getByRole("banner")).getByRole("link", { name: "Backplane" });
}

it.each(["count", "summary", "all questions", "header"] as const)("returns from the center to the same directory entry and %s link", async (entry) => {
  const { router } = renderAt();
  const user = userEvent.setup();
  const search = await screen.findByRole("textbox", { name: /Search workspaces/i });
  await user.type(search, "atl");
  await user.click(screen.getByRole("button", { name: "Filter workspaces" }));
  await user.click(screen.getByRole("button", { name: /Without cards/ }));
  await user.click(screen.getByRole("button", { name: "View summary for Atlas" }));
  const area = () => document.querySelector<HTMLElement>('[data-panel-body="1"]')!;
  fireEvent.scroll(area(), { target: { scrollTop: 380 } });
  const opener = () => {
    if (entry === "count") return screen.getByRole("link", { name: "1 pending question in Atlas" });
    if (entry === "summary") return screen.getByRole("link", { name: /Ready to review/ });
    if (entry === "all questions") return screen.getByRole("link", { name: "View all" });
    return within(screen.getByRole("banner")).getByRole("link", { name: /Resolution center/ });
  };
  await screen.findByRole("link", { name: /Ready to review/ });
  const href = opener().getAttribute("href");
  await user.click(opener());
  await waitFor(() => expect(router.state.location.pathname).toBe(center));
  expect(router.state.location.pathname + router.state.location.search).toBe(href);
  expect(router.state.location.state).toEqual({
    bpReturn: { v: 1, originIdx: 0, originKey: expect.any(String) },
  });
  expect(brand()).toHaveAttribute("href", "/");
  await user.click(brand());
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(router.state.location.key).toBe("origin");
  expect(await screen.findByRole("textbox", { name: /Search workspaces/i })).toHaveValue("atl");
  await waitFor(() => expect(opener()).toHaveFocus());
  expect(await screen.findByRole("heading", { name: "Atlas" })).toBeInTheDocument();
  expect(area().scrollTop).toBe(380);
  const filter = screen.getByRole("button", { name: "Filter workspaces" });
  if (filter.getAttribute("aria-expanded") !== "true") await user.click(filter);
  expect(screen.getByRole("button", { name: /Without cards/ })).toHaveAttribute("aria-pressed", "true");
});

it.each(["external", "different origin", "stale reference"])("opens a clean home for %s", async (entry) => {
  const { router } = renderAt(entry === "different origin" ? "/other" : scope);
  const user = userEvent.setup();
  if (entry === "different origin") await user.click(screen.getByText("Open elsewhere"));
  if (entry === "stale reference") await act(async () => {
    await router.navigate(scope, { state: { bpReturn: { v: 1, originKey: "expired", originIdx: 0 } } });
  });
  await waitFor(() => expect(router.state.location.pathname).toBe(center));
  expect(brand()).toHaveAttribute("href", "/");
  await user.click(brand());
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(router.state.historyAction).toBe("PUSH");
  expect(await screen.findByRole("textbox", { name: /Search workspaces/i })).toHaveValue("");
});

it.each(["Open resolution center", "Journey"])("returns focus to the personal activity link %s", async name => {
  const { router } = renderAt();
  const user = userEvent.setup();
  await screen.findByRole("link", { name: "Journey" });
  await user.click(screen.getByRole("link", { name }));
  await waitFor(() => expect(router.state.location.pathname).toBe(center));
  await user.click(brand());
  await waitFor(() => expect(screen.getByRole("link", { name })).toHaveFocus());
  expect(router.state.location.key).toBe("origin");
});

it("leaves modified brand clicks to the browser and ignores a non-adjacent home", async () => {
  const { router } = renderAt("/?mode=directory");
  const user = userEvent.setup();
  await user.click(await screen.findByRole("link", { name: "1 pending question in Atlas" }));
  await waitFor(() => expect(router.state.location.pathname).toBe(center));
  const reference = router.state.location.state;
  let intercepted = false;
  document.addEventListener("click", event => {
    intercepted = event.defaultPrevented;
    event.preventDefault();
  }, { once: true });
  fireEvent.click(brand(), { ctrlKey: true });
  expect(intercepted).toBe(false);
  expect(router.state.location.pathname).toBe(center);
  await act(async () => { await router.navigate(center + "?view=watches", { state: reference }); });
  await user.click(brand());
  await waitFor(() => expect(router.state.location.pathname).toBe("/"));
  expect(router.state.historyAction).toBe("PUSH");
});
