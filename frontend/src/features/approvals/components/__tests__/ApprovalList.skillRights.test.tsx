// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Deciding a skill publication publishes a skill, so the backend takes the
// same right as publishing (`_require_skill_publication_decider` calls
// `role_may_write_skills`): admins and owners always, members only under the
// `trusted_team` skills policy, viewers never. The inbox must not offer
// Decide to anyone the backend will refuse. Every other category stays
// decidable by any member, exactly as today.
//
// Rights come from the REAL `useCanWriteSkills` hook (no vi.mock): /me +
// members give the role, /config gives the policy. The inbox is per
// workspace (`/:slug/approvals`), so the rights are those of that workspace.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  renderWithProviders,
  screen,
  waitFor,
  userEvent,
  within,
} from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import type { Approval } from "@/types/approval";

const toastMocks = vi.hoisted(() => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
    info: vi.fn(),
    message: vi.fn(),
  });
  return { toast };
});
vi.mock("sonner", () => ({ toast: toastMocks.toast }));

import { ApprovalList } from "../ApprovalList";

const SLUG = "test-workspace";
const APPROVALS_URL = `/api/workspaces/${SLUG}/approvals`;
const MEMBERS_URL = `/api/workspaces/${SLUG}/members`;
const CONFIG_URL = `/api/workspaces/${SLUG}/config`;
const CALLER_EMAIL = "casey@valaris.dev";

// English copy through the real en.json (spec 7.6, section 11).
// Row actions carry the request in their accessible name ("Decide: <description>").
const DECIDE = /^Decide: /;
const VIEW = /^View: /;
const NEEDS_RIGHTS = "Needs someone who can manage skills";
const OPEN_SKILL = "Open skill deploy-runbook";
const NO_LONGER_ALLOWED =
  "You can no longer decide skill publications in this workspace.";
const CATEGORY_LABEL = "Skill publication";
const CATEGORY_SUMMARY =
  "An agent proposed a new version of a skill. Publishing changes what agents are taught, so a person always decides.";

const SKILL_DESCRIPTION = "Publish skill deploy-runbook version 2";
const DELETION_DESCRIPTION = "Delete 15 stale cards from backlog";
const DECIDED_SKILL_DESCRIPTION = "Publish skill release-notes version 4";

function approval(overrides: Partial<Approval>): Approval {
  return {
    id: "apr-x",
    agent_id: "agent-1",
    agent_name: "loop-bot",
    workspace_id: "ws-1",
    board_id: "board-1",
    category: "deletion",
    action_description: "",
    action_payload: {},
    risk_score: 60,
    status: "pending",
    decided_by_id: null,
    decided_by_name: null,
    decided_at: null,
    decision_reason: null,
    expires_at: "2026-11-30T00:00:00Z",
    execution_id: null,
    created_at: "2026-11-29T08:00:00Z",
    updated_at: "2026-11-29T08:00:00Z",
    ...overrides,
  };
}

// Payload shape written by `save_skill` in skill_service.py.
const PENDING_SKILL_PUBLICATION = approval({
  id: "apr-skill",
  category: "skill_publication",
  action_description: SKILL_DESCRIPTION,
  action_payload: { skill_id: "skill-1", version: 2, slug: "deploy-runbook" },
});

const PENDING_DELETION = approval({
  id: "apr-delete",
  agent_name: "coder-bot",
  category: "deletion",
  action_description: DELETION_DESCRIPTION,
  risk_score: 75,
});

const DECIDED_SKILL_PUBLICATION = approval({
  id: "apr-skill-decided",
  category: "skill_publication",
  action_description: DECIDED_SKILL_DESCRIPTION,
  action_payload: { skill_id: "skill-2", version: 4, slug: "release-notes" },
  status: "approved",
  decided_by_id: "user-admin",
  decided_by_name: "Alex Admin",
  decided_at: "2026-11-29T09:00:00Z",
});

type Role = "owner" | "admin" | "member" | "viewer";
type SkillsPolicy = "reviewed" | "trusted_team";

function meHandler() {
  return http.get("/api/me", () =>
    HttpResponse.json({
      id: "u-caller",
      email: CALLER_EMAIL,
      name: "Casey Caller",
      avatar_url: null,
    }),
  );
}

function membersJson(role: Role) {
  return [
    {
      user_id: "u-caller",
      email: CALLER_EMAIL,
      name: "Casey Caller",
      role,
      joined_at: "2026-03-01T00:00:00Z",
    },
  ];
}

function configJson(skillsPolicy: SkillsPolicy) {
  return {
    max_rework_attempts: 3,
    card_cooldown_hours: 1,
    commit_message_template: "",
    pr_description_template: "",
    pipeline_config: null,
    enforce_done_merge_gate: true,
    version: 1,
    skills_policy: skillsPolicy,
  };
}

