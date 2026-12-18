// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import {
  createTestQueryClient,
  renderWithProviders,
  screen,
  waitFor,
  userEvent,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import type { Board } from "@/types/kanban";

// Board skill bindings (bind, pin, unbind) follow the workspace skills policy.
// Under `trusted_team` a member gets the same binding controls an admin gets;
// the dialog's OTHER admin surfaces (done merge gate, freeze) stay admin-only.
// Role is mocked like BoardSettingsDialog.skills.test.tsx; the policy comes
// from the real GET /config through MSW.
const adminState = { current: { role: null as string | null } };
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    role: adminState.current.role,
    isAdmin:
      adminState.current.role === "admin" ||
      adminState.current.role === "owner",
    isLoading: false,
    isError: false,
  }),
}));

import { BoardSettingsDialog } from "../BoardSettingsDialog";

const SLUG = "acme";
const BOARD_ID = "board-1";
const CONFIG_URL = `/api/workspaces/${SLUG}/config`;
const WORKSPACE_SKILLS_URL = `/api/workspaces/${SLUG}/skills`;
const BOARD_SKILLS_URL = `/api/workspaces/${SLUG}/boards/${BOARD_ID}/skills`;
const BOARD_BINDINGS_URL = `${BOARD_SKILLS_URL}/bindings`;

const RELEASE_TOGGLE = { name: /release checklist/i };
const INCIDENT_TOGGLE = { name: /incident triage/i };
const REMOVE_ACTION = { name: /remove|unbind/i };

const SKILL_DETAILS: Record<string, Record<string, unknown>> = {
  "release-checklist": {
    id: "skill-1",
    slug: "release-checklist",
    name: "Release Checklist",
    description: "Steps for tagging and shipping a release",
    latest_published_version: 2,
    origin: null,
    updated_at: "2026-08-20T10:00:00Z",
    versions: [
      {
        version: 2,
        status: "published",
        content_hash: "hash-rc-2",
        created_at: "2026-08-20T10:00:00Z",
      },
      {
        version: 1,
        status: "published",
        content_hash: "hash-rc-1",
        created_at: "2026-08-10T10:00:00Z",
      },
    ],
  },
  "incident-triage": {
    id: "skill-2",
    slug: "incident-triage",
    name: "Incident Triage",
    description: "How to route production incidents",
    latest_published_version: 1,
    origin: "catalog:incident-triage@1",
    updated_at: "2026-08-21T10:00:00Z",
    versions: [
      {
        version: 1,
        status: "published",
        content_hash: "hash-it-1",
        created_at: "2026-08-21T10:00:00Z",
      },
    ],
  },
};

function makeBoard(): Board {
  return {
    id: BOARD_ID,
    slug: null,
    name: "Ops Board",
    description: "",
    tags: [],
    workspace_id: "ws-1",
    is_frozen: false,
    enforce_done_merge_gate: null,
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
  } as Board;
}

function stubDialog(skillsPolicy: "reviewed" | "trusted_team") {
  const observed = {
    bindingsFetches: 0,
    puts: [] as { slug: string; body: Record<string, unknown> }[],
    deletes: [] as string[],
  };
  server.use(
    http.get(CONFIG_URL, () =>
      HttpResponse.json({
        max_rework_attempts: 3,
        card_cooldown_hours: 1,
        commit_message_template: "",
        pr_description_template: "",
        pipeline_config: null,
        version: 1,
        enforce_done_merge_gate: true,
        skills_policy: skillsPolicy,
      }),
    ),
    http.get(WORKSPACE_SKILLS_URL, () =>
      HttpResponse.json({
        skills: [
          SKILL_DETAILS["release-checklist"],
          SKILL_DETAILS["incident-triage"],
        ],
        count: 2,
      }),
    ),
    http.get(`${WORKSPACE_SKILLS_URL}/:skillSlug`, ({ params }) => {
      const detail = SKILL_DETAILS[params.skillSlug as string];
      if (!detail) return new HttpResponse(null, { status: 404 });
      return HttpResponse.json(detail);
    }),
    // Only release-checklist is bound to this board (enabled, unpinned).
    http.get(BOARD_BINDINGS_URL, () => {
      observed.bindingsFetches += 1;
      return HttpResponse.json({
        bindings: [
          {
            skill_id: "skill-1",
            slug: "release-checklist",
            name: "Release Checklist",
            enabled: true,
            pinned_version: null,
            role: null,
            resolved_version: 2,
          },
        ],
      });
    }),
    http.put(`${BOARD_SKILLS_URL}/:skillSlug`, async ({ request, params }) => {
      const body = (await request.json()) as Record<string, unknown>;
      observed.puts.push({ slug: params.skillSlug as string, body });
      return HttpResponse.json({
        skill_id: "skill-x",
        slug: params.skillSlug,
        name: "Bound skill",
        description: "",
        version: 1,
        content_hash: "hash-x",
        enabled: body.enabled ?? true,
        pinned_version: body.pinned_version ?? null,
        role: null,
      });
    }),
    http.delete(`${BOARD_SKILLS_URL}/:skillSlug`, ({ params }) => {
      observed.deletes.push(params.skillSlug as string);
      return new HttpResponse(null, { status: 204 });
    }),
  );
  return observed;
}

function renderDialog() {
  const queryClient = createTestQueryClient();
  renderWithProviders(
    <Routes>
      <Route
        path="/:slug/boards/:boardId/*"
        element={
          <BoardSettingsDialog board={makeBoard()} open onOpenChange={() => {}} />
        }
      />
    </Routes>,
    {
      routerProps: { initialEntries: [`/${SLUG}/boards/${BOARD_ID}/kanban`] },
      queryClient,
    },
  );
  return queryClient;
}

