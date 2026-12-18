// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { QueryClient } from "@tanstack/react-query";
import { workspaceKeys, boardKeys } from "@/lib/query-keys";
import { beforeEach, expect, it } from "vitest";
import { renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { WorkspacesPage } from "../WorkspacesPage";

let reads = 0;
const grouped = "/api/me/resolution-center/question-counts";
const timestamp = "2026-06-01T00:00:00Z";
const counts = { counts: { atlas: 104, orbit: 0 }, status: "complete", total: 104, checked_at: timestamp };

beforeEach(() => {
  reads = 0;
  localStorage.clear();
  sessionStorage.clear();
  server.use(
    http.get("/api/me", () => HttpResponse.json({
      id: "me", name: "Reader", email: "user@example.test", decision_requests_available: true,
    })),
    http.get("/api/workspaces", () => HttpResponse.json(["Orbit", "Atlas"].map((name, index) => ({
      id: name, name, slug: name.toLowerCase(), created_at: timestamp, updated_at: timestamp,
      last_activity_at: index ? timestamp : "2026-07-01T00:00:00Z", board_count: 1, card_count: 0,
    })))),
    http.get(grouped, () => {
      reads++;
      return HttpResponse.json(counts);
    }),
    http.get("/api/me/resolution-center/question-count", () => HttpResponse.json({ count: 104 })),
    http.get("/api/workspaces/:slug/boards", () => HttpResponse.json([])),
    http.get("/api/me/resolution-center", ({ request }) => {
      const scope = new URL(request.url).searchParams.get("workspace");
      const item = {
        id: "decision", workspace: "atlas", source_type: "note", source_scope: "workspace", board_id: null,
        sender_id: "sender", sender_name: "Alex", responder_id: "me", question: "Where should we go?",
        sent_at: timestamp, source_title: "Journey",
      };
      return HttpResponse.json({
        questions: { status: "complete", items: scope === "atlas" ? [
          item, { ...item, id: "private", responder_id: "another", question: "Private question" },
          { ...item, id: "misrouted", workspace: "orbit", question: "Different workspace" },
        ] : [] },
        approvals: { status: "complete", items: [] }, checked_at: timestamp,
      });
    }),
  );
});

it("separates direct workspace entry, preview and the scoped count, without fetching per row", async () => {
  const user = userEvent.setup();
  renderWithProviders(<WorkspacesPage />);
  const pending = await screen.findByRole("link", { name: /104.*Atlas/ });
  expect(pending).toHaveAttribute("href", "/-/resolution-center?scope=atlas");
  expect(pending).toHaveTextContent("104");
  expect(reads).toBe(1);
  expect(screen.getAllByRole("rowheader")[0]).toHaveTextContent("Atlas");
  expect(screen.getByRole("link", { name: "Atlas" })).toHaveAttribute("href", "/atlas");
  expect(screen.queryByRole("link", { name: /0.*Orbit/ })).toBeNull();
  const preview = screen.getByRole("button", { name: "View summary for Atlas" });
  expect(preview).toHaveTextContent(/^$/);
  await user.click(preview);
  expect(preview).toHaveAttribute("aria-pressed", "true");
  const aside = within(screen.getByRole("complementary"));
  expect(aside.getByRole("heading", { name: "Atlas" })).toBeInTheDocument();
  expect(await aside.findByRole("link", { name: /Where should we go/ })).toHaveAttribute(
    "href", "/-/resolution-center?workspace=atlas&source_scope=workspace&question=decision&scope=atlas",
  );
  expect(screen.queryByText(/Private question|Different workspace/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "View summary for Orbit" }));
  expect(screen.queryByText(/Where should we go/)).toBeNull();
  await user.click(screen.getByRole("button", { name: "Back to global activity" }));
  expect(screen.getByRole("region", { name: /activity trend/i })).toBeInTheDocument();
});

it.each([
  { ...counts, counts: { atlas: 104 } },
  { ...counts, status: "partial" },
  { ...counts, total: 1 },
])("discards incomplete totals and offers a retry", async (data) => {
  const user = userEvent.setup();
  let fail = true;
  server.use(http.get(grouped, () => HttpResponse.json(fail ? data : counts)));
  renderWithProviders(<WorkspacesPage />);
  const retry = await screen.findByRole("button", { name: "Retry question counts" });
  expect(screen.queryByRole("link", { name: /104.*Atlas/ })).toBeNull();
  expect(screen.getAllByRole("rowheader")[0]).toHaveTextContent("Orbit");
  fail = false;
  await user.click(retry);
  expect(await screen.findByRole("link", { name: /104.*Atlas/ })).toBeInTheDocument();
});

