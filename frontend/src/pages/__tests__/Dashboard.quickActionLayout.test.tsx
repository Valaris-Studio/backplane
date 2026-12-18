// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Route, Routes, useLocation } from "react-router-dom";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { apiKey, stubMatchMedia } from "@/features/mcp-onboarding/__tests__/wizard-harness";
import { Dashboard } from "../Dashboard";

const SLUG = "acme";
const SEEN_KEY = `valaris:onboardingWelcome:seen:${SLUG}`;

// The four quick actions the tiles used to offer stay one click from the panel's
// head: new board, new note, add channel and connect your agent (also offered by
// the setup line while setup is incomplete). An MCP agent is not a runner, so the
// connection does not live under Runners.

function installWorkspaceHandlers() {
  server.use(
    http.get(`/api/workspaces/${SLUG}/summary`, () =>
      HttpResponse.json({
        board_count: 1,
        card_count: 1,
        note_count: 0,
        channel_count: 0,
        recent_activity: [],
      }),
    ),
    http.get(`/api/workspaces/${SLUG}/boards`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/members`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/resources`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/agents/metrics`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/executions`, () => HttpResponse.json([])),
    // An agent already connected: the head's quiet action is then the way to the wizard
    // (while no agent is connected, the callout line is, and the head leaves it out).
    http.get("/api/me/api-keys", () =>
      HttpResponse.json([apiKey({ last_used_at: "2026-08-04T09:00:00Z" })]),
    ),
  );
}

beforeEach(() => {
  window.localStorage.clear();
  window.localStorage.setItem(SEEN_KEY, "1");
  stubMatchMedia(true);
  installWorkspaceHandlers();
});

afterEach(() => stubMatchMedia(false));

function NotesDestination() {
  const location = useLocation();
  return <output>{location.pathname + location.search}</output>;
}

function renderDashboard() {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug" element={<Dashboard />} />
      <Route path="/:slug/notes" element={<NotesDestination />} />
    </Routes>,
    { routerProps: { initialEntries: [`/${SLUG}`] } },
  );
}

async function pageHead() {
  return (await screen.findByRole("heading", { level: 1 })).closest("header")!;
}

// The head renders its actions twice and displays one per width (jsdom applies no media
// queries, so both are in the tree here): beside the title from 768px, after the status
// sentence below it.
async function wideActions() {
  return within(await pageHead()).getByTestId("panel-actions");
}

async function narrowActions() {
  return within(await pageHead()).getByTestId("panel-actions-narrow");
}