function stubInbox({
  role,
  policy,
  approvals,
}: {
  role: Role;
  policy: SkillsPolicy;
  approvals: Approval[];
}) {
  server.use(
    meHandler(),
    http.get(MEMBERS_URL, () => HttpResponse.json(membersJson(role))),
    http.get(CONFIG_URL, () => HttpResponse.json(configJson(policy))),
    http.get(APPROVALS_URL, () => HttpResponse.json(approvals)),
  );
}

function renderInbox() {
  return renderWithProviders(<ApprovalList slug={SLUG} />, {
    routerProps: { initialEntries: [`/${SLUG}/approvals`] },
  });
}

function rowFor(description: string, options?: { hidden?: boolean }) {
  const row = screen
    .getAllByRole("listitem", options)
    .find((candidate) => within(candidate).queryByText(description));
  expect(row, `no row shows "${description}"`).toBeDefined();
  return row!;
}

async function findRow(description: string) {
  await screen.findByText(description);
  return rowFor(description);
}

// The dialog wraps Approve and Reject in a RichTooltip whose trigger span also
// carries role="button" with the same name, so pick the real <button>.
async function findDialogAction(name: string) {
  return waitFor(() => {
    const action = screen
      .getAllByRole("button", { name })
      .find((candidate) => candidate instanceof HTMLButtonElement);
    expect(action, `no "${name}" button in the decide dialog`).toBeDefined();
    return action!;
  });
}

function toastMessages() {
  const { toast } = toastMocks;
  return [
    toast,
    toast.success,
    toast.error,
    toast.warning,
    toast.info,
    toast.message,
  ].flatMap((fn) => fn.mock.calls.map((call) => String(call[0])));
}

beforeEach(() => {
  const { toast } = toastMocks;
  for (const fn of [
    toast,
    toast.success,
    toast.error,
    toast.warning,
    toast.info,
    toast.message,
  ]) {
    fn.mockClear();
  }
});

const PEOPLE_WITHOUT_SKILL_RIGHTS: { role: Role; policy: SkillsPolicy }[] = [
  { role: "member", policy: "reviewed" },
  { role: "viewer", policy: "reviewed" },
  { role: "viewer", policy: "trusted_team" },
];

const PEOPLE_WITH_SKILL_RIGHTS: { role: Role; policy: SkillsPolicy }[] = [
  { role: "owner", policy: "reviewed" },
  { role: "admin", policy: "reviewed" },
  { role: "member", policy: "trusted_team" },
];

describe("ApprovalList: a pending skill publication, seen without skill rights", () => {
  it.each(PEOPLE_WITHOUT_SKILL_RIGHTS)(
    "a $role under $policy gets no Decide action, and the reason in its place",
    async ({ role, policy }) => {
      stubInbox({ role, policy, approvals: [PENDING_SKILL_PUBLICATION] });
      renderInbox();

      const row = await findRow(SKILL_DESCRIPTION);
      expect(await within(row).findByText(NEEDS_RIGHTS)).toBeInTheDocument();
      expect(
        within(row).queryByRole("button", { name: DECIDE }),
      ).not.toBeInTheDocument();
    },
  );

  it.each(PEOPLE_WITHOUT_SKILL_RIGHTS)(
    "a $role under $policy still sees the request, who proposed it, and a link to the skill",
    async ({ role, policy }) => {
      stubInbox({ role, policy, approvals: [PENDING_SKILL_PUBLICATION] });
      renderInbox();

      const row = await findRow(SKILL_DESCRIPTION);
      expect(within(row).getByText("loop-bot")).toBeInTheDocument();
      expect(
        await within(row).findByRole("link", { name: OPEN_SKILL }),
      ).toHaveAttribute("href", `/${SLUG}/skills?skill=deploy-runbook`);
    },
  );

  it("never opens the decide dialog for them: no Approve or Reject anywhere", async () => {
    stubInbox({
      role: "member",
      policy: "reviewed",
      approvals: [PENDING_SKILL_PUBLICATION],
    });
    renderInbox();

    const row = await findRow(SKILL_DESCRIPTION);
    await within(row).findByText(NEEDS_RIGHTS);

    expect(
      screen.queryByRole("button", { name: /^(approve|reject|decide)\b/i }),
    ).not.toBeInTheDocument();
  });
});