it("keeps an explicit activity sort when counts arrive", async () => {
  localStorage.setItem("valaris.workspaceSort", "activity");
  renderWithProviders(<WorkspacesPage />);
  await screen.findByRole("link", { name: /104.*Atlas/ });
  expect(screen.getAllByRole("rowheader")[0]).toHaveTextContent("Orbit");
});

it("labels the transition to zero only when pending questions are grouped", async () => {
  const user = userEvent.setup();
  renderWithProviders(<WorkspacesPage />);
  await screen.findByRole("link", { name: /104.*Atlas/ });
  expect(screen.getByText("No pending questions")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Activity" }));
  expect(screen.queryByText("No pending questions")).toBeNull();
});

it("does not discard a filter when folding the controls", async () => {
  const user = userEvent.setup();
  renderWithProviders(<WorkspacesPage />);
  await screen.findByRole("link", { name: /104.*Atlas/ });
  const toggle = screen.getByRole("button", { name: "Filter workspaces" });
  await user.click(toggle);
  const filter = screen.getByRole("button", { name: /Without cards/ });
  await user.click(filter);
  await user.click(toggle);
  expect(toggle).toHaveAttribute("aria-expanded", "false");
  await user.click(toggle);
  expect(filter).toHaveAttribute("aria-pressed", "true");
});

it("opens an ordinary preview when a server without decisions has a fresh directory", async () => {
  const user = userEvent.setup();
  server.use(http.get("/api/me", () => HttpResponse.json({ id: "me", name: "Reader", email: "user@example.test" })));
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });
  client.setQueryData(workspaceKeys.all, [{
    id: "Atlas", slug: "atlas", name: "Atlas", created_at: timestamp, updated_at: timestamp,
  }]);
  renderWithProviders(<WorkspacesPage />, { queryClient: client });
  await user.click(screen.getByRole("button", { name: "View summary for Atlas" }));
  expect(await screen.findByRole("heading", { name: "Atlas" })).toBeInTheDocument();
  expect(reads).toBe(0);
});

it("rechecks board access before showing a previously cached board in a preview", async () => {
  const user = userEvent.setup();
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 30_000, retry: false } } });
  client.setQueryData(boardKeys.byWorkspace("atlas"), [{
    id: "old", workspace_id: "Atlas", name: "Former board", created_at: timestamp, updated_at: timestamp,
  }]);
  renderWithProviders(<WorkspacesPage />, { queryClient: client });
  await screen.findByRole("link", { name: /104.*Atlas/ });
  await user.click(screen.getByRole("button", { name: "View summary for Atlas" }));
  expect(screen.queryByText("Former board")).toBeNull();
  expect(await screen.findByText("No boards yet.")).toBeInTheDocument();
});

it("restores a filtered-out preview only until the person chooses another workspace", async () => {
  const user = userEvent.setup();
  renderWithProviders(<WorkspacesPage />);
  await screen.findByRole("link", { name: /104.*Atlas/ });
  const search = screen.getByRole("textbox", { name: /search workspaces/i });
  await user.click(screen.getByRole("button", { name: "View summary for Atlas" }));
  await user.type(search, "orbit");
  expect(screen.queryByRole("heading", { name: "Atlas" })).toBeNull();
  expect(screen.getByRole("region", { name: /activity trend/i })).toBeInTheDocument();
  await user.clear(search);
  expect(screen.getByRole("heading", { name: "Atlas" })).toBeInTheDocument();
  await user.type(search, "orbit");
  await user.click(screen.getByRole("button", { name: "View summary for Orbit" }));
  await user.clear(search);
  expect(screen.getByRole("heading", { name: "Orbit" })).toBeInTheDocument();
});

it("offers a single invitation in an empty directory", async () => {
  server.use(http.get("/api/workspaces", () => HttpResponse.json([])));
  renderWithProviders(<WorkspacesPage />);
  await screen.findByText("You have no workspaces yet.");
  expect(screen.getAllByRole("button", { name: /new workspace|create workspace/i })).toHaveLength(1);
});

it("keeps activity on Home without advertising a separate destination in navigation", async () => {
  const user = userEvent.setup();
  renderWithProviders(<WorkspacesPage />);
  const nav = within(screen.getByRole("navigation", { name: "Navigation" }));
  expect(nav.queryByRole("button", { name: "Global activity" })).toBeNull();
  expect(nav.queryByRole("link", { name: "Global activity" })).toBeNull();
  expect(screen.getByRole("region", { name: /activity trend/i })).toBeInTheDocument();
  await user.click(await screen.findByRole("button", { name: "View summary for Atlas" }));
  expect(screen.queryByRole("region", { name: /activity trend/i })).toBeNull();
  await user.click(screen.getByRole("button", { name: "Back to global activity" }));
  expect(screen.getByRole("region", { name: /activity trend/i })).toBeInTheDocument();
});
