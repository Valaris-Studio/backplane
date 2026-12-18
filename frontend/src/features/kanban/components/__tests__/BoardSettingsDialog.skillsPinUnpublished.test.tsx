// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import {
  createTestQueryClient,
  renderWithProviders,
  screen,
  waitFor,
  within,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import type { Board } from "@/types/kanban";

// A binding can stay pinned to a version that is no longer (or never was)
// published. The bindings listing then reports `resolved_version: null` with
// the pin still set: agents on the board receive nothing for that skill, and
// the row must say so instead of rendering as an ordinary bound skill.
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

const UNPUBLISHED_PIN_NOTICE = "skill-pin-unpublished";

function binding(overrides: Record<string, unknown> = {}) {
  return {
    skill_id: "skill-1",
    slug: "release-checklist",
    name: "Release Checklist",
    enabled: true,
    pinned_version: null,
    role: null,
    resolved_version: 2,
    toolsets: [],
    uncovered_toolsets: [],
    ...overrides,
  };
}

// release-checklist: v3 was rejected, v2 is the latest published version.
const SKILL_DETAILS: Record<string, Record<string, unknown>> = {
  "release-checklist": {
    id: "skill-1",
    slug: "release-checklist",
    name: "Release Checklist",
    description: "Steps for tagging and shipping a release",
    latest_published_version: 2,
    origin: null,
    archived_at: null,
    updated_at: "2026-08-20T10:00:00Z",
    toolsets: [],
    versions: [
      {
        version: 3,
        status: "rejected",
        content_hash: "hash-rc-3",
        created_at: "2026-08-22T10:00:00Z",
      },
      {
        version: 2,
        status: "published",
        content_hash: "hash-rc-2",
        created_at: "2026-08-20T10:00:00Z",
      },
    ],
  },
  "incident-triage": {
    id: "skill-2",
    slug: "incident-triage",
    name: "Incident Triage",
    description: "How to route production incidents",
    latest_published_version: 1,
    origin: null,
    archived_at: null,
    updated_at: "2026-08-21T10:00:00Z",
    toolsets: [],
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

function stubBindings(bindings: ReturnType<typeof binding>[]) {
  server.use(
    http.get(BOARD_BINDINGS_URL, () => HttpResponse.json({ bindings })),
  );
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

function queryToggle(query: { name: RegExp }) {
  return (
    screen.queryByRole("switch", query) ?? screen.queryByRole("checkbox", query)
  );
}

// Anchor on a bound row, then let every query settle so an absence assertion
// cannot pass while the bindings are still in flight.
async function settleSkillsSection(queryClient: ReturnType<typeof renderDialog>) {
  await waitFor(() =>
    expect(queryToggle({ name: /release checklist/i })).toBeInTheDocument(),
  );
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
}

function pinTriggers() {
  return [
    // Exact name: the help button beside it is now named by its hint, which
    // mentions "a pinned version".
    // The trigger's name is these words followed by the version it shows.
    ...screen.queryAllByRole("button", { name: /^pinned version\b/i }),
    ...screen.queryAllByRole("combobox", { name: /^pinned version\b/i }),
  ];
}

beforeEach(() => {
  adminState.current.role = "admin";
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
        skills_policy: "reviewed",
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
  );
});

describe("BoardSettingsDialog: a binding pinned to a version that is not published", () => {
  it("says the pinned version is not published and agents are not receiving the skill", async () => {
    stubBindings([binding({ pinned_version: 3, resolved_version: null })]);
    renderDialog();

    const notice = await screen.findByTestId(UNPUBLISHED_PIN_NOTICE);
    expect(notice).toHaveTextContent(/v3/);
    expect(notice).toHaveTextContent(/not published/i);
    expect(notice).toHaveTextContent(/not receiving this skill/i);
  });

  it("announces that state as a status, like the other binding warnings", async () => {
    stubBindings([binding({ pinned_version: 3, resolved_version: null })]);
    renderDialog();

    expect(await screen.findByTestId(UNPUBLISHED_PIN_NOTICE)).toHaveAttribute(
      "role",
      "status",
    );
  });

  it("never renders the missing resolved version as text", async () => {
    stubBindings([binding({ pinned_version: 3, resolved_version: null })]);
    const queryClient = renderDialog();

    await screen.findByTestId(UNPUBLISHED_PIN_NOTICE);
    await settleSkillsSection(queryClient);

    expect(screen.queryByText(/vnull/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/resolves to/i)).not.toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/vnull|vundefined/i);
  });

  it("still shows which version the binding is pinned to, so it can be changed", async () => {
    stubBindings([binding({ pinned_version: 3, resolved_version: null })]);
    renderDialog();

    await screen.findByTestId(UNPUBLISHED_PIN_NOTICE);
    const triggers = pinTriggers();
    expect(triggers).toHaveLength(1);
    expect(triggers[0]).toHaveTextContent(/v3/i);
    expect(triggers[0]).toBeEnabled();
  });

  it("says so for a disabled binding too", async () => {
    stubBindings([
      binding({ enabled: false, pinned_version: 3, resolved_version: null }),
    ]);
    renderDialog();

    expect(await screen.findByTestId(UNPUBLISHED_PIN_NOTICE)).toHaveTextContent(
      /not published/i,
    );
  });

  it("warns only on the affected row when several skills are bound", async () => {
    stubBindings([
      binding({ pinned_version: 3, resolved_version: null }),
      binding({
        skill_id: "skill-2",
        slug: "incident-triage",
        name: "Incident Triage",
        pinned_version: 1,
        resolved_version: 1,
      }),
    ]);
    const queryClient = renderDialog();

    await screen.findByTestId(UNPUBLISHED_PIN_NOTICE);
    await settleSkillsSection(queryClient);

    expect(screen.getAllByTestId(UNPUBLISHED_PIN_NOTICE)).toHaveLength(1);
    expect(screen.getAllByText(/resolves to v1/i)).toHaveLength(1);
  });
});

describe("BoardSettingsDialog: bindings that resolve normally are unchanged", () => {
  // Guard pins: these describe today's rendering and pass before the new state
  // exists. They keep the new notice from leaking onto ordinary rows.
  it("an unpinned binding shows the version it resolves to and no notice", async () => {
    stubBindings([binding({ pinned_version: null, resolved_version: 2 })]);
    const queryClient = renderDialog();

    await settleSkillsSection(queryClient);

    expect(screen.getAllByText(/resolves to v2/i)).toHaveLength(1);
    expect(screen.queryByTestId(UNPUBLISHED_PIN_NOTICE)).not.toBeInTheDocument();
    expect(screen.queryByText(/not published/i)).not.toBeInTheDocument();
  });

  it("a binding pinned to a published version shows the version it resolves to and no notice", async () => {
    stubBindings([binding({ pinned_version: 2, resolved_version: 2 })]);
    const queryClient = renderDialog();

    await settleSkillsSection(queryClient);

    expect(screen.getAllByText(/resolves to v2/i)).toHaveLength(1);
    expect(pinTriggers()[0]).toHaveTextContent(/v2/i);
    expect(screen.queryByTestId(UNPUBLISHED_PIN_NOTICE)).not.toBeInTheDocument();
  });

  // Unpinned with nothing published is a different situation (the skill has
  // no published version at all): it keeps today's quiet row. The notice is
  // about a PIN that points at something unpublished.
  it("an unpinned binding on a skill with nothing published shows neither caption nor notice", async () => {
    stubBindings([binding({ pinned_version: null, resolved_version: null })]);
    const queryClient = renderDialog();

    await settleSkillsSection(queryClient);

    expect(screen.queryByText(/resolves to/i)).not.toBeInTheDocument();
    expect(screen.queryByTestId(UNPUBLISHED_PIN_NOTICE)).not.toBeInTheDocument();
    expect(screen.queryByText(/vnull/i)).not.toBeInTheDocument();
  });

  it("an unbound skill gets neither caption nor notice", async () => {
    stubBindings([binding({ pinned_version: 2, resolved_version: 2 })]);
    const queryClient = renderDialog();

    await settleSkillsSection(queryClient);
    const unboundToggle = queryToggle({ name: /incident triage/i })!;

    expect(unboundToggle).not.toBeChecked();
    expect(screen.getAllByText(/resolves to/i)).toHaveLength(1);
    expect(
      within(document.body).queryByTestId(UNPUBLISHED_PIN_NOTICE),
    ).not.toBeInTheDocument();
  });
});
