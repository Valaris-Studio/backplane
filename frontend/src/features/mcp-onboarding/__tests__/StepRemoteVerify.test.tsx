// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import {
  REMOTE_MCP_URL,
  legacyMcpConnection,
  mcpConnection,
  mockMcpConnections,
} from "@/test/mcp-connection-fixture";
import type { McpConnection } from "@/types/mcp-connection";
import { REMOTE_VERIFY_POLL_MS, StepRemoteVerify } from "../components/StepRemoteVerify";
import { stubMatchMedia } from "./wizard-harness";

// Verified means one thing: the connection read a board it was granted
// (first_board_read_at). Consenting is not verifying, and holding tokens is
// not verifying. Nothing here may stand in for the agent's own read.

function renderVerify(ignoredConnectionIds: ReadonlySet<string> = new Set()) {
  const onBack = vi.fn();
  const onConnectAnother = vi.fn();
  const onDone = vi.fn();
  renderWithProviders(
    <StepRemoteVerify
      remoteMcpUrl={REMOTE_MCP_URL}
      ignoredConnectionIds={ignoredConnectionIds}
      onBack={onBack}
      onConnectAnother={onConnectAnother}
      onDone={onDone}
    />,
  );
  return { onBack, onConnectAnother, onDone };
}

function serveConnections(current: () => McpConnection[]) {
  const requests: string[] = [];
  server.use(
    http.all("/api/*", ({ request }) => {
      requests.push(`${request.method} ${new URL(request.url).pathname}`);
      if (request.method === "GET" && new URL(request.url).pathname === "/api/me/mcp-connections") {
        return HttpResponse.json(current());
      }
      return new HttpResponse(null, { status: 404 });
    }),
  );
  return requests;
}

beforeEach(() => stubMatchMedia(true));

afterEach(() => {
  stubMatchMedia(false);
  vi.useRealTimers();
});

