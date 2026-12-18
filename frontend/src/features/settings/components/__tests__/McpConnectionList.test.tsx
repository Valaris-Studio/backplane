// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach } from "vitest";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import {
  legacyMcpConnection,
  mcpConnection,
  mockAuthModes,
  mockMcpConnections,
  mockRemoteMcpOn,
} from "@/test/mcp-connection-fixture";
import { McpConnectionList } from "../McpConnectionList";

function connectionCard(name: string) {
  return screen.findByRole("article", { name });
}

function workspaceEntry(card: HTMLElement, name: string) {
  const entry = within(card).getByText(name, { selector: "span" }).closest("li");
  if (!entry) throw new Error(`No entry for workspace ${name}`);
  return entry;
}

beforeEach(() => {
  mockRemoteMcpOn();
});

describe("McpConnectionList: what each connection is and may do", () => {
  it("shows the agent, workspace, boards, permissions, status, last use and first read", async () => {
    mockMcpConnections([
      mcpConnection({
        boards: [
          { id: "board-1", name: "Pilot Board" },
          { id: "board-2", name: "Ops Board" },
        ],
        scopes: ["boards:read", "notes:write", "offline_access"],
      }),
    ]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(card).toHaveTextContent("Acme");
    expect(card).toHaveTextContent("Pilot Board");
    expect(card).toHaveTextContent("Ops Board");
    expect(card).toHaveTextContent(/read the chosen boards/i);
    expect(card).toHaveTextContent(/leave notes on cards/i);
    expect(card).toHaveTextContent(/stay connected/i);
    expect(within(card).getByText("Connected")).toBeInTheDocument();
    expect(card).toHaveTextContent(/last used/i);
    expect(card).toHaveTextContent(/first board read/i);
    expect(card).not.toHaveTextContent(/never|not yet/i);
    // A missing locale key renders as its own dotted path.
    expect(card).not.toHaveTextContent(/settings\.mcpConnections\./);
  });

  it("says when an agent has not been used or has not read a board yet", async () => {
    mockMcpConnections([
      mcpConnection({ status: "authorized", last_used_at: null, first_board_read_at: null }),
    ]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(within(card).getByText(/waiting for the agent/i)).toBeInTheDocument();
    expect(card).toHaveTextContent(/never/i);
    expect(card).toHaveTextContent(/not yet/i);
  });

  it("omits notes and staying connected when the connection was not given them", async () => {
    mockMcpConnections([mcpConnection({ scopes: ["boards:read"] })]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(card).toHaveTextContent(/read the chosen boards/i);
    expect(card).not.toHaveTextContent(/leave notes/i);
    expect(card).not.toHaveTextContent(/stay connected/i);
    expect(card).not.toHaveTextContent(/resolution center/i);
    expect(card).not.toHaveTextContent(/ask for decisions/i);
  });

  it("shows that it can ask for decisions, and where the person's role lets it only read them", async () => {
    mockMcpConnections([
      mcpConnection({
        scopes: ["boards:read", "decisions:request"],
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
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(within(card).getByText("Ask for decisions as you")).toBeInTheDocument();
    expect(card).toHaveTextContent(
      "Your role in Beta cannot send decision requests, so there the agent only reads them.",
    );
    expect(card).not.toHaveTextContent(/resolution center/i);
    expect(card).not.toHaveTextContent(/settings\.mcpConnections\./);
  });

  it("shows asking for decisions without a reading-only note where every role can send", async () => {
    mockMcpConnections([mcpConnection({ scopes: ["boards:read", "decisions:request", "offline_access"] })]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(within(card).getByText("Ask for decisions as you")).toBeInTheDocument();
    expect(card).not.toHaveTextContent(/only reads them/i);
  });

  it("shows that it can read the resolution center, without pausing it where the person can only read", async () => {
    mockMcpConnections([
      mcpConnection({ scopes: ["boards:read", "resolution:read", "offline_access"], can_write_notes: false }),
    ]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(within(card).getByText(/read only here/i)).toBeInTheDocument();
    expect(
      within(card).getByText(
        "Read your resolution center: the asks you track and the approvals waiting for you, in the workspaces and boards this connection reaches",
      ),
    ).toBeInTheDocument();
    expect(card).not.toHaveTextContent(/paused/i);
    expect(card).not.toHaveTextContent(/settings\.mcpConnections\./);
  });

  it("says plainly when the person's role no longer allows the notes it was given", async () => {
    mockMcpConnections([
      mcpConnection({ scopes: ["boards:read", "notes:write"], can_write_notes: false }),
    ]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(card).toHaveTextContent(/leave notes on cards/i);
    expect(card).toHaveTextContent("Your role in Acme cannot leave notes, so this is paused there.");
  });

  it("shows each workspace it reaches: All boards or its boards, and where it can only read", async () => {
    mockMcpConnections([
      mcpConnection({
        scopes: ["boards:read", "notes:write", "cards:write"],
        workspaces: [
          {
            id: "ws-1",
            slug: "acme",
            name: "Acme",
            all_boards: false,
            boards: [
              { id: "board-1", name: "Pilot Board" },
              { id: "board-2", name: "Ops Board" },
            ],
            can_write: true,
          },
          { id: "ws-2", slug: "beta", name: "Beta", all_boards: true, boards: [], can_write: false },
        ],
      }),
    ]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    const acme = workspaceEntry(card, "Acme");
    expect(acme).toHaveTextContent("Pilot Board");
    expect(acme).toHaveTextContent("Ops Board");
    expect(acme).not.toHaveTextContent(/all boards/i);
    expect(acme).not.toHaveTextContent(/read only here/i);
    const beta = workspaceEntry(card, "Beta");
    expect(beta).toHaveTextContent("All boards, including future ones");
    expect(beta).toHaveTextContent(/read only here/i);

    expect(card).toHaveTextContent(/create, edit and move cards, and add you to cards/i);
    expect(card).toHaveTextContent("Your role in Beta cannot change cards, so this is paused there.");
    expect(card).toHaveTextContent("Your role in Beta cannot leave notes, so this is paused there.");
    expect(card).not.toHaveTextContent(/settings\.mcpConnections\./);
  });

  it("omits card changes when the connection was not given them", async () => {
    mockMcpConnections([mcpConnection({ scopes: ["boards:read", "notes:write"] })]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(card).not.toHaveTextContent(/create, edit and move cards/i);
    expect(card).not.toHaveTextContent(/paused/i);
  });

  it("shows a connection from an older server, which sends one workspace and its boards", async () => {
    mockMcpConnections([
      legacyMcpConnection({
        boards: [
          { id: "board-1", name: "Pilot Board" },
          { id: "board-3", name: "Roadmap" },
        ],
        scopes: ["boards:read", "notes:write"],
        can_write_notes: false,
      }),
    ]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    const acme = workspaceEntry(card, "Acme");
    expect(acme).toHaveTextContent("Pilot Board");
    expect(acme).toHaveTextContent("Roadmap");
    expect(acme).toHaveTextContent(/read only here/i);
    expect(card).toHaveTextContent("Your role in Acme cannot leave notes, so this is paused there.");
  });

  it("treats the agent's name and website as unverified claims rendered as text", async () => {
    mockMcpConnections([
      mcpConnection({
        id: "conn-html",
        client: {
          client_id: "https://evil.example/client.json",
          name: '<img src=x onerror="alert(1)">',
          uri: "javascript:alert(1)",
        },
      }),
      mcpConnection({
        id: "conn-http",
        client: { client_id: "https://plain.example/c.json", name: "Plain", uri: "http://plain.example" },
      }),
      mcpConnection({
        id: "conn-unnamed",
        client: { client_id: "https://anon.example/c.json", name: null, uri: null },
      }),
      mcpConnection({ id: "conn-https" }),
    ]);
    const { container } = renderWithProviders(<McpConnectionList />);

    expect(await connectionCard('<img src=x onerror="alert(1)">')).toBeInTheDocument();
    expect(container.querySelector("img")).toBeNull();
    expect(screen.getByText(/backplane does not verify/i)).toBeInTheDocument();
    expect(await connectionCard("Unnamed agent")).toBeInTheDocument();

    const links = screen.getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual(["https://chatgpt.com/codex"]);
    expect(links[0]).toHaveAttribute("rel", expect.stringContaining("noopener"));
  });

  it("shows an empty state when the person has connected no agent", async () => {
    mockMcpConnections([]);
    renderWithProviders(<McpConnectionList />);

    expect(await screen.findByText(/no agents connected/i)).toBeInTheDocument();
  });

  it("announces a load failure and retries on request", async () => {
    let failing = true;
    server.use(
      http.get("/api/me/mcp-connections", () =>
        failing ? new HttpResponse(null, { status: 500 }) : HttpResponse.json([mcpConnection()]),
      ),
    );
    renderWithProviders(<McpConnectionList />);

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByRole("heading", { level: 3 })).toHaveTextContent(/couldn.t load your connected agents/i);
    failing = false;
    await userEvent.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await connectionCard("Codex")).toBeInTheDocument();
  });
});

describe("McpConnectionList: ended connections", () => {
  it("shows revoked connections as revoked, with nothing left to change", async () => {
    mockMcpConnections([
      mcpConnection({ status: "revoked", revoked_at: "2026-12-03T09:00:00Z" }),
    ]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(within(card).getByText("Revoked")).toBeInTheDocument();
    expect(within(card).queryByRole("button", { name: /edit/i })).toBeNull();
    expect(within(card).queryByRole("button", { name: /revoke/i })).toBeNull();
  });

  it("shows expired connections as expired: no edit, still revocable, with how to reconnect", async () => {
    mockMcpConnections([mcpConnection({ status: "expired" })]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(within(card).getByText("Expired")).toBeInTheDocument();
    expect(card).toHaveTextContent(/sign in again from/i);
    expect(within(card).queryByRole("button", { name: /edit/i })).toBeNull();
    expect(within(card).getByRole("button", { name: /revoke codex/i })).toBeInTheDocument();
  });

  it("keeps every connection visible and revocable while the remote MCP is switched off", async () => {
    mockAuthModes({ remote_mcp_enabled: false });
    mockMcpConnections([mcpConnection()]);
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    expect(await screen.findByText(/switched off on this server/i)).toBeInTheDocument();
    expect(within(card).getByRole("button", { name: /revoke codex/i })).toBeInTheDocument();
  });
});

describe("McpConnectionList: revoking", () => {
  function trackRevokes(status = 204) {
    const revoked: string[] = [];
    server.use(
      http.delete("/api/me/mcp-connections/:id", ({ params }) => {
        revoked.push(String(params.id));
        return new HttpResponse(null, { status });
      }),
    );
    return revoked;
  }

  it("asks first, naming the agent and saying the other connections keep working", async () => {
    mockMcpConnections([mcpConnection(), mcpConnection({ id: "conn-2", client: { client_id: "c2", name: "Claude", uri: null } })]);
    const revoked = trackRevokes();
    const user = userEvent.setup();
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    await user.click(within(card).getByRole("button", { name: /revoke codex/i }));

    const confirmation = within(card).getByRole("group", { name: /revoke codex/i });
    expect(confirmation).toHaveTextContent(/codex/i);
    expect(confirmation).toHaveTextContent(/other connected agents keep working/i);
    expect(within(confirmation).getByRole("button", { name: /cancel/i })).toHaveFocus();
    expect(revoked).toEqual([]);

    mockMcpConnections([
      mcpConnection({ status: "revoked", revoked_at: "2026-12-07T10:00:00Z" }),
      mcpConnection({ id: "conn-2", client: { client_id: "c2", name: "Claude", uri: null } }),
    ]);
    await user.click(within(confirmation).getByRole("button", { name: /^revoke$/i }));

    await waitFor(() => expect(revoked).toEqual(["conn-1"]));
    expect(await within(card).findByText("Revoked")).toBeInTheDocument();
    expect(within(await connectionCard("Claude")).getByText("Connected")).toBeInTheDocument();
  });

  it("cancelling changes nothing and returns focus to the revoke button", async () => {
    mockMcpConnections([mcpConnection()]);
    const revoked = trackRevokes();
    const user = userEvent.setup();
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    await user.click(within(card).getByRole("button", { name: /revoke codex/i }));
    await user.click(within(card).getByRole("button", { name: /cancel/i }));

    expect(within(card).queryByRole("group", { name: /revoke codex/i })).toBeNull();
    expect(within(card).getByRole("button", { name: /revoke codex/i })).toHaveFocus();
    expect(revoked).toEqual([]);
  });

  it("revoking a connection that is already revoked elsewhere still ends cleanly", async () => {
    mockMcpConnections([mcpConnection()]);
    trackRevokes(204);
    const user = userEvent.setup();
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    await user.click(within(card).getByRole("button", { name: /revoke codex/i }));
    mockMcpConnections([mcpConnection({ status: "revoked", revoked_at: "2026-12-07T10:00:00Z" })]);
    await user.click(within(card).getByRole("button", { name: /^revoke$/i }));

    expect(await within(card).findByText("Revoked")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("announces a failed revoke and keeps the connection as it was", async () => {
    mockMcpConnections([mcpConnection()]);
    trackRevokes(500);
    const user = userEvent.setup();
    renderWithProviders(<McpConnectionList />);

    const card = await connectionCard("Codex");
    await user.click(within(card).getByRole("button", { name: /revoke codex/i }));
    await user.click(within(card).getByRole("button", { name: /^revoke$/i }));

    expect(await within(card).findByRole("alert")).toHaveTextContent(/could not revoke/i);
    expect(within(card).getByText("Connected")).toBeInTheDocument();
  });
});
