// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Board settings, Skills section (spec 7.2 bindings, 7.3 empties): what the
// section is for, what Bound / turned off / latest / pinned mean, where to go
// when the workspace has no skills, and a read-only view for people without
// skill rights instead of hiding the section. The section keeps its shape:
// these tests add copy, tooltips and one read-only branch.
//
// Facts behind the copy (backend): only published versions reach a run (a
// draft-only skill resolves to nothing); bindings are read by any member
// (`GET /boards/{id}/skills`, `/bindings`) and written by skill writers only.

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

// English copy through the real en.json (keys: skills.boardSection.*).
const SECTION_TITLE = "Skills";
const SECTION_HINT = "Skills that agents receive when they work on this board.";
const SECTION_HELP =
  "A runner copies these skills into the working tree before each run. People using their own agents can ask it to install the same set.";
const BOUND = "Bound";
const BOUND_HELP = "Agents on this board receive this skill.";
const BOUND_TURNED_OFF = "Bound, turned off";
const BOUND_TURNED_OFF_HELP = "Kept on the board but not sent to agents.";
const PIN_HELP =
  '"Latest published" follows new versions as they are published. A pinned version does not change until you change it here.';
const UNCOVERED_BANNER =
  "This board's loop does not allow tools this skill expects: cards";
const UNCOVERED_HINT =
  "Allow them in the board's loop settings, or agents will not be able to follow parts of the skill.";
const NO_WORKSPACE_SKILLS = "This workspace has no skills yet.";
const OPEN_SKILLS = "Open skills";
const NONE_BOUND =
  "No skills bound. Agents on this board work without workspace skills.";
const READ_ONLY = "Only people who can manage skills can change these.";
const DRAFT_ONLY =
  "This skill has no published version yet, so agents on this board are not receiving it. A draft never reaches a run.";

const RELEASE_TOGGLE = { name: /release checklist/i };

type SkillsPolicy = "reviewed" | "trusted_team";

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
  // Only a draft: nothing published, so a binding resolves to no version.
  "flaky-test-triage": {
    id: "skill-3",
    slug: "flaky-test-triage",
    name: "Flaky Test Triage",
    description: "How to triage a flaky test",
    latest_published_version: null,
    origin: null,
    archived_at: null,
    updated_at: "2026-08-22T10:00:00Z",
    toolsets: [],
    versions: [
      {
        version: 1,
        status: "draft",
        content_hash: "hash-ft-1",
        created_at: "2026-08-22T10:00:00Z",
      },
    ],
  },
};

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

// One row of the EFFECTIVE set (`GET /boards/{id}/skills`): what a runner
// would materialize, readable by any member.
function effectiveSkill(overrides: Record<string, unknown> = {}) {
  return {
    skill_id: "skill-1",
    slug: "release-checklist",
    name: "Release Checklist",
    description: "Steps for tagging and shipping a release",
    version: 2,
    content_hash: "hash-rc-2",
    enabled: true,
    pinned_version: null,
    role: null,
    toolsets: [],
    uncovered_toolsets: [],
    ...overrides,
  };
}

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