describe("StepRemoteVerify: the state of the connection", () => {
  it("waits, politely, while nothing has arrived yet", async () => {
    mockMcpConnections([]);
    renderVerify();

    // One persistent live region: the state panels swap inside it, so each
    // change is announced without re-announcing the copyable check below.
    const waiting = await screen.findByTestId("wizard-remote-verify-waiting");
    const status = screen.getByRole("status");
    expect(status).toHaveAttribute("aria-live", "polite");
    expect(status).toContainElement(waiting);
    expect(screen.queryByTestId("wizard-remote-verify-verified")).toBeNull();
  });

  it("'I did this' checks again and explains what to look at when still nothing arrived", async () => {
    const requests = serveConnections(() => []);
    const user = userEvent.setup();
    renderVerify();

    await screen.findByTestId("wizard-remote-verify-waiting");
    const before = requests.length;
    await user.click(screen.getByRole("button", { name: /i did this/i }));

    await waitFor(() => expect(requests.length).toBeGreaterThan(before));
    const hints = await screen.findByTestId("wizard-remote-verify-hints");
    expect(hints).toHaveTextContent(REMOTE_MCP_URL);
    expect(hints).toHaveTextContent("codex mcp login backplane");
    expect(hints).toHaveTextContent("/mcp");
    expect(hints).toHaveTextContent(/allow/i);
    expect(hints).toHaveTextContent(/Team or Enterprise/);
  });

  it("separates consent from verification: authorized is allowed, not verified", async () => {
    mockMcpConnections([mcpConnection({ status: "authorized", last_used_at: null, first_board_read_at: null })]);
    renderVerify();

    const panel = await screen.findByTestId("wizard-remote-verify-authorized");
    expect(panel).toHaveTextContent(/allowed/i);
    expect(panel).toHaveTextContent("Codex");
    expect(screen.queryByTestId("wizard-remote-verify-verified")).toBeNull();
    expect(screen.queryByTestId("wizard-remote-check-prompt")).toBeNull();
  });

  it("separates holding tokens from verification: connected asks for a board read", async () => {
    mockMcpConnections([mcpConnection({ status: "connected", first_board_read_at: null })]);
    renderVerify();

    const panel = await screen.findByTestId("wizard-remote-verify-connected");
    expect(panel).toHaveTextContent(/read a board/i);
    expect(screen.getByRole("status")).not.toContainElement(screen.getByTestId("wizard-remote-check-prompt"));
    expect(screen.queryByTestId("wizard-remote-verify-verified")).toBeNull();
    const prompt = screen.getByTestId("wizard-remote-check-prompt").textContent!;
    expect(prompt).toContain("list_workspaces");
    expect(prompt).toContain("list_boards");
    expect(prompt).toContain("one of the workspace slugs it returns");
    expect(prompt).toContain("get_board");
    expect(prompt).toMatch(/read.only|do not create|never create/i);
    expect(prompt).not.toMatch(/vlr_|VALARIS_API_KEY|Bearer |curl|REST/);
  });

  it("calls it verified only once the connection has read a board", async () => {
    mockMcpConnections([
      mcpConnection({
        first_board_read_at: "2026-12-07T10:05:00Z",
        boards: [{ id: "board-1", name: "Pilot Board" }],
      }),
    ]);
    renderVerify();

    const panel = await screen.findByTestId("wizard-remote-verify-verified");
    expect(screen.getByRole("status")).toContainElement(panel);
    expect(panel).toHaveTextContent("Codex");
    expect(panel).toHaveTextContent("Pilot Board");
    expect(panel).toHaveTextContent("Acme");
    expect(screen.getByTestId("wizard-step-remote-verify")).not.toHaveTextContent(/mcpOnboarding\./);
  });

  it("lists every workspace a verified connection reaches, with its boards or All boards", async () => {
    mockMcpConnections([
      mcpConnection({
        first_board_read_at: "2026-12-07T10:05:00Z",
        workspaces: [
          {
            id: "ws-1",
            slug: "acme",
            name: "Acme",
            all_boards: false,
            boards: [{ id: "board-1", name: "Pilot Board" }],
            can_write: true,
          },
          { id: "ws-2", slug: "beta", name: "Beta", all_boards: true, boards: [], can_write: false },
        ],
      }),
    ]);
    renderVerify();

    const panel = await screen.findByTestId("wizard-remote-verify-verified");
    expect(panel).toHaveTextContent(/read a board in Acme or Beta on/);
    const acme = within(panel).getByText("Acme", { selector: "li > span" }).closest("li")!;
    expect(acme).toHaveTextContent("Pilot Board");
    const beta = within(panel).getByText("Beta", { selector: "li > span" }).closest("li")!;
    expect(beta).toHaveTextContent("All boards, including future ones");
    expect(panel).not.toHaveTextContent(/mcpOnboarding\.|settings\.mcpConnections\./);
  });

  it("verifies a connection from an older server, which sends one workspace and its boards", async () => {
    mockMcpConnections([
      legacyMcpConnection({
        first_board_read_at: "2026-12-07T10:05:00Z",
        boards: [
          { id: "board-1", name: "Pilot Board" },
          { id: "board-2", name: "Ops Board" },
        ],
      }),
    ]);
    renderVerify();

    const panel = await screen.findByTestId("wizard-remote-verify-verified");
    expect(panel).toHaveTextContent(/read a board in Acme on/);
    expect(panel).toHaveTextContent("Pilot Board");
    expect(panel).toHaveTextContent("Ops Board");
  });

  it("tells the person how to sign in again when the connection expired", async () => {
    mockMcpConnections([mcpConnection({ status: "expired" })]);
    renderVerify();

    const panel = await screen.findByTestId("wizard-remote-verify-expired");
    expect(panel).toHaveTextContent(/sign in again/i);
    expect(panel).toHaveTextContent("codex mcp login backplane");
    expect(panel).toHaveTextContent("/mcp");
  });

  it("says a revoked connection has ended and offers to connect again", async () => {
    mockMcpConnections([mcpConnection({ status: "revoked", revoked_at: "2026-12-07T10:00:00Z" })]);
    const user = userEvent.setup();
    const { onConnectAnother } = renderVerify();

    const panel = await screen.findByTestId("wizard-remote-verify-revoked");
    expect(panel).toHaveTextContent(/revoked/i);
    await user.click(screen.getByRole("button", { name: /connect another agent/i }));
    expect(onConnectAnother).toHaveBeenCalledTimes(1);
  });

  it("shows the newest connection it has not been told to ignore", async () => {
    mockMcpConnections([
      mcpConnection({ id: "conn-old-newer", status: "connected" }),
      mcpConnection({ id: "conn-new", status: "authorized", first_board_read_at: null }),
    ]);
    renderVerify(new Set(["conn-old-newer"]));

    expect(await screen.findByTestId("wizard-remote-verify-authorized")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-remote-verify-verified")).toBeNull();
  });

  it("renders the agent's own name as text", async () => {
    mockMcpConnections([
      mcpConnection({
        first_board_read_at: null,
        client: { client_id: "c", name: "<b>Totally Official</b>", uri: null },
      }),
    ]);
    renderVerify();

    expect(await screen.findByTestId("wizard-remote-verify-connected")).toHaveTextContent("<b>Totally Official</b>");
    expect(document.body.querySelector("b")).toBeNull();
  });
});

describe("StepRemoteVerify: watching while the person waits", () => {
  it("polls until the board read lands, then stops", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let connections: McpConnection[] = [];
    const requests = serveConnections(() => connections);
    renderVerify();

    await screen.findByTestId("wizard-remote-verify-waiting");
    connections = [mcpConnection({ status: "authorized", first_board_read_at: null })];
    await vi.advanceTimersByTimeAsync(REMOTE_VERIFY_POLL_MS + 100);
    expect(await screen.findByTestId("wizard-remote-verify-authorized")).toBeInTheDocument();

    connections = [mcpConnection({ status: "connected", first_board_read_at: null })];
    await vi.advanceTimersByTimeAsync(REMOTE_VERIFY_POLL_MS + 100);
    expect(await screen.findByTestId("wizard-remote-verify-connected")).toBeInTheDocument();

    connections = [mcpConnection({ status: "connected", first_board_read_at: "2026-12-07T10:05:00Z" })];
    await vi.advanceTimersByTimeAsync(REMOTE_VERIFY_POLL_MS + 100);
    expect(await screen.findByTestId("wizard-remote-verify-verified")).toBeInTheDocument();

    const settled = requests.length;
    await vi.advanceTimersByTimeAsync(REMOTE_VERIFY_POLL_MS * 3);
    expect(requests.length).toBe(settled);
  });

  it("only ever reads the person's connections: no fallback call stands in for the agent", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const requests = serveConnections(() => [mcpConnection({ first_board_read_at: null })]);
    renderVerify();

    await screen.findByTestId("wizard-remote-verify-connected");
    await vi.advanceTimersByTimeAsync(REMOTE_VERIFY_POLL_MS * 2 + 100);

    expect(new Set(requests)).toEqual(new Set(["GET /api/me/mcp-connections"]));
  });

  it.each([500, 0])("announces a failed check (%s) and retries on request", async (status) => {
    let failing = true;
    server.use(
      http.get("/api/me/mcp-connections", () =>
        failing
          ? status === 0
            ? HttpResponse.error()
            : new HttpResponse(null, { status })
          : HttpResponse.json([]),
      ),
    );
    const user = userEvent.setup();
    renderVerify();

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not check/i);
    failing = false;
    await user.click(screen.getByRole("button", { name: /retry/i }));
    expect(await screen.findByTestId("wizard-remote-verify-waiting")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("StepRemoteVerify: footer", () => {
  it("offers another agent once a connection is shown, even a pending one, and not while nothing arrived", async () => {
    let connections: McpConnection[] = [];
    serveConnections(() => connections);
    const user = userEvent.setup();
    const { onConnectAnother } = renderVerify();

    await screen.findByTestId("wizard-remote-verify-waiting");
    expect(screen.queryByRole("button", { name: /connect another agent/i })).toBeNull();

    connections = [mcpConnection({ status: "authorized", first_board_read_at: null })];
    await user.click(screen.getByRole("button", { name: /i did this/i }));
    await screen.findByTestId("wizard-remote-verify-authorized");
    await user.click(screen.getByRole("button", { name: /connect another agent/i }));
    expect(onConnectAnother).toHaveBeenCalledTimes(1);
  });

  it("goes back to the instructions and closes on done", async () => {
    mockMcpConnections([]);
    const user = userEvent.setup();
    const { onBack, onDone } = renderVerify();

    await screen.findByTestId("wizard-remote-verify-waiting");
    await user.click(screen.getByTestId("wizard-back"));
    await user.click(screen.getByTestId("wizard-done"));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});
