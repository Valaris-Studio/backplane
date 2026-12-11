// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it } from "vitest";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import {
  legacyMcpConnection,
  mcpConnection,
  mockMcpConnections,
  mockRemoteMcpOn,
} from "@/test/mcp-connection-fixture";
import type {
  McpConnection,
  McpConnectionChange,
  McpConnectionWorkspaceAccess,
  McpGrantableWorkspace,
} from "@/types/mcp-connection";
import { McpConnectionList } from "../McpConnectionList";

const ACME: McpGrantableWorkspace = {
  id: "ws-1",
  slug: "acme",
  name: "Acme",
  role: "member",
  can_write: true,
  can_write_notes: true,
  boards: [
    { id: "board-1", name: "Pilot Board", slug: "pilot" },
    { id: "board-2", name: "Ops Board", slug: "ops" },
    { id: "board-3", name: "Roadmap", slug: "roadmap" },
  ],
};
const BETA: McpGrantableWorkspace = {
  id: "ws-2",
  slug: "beta",
  name: "Beta",
  role: "viewer",
  can_write: false,
  can_write_notes: false,
  boards: [{ id: "board-9", name: "Incidents", slug: "incidents" }],
};
const GAMMA: McpGrantableWorkspace = {
  id: "ws-3",
  slug: "gamma",
  name: "Gamma",
  role: "owner",
  can_write: true,
  can_write_notes: true,
  boards: [{ id: "board-7", name: "Plans", slug: "plans" }],
};

function access(
  workspace: McpGrantableWorkspace,
  boardIds: string[] | "all",
): McpConnectionWorkspaceAccess {
  return {
    id: workspace.id,
    slug: workspace.slug,
    name: workspace.name,
    all_boards: boardIds === "all",
    boards:
      boardIds === "all"
        ? []
        : workspace.boards.filter(({ id }) => boardIds.includes(id)).map(({ id, name }) => ({ id, name })),
    can_write: workspace.can_write ?? workspace.can_write_notes,
  };
}

function mockChoices(choices: McpGrantableWorkspace[] = [ACME, BETA, GAMMA]) {
  server.use(http.get("/api/me/mcp-connections/choices", () => HttpResponse.json(choices)));
}

function trackPatches(respond: (body: McpConnectionChange) => Response = () => HttpResponse.json(mcpConnection())) {
  const bodies: McpConnectionChange[] = [];
  server.use(
    http.patch("/api/me/mcp-connections/:id", async ({ request }) => {
      const body = (await request.json()) as McpConnectionChange;
      bodies.push(body);
      return respond(body);
    }),
  );
  return bodies;
}

async function openEditor(connection: McpConnection = mcpConnection()) {
  mockMcpConnections([connection]);
  const user = userEvent.setup();
  renderWithProviders(<McpConnectionList />);
  const card = await screen.findByRole("article", { name: connection.client.name ?? "Unnamed agent" });
  await user.click(within(card).getByRole("button", { name: /edit/i }));
  const form = await within(card).findByRole("form", { name: /edit/i });
  await within(form).findByRole("checkbox", { name: "Gamma" });
  return { user, card, form };
}

const save = (form: HTMLElement) => within(form).getByRole("button", { name: /save/i });
const notesBox = (form: HTMLElement) => within(form).getByRole("checkbox", { name: /leave notes on cards/i });
const cardsBox = (form: HTMLElement) => within(form).getByRole("checkbox", { name: /create, edit and move cards/i });
const resolutionBox = (form: HTMLElement) =>
  within(form).getByRole("checkbox", {
    name: "Read your resolution center: the asks you track and the approvals waiting for you, in the workspaces and boards this connection reaches",
  });
const decisionsBox = (form: HTMLElement) =>
  within(form).getByRole("checkbox", { name: /^Ask for decisions as you/ });
const DECISIONS_DETAIL =
  "The agent can ask a workspace member for a decision, as you and with no confirmation in Backplane, and read the decision requests you sent or received, on cards and on notes on cards in the boards this connection reaches; only the person asked can answer.";

beforeEach(() => {
  mockRemoteMcpOn();
  mockChoices();
});