function stubSection({
  policy = "reviewed",
  workspaceSkillSlugs = ["release-checklist", "incident-triage"],
  bindings = [binding()],
  effectiveSkills = [effectiveSkill()],
}: {
  policy?: SkillsPolicy;
  workspaceSkillSlugs?: string[];
  bindings?: ReturnType<typeof binding>[];
  effectiveSkills?: ReturnType<typeof effectiveSkill>[];
} = {}) {
  const observed = { bindingsFetches: 0, effectiveFetches: 0 };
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
        skills_policy: policy,
      }),
    ),
    http.get(WORKSPACE_SKILLS_URL, () =>
      HttpResponse.json({
        skills: workspaceSkillSlugs.map((slug) => SKILL_DETAILS[slug]),
        count: workspaceSkillSlugs.length,
      }),
    ),
    http.get(`${WORKSPACE_SKILLS_URL}/:skillSlug`, ({ params }) => {
      const detail = SKILL_DETAILS[params.skillSlug as string];
      if (!detail) return new HttpResponse(null, { status: 404 });
      return HttpResponse.json(detail);
    }),
    http.get(BOARD_BINDINGS_URL, () => {
      observed.bindingsFetches += 1;
      return HttpResponse.json({ bindings });
    }),
    http.get(BOARD_SKILLS_URL, () => {
      observed.effectiveFetches += 1;
      return HttpResponse.json({ skills: effectiveSkills });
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

function pinTriggers() {
  return [
    // Exact name: the help button beside it is now named by its hint, which
    // mentions "a pinned version".
    // The trigger's name is these words followed by the version it shows.
    ...screen.queryAllByRole("button", { name: /^pinned version\b/i }),
    ...screen.queryAllByRole("combobox", { name: /^pinned version\b/i }),
  ];
}

async function settle(queryClient: ReturnType<typeof renderDialog>) {
  await screen.findByRole("button", { name: /^save$/i });
  await waitFor(() => expect(queryClient.isFetching()).toBe(0));
}

function statusContaining(text: string) {
  return screen
    .queryAllByRole("status")
    .find((status) => status.textContent?.includes(text));
}

// Hovers `anchor`, then every tooltip trigger near it (plain Tooltip wrappers,
// as InfoTooltip uses, and RichTooltip triggers), and returns what each shows.
// "Near" is the anchor's grandparent, so an info icon placed beside a control
// counts as well as a tooltip wrapped around it.
async function tooltipTextsAround(
  anchor: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
) {
  const scope = anchor.parentElement?.parentElement ?? anchor;
  const triggers = [
    anchor,
    ...Array.from(
      scope.querySelectorAll<HTMLElement>(
        '[data-tooltip-root], span[role="button"]',
      ),
    ),
  ];
  const texts: string[] = [];
  for (const trigger of triggers) {
    await user.hover(trigger);
    texts.push(
      ...screen
        .queryAllByRole("tooltip", { hidden: true })
        .map((tooltip) => tooltip.textContent ?? ""),
    );
    await user.unhover(trigger);
  }
  return texts;
}

beforeEach(() => {
  adminState.current.role = "admin";
});

describe("BoardSettingsDialog skills section: what it is for", () => {
  it("says which skills the section lists", async () => {
    stubSection();
    renderDialog();

    await findToggle(RELEASE_TOGGLE);
    expect(screen.getByText(SECTION_HINT)).toBeInTheDocument();
  });

  it("explains on the heading how bound skills reach agents", async () => {
    stubSection();
    const user = userEvent.setup();
    renderDialog();

    await findToggle(RELEASE_TOGGLE);
    const heading = screen.getByText(SECTION_TITLE);

    expect(await tooltipTextsAround(heading, user)).toContain(SECTION_HELP);
  });
});

describe("BoardSettingsDialog skills section: binding captions and tooltips", () => {
  it("explains a Bound caption: agents on this board receive the skill", async () => {
    stubSection();
    const user = userEvent.setup();
    renderDialog();

    await findToggle(RELEASE_TOGGLE);
    const caption = await screen.findByText(BOUND);

    expect(await tooltipTextsAround(caption, user)).toContain(BOUND_HELP);
  });

  it("captions a disabled binding Bound, turned off, and explains it", async () => {
    stubSection({ bindings: [binding({ enabled: false })] });
    const user = userEvent.setup();
    renderDialog();

    expect(await findToggle(RELEASE_TOGGLE)).not.toBeChecked();
    const caption = await screen.findByText(BOUND_TURNED_OFF);

    expect(await tooltipTextsAround(caption, user)).toContain(
      BOUND_TURNED_OFF_HELP,
    );
  });

  it.each([
    { kind: "follows the latest published version", pinned_version: null },
    { kind: "is pinned to version 1", pinned_version: 1 },
  ])(
    "explains latest versus pinned on the version select of a binding that $kind",
    async ({ pinned_version }) => {
      stubSection({ bindings: [binding({ pinned_version })] });
      const user = userEvent.setup();
      renderDialog();

      const pinTrigger = await waitFor(() => {
        const triggers = pinTriggers();
        expect(triggers).toHaveLength(1);
        return triggers[0]!;
      });

      expect(await tooltipTextsAround(pinTrigger, user)).toContain(PIN_HELP);
    },
  );

  it("names the tools the board's loop does not allow, and where to allow them", async () => {
    stubSection({
      bindings: [binding({ toolsets: ["cards"], uncovered_toolsets: ["cards"] })],
    });
    renderDialog();

    await findToggle(RELEASE_TOGGLE);
    const banner = await waitFor(() => {
      const status = statusContaining("cards");
      expect(status).toBeDefined();
      return status!;
    });
    expect(banner).toHaveTextContent(UNCOVERED_BANNER);
    expect(banner).toHaveTextContent(UNCOVERED_HINT);
    expect(banner).not.toHaveTextContent(/grant/i);
  });
});

describe("BoardSettingsDialog skills section: a skill with only a draft", () => {
  it("says a binding that follows the latest version of a draft-only skill reaches no run", async () => {
    stubSection({
      workspaceSkillSlugs: ["release-checklist", "flaky-test-triage"],
      bindings: [
        binding({
          skill_id: "skill-3",
          slug: "flaky-test-triage",
          name: "Flaky Test Triage",
          pinned_version: null,
          resolved_version: null,
        }),
      ],
    });
    renderDialog();

    await findToggle({ name: /flaky test triage/i });
    await waitFor(() => expect(statusContaining(DRAFT_ONLY)).toBeDefined());
  });

  it("does not say so for a binding that resolves to a published version", async () => {
    stubSection();
    const queryClient = renderDialog();

    await findToggle(RELEASE_TOGGLE);
    await settle(queryClient);
    expect(screen.queryByText(DRAFT_ONLY)).not.toBeInTheDocument();
  });

  it("leaves a pin to an unpublished version to its own notice", async () => {
    stubSection({
      bindings: [binding({ pinned_version: 3, resolved_version: null })],
    });
    const queryClient = renderDialog();

    await findToggle(RELEASE_TOGGLE);
    await settle(queryClient);
    expect(
      await screen.findByText(/pinned to v3, which is not published/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(DRAFT_ONLY)).not.toBeInTheDocument();
  });
});

describe("BoardSettingsDialog skills section: empty states", () => {
  it("when the workspace has no skills, says so and links to the skills page", async () => {
    stubSection({ workspaceSkillSlugs: [], bindings: [], effectiveSkills: [] });
    renderDialog();

    expect(await screen.findByText(NO_WORKSPACE_SKILLS)).toBeInTheDocument();
    expect(
      await screen.findByRole("link", { name: OPEN_SKILLS }),
    ).toHaveAttribute("href", `/${SLUG}/skills`);
  });

  it("when skills exist but none is bound, says agents work without workspace skills", async () => {
    stubSection({ bindings: [], effectiveSkills: [] });
    renderDialog();

    expect(await findToggle(RELEASE_TOGGLE)).not.toBeChecked();
    expect(await screen.findByText(NONE_BOUND)).toBeInTheDocument();
  });

  it("does not say none is bound once a skill is bound", async () => {
    stubSection();
    const queryClient = renderDialog();

    expect(await findToggle(RELEASE_TOGGLE)).toBeChecked();
    await settle(queryClient);
    expect(screen.queryByText(NONE_BOUND)).not.toBeInTheDocument();
  });
});

describe("BoardSettingsDialog skills section: read-only for people without skill rights", () => {
  it.each([
    { role: "member", policy: "reviewed" as SkillsPolicy },
    { role: "viewer", policy: "reviewed" as SkillsPolicy },
    { role: "viewer", policy: "trusted_team" as SkillsPolicy },
  ])(
    "shows a $role under $policy the skills this board teaches, without controls",
    async ({ role, policy }) => {
      adminState.current.role = role;
      const observed = stubSection({ policy });
      const queryClient = renderDialog();

      expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
      expect(screen.getByText(SECTION_TITLE)).toBeInTheDocument();
      expect(await screen.findByText("Release Checklist")).toBeInTheDocument();
      expect(screen.getByText("v2")).toBeInTheDocument();

      await settle(queryClient);
      expect(queryToggle(RELEASE_TOGGLE)).not.toBeInTheDocument();
      expect(pinTriggers()).toHaveLength(0);
      expect(
        screen.queryByRole("button", { name: /remove|unbind/i }),
      ).not.toBeInTheDocument();
      // Reads the effective set, which any member may read; the raw bindings
      // stay a writer's view.
      expect(observed.effectiveFetches).toBeGreaterThan(0);
      expect(observed.bindingsFetches).toBe(0);
    },
  );

  it("tells them when the board has no skills bound", async () => {
    adminState.current.role = "member";
    stubSection({ policy: "reviewed", effectiveSkills: [] });
    renderDialog();

    expect(await screen.findByText(READ_ONLY)).toBeInTheDocument();
    expect(await screen.findByText(NONE_BOUND)).toBeInTheDocument();
  });

  it("does not show the read-only note to someone who can manage skills", async () => {
    adminState.current.role = "member";
    stubSection({ policy: "trusted_team" });
    const queryClient = renderDialog();

    expect(await findToggle(RELEASE_TOGGLE)).toBeEnabled();
    await settle(queryClient);
    expect(screen.queryByText(READ_ONLY)).not.toBeInTheDocument();
  });
});