describe("ApprovalList: a pending skill publication, seen with skill rights", () => {
  it.each(PEOPLE_WITH_SKILL_RIGHTS)(
    "a $role under $policy gets the Decide action, as today",
    async ({ role, policy }) => {
      stubInbox({ role, policy, approvals: [PENDING_SKILL_PUBLICATION] });
      renderInbox();

      const row = await findRow(SKILL_DESCRIPTION);
      expect(
        await within(row).findByRole("button", { name: DECIDE }),
      ).toBeEnabled();
      expect(within(row).queryByText(NEEDS_RIGHTS)).not.toBeInTheDocument();
    },
  );

  it.each(PEOPLE_WITH_SKILL_RIGHTS)(
    "a $role under $policy also gets the Open skill link, so the changes are one click away",
    async ({ role, policy }) => {
      stubInbox({ role, policy, approvals: [PENDING_SKILL_PUBLICATION] });
      renderInbox();

      const row = await findRow(SKILL_DESCRIPTION);
      await within(row).findByRole("button", { name: DECIDE });
      expect(
        within(row).getByRole("link", { name: OPEN_SKILL }),
      ).toHaveAttribute("href", `/${SLUG}/skills?skill=deploy-runbook`);
    },
  );

  it("an admin can still approve through the decide dialog", async () => {
    stubInbox({
      role: "admin",
      policy: "reviewed",
      approvals: [PENDING_SKILL_PUBLICATION],
    });
    let decided: { id: string; decision: unknown } | null = null;
    server.use(
      http.post(`${APPROVALS_URL}/:id/decide`, async ({ request, params }) => {
        const body = (await request.json()) as Record<string, unknown>;
        decided = { id: params.id as string, decision: body.decision };
        return HttpResponse.json({
          ...PENDING_SKILL_PUBLICATION,
          status: "approved",
        });
      }),
    );
    const user = userEvent.setup();
    renderInbox();

    const row = await findRow(SKILL_DESCRIPTION);
    await user.click(await within(row).findByRole("button", { name: DECIDE }));
    await user.click(await findDialogAction("Approve"));

    await waitFor(() =>
      expect(decided).toEqual({ id: "apr-skill", decision: "approved" }),
    );
  });
});

describe("ApprovalList: while skill rights are still loading", () => {
  let releaseMembers: () => void = () => {};

  afterEach(() => releaseMembers());

  it("shows neither Decide nor the reason on a skill publication, then settles to the right one", async () => {
    const membersGate = new Promise<void>((resolve) => {
      releaseMembers = resolve;
    });
    server.use(
      meHandler(),
      http.get(MEMBERS_URL, async () => {
        await membersGate;
        return HttpResponse.json(membersJson("admin"));
      }),
      http.get(CONFIG_URL, () => HttpResponse.json(configJson("reviewed"))),
      http.get(APPROVALS_URL, () =>
        HttpResponse.json([PENDING_SKILL_PUBLICATION, PENDING_DELETION]),
      ),
    );
    renderInbox();

    const skillRow = await findRow(SKILL_DESCRIPTION);
    // The other category does not wait for skill rights.
    expect(
      within(rowFor(DELETION_DESCRIPTION)).getByRole("button", { name: DECIDE }),
    ).toBeInTheDocument();
    // Give a premature render the chance to show either control.
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(
      within(skillRow).queryByRole("button", { name: DECIDE }),
    ).not.toBeInTheDocument();
    expect(within(skillRow).queryByText(NEEDS_RIGHTS)).not.toBeInTheDocument();

    releaseMembers();

    expect(
      await within(rowFor(SKILL_DESCRIPTION)).findByRole("button", {
        name: DECIDE,
      }),
    ).toBeInTheDocument();
    expect(
      within(rowFor(SKILL_DESCRIPTION)).queryByText(NEEDS_RIGHTS),
    ).not.toBeInTheDocument();
  });
});

describe("ApprovalList: other categories are unchanged for everyone", () => {
  it.each([
    { role: "member" as Role, policy: "reviewed" as SkillsPolicy },
    { role: "viewer" as Role, policy: "reviewed" as SkillsPolicy },
    { role: "admin" as Role, policy: "reviewed" as SkillsPolicy },
  ])(
    "a $role under $policy keeps Decide on a pending deletion next to a gated skill publication",
    async ({ role, policy }) => {
      stubInbox({
        role,
        policy,
        approvals: [PENDING_SKILL_PUBLICATION, PENDING_DELETION],
      });
      renderInbox();

      const deletionRow = await findRow(DELETION_DESCRIPTION);
      expect(
        within(deletionRow).getByRole("button", { name: DECIDE }),
      ).toBeEnabled();
      // Wait for the skill row to settle so both rows are judged on resolved rights.
      const skillRow = rowFor(SKILL_DESCRIPTION);
      await waitFor(() =>
        expect(
          within(skillRow).queryByRole("button", { name: DECIDE }) ??
            within(skillRow).queryByText(NEEDS_RIGHTS),
        ).toBeInTheDocument(),
      );
      expect(within(deletionRow).queryByText(NEEDS_RIGHTS)).not.toBeInTheDocument();
      expect(
        within(deletionRow).queryByRole("link", { name: OPEN_SKILL }),
      ).not.toBeInTheDocument();
    },
  );

  it("a member under reviewed sees Decide on the deletion and the reason on the skill publication", async () => {
    stubInbox({
      role: "member",
      policy: "reviewed",
      approvals: [PENDING_SKILL_PUBLICATION, PENDING_DELETION],
    });
    renderInbox();

    const skillRow = await findRow(SKILL_DESCRIPTION);
    expect(await within(skillRow).findByText(NEEDS_RIGHTS)).toBeInTheDocument();
    expect(
      within(rowFor(DELETION_DESCRIPTION)).getByRole("button", { name: DECIDE }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: DECIDE })).toHaveLength(1);
  });

  it("a decided skill publication stays viewable without skill rights, with no reason shown", async () => {
    stubInbox({
      role: "member",
      policy: "reviewed",
      approvals: [PENDING_SKILL_PUBLICATION, DECIDED_SKILL_PUBLICATION],
    });
    renderInbox();

    const pendingRow = await findRow(SKILL_DESCRIPTION);
    await within(pendingRow).findByText(NEEDS_RIGHTS);

    const decidedRow = rowFor(DECIDED_SKILL_DESCRIPTION);
    expect(within(decidedRow).getByRole("button", { name: VIEW })).toBeEnabled();
    expect(within(decidedRow).queryByText(NEEDS_RIGHTS)).not.toBeInTheDocument();
  });
});