describe("McpConnectionEditor: what the connection has now", () => {
  it("ticks only the workspaces, boards and permissions the connection already has", async () => {
    const { form } = await openEditor();

    expect(within(form).getByRole("checkbox", { name: "Acme" })).toBeChecked();
    expect(within(form).getByRole("checkbox", { name: "Pilot Board" })).toBeChecked();
    expect(within(form).getByRole("checkbox", { name: "Ops Board" })).not.toBeChecked();
    expect(within(form).getByRole("checkbox", { name: /all boards in acme/i })).not.toBeChecked();
    expect(within(form).getByRole("checkbox", { name: "Beta" })).not.toBeChecked();
    expect(within(form).getByRole("checkbox", { name: "Beta" })).toHaveAccessibleDescription(/read only here/i);
    expect(within(form).queryByRole("checkbox", { name: "Incidents" })).not.toBeInTheDocument();
    expect(notesBox(form)).not.toBeChecked();
    expect(cardsBox(form)).not.toBeChecked();
    expect(resolutionBox(form)).not.toBeChecked();
    expect(resolutionBox(form)).toBeEnabled();
    expect(decisionsBox(form)).not.toBeChecked();
    expect(decisionsBox(form)).toBeEnabled();
    expect(decisionsBox(form)).toHaveAccessibleDescription(DECISIONS_DETAIL);
  });

  it("ticks asking for decisions when the connection has it", async () => {
    const { form } = await openEditor(
      mcpConnection({ scopes: ["boards:read", "decisions:request", "offline_access"] }),
    );

    expect(decisionsBox(form)).toBeChecked();
    expect(decisionsBox(form)).toBeEnabled();
    expect(resolutionBox(form)).not.toBeChecked();
  });

  it("ticks reading the resolution center when the connection has it", async () => {
    const { form } = await openEditor(
      mcpConnection({ scopes: ["boards:read", "resolution:read", "offline_access"] }),
    );

    expect(resolutionBox(form)).toBeChecked();
    expect(resolutionBox(form)).toBeEnabled();
  });

  it("shows All boards as chosen, with a warning that fits the settings page", async () => {
    const { form } = await openEditor(mcpConnection({ workspaces: [access(ACME, "all")] }));

    expect(within(form).getByRole("checkbox", { name: /all boards in acme/i })).toBeChecked();
    expect(within(form).queryByRole("checkbox", { name: "Pilot Board" })).not.toBeInTheDocument();
    const warning = within(form).getByRole("note");
    expect(warning).toHaveTextContent(/boards created here later, without asking you again/i);
    expect(warning).not.toHaveTextContent(/account menu/i);
  });

  it("reads a connection from an older server, which sends one workspace and its boards", async () => {
    const { form } = await openEditor(
      legacyMcpConnection({
        boards: [
          { id: "board-1", name: "Pilot Board" },
          { id: "board-3", name: "Roadmap" },
        ],
        scopes: ["boards:read", "notes:write"],
      }),
    );

    expect(within(form).getByRole("checkbox", { name: "Acme" })).toBeChecked();
    expect(within(form).getByRole("checkbox", { name: "Pilot Board" })).toBeChecked();
    expect(within(form).getByRole("checkbox", { name: "Roadmap" })).toBeChecked();
    expect(notesBox(form)).toBeChecked();
  });
});

