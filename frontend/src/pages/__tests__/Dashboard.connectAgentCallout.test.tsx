// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import {
  renderWithProviders,
  screen,
  waitFor,
  userEvent,
  within,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { apiKey, stubMatchMedia } from "@/features/mcp-onboarding/__tests__/wizard-harness";
import { mcpConnection, mockMcpConnections, mockRemoteMcpOn } from "@/test/mcp-connection-fixture";
import { Dashboard } from "../Dashboard";

// Card 2793987e: connecting a coding agent over MCP is THE activation step, so
// the prompt must be unmissable until it has happened — including on a
// brand-new empty workspace, whose users need it most. "Has happened" is
// derived from live key data (any key with last_used_at), never a stored flag.

const SLUG = "acme";
const SEEN_KEY = `valaris:onboardingWelcome:seen:${SLUG}`;

function installWorkspaceHandlers({ boardCount = 0 }: { boardCount?: number } = {}) {
  server.use(
    http.get(`/api/workspaces/${SLUG}/summary`, () =>
      HttpResponse.json({
        board_count: boardCount,
        card_count: boardCount,
        note_count: 0,
        channel_count: 0,
        recent_activity: [],
      }),
    ),
    http.get(`/api/workspaces/${SLUG}/boards`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/members`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/resources`, () => HttpResponse.json([])),
    http.get(`/api/workspaces/${SLUG}/agents/metrics`, () =>
      HttpResponse.json([]),
    ),
    http.get(`/api/workspaces/${SLUG}/executions`, () => HttpResponse.json([])),
  );
}

function mockKeys(keys: unknown[]) {
  server.use(http.get("/api/me/api-keys", () => HttpResponse.json(keys)));
}

beforeEach(() => {
  window.localStorage.clear();
  // The welcome modal would otherwise sit over the empty-workspace dashboard
  // and swallow the CTA click.
  window.localStorage.setItem(SEEN_KEY, "1");
  stubMatchMedia(true);
});

afterEach(() => stubMatchMedia(false));

// The permanent entry: a quiet action among the page head's actions once the callout
// is not the way in.
async function headConnectControl() {
  return within(await screen.findByTestId("panel-actions")).findByRole("button", { name: "Connect your agent" });
}

function renderDashboard() {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug" element={<Dashboard />} />
    </Routes>,
    { routerProps: { initialEntries: [`/${SLUG}`] } },
  );
}

describe("Dashboard — connect-agent callout gating", () => {
  it("renders the callout on an EMPTY workspace, where the wizard was previously unreachable", async () => {
    installWorkspaceHandlers({ boardCount: 0 });
    mockKeys([]);
    renderDashboard();

    expect(
      await screen.findByTestId("connect-agent-callout"),
    ).toBeInTheDocument();
    // Confirms we really are in the empty branch: no runner section yet.
    expect(screen.queryByRole("heading", { name: "Runners" })).toBeNull();
  });

  it("renders the callout on a POPULATED workspace while no key has been used", async () => {
    installWorkspaceHandlers({ boardCount: 3 });
    mockKeys([apiKey({ last_used_at: null })]);
    renderDashboard();

    expect(
      await screen.findByTestId("connect-agent-callout"),
    ).toBeInTheDocument();
  });

  it("hides the callout once any key has been used", async () => {
    installWorkspaceHandlers({ boardCount: 3 });
    mockKeys([
      apiKey({ id: "k1", last_used_at: null }),
      apiKey({ id: "k2", last_used_at: "2026-08-04T09:00:00Z" }),
    ]);
    renderDashboard();

    // The page head keeps the wizard one click away for good.
    expect(await headConnectControl()).toBeInTheDocument();
    expect(screen.queryByTestId("connect-agent-callout")).toBeNull();
  });

  it("renders nothing prominent while the key list is unknown (loading or errored), and keeps the head's entry", async () => {
    installWorkspaceHandlers({ boardCount: 3 });
    server.use(
      http.get("/api/me/api-keys", () =>
        HttpResponse.json({ detail: "boom" }, { status: 500 }),
      ),
    );
    renderDashboard();

    await screen.findByRole("heading", { name: "Runners" });
    await waitFor(() =>
      expect(screen.queryByTestId("connect-agent-callout")).toBeNull(),
    );
    expect(await headConnectControl()).toBeInTheDocument();
  });
});

