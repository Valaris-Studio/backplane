// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi, type Mock } from "vitest";
import { Route, Routes } from "react-router-dom";
import {
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { redirectToLogin } from "@/features/auth/redirect-to-login";
import { McpConnectPage } from "../components/McpConnectPage";
import type { McpConsentRequest, McpConsentWorkspace } from "../api/use-mcp-consent";

vi.mock("@/features/auth/redirect-to-login", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/features/auth/redirect-to-login")>()),
  redirectToLogin: vi.fn(),
}));

const CONSENT = "/api/mcp/oauth/consent";
const REQUEST = "eyJjbGllbnQiOiJleGFtcGxlIn0.c2lnbmF0dXJl";
const AGENT_CALLBACK = "http://127.0.0.1:53117/callback?code=abc&state=xyz";

const DEFAULT_WORKSPACE = {
  id: "ws-default",
  slug: "default",
  name: "Default",
  role: "owner",
  can_write: true,
  can_write_notes: true,
  boards: [
    { id: "board-test", name: "Test Board", slug: "test-board" },
    { id: "board-roadmap", name: "Roadmap", slug: "roadmap" },
  ],
};
const OPERATIONS_WORKSPACE = {
  id: "ws-ops",
  slug: "ops",
  name: "Operations",
  role: "viewer",
  can_write: false,
  can_write_notes: false,
  boards: [{ id: "board-incidents", name: "Incidents", slug: "incidents" }],
};
const CLIENTS_WORKSPACE = {
  id: "ws-clients",
  slug: "clients",
  name: "Clients",
  role: "member",
  can_write: true,
  can_write_notes: true,
  boards: [{ id: "board-onboarding", name: "Onboarding", slug: "onboarding" }],
};
const CONSENT_DATA: McpConsentRequest = {
  client: {
    client_id: "https://agent.example/oauth/client.json",
    name: "Example CLI Agent",
    uri: "https://agent.example",
    redirect_host: "127.0.0.1",
  },
  account: { id: "account-ada", email: "ada@example.com", name: "Ada" },
  requested_scopes: ["boards:read", "notes:write", "offline_access"],
  workspaces: [DEFAULT_WORKSPACE],
};

function errorBody(status: number, error_code: string) {
  return HttpResponse.json(
    { detail: error_code, error_code, error_params: {}, context: null },
    { status },
  );
}

function consentAnswers(...answers: Array<() => Response | Promise<Response>>) {
  const requested: Array<string | null> = [];
  server.use(
    http.get(CONSENT, ({ request }) => {
      requested.push(new URL(request.url).searchParams.get("request"));
      const answer = answers[Math.min(requested.length, answers.length) - 1]!;
      return answer();
    }),
  );
  return requested;
}

function consentReturns(data: Partial<McpConsentRequest>) {
  return consentAnswers(() => HttpResponse.json({ ...CONSENT_DATA, ...data }));
}

function decisionAnswers(...answers: Array<() => Response | Promise<Response>>) {
  const bodies: unknown[] = [];
  server.use(
    http.post(CONSENT, async ({ request }) => {
      bodies.push(await request.json());
      const answer = answers[Math.min(bodies.length, answers.length) - 1]!;
      return answer();
    }),
  );
  return bodies;
}

function serverModes(remoteMcpEnabled: boolean | undefined) {
  server.use(
    http.get("/api/auth/modes", () =>
      HttpResponse.json({
        oidc_enabled: false,
        password_enabled: true,
        dev_mode: false,
        login_path: "/api/auth/oidc/login",
        logout_path: "/api/auth/oidc/logout",
        companion_enabled: true,
        ...(remoteMcpEnabled === undefined ? {} : { remote_mcp_enabled: remoteMcpEnabled }),
      }),
    ),
  );
}

let navigatedTo: Mock<(url: string) => void>;

// The decision leaves the app for the agent's callback; record it instead.
function stubBrowserNavigation() {
  const { href, origin, protocol, host, hostname, port, pathname, search, hash } = window.location;
  navigatedTo = vi.fn();
  vi.stubGlobal("location", {
    href,
    origin,
    protocol,
    host,
    hostname,
    port,
    pathname,
    search,
    hash,
    assign: navigatedTo,
  });
}

