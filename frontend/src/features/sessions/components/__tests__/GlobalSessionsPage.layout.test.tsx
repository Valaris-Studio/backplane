// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from "vitest";
import { renderWithProviders, screen, stubReducedMotion, userEvent, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { MAIN_CONTENT_ID } from "@/components/layout/main-content-id";
import { formatExactDateTime, formatWhen } from "@/lib/format";
import { stubAuthModes } from "../../__tests__/fixtures";
import { GlobalSessionsPage } from "../GlobalSessionsPage";

const workspace = { id: "ws-acme", slug: "acme", name: "Acme Platform" };
const session = {
  id: "root-1", workspace_id: workspace.id, workspace_slug: workspace.slug, workspace_name: workspace.name,
  board_id: null, board_name: null, parent_session_id: null, harness: "codex_cli", harness_display_name: "Codex CLI",
  title: "Review the frontend with the team", repository: "acme/widgets", branch: "feat/review", status: "active",
  display_state: "active", started_at: "2026-12-11T10:00:00Z", last_event_at: "2026-12-11T12:00:00Z", ended_at: null,
  ended_reason: null, idle_since: null, event_count: 3, activity_event_count: 2, coverage: "activity",
  capture_gaps: 0, capture_levels: ["standard"], child_count: 0, link_count: 0, link_preview: [],
};

beforeEach(() => {
  stubReducedMotion(true);
  stubAuthModes(true);
  server.use(
    http.get("/api/workspaces", () => HttpResponse.json([workspace])),
    http.get("/api/me", () => HttpResponse.json({ id: "user-me", name: "Me", email: "me@example.test", avatar_url: null })),
    http.get("/api/me/sessions", () => HttpResponse.json({ items: [session], next_cursor: null })),
  );
});

describe("the global sessions page", () => {
  it("sits under the global bar with one title, keeps its way home in the page, and lists sessions as rows", async () => {
    renderWithProviders(<GlobalSessionsPage />, { routerProps: { initialEntries: ["/-/sessions"] } });

    const link = await screen.findByRole("link", { name: session.title });
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("heading", { level: 1, name: "All your sessions" })).toBeVisible();
    expect(screen.getByRole("link", { name: "Backplane" })).toHaveAttribute("href", "/");
    expect(within(screen.getByRole("main")).getByRole("link", { name: "Back to home" })).toHaveAttribute("href", "/");
    // The skip link's target: it takes focus without a Tab stop or a ring around the page.
    expect(screen.getByRole("main")).toHaveAttribute("id", MAIN_CONTENT_ID);
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("main")).toHaveClass("focus:outline-none");

    const row = link.closest("li")!;
    expect(row.parentElement).toHaveAttribute("role", "list");
    expect(within(row).getByText("Live").closest("[data-status]")).toHaveAttribute("data-status", "live");
    expect(within(row).getByText("feat/review")).toHaveClass("font-data");
    expect(within(row).getByText("acme/widgets")).toHaveClass("font-data");
    const time = row.querySelector("time")!;
    expect(time.querySelector("[aria-hidden='true']")).toHaveTextContent(formatWhen(session.last_event_at));
    expect(time.querySelector(".sr-only")).toHaveTextContent(formatExactDateTime(session.last_event_at));
  });

  it("sits its title where the other global pages do, keeping the way home beside it", async () => {
    renderWithProviders(<GlobalSessionsPage />, { routerProps: { initialEntries: ["/-/sessions"] } });
    const title = await screen.findByRole("heading", { level: 1, name: "All your sessions" });
    const home = within(screen.getByRole("main")).getByRole("link", { name: "Back to home" });

    // The return link no longer sits on its own line above the title: it is one of the head's actions.
    expect(title.compareDocumentPosition(home) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(title.closest("header")).toContainElement(home);
  });

  it("says the same as a workspace's sessions page when nothing has been captured", async () => {
    server.use(
      http.get("/api/me/sessions", () => HttpResponse.json({ items: [], next_cursor: null })),
      http.get("/api/me/companion/installations", () => HttpResponse.json([])),
    );
    renderWithProviders(<GlobalSessionsPage />, { routerProps: { initialEntries: ["/-/sessions"] } });

    expect(await screen.findByRole("heading", { level: 2, name: "No captured sessions yet" })).toBeInTheDocument();
    expect(await screen.findByText(/Install it where they run, sign in from it/)).toBeInTheDocument();
    expect(screen.getByTestId("get-companion")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Setup guide" })).toHaveAttribute(
      "href",
      "/documentation/capturing-sessions-with-companion",
    );
  });

  it("tells a person with a paired computer what is left, without a workspace's Devices link", async () => {
    server.use(
      http.get("/api/me/sessions", () => HttpResponse.json({ items: [], next_cursor: null })),
      http.get("/api/me/companion/installations", () =>
        HttpResponse.json([{ installation_id: "mac", name: "Mac", revoked_at: null }]),
      ),
    );
    renderWithProviders(<GlobalSessionsPage />, { routerProps: { initialEntries: ["/-/sessions"] } });

    expect(await screen.findByRole("heading", { level: 2, name: "No captured sessions yet" })).toBeInTheDocument();
    expect(await screen.findByText(/Companion is connected\./)).toBeInTheDocument();
    expect(screen.queryByRole("link", { name: "Open devices" })).not.toBeInTheDocument();
    expect(screen.queryByTestId("get-companion")).not.toBeInTheDocument();
  });

  it("marks the filter disclosure as one that opens, and says whether it is open", async () => {
    renderWithProviders(<GlobalSessionsPage />, { routerProps: { initialEntries: ["/-/sessions"] } });
    await screen.findByRole("link", { name: session.title });
    const disclosure = screen.getByText("Filter sessions").closest("summary")!;

    expect(disclosure).toHaveAttribute("aria-expanded", "false");
    expect(disclosure.querySelector("svg[aria-hidden='true']")).not.toBeNull();

    await userEvent.setup().click(disclosure);

    expect(disclosure.closest("details")).toHaveAttribute("open");
    expect(disclosure).toHaveAttribute("aria-expanded", "true");
  });

  it("names each select by its label and then the value it shows, once", async () => {
    renderWithProviders(<GlobalSessionsPage />, { routerProps: { initialEntries: ["/-/sessions"] } });
    await screen.findByRole("link", { name: session.title });
    await userEvent.setup().click(screen.getByText("Filter sessions").closest("summary")!);

    expect(screen.getByRole("button", { name: "Workspace All workspaces" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Sort Recent activity" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Capture status All statuses" })).toBeInTheDocument();
  });

  it("gives every filter checkbox a 44px target with a coarse pointer, its whole label", async () => {
    renderWithProviders(<GlobalSessionsPage />, { routerProps: { initialEntries: ["/-/sessions"] } });
    await screen.findByRole("link", { name: session.title });
    await userEvent.setup().click(screen.getByText("Filter sessions").closest("summary")!);
    const boxes = screen.getAllByRole("checkbox");

    expect(boxes.length).toBeGreaterThan(0);
    for (const box of boxes) {
      expect(box.closest("label")).toHaveClass("pointer-coarse:min-h-[44px]");
      expect(box).toHaveClass("size-[16px]");
    }
  });
});