describe("Dashboard quick actions stay one click away", () => {
  it.each([
    ["New board", "Create board"],
    ["New note", "New note"],
    ["Add channel", "New channel"],
  ])("opens %s from the page head", async (control, dialogTitle) => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderDashboard();

    await user.click(within(await wideActions()).getByRole("button", { name: control }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByText(new RegExp(dialogTitle, "i")).length).toBeGreaterThan(0);
  });

  it.each([
    ["New board", "Create board"],
    ["New note", "New note"],
    ["Add channel", "New channel"],
  ])("opens %s from the phone's copy of the actions, with the same dialog", async (control, dialogTitle) => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderDashboard();

    await user.click(within(await narrowActions()).getByRole("button", { name: control }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getAllByText(new RegExp(dialogTitle, "i")).length).toBeGreaterThan(0);
  });

  it("opens the agent connection from the page head, not from Runners", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderDashboard();

    await pageHead();
    const runners = (await screen.findByRole("heading", { name: "Runners" })).closest("section")!;
    expect(within(runners).queryByRole("button", { name: "Connect your agent" })).not.toBeInTheDocument();
    await user.click(await within(screen.getByTestId("panel-actions")).findByRole("button", { name: "Connect your agent" }));

    expect(await screen.findByText("Connect your coding agent")).toBeInTheDocument();
  });

  // Accessibility review F20 with the lead's ruling: Tab follows what is on screen at both
  // widths, without CSS `order`. From 768px the actions sit on the title's row and come right
  // after the title; under 768px comp 06 puts the status sentence first and the actions after.
  // Each rendering is displayed at one width only, so the other is out of the Tab order.
  it("from 768px: the actions come right after the title, before the totals and the sentence", async () => {
    renderDashboard();

    const head = await pageHead();
    const wide = await wideActions();
    expect(head.children[0]!.tagName).toBe("H1");
    expect(head.children[1]).toBe(wide);
    expect(wide.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(wide.className).toContain("md:flex");
    const totalsLink = within(head).getByRole("link", { name: /boards?$/i });
    expect(wide.compareDocumentPosition(totalsLink) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it("under 768px: the status sentence comes first, then the actions, as comp 06 draws", async () => {
    renderDashboard();

    const head = await pageHead();
    const narrow = await narrowActions();
    expect(narrow.className).toContain("md:hidden");
    const totalsLink = within(head).getByRole("link", { name: /boards?$/i });
    const sentence = head.querySelector("[data-testid='workspace-status-sentence']")!;
    expect(sentence).not.toBeNull();
    expect(totalsLink.compareDocumentPosition(narrow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(sentence.compareDocumentPosition(narrow) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // No CSS order anywhere in the head: the displayed DOM is the reading order.
    for (const element of head.querySelectorAll("*")) {
      expect(element.className.toString()).not.toMatch(/(^|\s)(\w+:)?order-/);
    }
  });

  // The lead's phone pass: comp 06's rhythm under 768px, 26px between the page's blocks and
  // the setup and connect lines set close as a pair; from 768px the spacing is unchanged.
  it("keeps comp 06's rhythm on a phone and the wide spacing from 768px", async () => {
    renderDashboard();

    const head = await pageHead();
    const page = head.parentElement!;
    expect(page.className).toContain("gap-y-[26px]");
    expect(page.className).toContain("md:gap-y-[32px]");
    const lines = head.lastElementChild!;
    expect(lines.className).toContain("gap-y-[4px]");
    expect(lines.className).toContain("md:gap-y-[12px]");
  });

  it("orders the phone's actions as shown: the main pair first, the quiet actions after", async () => {
    renderDashboard();

    const narrow = await narrowActions();
    await within(narrow).findByRole("button", { name: "Connect your agent" });
    expect(within(narrow).getAllByRole("button").map((button) => button.textContent)).toEqual([
      "New note",
      "New board",
      "Connect your agent",
      "Add channel",
    ]);
  });

  it("keeps the quiet actions first and the primary action last in the head", async () => {
    renderDashboard();

    await pageHead();
    await within(screen.getByTestId("panel-actions")).findByRole("button", { name: "Connect your agent" });
    const buttons = within(screen.getByTestId("panel-actions")).getAllByRole("button");
    expect(buttons.map((button) => button.textContent)).toEqual([
      "Connect your agent",
      "Add channel",
      "New note",
      "New board",
    ]);
  });
});

describe("Dashboard New note", () => {
  it.each(["Create", "Create & close"])("respects %s for the returned workspace note", async (action) => {
    let writes = 0;
    server.use(http.post(`/api/workspaces/${SLUG}/notes`, () => {
      writes++;
      return HttpResponse.json({ id: "created-37", board_id: null }, { status: 201 });
    }));
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderDashboard();
    await user.click(within(await wideActions()).getByRole("button", { name: "New note" }));
    await user.type(screen.getByPlaceholderText("Note title"), "Delivery dates");
    await user.click(screen.getByText(action, { selector: "button", exact: true }));
    await waitFor(() => expect(screen.queryByPlaceholderText("Note title")).not.toBeInTheDocument());
    expect(writes).toBe(1);
    if (action === "Create") {
      expect(await screen.findByText("/acme/notes?note=created-37")).toBeVisible();
    } else {
      expect(within(await wideActions()).getByRole("button", { name: "New note" })).toBeInTheDocument();
    }
  });
});