describe("McpConnectionEditor: widening and narrowing", () => {
  it("saves added boards and notes, keeps offline access out of the body, and confirms when it applies", async () => {
    const bodies = trackPatches((body) =>
      HttpResponse.json(mcpConnection({ scopes: [...body.scopes, "offline_access"] })),
    );
    const { user, card, form } = await openEditor();

    await user.click(within(form).getByRole("checkbox", { name: "Ops Board" }));
    await user.click(notesBox(form));
    mockMcpConnections([
      mcpConnection({
        boards: [
          { id: "board-1", name: "Pilot Board" },
          { id: "board-2", name: "Ops Board" },
        ],
        scopes: ["boards:read", "notes:write", "offline_access"],
      }),
    ]);
    await user.click(save(form));

    await waitFor(() =>
      expect(bodies).toEqual([
        {
          workspaces: [{ workspace_id: "ws-1", all_boards: false, board_ids: ["board-1", "board-2"] }],
          scopes: ["boards:read", "notes:write"],
        },
      ]),
    );
    expect(await within(card).findByRole("status")).toHaveTextContent(/next request/i);
    expect(within(card).queryByRole("form")).toBeNull();
    expect(card).toHaveTextContent("Ops Board");
    expect(card).toHaveTextContent(/leave notes on cards/i);
  });

  it("adds a workspace with All boards and allows card changes", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor();

    await user.click(within(form).getByRole("checkbox", { name: "Gamma" }));
    await user.click(within(form).getByRole("checkbox", { name: /all boards in gamma/i }));
    await user.click(cardsBox(form));
    await user.click(save(form));

    await waitFor(() =>
      expect(bodies).toEqual([
        {
          workspaces: [
            { workspace_id: "ws-1", all_boards: false, board_ids: ["board-1"] },
            { workspace_id: "ws-3", all_boards: true, board_ids: [] },
          ],
          scopes: ["boards:read", "cards:write"],
        },
      ]),
    );
  });

  it("removes a workspace, keeping the others as they were", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({ workspaces: [access(ACME, ["board-1"]), access(GAMMA, "all")] }),
    );

    await user.click(within(form).getByRole("checkbox", { name: "Acme" }));
    await user.click(save(form));

    await waitFor(() =>
      expect(bodies[0]?.workspaces).toEqual([{ workspace_id: "ws-3", all_boards: true, board_ids: [] }]),
    );
  });

  it("keeps the connection's main workspace first, so it stays the main one", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({
        workspace: { id: GAMMA.id, slug: GAMMA.slug, name: GAMMA.name },
        boards: [{ id: "board-7", name: "Plans" }],
        workspaces: [access(ACME, ["board-1"]), access(GAMMA, ["board-7"])],
      }),
    );

    await user.click(within(form).getByRole("checkbox", { name: "Ops Board" }));
    await user.click(save(form));

    await waitFor(() =>
      expect(bodies[0]?.workspaces.map(({ workspace_id }) => workspace_id)).toEqual(["ws-3", "ws-1"]),
    );
  });

  it("narrows: removing a board and notes sends only what remains", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({
        boards: [
          { id: "board-1", name: "Pilot Board" },
          { id: "board-2", name: "Ops Board" },
        ],
        scopes: ["boards:read", "notes:write", "offline_access"],
      }),
    );

    await user.click(within(form).getByRole("checkbox", { name: "Ops Board" }));
    await user.click(notesBox(form));
    await user.click(save(form));

    await waitFor(() =>
      expect(bodies).toEqual([
        {
          workspaces: [{ workspace_id: "ws-1", all_boards: false, board_ids: ["board-1"] }],
          scopes: ["boards:read"],
        },
      ]),
    );
  });

  it("turns reading the resolution center on", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor();

    await user.click(resolutionBox(form));
    await user.click(save(form));

    await waitFor(() =>
      expect(bodies).toEqual([
        {
          workspaces: [{ workspace_id: "ws-1", all_boards: false, board_ids: ["board-1"] }],
          scopes: ["boards:read", "resolution:read"],
        },
      ]),
    );
  });

  it("turns reading the resolution center off, keeping the other permissions", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({ scopes: ["boards:read", "notes:write", "resolution:read", "offline_access"] }),
    );

    await user.click(resolutionBox(form));
    await user.click(save(form));

    await waitFor(() => expect(bodies[0]?.scopes).toEqual(["boards:read", "notes:write"]));
  });

  it("gives an existing connection the permission to ask for decisions", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({ scopes: ["boards:read", "resolution:read", "offline_access"] }),
    );

    await user.click(decisionsBox(form));
    await user.click(save(form));

    await waitFor(() =>
      expect(bodies).toEqual([
        {
          workspaces: [{ workspace_id: "ws-1", all_boards: false, board_ids: ["board-1"] }],
          scopes: ["boards:read", "resolution:read", "decisions:request"],
        },
      ]),
    );
  });

  it("takes the permission to ask for decisions away, keeping the other permissions", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({ scopes: ["boards:read", "notes:write", "resolution:read", "decisions:request"] }),
    );

    await user.click(decisionsBox(form));
    await user.click(save(form));

    await waitFor(() => expect(bodies[0]?.scopes).toEqual(["boards:read", "notes:write", "resolution:read"]));
  });

  it("names the workspace that still needs boards, and asks for a workspace when none is left", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor();

    await user.click(within(form).getByRole("checkbox", { name: "Pilot Board" }));
    expect(save(form)).toBeDisabled();
    expect(save(form)).toHaveAccessibleDescription("Choose at least one board in Acme, or All boards.");

    await user.click(within(form).getByRole("checkbox", { name: "Acme" }));
    expect(save(form)).toBeDisabled();
    expect(save(form)).toHaveAccessibleDescription("Choose at least one workspace.");
    expect(bodies).toEqual([]);
  });

  it("cancelling closes the editor without saving", async () => {
    const bodies = trackPatches();
    const { user, card, form } = await openEditor();

    await user.click(within(form).getByRole("checkbox", { name: "Ops Board" }));
    await user.click(within(form).getByRole("button", { name: /cancel/i }));

    expect(within(card).queryByRole("form")).toBeNull();
    expect(within(card).getByRole("button", { name: /edit/i })).toHaveFocus();
    expect(bodies).toEqual([]);
  });
});