// Design review finding 2: one entry at a time. While the callout shows it is the
// entry; after it is dismissed (or an agent is connected) the head's quiet action is;
// the setup line names the agent only while it is a missing step.
describe("Dashboard — one connect-agent entry at a time", () => {
  // The head's actions are rendered twice and one copy is displayed per width; jsdom keeps
  // both, so the phone's copy is set aside here (it mirrors the wide one).
  function connectControls() {
    return screen
      .queryAllByRole("button", { name: "Connect your agent" })
      .filter((control) => !control.closest("[data-testid='panel-actions-narrow']"));
  }

  it("while the callout shows, it is the only connect control on the page", async () => {
    installWorkspaceHandlers({ boardCount: 3 });
    mockKeys([]);
    renderDashboard();

    const callout = await screen.findByTestId("connect-agent-callout");
    await screen.findByTestId("workspace-setup-line");
    expect(within(screen.getByTestId("panel-actions")).queryByRole("button", { name: "Connect your agent" })).toBeNull();
    expect(within(screen.getByTestId("panel-actions-narrow")).queryByRole("button", { name: "Connect your agent" })).toBeNull();
    expect(connectControls()).toEqual([within(callout).getByTestId("connect-agent-callout-cta")]);
  });

  it("once the callout is dismissed, the head's action takes over and the setup line lists the missing agent", async () => {
    installWorkspaceHandlers({ boardCount: 3 });
    mockKeys([]);
    const user = userEvent.setup();
    renderDashboard();

    await user.click(await screen.findByTestId("connect-agent-callout-dismiss"));

    expect(await headConnectControl()).toBeInTheDocument();
    expect(within(screen.getByTestId("workspace-setup-line")).getByRole("button", { name: "Connect your agent" })).toBeInTheDocument();
    expect(screen.queryByTestId("connect-agent-callout")).toBeNull();
  });

  it("once an agent is connected, the setup line no longer lists it and the head keeps the way back", async () => {
    installWorkspaceHandlers({ boardCount: 3 });
    mockKeys([apiKey({ last_used_at: "2026-08-04T09:00:00Z" })]);
    renderDashboard();

    expect(await headConnectControl()).toBeInTheDocument();
    const setupLine = await screen.findByTestId("workspace-setup-line");
    expect(within(setupLine).queryByRole("button", { name: "Connect your agent" })).toBeNull();
    expect(connectControls()).toHaveLength(1);
  });
});

describe("Dashboard — connect-agent callout opens the wizard", () => {
  it("opens the wizard from the EMPTY-workspace branch", async () => {
    installWorkspaceHandlers({ boardCount: 0 });
    mockKeys([]);
    const user = userEvent.setup();
    renderDashboard();

    await user.click(await screen.findByTestId("connect-agent-callout-cta"));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
    expect(
      await screen.findByText("Connect your coding agent"),
    ).toBeInTheDocument();
  });

  it("opens the wizard from the populated-workspace branch", async () => {
    installWorkspaceHandlers({ boardCount: 3 });
    mockKeys([apiKey({ last_used_at: null })]);
    const user = userEvent.setup();
    renderDashboard();

    await user.click(await screen.findByTestId("connect-agent-callout-cta"));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("opens the wizard from the page head after the callout is gone", async () => {
    installWorkspaceHandlers({ boardCount: 3 });
    mockKeys([apiKey({ last_used_at: "2026-08-04T09:00:00Z" })]);
    const user = userEvent.setup();
    renderDashboard();

    await user.click(await headConnectControl());

    expect(await screen.findByText("Connect your coding agent")).toBeInTheDocument();
  });
});

describe("Dashboard — connect-agent callout with the remote MCP on", () => {
  beforeEach(() => {
    mockRemoteMcpOn();
    mockKeys([]);
  });

  it("hides the callout once a remote connection has read a board", async () => {
    installWorkspaceHandlers({ boardCount: 3 });
    let connectionsAnswered = false;
    server.use(
      http.get("/api/me/mcp-connections", () => {
        connectionsAnswered = true;
        return HttpResponse.json([mcpConnection({ first_board_read_at: "2026-12-07T10:05:00Z" })]);
      }),
    );
    renderDashboard();

    expect(await headConnectControl()).toBeInTheDocument();
    // Empty is the starting state, so it only counts once the answer is in.
    await waitFor(() => expect(connectionsAnswered).toBe(true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId("connect-agent-callout")).toBeNull();
  });

  it("offers the remote path until then, and opens the wizard on it", async () => {
    installWorkspaceHandlers({ boardCount: 0 });
    mockMcpConnections([mcpConnection({ status: "authorized", first_board_read_at: null })]);
    const user = userEvent.setup();
    renderDashboard();

    const callout = await screen.findByTestId("connect-agent-callout");
    expect(callout).toHaveTextContent(/read your boards/i);
    await user.click(screen.getByTestId("connect-agent-callout-cta"));

    expect(await screen.findByTestId("wizard-step-remote-verify")).toBeInTheDocument();
  });
});