function renderPage(entry = `/-/connect?request=${REQUEST}`) {
  return renderWithProviders(
    <Routes>
      <Route path="/-/connect" element={<McpConnectPage />} />
    </Routes>,
    { routerProps: { initialEntries: [entry] } },
  );
}

const allowButton = () => screen.getByRole("button", { name: "Allow" });
const cancelButton = () => screen.getByRole("button", { name: "Cancel" });

beforeEach(() => {
  window.sessionStorage.clear();
  serverModes(true);
  stubBrowserNavigation();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("McpConnectPage", () => {
  it("shows who is asking, where the browser returns and which account decides", async () => {
    const requested = consentReturns({});
    renderPage();

    expect(await screen.findByText("Example CLI Agent")).toBeInTheDocument();
    expect(screen.getByText("https://agent.example/oauth/client.json")).toBeInTheDocument();
    expect(screen.getByText(/your browser returns to 127\.0\.0\.1/i)).toBeInTheDocument();
    expect(screen.getByText("ada@example.com")).toBeInTheDocument();
    expect(screen.getByText(/backplane does not verify/i)).toBeInTheDocument();

    const website = screen.getByRole("link", { name: "agent.example" });
    expect(website).toHaveAttribute("href", "https://agent.example/");
    expect(website).toHaveAttribute("target", "_blank");
    expect(website).toHaveAttribute("rel", "noopener noreferrer");
    expect(requested).toEqual([REQUEST]);
  });

  it("names the page in the browser tab", async () => {
    consentReturns({});
    renderPage();

    await screen.findByText("Example CLI Agent");
    expect(document.title).toBe("Connect an agent · Backplane");
  });

  it("treats the agent's name and website as text, and links only an https website", async () => {
    consentReturns({
      client: {
        ...CONSENT_DATA.client,
        name: '<img src=x onerror="alert(1)">',
        uri: "javascript:alert(1)",
      },
    });
    const { container } = renderPage();

    expect(await screen.findByText('<img src=x onerror="alert(1)">')).toBeInTheDocument();
    expect(container.querySelector('img[src="x"]')).toBeNull();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("names an agent that did not give a name", async () => {
    consentReturns({ client: { ...CONSENT_DATA.client, name: null, uri: null } });
    renderPage();

    expect(await screen.findByText("Unnamed agent")).toBeInTheDocument();
    expect(screen.getByText("https://agent.example/oauth/client.json")).toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });

  it("preselects the only workspace but no board and no notes permission", async () => {
    consentReturns({});
    renderPage();

    expect(await screen.findByRole("checkbox", { name: "Default" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Test Board" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Roadmap" })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /leave notes on cards/i })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /leave notes on cards/i })).toBeEnabled();
    expect(
      screen.getByText("Read the selected boards and their cards and notes"),
    ).toBeInTheDocument();
    expect(screen.getByText(/stays active until you revoke it/i)).toBeInTheDocument();
    expect(allowButton()).toBeDisabled();
    expect(allowButton()).toHaveAccessibleDescription(
      "Choose at least one board in Default, or All boards.",
    );
    expect(cancelButton()).toBeEnabled();

    await userEvent.click(screen.getByRole("checkbox", { name: "Roadmap" }));
    expect(allowButton()).toBeEnabled();
    expect(allowButton()).not.toHaveAccessibleDescription();
    await userEvent.click(screen.getByRole("checkbox", { name: "Roadmap" }));
    expect(allowButton()).toBeDisabled();
  });

  it("approves exactly the ticked boards and permissions, then returns to the agent", async () => {
    consentReturns({});
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /leave notes on cards/i }));
    await userEvent.click(allowButton());

    await waitFor(() => expect(navigatedTo).toHaveBeenCalledWith(AGENT_CALLBACK));
    expect(decisions).toEqual([
      {
        request: REQUEST,
        decision: "approve",
        account_id: "account-ada",
        workspaces: [{ workspace_id: "ws-default", all_boards: false, board_ids: ["board-roadmap"] }],
        scopes: ["boards:read", "notes:write", "offline_access"],
      },
    ]);
    expect(await screen.findByText(/returning you to 127\.0\.0\.1/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).not.toBeInTheDocument();
  });

  it("grants only reading when that is all the agent requested", async () => {
    consentReturns({ requested_scopes: ["boards:read"] });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Test Board" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Roadmap" }));
    expect(screen.queryByRole("checkbox", { name: /leave notes on cards/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /create, edit and move cards/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /resolution center/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /ask for decisions/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/stays active until you revoke it/i)).not.toBeInTheDocument();
    await userEvent.click(allowButton());

    await waitFor(() => expect(navigatedTo).toHaveBeenCalledWith(AGENT_CALLBACK));
    expect(decisions).toEqual([
      expect.objectContaining({
        workspaces: [
          { workspace_id: "ws-default", all_boards: false, board_ids: ["board-test", "board-roadmap"] },
        ],
        scopes: ["boards:read"],
      }),
    ]);
  });

  it("cancels by denying the request and returns to the agent", async () => {
    consentReturns({});
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(cancelButton());

    await waitFor(() => expect(navigatedTo).toHaveBeenCalledWith(AGENT_CALLBACK));
    expect(decisions).toEqual([
      { request: REQUEST, decision: "deny", account_id: "account-ada" },
    ]);
    expect(await screen.findByText(/returning you to 127\.0\.0\.1/i)).toBeInTheDocument();
  });

  it("disables both actions while the decision is in flight", async () => {
    consentReturns({});
    let answerDecision!: () => void;
    const answered = new Promise<void>((resolve) => {
      answerDecision = resolve;
    });
    decisionAnswers(async () => {
      await answered;
      return HttpResponse.json({ redirect_to: AGENT_CALLBACK });
    });
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(allowButton());

    await waitFor(() => expect(allowButton()).toBeDisabled());
    expect(cancelButton()).toBeDisabled();
    answerDecision();
    await waitFor(() => expect(navigatedTo).toHaveBeenCalledWith(AGENT_CALLBACK));
  });

  it("lets the person choose several workspaces, and allows only once each one has boards", async () => {
    consentReturns({ workspaces: [DEFAULT_WORKSPACE, OPERATIONS_WORKSPACE] });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    const defaultWorkspace = await screen.findByRole("checkbox", { name: "Default" });
    const operations = screen.getByRole("checkbox", { name: "Operations" });
    expect(defaultWorkspace).not.toBeChecked();
    expect(operations).not.toBeChecked();
    expect(screen.queryByRole("checkbox", { name: "Test Board" })).not.toBeInTheDocument();
    expect(allowButton()).toBeDisabled();
    expect(allowButton()).toHaveAccessibleDescription("Choose at least one workspace.");

    await userEvent.click(defaultWorkspace);
    await userEvent.click(operations);
    await userEvent.click(screen.getByRole("checkbox", { name: "Test Board" }));
    expect(allowButton()).toBeDisabled();
    expect(allowButton()).toHaveAccessibleDescription(
      "Choose at least one board in Operations, or All boards.",
    );

    await userEvent.click(screen.getByRole("checkbox", { name: /all boards in operations/i }));
    expect(allowButton()).toBeEnabled();
    await userEvent.click(allowButton());

    await waitFor(() => expect(navigatedTo).toHaveBeenCalledWith(AGENT_CALLBACK));
    expect(decisions).toEqual([
      expect.objectContaining({
        workspaces: [
          { workspace_id: "ws-default", all_boards: false, board_ids: ["board-test"] },
          { workspace_id: "ws-ops", all_boards: true, board_ids: [] },
        ],
        scopes: ["boards:read", "offline_access"],
      }),
    ]);
    expect(decisions[0]).not.toHaveProperty("workspace_id");
    expect(decisions[0]).not.toHaveProperty("board_ids");
  });

  it("warns that All boards includes boards created later, and gives every board back when it is unticked", async () => {
    consentReturns({});
    renderPage();

    const allBoards = await screen.findByRole("checkbox", {
      name: /all boards in default, including future ones/i,
    });
    await userEvent.click(screen.getByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(allBoards);

    expect(screen.getByRole("note")).toHaveTextContent(
      /also reach boards created here later, without asking you again/i,
    );
    expect(screen.getByRole("note")).toHaveTextContent(/connected agents/i);
    expect(screen.queryByRole("checkbox", { name: "Roadmap" })).not.toBeInTheDocument();
    expect(allowButton()).toBeEnabled();
    expect(allBoards).toHaveFocus();

    await userEvent.click(allBoards);
    expect(screen.queryByRole("note")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Test Board" })).toBeChecked();
    expect(screen.getByRole("checkbox", { name: "Roadmap" })).toBeChecked();
  });

  it("keeps the whole review in one scrolling page, with no inner scroll areas", async () => {
    consentReturns({
      workspaces: [DEFAULT_WORKSPACE, OPERATIONS_WORKSPACE, CLIENTS_WORKSPACE],
      requested_scopes: ["boards:read", "notes:write", "cards:write", "offline_access"],
    });
    renderPage();

    for (const name of ["Default", "Operations", "Clients"]) {
      await userEvent.click(await screen.findByRole("checkbox", { name }));
    }
    await userEvent.click(screen.getByRole("checkbox", { name: /all boards in operations/i }));
    const form = allowButton().closest("form")!;
    const scrollers = [form, ...form.querySelectorAll("*")].filter((element) =>
      /(^|\s)(overflow-(auto|scroll|y-auto|y-scroll|x-auto)|max-h-)/.test(element.getAttribute("class") ?? ""),
    );
    expect(scrollers).toEqual([]);
  });

  it("marks where the person can only read, and drops a workspace's boards when it is unticked", async () => {
    consentReturns({ workspaces: [DEFAULT_WORKSPACE, OPERATIONS_WORKSPACE] });
    renderPage();

    expect(await screen.findByRole("checkbox", { name: "Operations" })).toHaveAccessibleDescription(
      /read only here/i,
    );
    expect(screen.getByRole("checkbox", { name: "Default" })).not.toHaveAccessibleDescription(/read only/i);

    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));
    expect(screen.getByRole("checkbox", { name: "Roadmap" })).not.toBeChecked();
    expect(allowButton()).toBeDisabled();
  });

  it("offers card changes only when the agent asked for them, unticked, and grants them when ticked", async () => {
    consentReturns({ requested_scopes: ["boards:read", "notes:write", "cards:write", "offline_access"] });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    const cards = await screen.findByRole("checkbox", {
      name: /^create, edit and move cards, and add you to cards/i,
    });
    expect(cards).not.toBeChecked();
    expect(cards).toBeEnabled();
    expect(cards).toHaveAccessibleDescription("cards:write");

    await userEvent.click(screen.getByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(cards);
    await userEvent.click(allowButton());

    await waitFor(() => expect(navigatedTo).toHaveBeenCalled());
    expect(decisions).toEqual([
      expect.objectContaining({ scopes: ["boards:read", "cards:write", "offline_access"] }),
    ]);
  });

  it("offers reading the resolution center only when the agent asked for it, unticked, and grants it when ticked", async () => {
    consentReturns({ requested_scopes: ["boards:read", "resolution:read", "offline_access"] });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    const resolution = await screen.findByRole("checkbox", {
      name: /^Read your resolution center: the asks you track and the approvals waiting for you, in the workspaces and boards you choose here/,
    });
    expect(resolution).not.toBeChecked();
    expect(resolution).toBeEnabled();
    expect(resolution).toHaveAccessibleDescription("resolution:read");

    await userEvent.click(screen.getByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(resolution);
    await userEvent.click(allowButton());

    await waitFor(() => expect(navigatedTo).toHaveBeenCalled());
    expect(decisions).toEqual([
      expect.objectContaining({ scopes: ["boards:read", "resolution:read", "offline_access"] }),
    ]);
  });

  it("leaves the resolution center out when the person does not tick it", async () => {
    consentReturns({ requested_scopes: ["boards:read", "notes:write", "resolution:read"] });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /leave notes on cards/i }));
    await userEvent.click(allowButton());

    await waitFor(() => expect(navigatedTo).toHaveBeenCalled());
    expect(decisions).toEqual([expect.objectContaining({ scopes: ["boards:read", "notes:write"] })]);
  });

  it("lets a person who can only read grant the resolution center, and keeps it when writes are cleared", async () => {
    consentReturns({
      workspaces: [DEFAULT_WORKSPACE, OPERATIONS_WORKSPACE],
      requested_scopes: ["boards:read", "notes:write", "cards:write", "resolution:read"],
    });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    const resolution = await screen.findByRole("checkbox", { name: /read your resolution center/i });
    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /leave notes on cards/i }));
    await userEvent.click(resolution);
    await userEvent.click(screen.getByRole("checkbox", { name: "Operations" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));

    expect(screen.getByRole("checkbox", { name: /leave notes on cards/i })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /leave notes on cards/i })).toBeDisabled();
    expect(resolution).toBeChecked();
    expect(resolution).toBeEnabled();
    expect(resolution).toHaveAccessibleDescription("resolution:read");

    await userEvent.click(screen.getByRole("checkbox", { name: "Incidents" }));
    await userEvent.click(allowButton());
    await waitFor(() => expect(navigatedTo).toHaveBeenCalled());
    expect(decisions).toEqual([expect.objectContaining({ scopes: ["boards:read", "resolution:read"] })]);
  });

  it("offers asking for decisions only when the agent asked for it, unticked, says who answers, and grants it when ticked", async () => {
    consentReturns({ requested_scopes: ["boards:read", "resolution:read", "decisions:request", "offline_access"] });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    const asking = await screen.findByRole("checkbox", { name: /^Ask for decisions as you/ });
    expect(asking).not.toBeChecked();
    expect(asking).toBeEnabled();
    expect(asking).toHaveAccessibleDescription(
      "The agent can ask a workspace member for a decision, as you and with no confirmation in Backplane, and read the decision requests you sent or received, on cards and on notes on cards; only the person asked can answer. decisions:request",
    );

    await userEvent.click(screen.getByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(asking);
    await userEvent.click(allowButton());

    await waitFor(() => expect(navigatedTo).toHaveBeenCalled());
    expect(decisions).toEqual([
      expect.objectContaining({ scopes: ["boards:read", "decisions:request", "offline_access"] }),
    ]);
  });

  it("leaves asking for decisions out when the person does not tick it", async () => {
    consentReturns({ requested_scopes: ["boards:read", "resolution:read", "decisions:request"] });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /read your resolution center/i }));
    await userEvent.click(allowButton());

    await waitFor(() => expect(navigatedTo).toHaveBeenCalled());
    expect(decisions).toEqual([expect.objectContaining({ scopes: ["boards:read", "resolution:read"] })]);
  });

  it("lets a person who can only read grant asking for decisions, saying it only reads there, and keeps it when writes are cleared", async () => {
    consentReturns({
      workspaces: [DEFAULT_WORKSPACE, OPERATIONS_WORKSPACE],
      requested_scopes: ["boards:read", "notes:write", "decisions:request"],
    });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    const asking = await screen.findByRole("checkbox", { name: /ask for decisions as you/i });
    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));
    expect(asking).not.toHaveAccessibleDescription(/only reads in/i);
    await userEvent.click(screen.getByRole("checkbox", { name: /leave notes on cards/i }));
    await userEvent.click(asking);
    await userEvent.click(screen.getByRole("checkbox", { name: "Operations" }));
    expect(asking).toHaveAccessibleDescription(
      /Sends only where your role allows changes\. Only reads in: Operations\. decisions:request$/,
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));

    expect(screen.getByRole("checkbox", { name: /leave notes on cards/i })).not.toBeChecked();
    expect(asking).toBeChecked();
    expect(asking).toBeEnabled();
    expect(asking).toHaveAccessibleDescription(/Only reads in: Operations\. decisions:request$/);

    await userEvent.click(screen.getByRole("checkbox", { name: "Incidents" }));
    await userEvent.click(allowButton());
    await waitFor(() => expect(navigatedTo).toHaveBeenCalled());
    expect(decisions).toEqual([expect.objectContaining({ scopes: ["boards:read", "decisions:request"] })]);
  });

  it("disables every write where the person's role cannot write in any chosen workspace", async () => {
    consentReturns({
      workspaces: [OPERATIONS_WORKSPACE],
      requested_scopes: ["boards:read", "notes:write", "cards:write", "offline_access"],
    });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    const notes = await screen.findByRole("checkbox", { name: /leave notes on cards/i });
    const cards = screen.getByRole("checkbox", { name: /create, edit and move cards/i });
    expect(notes).toBeDisabled();
    expect(notes).not.toBeChecked();
    expect(notes).toHaveAccessibleDescription(/your role in the chosen workspaces cannot leave notes/i);
    expect(cards).toBeDisabled();
    expect(cards).toHaveAccessibleDescription(/your role in the chosen workspaces cannot change cards/i);

    await userEvent.click(screen.getByRole("checkbox", { name: "Incidents" }));
    await userEvent.click(allowButton());
    await waitFor(() => expect(navigatedTo).toHaveBeenCalled());
    expect(decisions).toEqual([
      expect.objectContaining({ scopes: ["boards:read", "offline_access"] }),
    ]);
  });

  it("says where writes will not apply when only some chosen workspaces allow them", async () => {
    consentReturns({
      workspaces: [DEFAULT_WORKSPACE, OPERATIONS_WORKSPACE, CLIENTS_WORKSPACE],
      requested_scopes: ["boards:read", "notes:write", "cards:write"],
    });
    renderPage();

    const cards = await screen.findByRole("checkbox", { name: /create, edit and move cards/i });
    expect(cards).toBeDisabled();
    expect(cards).toHaveAccessibleDescription(/choose a workspace first/i);

    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Operations" }));
    expect(cards).toBeEnabled();
    expect(cards).toHaveAccessibleDescription(
      "Only where your role allows changes. Read only in: Operations.",
    );
    expect(screen.getByRole("checkbox", { name: /leave notes on cards/i })).toHaveAccessibleDescription(
      "Only where your role allows changes. Read only in: Operations.",
    );
  });

  it("clears ticked writes when no chosen workspace allows them any more", async () => {
    consentReturns({
      workspaces: [DEFAULT_WORKSPACE, OPERATIONS_WORKSPACE],
      requested_scopes: ["boards:read", "notes:write", "cards:write"],
    });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Default" }));
    await userEvent.click(screen.getByRole("checkbox", { name: /create, edit and move cards/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: /leave notes on cards/i }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Operations" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));

    expect(screen.getByRole("checkbox", { name: /create, edit and move cards/i })).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: /leave notes on cards/i })).not.toBeChecked();

    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));
    expect(screen.getByRole("checkbox", { name: /create, edit and move cards/i })).not.toBeChecked();

    await userEvent.click(screen.getByRole("checkbox", { name: "Test Board" }));
    await userEvent.click(screen.getByRole("checkbox", { name: "Incidents" }));
    await userEvent.click(allowButton());
    await waitFor(() => expect(navigatedTo).toHaveBeenCalled());
    expect(decisions).toEqual([expect.objectContaining({ scopes: ["boards:read"] })]);
  });

  it("reads a workspace from an older server, which says only whether notes are allowed", async () => {
    const olderViewer: McpConsentWorkspace = { ...OPERATIONS_WORKSPACE };
    const olderOwner: McpConsentWorkspace = { ...DEFAULT_WORKSPACE };
    delete olderViewer.can_write;
    delete olderOwner.can_write;
    consentReturns({
      workspaces: [olderOwner, olderViewer],
      requested_scopes: ["boards:read", "notes:write", "cards:write"],
    });
    renderPage();

    expect(await screen.findByRole("checkbox", { name: "Operations" })).toHaveAccessibleDescription(
      /read only here/i,
    );
    await userEvent.click(screen.getByRole("checkbox", { name: "Default" }));
    expect(screen.getByRole("checkbox", { name: /create, edit and move cards/i })).toBeEnabled();
  });

  it("explains an account without workspaces and still lets the person cancel", async () => {
    consentReturns({ workspaces: [] });
    const decisions = decisionAnswers(() => HttpResponse.json({ redirect_to: AGENT_CALLBACK }));
    renderPage();

    expect(await screen.findByText(/not a member of any workspace/i)).toBeInTheDocument();
    for (const checkbox of screen.queryAllByRole("checkbox")) expect(checkbox).toBeDisabled();
    expect(allowButton()).toBeDisabled();

    await userEvent.click(cancelButton());
    await waitFor(() => expect(navigatedTo).toHaveBeenCalledWith(AGENT_CALLBACK));
    expect(decisions).toEqual([expect.objectContaining({ decision: "deny" })]);
  });

  it("explains a workspace without boards", async () => {
    consentReturns({ workspaces: [{ ...DEFAULT_WORKSPACE, boards: [] }] });
    renderPage();

    expect(await screen.findByText(/this workspace has no boards/i)).toBeInTheDocument();
    expect(allowButton()).toBeDisabled();

    await userEvent.click(screen.getByRole("checkbox", { name: /all boards in default/i }));
    expect(allowButton()).toBeEnabled();
  });

  it("asks the person to review again when the account changed, without granting or navigating", async () => {
    const requested = consentAnswers(
      () => HttpResponse.json(CONSENT_DATA),
      () =>
        HttpResponse.json({
          ...CONSENT_DATA,
          account: { id: "account-bob", email: "bob@example.com", name: "Bob" },
        }),
    );
    const decisions = decisionAnswers(() => errorBody(409, "mcp_consent_account_changed"));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(allowButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(/bob@example\.com/);
    expect(await screen.findByText("bob@example.com", { selector: "dd" })).toBeInTheDocument();
    expect(screen.queryByText("ada@example.com")).not.toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Roadmap" })).not.toBeChecked();
    expect(allowButton()).toBeDisabled();
    expect(requested).toEqual([REQUEST, REQUEST]);
    expect(decisions).toHaveLength(1);
    expect(navigatedTo).not.toHaveBeenCalled();
  });

  it("shows an inline error for a refused selection and lets the person retry", async () => {
    consentReturns({});
    const decisions = decisionAnswers(
      () => errorBody(403, "mcp_selection_not_allowed"),
      () => HttpResponse.json({ redirect_to: AGENT_CALLBACK }),
    );
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(allowButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(/no longer available to you/i);
    expect(screen.getByRole("checkbox", { name: "Roadmap" })).toBeChecked();
    expect(navigatedTo).not.toHaveBeenCalled();

    await userEvent.click(allowButton());
    await waitFor(() => expect(navigatedTo).toHaveBeenCalledWith(AGENT_CALLBACK));
    expect(decisions).toHaveLength(2);
  });

  it.each([
    ["mcp_selection_ambiguous", 422, ["boards:read"], /could not read your choice/i],
    ["mcp_selection_required", 422, ["boards:read"], /at least one workspace/i],
    ["mcp_scope_not_allowed_for_role", 403, ["boards:read", "notes:write"], /clear leave notes on cards/i],
    [
      "mcp_scope_not_allowed_for_role",
      403,
      ["boards:read", "notes:write", "cards:write"],
      /clear create, edit and move cards/i,
    ],
  ] as const)("explains a refused decision (%s) for %j", async (errorCode, status, requested, message) => {
    consentReturns({ requested_scopes: [...requested] });
    decisionAnswers(() => errorBody(status, errorCode));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Roadmap" }));
    for (const permission of [/leave notes on cards/i, /create, edit and move cards/i]) {
      const box = screen.queryByRole("checkbox", { name: permission });
      if (box) await userEvent.click(box);
    }
    await userEvent.click(allowButton());

    expect(await screen.findByRole("alert")).toHaveTextContent(message);
    expect(navigatedTo).not.toHaveBeenCalled();
  });

  it("tells the person to start again when the request expired", async () => {
    consentAnswers(() => errorBody(400, "mcp_consent_request_expired"));
    renderPage();

    expect(await screen.findByRole("heading", { name: /this request expired/i })).toBeInTheDocument();
    expect(screen.getByText(/start connecting again from your agent/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).not.toBeInTheDocument();
  });

  it("tells the person to start again when the request is no longer valid at decision time", async () => {
    consentReturns({});
    decisionAnswers(() => errorBody(400, "mcp_consent_request_invalid"));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(allowButton());

    expect(
      await screen.findByRole("heading", { name: /this request is no longer valid/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).not.toBeInTheDocument();
    expect(navigatedTo).not.toHaveBeenCalled();
  });

  it("shows a refused request and its code without asking for consent", async () => {
    const requested = consentReturns({});
    renderPage("/-/connect?error=invalid_client");

    expect(
      await screen.findByRole("heading", { name: /the agent's request was refused/i }),
    ).toBeInTheDocument();
    expect(screen.getByText("invalid_client")).toBeInTheDocument();
    expect(requested).toEqual([]);
  });

  it("does not repeat arbitrary text from a crafted error link", async () => {
    renderPage("/-/connect?error=Your%20account%20is%20locked.%20Call%20555-0100");

    expect(
      await screen.findByRole("heading", { name: /the agent's request was refused/i }),
    ).toBeInTheDocument();
    expect(screen.queryByText(/555-0100/)).not.toBeInTheDocument();
  });

  it("treats a link without a request as no longer valid", async () => {
    const requested = consentReturns({});
    renderPage("/-/connect");

    expect(
      await screen.findByRole("heading", { name: /this request is no longer valid/i }),
    ).toBeInTheDocument();
    expect(requested).toEqual([]);
  });

  it("says agent connections are not available when the server has remote MCP off", async () => {
    serverModes(false);
    const requested = consentReturns({});
    renderPage();

    expect(
      await screen.findByRole("heading", { name: /agent connections are not available/i }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /sign in/i })).not.toBeInTheDocument();
    expect(requested).toEqual([]);
  });

  it("treats a missing consent endpoint as remote MCP being off", async () => {
    serverModes(undefined);
    consentAnswers(() => errorBody(404, "not_found"));
    renderPage();

    expect(
      await screen.findByRole("heading", { name: /agent connections are not available/i }),
    ).toBeInTheDocument();
  });

  it("asks a signed-out visitor to sign in", async () => {
    const redirect = vi.mocked(redirectToLogin);
    consentAnswers(() => errorBody(401, "authentication_required"));
    renderPage();

    await userEvent.click(await screen.findByRole("button", { name: /sign in/i }));
    await waitFor(() => expect(redirect).toHaveBeenCalled());
    expect(screen.queryByRole("button", { name: "Allow" })).not.toBeInTheDocument();
  });

  it("asks to sign in again when the session ends before the decision", async () => {
    consentReturns({});
    decisionAnswers(() => errorBody(403, "session_invalid"));
    renderPage();

    await userEvent.click(await screen.findByRole("checkbox", { name: "Roadmap" }));
    await userEvent.click(allowButton());

    expect(await screen.findByRole("button", { name: /sign in/i })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Allow" })).not.toBeInTheDocument();
  });

  it("keeps the request in the address the person returns to after signing in", async () => {
    const { redirectToLogin: realRedirectToLogin, takeReturnPath } = await vi.importActual<
      typeof import("@/features/auth/redirect-to-login")
    >("@/features/auth/redirect-to-login");
    vi.stubGlobal("location", {
      ...window.location,
      pathname: "/-/connect",
      search: `?request=${REQUEST}`,
      assign: navigatedTo,
    });

    realRedirectToLogin();

    expect(navigatedTo).toHaveBeenCalledWith("/login");
    expect(takeReturnPath()).toBe(`/-/connect?request=${REQUEST}`);
  });

  it("offers to try again when the request cannot be loaded", async () => {
    const requested = consentAnswers(
      () => new HttpResponse(null, { status: 500 }),
      () => HttpResponse.json(CONSENT_DATA),
    );
    renderPage();

    expect(await screen.findByRole("alert")).toHaveTextContent(/could not be loaded/i);
    await userEvent.click(screen.getByRole("button", { name: /try again/i }));

    expect(await screen.findByText("Example CLI Agent")).toBeInTheDocument();
    expect(requested).toEqual([REQUEST, REQUEST]);
  });
});