// The per-skill binding control may be a Switch or a Checkbox — pin the
// accessible name + checked state, not the widget.
function queryToggle(query: { name: RegExp }) {
  return (
    screen.queryByRole("switch", query) ?? screen.queryByRole("checkbox", query)
  );
}

async function findToggle(query: { name: RegExp }) {
  return waitFor(() => {
    const toggle = queryToggle(query);
    expect(toggle).toBeInTheDocument();
    return toggle!;
  });
}

// House Select (button trigger) or native select (combobox) — either way the
// accessible name is skills.boardSection.pinLabel.
function queryPinTriggers() {
  return [
    // Exact name: the help button beside it is now named by its hint, which
    // mentions "a pinned version".
    // The trigger's name is these words followed by the version it shows.
    ...screen.queryAllByRole("button", { name: /^pinned version\b/i }),
    ...screen.queryAllByRole("combobox", { name: /^pinned version\b/i }),
  ];
}

// Anchor on the dialog form, then let every query (config included) settle so
// an absence assertion cannot pass while the policy is still in flight.
async function settleDialog(queryClient: ReturnType<typeof renderDialog>) {
  await screen.findByRole("button", { name: /^save$/i });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
}

function expectNoOperableBindingControls() {
  for (const toggleQuery of [RELEASE_TOGGLE, INCIDENT_TOGGLE]) {
    const toggle = queryToggle(toggleQuery);
    if (toggle) expect(toggle).toBeDisabled();
  }
  for (const pinTrigger of queryPinTriggers()) {
    expect(pinTrigger).toBeDisabled();
  }
  for (const remove of screen.queryAllByRole("button", REMOVE_ACTION)) {
    expect(remove).toBeDisabled();
  }
}

beforeEach(() => {
  adminState.current.role = "member";
});

describe("BoardSettingsDialog — member under the trusted_team policy", () => {
  it("lists workspace skills with controls reflecting the current bindings", async () => {
    stubDialog("trusted_team");
    renderDialog();

    expect(await findToggle(RELEASE_TOGGLE)).toBeChecked();
    expect(await findToggle(INCIDENT_TOGGLE)).not.toBeChecked();
    expect(await findToggle(INCIDENT_TOGGLE)).toBeEnabled();
  });

  it("can bind an unbound skill: PUTs {enabled: true} to its binding endpoint", async () => {
    const observed = stubDialog("trusted_team");
    const user = userEvent.setup();
    renderDialog();

    await user.click(await findToggle(INCIDENT_TOGGLE));

    await waitFor(() => expect(observed.puts).toHaveLength(1));
    expect(observed.puts[0]!.slug).toBe("incident-triage");
    expect(observed.puts[0]!.body).toMatchObject({ enabled: true });
  });

  it("can pin a bound skill to a published version", async () => {
    const observed = stubDialog("trusted_team");
    const user = userEvent.setup();
    renderDialog();

    const pinTrigger = await waitFor(() => {
      const triggers = queryPinTriggers();
      expect(triggers).toHaveLength(1);
      return triggers[0]!;
    });
    await user.click(pinTrigger);
    await user.click(await screen.findByRole("option", { name: /^v1$/i }));

    await waitFor(() => expect(observed.puts).toHaveLength(1));
    expect(observed.puts[0]!.slug).toBe("release-checklist");
    expect(observed.puts[0]!.body).toMatchObject({
      enabled: true,
      pinned_version: 1,
    });
  });

  it("can unbind a bound skill: DELETEs its binding", async () => {
    const observed = stubDialog("trusted_team");
    const user = userEvent.setup();
    renderDialog();

    await findToggle(RELEASE_TOGGLE);
    await user.click(await screen.findByRole("button", REMOVE_ACTION));

    await waitFor(() => expect(observed.deletes).toEqual(["release-checklist"]));
  });

  // The policy widens skill bindings ONLY. Swapping the dialog's isAdmin for
  // the skills gate wholesale would hand members the done gate and freeze.
  it("does not gain the dialog's other admin-only controls", async () => {
    stubDialog("trusted_team");
    const queryClient = renderDialog();
    await settleDialog(queryClient);

    expect(
      screen.queryByRole("button", { name: /^freeze board$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /done merge gate/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("combobox", { name: /done merge gate/i }),
    ).not.toBeInTheDocument();
  });
});

describe("BoardSettingsDialog — reviewed policy is unchanged", () => {
  it("gives a member no operable binding controls and never fetches bindings", async () => {
    const observed = stubDialog("reviewed");
    const queryClient = renderDialog();
    await settleDialog(queryClient);

    expectNoOperableBindingControls();
    expect(observed.bindingsFetches).toBe(0);
  });

  it("still gives an admin the binding controls", async () => {
    adminState.current.role = "admin";
    stubDialog("reviewed");
    renderDialog();

    expect(await findToggle(RELEASE_TOGGLE)).toBeEnabled();
    expect(await findToggle(INCIDENT_TOGGLE)).toBeEnabled();
    expect(
      await screen.findByRole("button", REMOVE_ACTION),
    ).toBeEnabled();
  });
});

describe("BoardSettingsDialog — a viewer never gets binding controls", () => {
  it("gets no operable binding controls even under trusted_team", async () => {
    adminState.current.role = "viewer";
    const observed = stubDialog("trusted_team");
    const queryClient = renderDialog();
    await settleDialog(queryClient);

    expectNoOperableBindingControls();
    expect(observed.puts).toEqual([]);
    expect(observed.deletes).toEqual([]);
  });
});