describe("ApprovalList: the policy changed while the page was open", () => {
  it("a 403 on deciding says so in a toast and refetches the workspace config", async () => {
    // The member opened the inbox under trusted_team; an admin then moved
    // the workspace back to reviewed, so the backend now refuses them.
    let livePolicy: SkillsPolicy = "trusted_team";
    let configFetches = 0;
    server.use(
      meHandler(),
      http.get(MEMBERS_URL, () => HttpResponse.json(membersJson("member"))),
      http.get(CONFIG_URL, () => {
        configFetches += 1;
        return HttpResponse.json(configJson(livePolicy));
      }),
      http.get(APPROVALS_URL, () =>
        HttpResponse.json([PENDING_SKILL_PUBLICATION]),
      ),
      http.post(`${APPROVALS_URL}/:id/decide`, () => {
        livePolicy = "reviewed";
        return HttpResponse.json(
          {
            detail:
              "Deciding a skill publication requires the right to publish skills in this workspace",
            error_code: "forbidden",
            error_params: {},
            context: null,
          },
          { status: 403 },
        );
      }),
    );
    const user = userEvent.setup();
    renderInbox();

    const row = await findRow(SKILL_DESCRIPTION);
    await user.click(await within(row).findByRole("button", { name: DECIDE }));
    const fetchesBeforeDecision = configFetches;
    await user.click(await findDialogAction("Approve"));

    await waitFor(() => expect(toastMessages()).toContain(NO_LONGER_ALLOWED));
    await waitFor(() =>
      expect(configFetches).toBeGreaterThan(fetchesBeforeDecision),
    );
    // With the refetched policy the row stops offering the decision.
    await waitFor(() => {
      const refreshedRow = rowFor(SKILL_DESCRIPTION, { hidden: true });
      expect(within(refreshedRow).getByText(NEEDS_RIGHTS)).toBeInTheDocument();
      expect(
        within(refreshedRow).queryByRole("button", {
          name: DECIDE,
          hidden: true,
        }),
      ).not.toBeInTheDocument();
    });
  });
});

describe("ApprovalList: skill publication category copy", () => {
  it("labels the category in sentence case", async () => {
    stubInbox({
      role: "admin",
      policy: "reviewed",
      approvals: [PENDING_SKILL_PUBLICATION],
    });
    renderInbox();

    const row = await findRow(SKILL_DESCRIPTION);
    expect(within(row).getByText(CATEGORY_LABEL)).toBeInTheDocument();
  });

  it("offers the category in the filter in sentence case", async () => {
    stubInbox({
      role: "admin",
      policy: "reviewed",
      approvals: [PENDING_SKILL_PUBLICATION],
    });
    const user = userEvent.setup();
    renderInbox();

    await findRow(SKILL_DESCRIPTION);
    await user.click(screen.getByRole("button", { name: /^Category/ }));

    expect(
      screen.getByRole("menuitemcheckbox", { name: CATEGORY_LABEL }),
    ).toBeInTheDocument();
  });

  it("explains the category on hover without an internal risk score", async () => {
    stubInbox({
      role: "admin",
      policy: "reviewed",
      approvals: [PENDING_SKILL_PUBLICATION],
    });
    const user = userEvent.setup();
    renderInbox();

    const row = await findRow(SKILL_DESCRIPTION);
    await user.hover(within(row).getByText(/^skill publication$/i));

    const tooltip = await screen.findByRole("tooltip");
    expect(tooltip).toHaveTextContent(CATEGORY_SUMMARY);
    expect(tooltip).not.toHaveTextContent(/base\s*60/i);
  });
});
