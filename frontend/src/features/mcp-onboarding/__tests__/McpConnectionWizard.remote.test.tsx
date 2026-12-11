// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { screen, userEvent, within } from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import {
  REMOTE_MCP_URL,
  mcpConnection,
  mockAuthModes,
  mockMcpConnections,
  mockRemoteMcpOn,
} from "@/test/mcp-connection-fixture";
import { apiKey, mockApiKeys, mockMe, renderWizard, stubMatchMedia } from "./wizard-harness";

// With the remote MCP on, a person connects their own agent over HTTPS and
// signs in from it: no API key, no Python install, no JSON to edit. With it
// off, the local path stays exactly as it was.

beforeEach(() => {
  stubMatchMedia(true);
  mockMe();
  mockApiKeys([]);
  mockMcpConnections([]);
});

afterEach(() => {
  stubMatchMedia(false);
  vi.restoreAllMocks();
});

function stepLabels() {
  const indicator = screen.getByRole("list", { name: "Wizard steps" });
  return within(indicator).getAllByRole("listitem").map((item) => item.textContent);
}

describe("McpConnectionWizard: choosing the path", () => {
  it("keeps the local API-key path when the remote MCP is off", async () => {
    mockAuthModes({ remote_mcp_enabled: false });
    renderWizard();

    expect(await screen.findByTestId("wizard-step-intro")).toBeInTheDocument();
    expect(stepLabels()).toContainEqual(expect.stringContaining("API key"));
    expect(screen.queryByTestId("wizard-step-remote-connect")).toBeNull();
  });

  it("keeps the local path when the server does not publish the remote URL", async () => {
    mockAuthModes({ remote_mcp_enabled: true, remote_mcp_url: null });
    renderWizard();

    expect(await screen.findByTestId("wizard-step-intro")).toBeInTheDocument();
  });

  it("keeps the local path when the auth modes cannot be read", async () => {
    mockAuthModesFailure();
    renderWizard();

    expect(await screen.findByTestId("wizard-step-intro")).toBeInTheDocument();
  });

  it("shows neither path until it knows which one applies", async () => {
    let answerModes: () => void = () => {};
    const modesAnswered = new Promise<void>((resolve) => {
      answerModes = resolve;
    });
    deferAuthModes(modesAnswered);
    mockApiKeys([apiKey()]);
    renderWizard();

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.getByTestId("wizard-loading")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-step-key")).toBeNull();
    answerModes();
    expect(await screen.findByTestId("wizard-step-remote-connect")).toBeInTheDocument();
  });
});

describe("McpConnectionWizard: remote connect step", () => {
  beforeEach(() => mockRemoteMcpOn());

  it("skips the API key: two steps, connect then verify", async () => {
    renderWizard();

    expect(await screen.findByTestId("wizard-step-remote-connect")).toBeInTheDocument();
    expect(stepLabels()).toEqual([
      expect.stringContaining("Connect"),
      expect.stringContaining("Verify"),
    ]);
    const pane = screen.getByTestId("wizard-pane");
    expect(pane).not.toHaveTextContent(/vlr_|VALARIS_API_KEY|uvx|mcpServers/);
  });

  it("shows the server's exact URL, never one built from this page's address, and copies it exactly", async () => {
    const url = "https://agents.backplane.example/mcp";
    mockRemoteMcpOn(url);
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, "writeText");
    renderWizard();

    expect(await screen.findByTestId("wizard-remote-url")).toHaveTextContent(url);
    expect(screen.getByTestId("wizard-pane")).not.toHaveTextContent(`${window.location.origin}/mcp`);
    await user.click(screen.getByRole("button", { name: /copy the backplane mcp url/i }));
    expect(write).toHaveBeenCalledWith(url);
  });

  it("says what happens next: a Backplane page where the person chooses the boards", async () => {
    renderWizard();

    const next = await screen.findByTestId("wizard-remote-next");
    expect(next).toHaveTextContent(/browser/i);
    expect(next).toHaveTextContent(/choose the boards/i);
    expect(next).toHaveTextContent(/nothing is shared until you choose/i);
  });

  it("offers each supported agent as a labelled choice", async () => {
    renderWizard();

    const picker = await screen.findByRole("radiogroup", { name: /which agent/i });
    expect(within(picker).getAllByRole("radio").map((radio) => radio.getAttribute("value"))).toEqual([
      "codex-cli",
      "codex-app",
      "claude-code",
      "claude-apps",
      "claude-mobile",
    ]);
    expect(within(picker).getByRole("radio", { name: "Codex CLI" })).toBeChecked();
    expect(within(picker).getByRole("radio", { name: "Codex app" })).toBeInTheDocument();
    expect(within(picker).getByRole("radio", { name: "Claude Code" })).toBeInTheDocument();
    expect(within(picker).getByRole("radio", { name: /claude \(web and desktop\)/i })).toBeInTheDocument();
    expect(within(picker).getByRole("radio", { name: /claude on a phone/i })).toBeInTheDocument();
  });

  it.each([
    ["Codex CLI", [`codex mcp add backplane --url ${REMOTE_MCP_URL}`, "codex mcp login backplane"]],
    ["Claude Code", [`claude mcp add --transport http backplane ${REMOTE_MCP_URL}`, "/mcp"]],
  ])("gives %s its exact commands with the server's URL", async (agent, commands) => {
    const user = userEvent.setup();
    renderWizard();

    await user.click(await screen.findByRole("radio", { name: agent }));
    const steps = screen.getByTestId("wizard-remote-agent-steps");
    for (const command of commands) {
      expect(within(steps).getByText(command, { selector: "pre, code" })).toBeInTheDocument();
    }
  });

  it("copies the Codex CLI command exactly", async () => {
    const user = userEvent.setup();
    const write = vi.spyOn(navigator.clipboard, "writeText");
    renderWizard();

    await screen.findByTestId("wizard-remote-agent-steps");
    await user.click(screen.getByRole("button", { name: /copy the command to add backplane to codex/i }));
    expect(write).toHaveBeenCalledWith(`codex mcp add backplane --url ${REMOTE_MCP_URL}`);
  });

  it("walks the Codex app through its own settings, where it starts the sign-in itself", async () => {
    const user = userEvent.setup();
    renderWizard();

    await user.click(await screen.findByRole("radio", { name: "Codex app" }));
    const steps = screen.getByTestId("wizard-remote-agent-steps");
    expect(steps).toHaveTextContent(/settings/i);
    expect(steps).toHaveTextContent(/MCP server/i);
    expect(steps).toHaveTextContent(/sign-in/i);
  });

  it("walks Claude on the web and desktop through custom connectors, and names the Team and Enterprise owner step", async () => {
    const user = userEvent.setup();
    renderWizard();

    await user.click(await screen.findByRole("radio", { name: /claude \(web and desktop\)/i }));
    const steps = screen.getByTestId("wizard-remote-agent-steps");
    expect(steps).toHaveTextContent("Customize");
    expect(steps).toHaveTextContent("Connectors");
    expect(steps).toHaveTextContent("Add custom connector");
    expect(steps).toHaveTextContent("OAuth");
    expect(steps).toHaveTextContent(/Team or Enterprise/);
    expect(steps).toHaveTextContent(/owner/i);
  });

  it("tells a phone user to add the connector once on the web or desktop with the same account", async () => {
    const user = userEvent.setup();
    renderWizard();

    await user.click(await screen.findByRole("radio", { name: /claude on a phone/i }));
    const steps = screen.getByTestId("wizard-remote-agent-steps");
    expect(steps).toHaveTextContent(/claude\.ai/);
    expect(steps).toHaveTextContent(/Claude Desktop/);
    expect(steps).toHaveTextContent(/same .*account/i);
    expect(steps).toHaveTextContent(/mobile app/i);
    expect(steps).toHaveTextContent(/computer off/i);
  });

  it("depends on no marketplace or plugin", async () => {
    const user = userEvent.setup();
    renderWizard();

    for (const radio of await screen.findAllByRole("radio")) {
      await user.click(radio);
      expect(screen.getByTestId("wizard-remote-agent-steps")).not.toHaveTextContent(/marketplace|plugin/i);
      // A missing locale key renders as its own dotted path.
      expect(screen.getByTestId("wizard-pane")).not.toHaveTextContent(/mcpOnboarding\./);
    }
  });
});

