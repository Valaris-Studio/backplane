// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// The skills policy card on Workspace Settings (spec 7.1). Facts the copy must
// state, checked against the backend (`role_may_write_skills`,
// `import_skill`, `save_skill`):
// - under `reviewed` only admins and owners author, publish, archive, bind and
//   approve; members may still IMPORT, which lands an unpublished draft;
// - under `trusted_team` members do all of that too;
// - viewers only read under both;
// - a runner's save is always a proposal that waits for a person with skill
//   rights, under both.
// The select behaviour itself (who may change it, PATCH body, failures) is
// pinned in pages/__tests__/WorkspaceSettingsPage.skillsPolicy.test.tsx.

import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
} from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";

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

import { SkillsPolicySection } from "../SkillsPolicySection";

const SLUG = "acme";
const CONFIG_URL = `/api/workspaces/${SLUG}/config`;

// English copy through the real en.json.
const TITLE = "Who can manage skills";
const DESCRIPTION =
  "Choose who can create, publish, archive and bind skills, and approve what agents propose.";
const REVIEWED_LABEL = "Admins and owners only";
const TRUSTED_TEAM_LABEL = "Members, admins and owners";
const REVIEWED_HINT =
  "Admins and owners manage skills. Members can read skills and import drafts, which an admin or owner has to publish. Viewers can only read.";
const TRUSTED_TEAM_HINT =
  "Members also create, publish, archive and bind skills, and approve what agents propose. Viewers can only read.";
const POLICY_HELP =
  "Agents never publish on their own under either setting. What a runner saves always waits for a person who can manage skills.";

type SkillsPolicy = "reviewed" | "trusted_team";

function stubConfig(storedPolicy: SkillsPolicy) {
  let livePolicy = storedPolicy;
  const configJson = () => ({
    max_rework_attempts: 3,
    card_cooldown_hours: 1,
    commit_message_template: "",
    pr_description_template: "",
    pipeline_config: null,
    enforce_done_merge_gate: true,
    version: 1,
    skills_policy: livePolicy,
  });
  server.use(
    http.get(CONFIG_URL, () => HttpResponse.json(configJson())),
    http.patch(CONFIG_URL, async ({ request }) => {
      const body = (await request.json()) as Record<string, unknown>;
      livePolicy = body.skills_policy as SkillsPolicy;
      return HttpResponse.json(configJson());
    }),
  );
}

function renderSection() {
  return renderWithProviders(<SkillsPolicySection slug={SLUG} />);
}

// The select is named by the title followed by the level it shows.
async function findPolicySelect() {
  return screen.findByRole("button", { name: new RegExp("^" + TITLE + "\\b") });
}

// Hovers every tooltip trigger in the card (plain Tooltip wrappers, as used by
// InfoTooltip, and RichTooltip triggers) and returns what each one shows.
async function tooltipTextsWithin(
  root: HTMLElement,
  user: ReturnType<typeof userEvent.setup>,
) {
  const triggers = Array.from(
    root.querySelectorAll<HTMLElement>(
      '[data-tooltip-root], span[role="button"]',
    ),
  );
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

describe("SkillsPolicySection: copy", () => {
  it("describes the setting as covering authoring, publishing, binding and approving agent proposals", async () => {
    stubConfig("reviewed");
    renderSection();

    await findPolicySelect();
    expect(screen.getByText(TITLE)).toBeInTheDocument();
    expect(screen.getByText(DESCRIPTION)).toBeInTheDocument();
  });

  it("under reviewed, says members may import drafts that an admin or owner publishes", async () => {
    stubConfig("reviewed");
    renderSection();

    expect(await findPolicySelect()).toHaveTextContent(REVIEWED_LABEL);
    expect(screen.getByText(REVIEWED_HINT)).toBeInTheDocument();
  });

  it("under trusted_team, says members also publish and approve what agents propose", async () => {
    stubConfig("trusted_team");
    renderSection();

    expect(await findPolicySelect()).toHaveTextContent(TRUSTED_TEAM_LABEL);
    expect(screen.getByText(TRUSTED_TEAM_HINT)).toBeInTheDocument();
  });

  // Ruling 29.3: the words on the trigger are part of its name, once.
  it("names the select by the title followed by the level it shows", async () => {
    stubConfig("reviewed");
    renderSection();

    expect(await findPolicySelect()).toHaveAccessibleName(
      TITLE + " " + REVIEWED_LABEL,
    );
  });

  it("shows the hint of the level being chosen as soon as an admin picks it", async () => {
    stubConfig("reviewed");
    const user = userEvent.setup();
    renderSection();

    await user.click(await findPolicySelect());
    await user.click(
      await screen.findByRole("option", { name: TRUSTED_TEAM_LABEL }),
    );

    expect(await screen.findByText(TRUSTED_TEAM_HINT)).toBeInTheDocument();
    expect(screen.queryByText(REVIEWED_HINT)).not.toBeInTheDocument();
  });
});

describe("SkillsPolicySection: why agents never publish", () => {
  it.each(["admin", "owner", "member", "viewer"])(
    "explains to a %s, next to the title, that a runner's save always waits for a person",
    async (role) => {
      adminState.current.role = role;
      stubConfig("trusted_team");
      const user = userEvent.setup();
      const { container } = renderSection();

      const select = await findPolicySelect();
      await waitFor(() => expect(select).toHaveTextContent(TRUSTED_TEAM_LABEL));

      expect(await tooltipTextsWithin(container, user)).toContain(POLICY_HELP);
    },
  );
});
