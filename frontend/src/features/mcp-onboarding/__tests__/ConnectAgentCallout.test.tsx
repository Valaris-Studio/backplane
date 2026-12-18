// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createTestQueryClient,
  renderWithProviders,
  screen,
  waitFor,
  userEvent,
  within,
} from "@/test/test-utils";
import { apiKey, mockApiKeys, stubMatchMedia } from "./wizard-harness";
import { server, http, HttpResponse } from "@/test/msw-server";
import { apiKeyKeys, authKeys, mcpConnectionKeys } from "@/lib/query-keys";
import {
  REMOTE_MCP_URL,
  mcpConnection,
  mockAuthModes,
  mockMcpConnections,
  mockRemoteMcpOn,
} from "@/test/mcp-connection-fixture";
import { ConnectAgentCallout } from "../components/ConnectAgentCallout";

const SLUG = "acme";

beforeEach(() => {
  window.localStorage.clear();
  stubMatchMedia(true);
});
afterEach(() => stubMatchMedia(false));

function renderCallout(
  onConnect: () => void = () => {},
  options?: Parameters<typeof renderWithProviders>[1],
) {
  return renderWithProviders(
    <ConnectAgentCallout slug={SLUG} onConnect={onConnect} />,
    options,
  );
}

describe("ConnectAgentCallout — visible until the first MCP call lands or the user closes it", () => {
  it("renders nothing while the key list is still unknown", async () => {
    server.use(
      http.get("/api/me/api-keys", () =>
        HttpResponse.json({ detail: "boom" }, { status: 500 }),
      ),
    );
    const { container } = renderCallout();

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("renders with no keys at all", async () => {
    mockApiKeys([]);
    renderCallout();

    expect(
      await screen.findByTestId("connect-agent-callout"),
    ).toBeInTheDocument();
  });

  it("renders while keys exist but none has been used", async () => {
    mockApiKeys([apiKey({ last_used_at: null })]);
    renderCallout();

    expect(
      await screen.findByTestId("connect-agent-callout"),
    ).toBeInTheDocument();
  });

  it("disappears once any key reports a last_used_at", async () => {
    mockApiKeys([
      apiKey({ id: "k1", last_used_at: null }),
      apiKey({ id: "k2", last_used_at: "2026-08-04T09:00:00Z" }),
    ]);
    const { container } = renderCallout();

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("invokes onConnect from the CTA", async () => {
    mockApiKeys([]);
    const onConnect = vi.fn();
    const user = userEvent.setup();
    renderCallout(onConnect);

    await user.click(await screen.findByTestId("connect-agent-callout-cta"));

    expect(onConnect).toHaveBeenCalledTimes(1);
  });

  // The wizard's WS listener and 25s polling both write through apiKeyKeys.all,
  // so verification success must retire the callout with no reload.
  it("disappears live when the shared apiKeyKeys cache reports a used key", async () => {
    mockApiKeys([apiKey({ id: "k1", last_used_at: null })]);
    const queryClient = createTestQueryClient();
    const { container } = renderCallout(() => {}, { queryClient });

    await screen.findByTestId("connect-agent-callout");

    queryClient.setQueryData(apiKeyKeys.all, [
      apiKey({ id: "k1", last_used_at: "2026-08-04T09:30:00Z" }),
    ]);

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});

// Design review finding 2: the callout is the entry while it shows, so it is one quiet
// line like the setup line: what connecting does, a link in the head's words, and its
// dismissal. No filled button (the panel's one primary is "New board"), no box.
describe("ConnectAgentCallout — one quiet line", () => {
  it("says what connecting does, links it in the head's words, and offers only its dismissal besides", async () => {
    mockApiKeys([]);
    renderCallout();

    const callout = await screen.findByTestId("connect-agent-callout");
    expect(callout).toHaveTextContent("Put your coding agent to work on this workspace");
    const cta = within(callout).getByTestId("connect-agent-callout-cta");
    expect(cta).toHaveTextContent(/^Connect your agent$/);
    expect(within(callout).getAllByRole("button")).toEqual([cta, screen.getByTestId("connect-agent-callout-dismiss")]);
  });

  // The lead's phone pass: under 768px the line is the link and its ×; the sentence shows
  // from 768px and describes the link on a phone, so nothing it says is lost.
  it("on a phone is one line: the link and its dismissal, the sentence as the link's description", async () => {
    mockApiKeys([]);
    renderCallout();

    const callout = await screen.findByTestId("connect-agent-callout");
    const sentence = within(callout).getByText("Put your coding agent to work on this workspace");
    expect(sentence.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(sentence.className).toContain("md:inline");
    expect(screen.getByTestId("connect-agent-callout-cta")).toHaveAccessibleDescription(
      "Put your coding agent to work on this workspace",
    );
  });

  it("draws no filled button and no box", async () => {
    mockApiKeys([]);
    renderCallout();

    const callout = await screen.findByTestId("connect-agent-callout");
    expect(screen.getByTestId("connect-agent-callout-cta").className).not.toMatch(/\bbg-primary\b/);
    // The way in stays a full touch target for a finger (ENCARGO 29.6).
    expect(screen.getByTestId("connect-agent-callout-cta").className).toContain("pointer-coarse:min-h-[44px]");
    expect(screen.getByTestId("connect-agent-callout-dismiss").className).toContain("pointer-coarse:size-[44px]");
    expect(callout.className).not.toMatch(/\bborder(-[xytblr])?\b/);
    expect(callout.className).not.toMatch(/\bbg-/);
  });
});

describe("ConnectAgentCallout — explicit dismissal", () => {
  it("hides when the dismiss control is clicked", async () => {
    mockApiKeys([]);
    const user = userEvent.setup();
    const { container } = renderCallout();

    await user.click(await screen.findByTestId("connect-agent-callout-dismiss"));

    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });

  it("stays hidden on remount — dismissal is persisted per workspace", async () => {
    mockApiKeys([]);
    const user = userEvent.setup();
    const first = renderCallout();

    await user.click(await screen.findByTestId("connect-agent-callout-dismiss"));
    await waitFor(() => expect(first.container).toBeEmptyDOMElement());
    first.unmount();

    const second = renderCallout();
    // Zero-delay settle: the component decides synchronously from the stored
    // flag, so an initial flash would surface as a non-empty container here.
    await waitFor(() => expect(second.container).toBeEmptyDOMElement());
    expect(screen.queryByTestId("connect-agent-callout")).toBeNull();
  });

  it("still shows in a workspace whose flag is for ANOTHER slug", async () => {
    mockApiKeys([]);
    window.localStorage.setItem("valaris:mcpCallout:dismissed:other-ws", "1");
    renderCallout();

    expect(
      await screen.findByTestId("connect-agent-callout"),
    ).toBeInTheDocument();
  });
});

// With the remote MCP on, "connected" means an agent has read a board it was
// granted (first_board_read_at on a connection that is not revoked). Until
// then the callout says only what a remote grant can do.
// The container is empty before anything has loaded, so "renders nothing" is
// only meaningful once every input of the decision has answered.
async function renderSettled() {
  const queryClient = createTestQueryClient();
  const utils = renderCallout(() => {}, { queryClient });
  await waitFor(() => {
    for (const key of [authKeys.modes(), apiKeyKeys.all, mcpConnectionKeys.all]) {
      expect(["success", "error"]).toContain(queryClient.getQueryState(key)?.status);
    }
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  return utils;
}

describe("ConnectAgentCallout — remote MCP", () => {
  beforeEach(() => {
    mockRemoteMcpOn();
    mockApiKeys([]);
  });
  afterEach(() => vi.useRealTimers());

  it("promises only what a remote grant can do: read the boards", async () => {
    mockMcpConnections([]);
    renderCallout();

    const callout = await screen.findByTestId("connect-agent-callout");
    expect(callout).toHaveTextContent(/read your boards/i);
    expect(callout).not.toHaveTextContent(/to work on this workspace|file|move|close real work/i);
  });

  it("keeps the local copy when the server does not publish the remote URL", async () => {
    mockAuthModes({ remote_mcp_enabled: true, remote_mcp_url: null });
    mockMcpConnections([]);
    renderCallout();

    expect(await screen.findByTestId("connect-agent-callout")).toHaveTextContent(
      "Put your coding agent to work on this workspace",
    );
  });

  it.each([
    ["connected", mcpConnection({ status: "connected", first_board_read_at: "2026-12-07T10:05:00Z" })],
    ["expired", mcpConnection({ status: "expired", first_board_read_at: "2026-12-07T10:05:00Z" })],
  ])("disappears once a %s connection has read a board", async (_, connection) => {
    mockMcpConnections([connection]);
    const { container } = await renderSettled();

    expect(container).toBeEmptyDOMElement();
  });

  it("keeps showing for consent, tokens without a board read, and revoked connections", async () => {
    mockMcpConnections([
      mcpConnection({ id: "c1", status: "authorized", first_board_read_at: null }),
      mcpConnection({ id: "c2", status: "connected", first_board_read_at: null }),
      mcpConnection({
        id: "c3",
        status: "revoked",
        first_board_read_at: "2026-12-01T10:05:00Z",
        revoked_at: "2026-12-02T10:00:00Z",
      }),
    ]);
    renderCallout();

    expect(await screen.findByTestId("connect-agent-callout")).toBeInTheDocument();
  });

  it("still counts an API key that has been used", async () => {
    mockApiKeys([apiKey({ last_used_at: "2026-08-04T09:00:00Z" })]);
    mockMcpConnections([]);
    const { container } = await renderSettled();

    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing while the connections are unknown", async () => {
    server.use(http.get("/api/me/mcp-connections", () => HttpResponse.json({ detail: "boom" }, { status: 500 })));
    const { container } = await renderSettled();

    expect(container).toBeEmptyDOMElement();
  });

  it("renders nothing until the auth modes have answered", async () => {
    let answerModes: () => void = () => {};
    const modesAnswered = new Promise<void>((resolve) => {
      answerModes = resolve;
    });
    server.use(
      http.get("/api/auth/modes", async () => {
        await modesAnswered;
        return HttpResponse.json({ remote_mcp_enabled: true, remote_mcp_url: REMOTE_MCP_URL });
      }),
    );
    mockMcpConnections([]);
    const { container } = renderCallout();

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(container).toBeEmptyDOMElement();
    answerModes();
    expect(await screen.findByTestId("connect-agent-callout")).toHaveTextContent(/read your boards/i);
  });

  // The wizard's verify step polls through mcpConnectionKeys.all, so its
  // success retires the callout with no reload and no polling of its own.
  it("disappears live when the shared connections cache reports a board read, without polling", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let requests = 0;
    server.use(
      http.get("/api/me/mcp-connections", () => {
        requests += 1;
        return HttpResponse.json([]);
      }),
    );
    const queryClient = createTestQueryClient();
    const { container } = renderCallout(() => {}, { queryClient });

    await screen.findByTestId("connect-agent-callout");
    await vi.advanceTimersByTimeAsync(120_000);
    expect(requests).toBe(1);

    queryClient.setQueryData(mcpConnectionKeys.all, [
      mcpConnection({ first_board_read_at: "2026-12-07T10:05:00Z" }),
    ]);
    await waitFor(() => expect(container).toBeEmptyDOMElement());
  });
});