describe("McpConnectionWizard: remote resumability", () => {
  beforeEach(() => mockRemoteMcpOn());

  it("opens at the connect step when the person has no connection yet", async () => {
    renderWizard();

    expect(await screen.findByTestId("wizard-step-remote-connect")).toBeInTheDocument();
  });

  it("opens at verify, on the current state of the most recent live connection", async () => {
    mockMcpConnections([
      mcpConnection({ id: "conn-new", status: "revoked", revoked_at: "2026-12-05T10:00:00Z" }),
      mcpConnection({ id: "conn-live", status: "connected", first_board_read_at: null }),
    ]);
    renderWizard();

    expect(await screen.findByTestId("wizard-step-remote-verify")).toBeInTheDocument();
    expect(await screen.findByTestId("wizard-remote-verify-connected")).toBeInTheDocument();
  });

  it("opens at connect when every connection has been revoked", async () => {
    mockMcpConnections([mcpConnection({ status: "revoked", revoked_at: "2026-12-05T10:00:00Z" })]);
    renderWizard();

    expect(await screen.findByTestId("wizard-step-remote-connect")).toBeInTheDocument();
  });

  it("after walking forward, waits for a connection made since the wizard opened", async () => {
    mockMcpConnections([mcpConnection({ id: "conn-old", status: "revoked", revoked_at: "2026-12-05T10:00:00Z" })]);
    const user = userEvent.setup();
    renderWizard();

    await user.click(await screen.findByTestId("wizard-next"));
    expect(await screen.findByTestId("wizard-remote-verify-waiting")).toBeInTheDocument();
    expect(screen.queryByTestId("wizard-remote-verify-revoked")).toBeNull();
  });

  it("connecting another agent starts over and ignores the connection already shown", async () => {
    mockMcpConnections([mcpConnection({ id: "conn-live" })]);
    const user = userEvent.setup();
    renderWizard();

    expect(await screen.findByTestId("wizard-remote-verify-verified")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /connect another agent/i }));
    expect(await screen.findByTestId("wizard-step-remote-connect")).toBeInTheDocument();

    await user.click(screen.getByTestId("wizard-next"));
    expect(await screen.findByTestId("wizard-remote-verify-waiting")).toBeInTheDocument();
  });
});

function mockAuthModesFailure() {
  server.use(http.get("/api/auth/modes", () => new HttpResponse(null, { status: 500 })));
}

function deferAuthModes(answered: Promise<void>) {
  server.use(
    http.get("/api/auth/modes", async () => {
      await answered;
      return HttpResponse.json({
        oidc_enabled: false,
        password_enabled: false,
        dev_mode: true,
        login_path: "/login",
        logout_path: "/logout",
        companion_enabled: false,
        remote_mcp_enabled: true,
        remote_mcp_url: REMOTE_MCP_URL,
      });
    }),
  );
}