describe("McpConnectionEditor: writes and the person's role", () => {
  it("disables every write, with the reason, when no chosen workspace allows writing", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({
        workspace: { id: BETA.id, slug: BETA.slug, name: BETA.name },
        workspaces: [access(BETA, ["board-9"])],
        scopes: ["boards:read", "notes:write", "cards:write"],
        can_write_notes: false,
      }),
    );

    expect(notesBox(form)).toBeDisabled();
    expect(notesBox(form)).not.toBeChecked();
    expect(notesBox(form)).toHaveAccessibleDescription(/your role in the chosen workspaces cannot leave notes/i);
    expect(cardsBox(form)).toBeDisabled();
    expect(cardsBox(form)).not.toBeChecked();
    expect(cardsBox(form)).toHaveAccessibleDescription(/your role in the chosen workspaces cannot change cards/i);

    await user.click(save(form));
    await waitFor(() => expect(bodies[0]?.scopes).toEqual(["boards:read"]));
  });

  it("leaves a write it showed as off unticked when a workspace that allows it is added", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({
        workspace: { id: BETA.id, slug: BETA.slug, name: BETA.name },
        workspaces: [access(BETA, ["board-9"])],
        scopes: ["boards:read", "notes:write", "cards:write"],
        can_write_notes: false,
      }),
    );

    await user.click(within(form).getByRole("checkbox", { name: "Gamma" }));
    await user.click(within(form).getByRole("checkbox", { name: "Plans" }));
    expect(cardsBox(form)).toBeEnabled();
    expect(cardsBox(form)).not.toBeChecked();
    expect(notesBox(form)).not.toBeChecked();

    await user.click(save(form));
    await waitFor(() => expect(bodies[0]?.scopes).toEqual(["boards:read"]));
  });

  it("says a write it holds is paused where the person's role cannot use it, and keeps it", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({
        workspaces: [access(ACME, ["board-1"]), access(BETA, ["board-9"])],
        scopes: ["boards:read", "notes:write", "cards:write"],
      }),
    );

    expect(cardsBox(form)).toBeChecked();
    expect(cardsBox(form)).toHaveAccessibleDescription(
      "Your role in Beta cannot change cards, so this is paused there.",
    );
    expect(notesBox(form)).toHaveAccessibleDescription(
      "Your role in Beta cannot leave notes, so this is paused there.",
    );

    await user.click(save(form));
    await waitFor(() => expect(bodies[0]?.scopes).toEqual(["boards:read", "notes:write", "cards:write"]));
  });

  it("clears writes when only workspaces that cannot use them are left, but keeps the resolution center", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({
        workspaces: [access(ACME, ["board-1"]), access(BETA, ["board-9"])],
        scopes: ["boards:read", "cards:write", "resolution:read"],
      }),
    );

    await user.click(within(form).getByRole("checkbox", { name: "Acme" }));
    expect(cardsBox(form)).not.toBeChecked();
    expect(cardsBox(form)).toBeDisabled();
    expect(resolutionBox(form)).toBeChecked();
    expect(resolutionBox(form)).toBeEnabled();

    await user.click(save(form));
    await waitFor(() =>
      expect(bodies).toEqual([
        {
          workspaces: [{ workspace_id: "ws-2", all_boards: false, board_ids: ["board-9"] }],
          scopes: ["boards:read", "resolution:read"],
        },
      ]),
    );
  });

  it("lets a person who can only read keep or turn on the resolution center, never paused", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({
        workspace: { id: BETA.id, slug: BETA.slug, name: BETA.name },
        workspaces: [access(BETA, ["board-9"])],
        scopes: ["boards:read"],
        can_write_notes: false,
      }),
    );

    expect(resolutionBox(form)).toBeEnabled();
    expect(resolutionBox(form)).not.toHaveAccessibleDescription();
    await user.click(resolutionBox(form));
    expect(resolutionBox(form)).toBeChecked();
    expect(form).not.toHaveTextContent(/resolution center[^.]*paused/i);

    await user.click(save(form));
    await waitFor(() => expect(bodies[0]?.scopes).toEqual(["boards:read", "resolution:read"]));
  });

  it("keeps asking for decisions where the person can only read, and says there it only reads", async () => {
    const bodies = trackPatches();
    const { user, form } = await openEditor(
      mcpConnection({
        workspaces: [access(ACME, ["board-1"]), access(BETA, ["board-9"])],
        scopes: ["boards:read", "cards:write", "decisions:request"],
      }),
    );

    expect(decisionsBox(form)).toBeChecked();
    expect(decisionsBox(form)).toHaveAccessibleDescription(
      `${DECISIONS_DETAIL} Your role in Beta cannot send decision requests, so there the agent only reads them.`,
    );

    await user.click(within(form).getByRole("checkbox", { name: "Acme" }));
    expect(cardsBox(form)).not.toBeChecked();
    expect(decisionsBox(form)).toBeChecked();
    expect(decisionsBox(form)).toBeEnabled();

    await user.click(save(form));
    await waitFor(() =>
      expect(bodies).toEqual([
        {
          workspaces: [{ workspace_id: "ws-2", all_boards: false, board_ids: ["board-9"] }],
          scopes: ["boards:read", "decisions:request"],
        },
      ]),
    );
  });

  it("does not warn about reading only while asking for decisions is off", async () => {
    const { form } = await openEditor(
      mcpConnection({ workspaces: [access(ACME, ["board-1"]), access(BETA, ["board-9"])] }),
    );

    expect(decisionsBox(form)).toHaveAccessibleDescription(DECISIONS_DETAIL);
  });
});

describe("McpConnectionEditor: when something goes wrong", () => {
  it.each([
    [403, "mcp_selection_not_allowed", false, /no longer available to you/i],
    [403, "mcp_scope_not_allowed_for_role", false, /cannot leave notes\. clear leave notes on cards/i],
    [403, "mcp_scope_not_allowed_for_role", true, /cannot change cards\. clear create, edit and move cards/i],
    [422, "mcp_selection_required", false, /at least one workspace/i],
    [422, "mcp_selection_ambiguous", false, /out of date/i],
    [409, "mcp_connection_editor_outdated", false, /out of date/i],
    [409, "mcp_connection_revoked", false, /was revoked/i],
    [404, undefined, false, /no longer exists/i],
    [500, undefined, false, /could not be saved/i],
  ])("explains a %s %s rejection (card changes sent: %s)", async (status, errorCode, sendsCards, message) => {
    trackPatches(() =>
      HttpResponse.json({ detail: "rejected", ...(errorCode ? { error_code: errorCode } : {}) }, { status }),
    );
    const { user, form } = await openEditor();

    await user.click(within(form).getByRole("checkbox", { name: "Ops Board" }));
    if (sendsCards) await user.click(cardsBox(form));
    await user.click(save(form));

    expect(await within(form).findByRole("alert")).toHaveTextContent(message);
  });

  it("explains when the person's workspaces cannot be loaded, and retries", async () => {
    let failing = true;
    server.use(
      http.get("/api/me/mcp-connections/choices", () =>
        failing ? new HttpResponse(null, { status: 500 }) : HttpResponse.json([ACME, BETA, GAMMA]),
      ),
    );
    mockMcpConnections([mcpConnection()]);
    const user = userEvent.setup();
    renderWithProviders(<McpConnectionList />);

    const card = await screen.findByRole("article", { name: "Codex" });
    await user.click(within(card).getByRole("button", { name: /edit/i }));

    const alert = await within(card).findByRole("alert");
    expect(alert).toHaveTextContent(/your workspaces and their boards could not be loaded/i);
    expect(save(card)).toBeDisabled();
    failing = false;
    await user.click(within(alert).getByRole("button", { name: /try again/i }));
    expect(await within(card).findByRole("checkbox", { name: "Gamma" })).toBeInTheDocument();
  });
});
