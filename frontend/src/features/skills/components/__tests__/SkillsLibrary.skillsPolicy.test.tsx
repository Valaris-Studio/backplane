// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import {
  renderWithProviders,
  screen,
  waitFor,
  within,
  userEvent,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";

// The library's write controls follow the workspace skills policy: under
// `trusted_team` a member gets exactly what an admin gets; under `reviewed`
// (the default) nothing changes; a viewer never gets them. Role comes from the
// same mock idiom as SkillsLibrary.authoring.test.tsx; the policy comes from
// the real GET /config through MSW, so the role x policy combination is
// resolved by production code, not by the test.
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

import { SkillsLibrary } from "@/features/skills/components/SkillsLibrary";
import { versionHistoryHandler } from "./skill-version-history";

const SLUG = "acme";
const CONFIG_URL = "/api/workspaces/" + SLUG + "/config";
const SKILLS_URL = "/api/workspaces/" + SLUG + "/skills";
const CATALOG_URL = "/api/workspaces/" + SLUG + "/skill-catalog";
const APPROVALS_URL = "/api/workspaces/" + SLUG + "/approvals";

// Latest version (3) is a draft, so Publish has a row to appear on.
const DEPLOY_RUNBOOK = {
  id: "skill-1",
  slug: "deploy-runbook",
  name: "Deploy Runbook",
  description: "How to roll a release out safely",
  latest_published_version: 2,
  origin: null,
  updated_at: "2026-08-24T10:00:00Z",
};

const LEGACY_PLAYBOOK = {
  id: "skill-2",
  slug: "legacy-playbook",
  name: "Legacy Playbook",
  description: "Superseded rollout notes",
  latest_published_version: 5,
  origin: null,
  updated_at: "2026-08-01T10:00:00Z",
};

const VERSIONS_BY_SLUG: Record<string, { version: number; status: string }[]> =
  {
    "deploy-runbook": [
      { version: 3, status: "draft" },
      { version: 2, status: "published" },
    ],
    "legacy-playbook": [{ version: 5, status: "published" }],
  };

const POSTMORTEM_ENTRY = {
  catalog_id: "postmortem-writer",
  catalog_version: 3,
  name: "Postmortem Writer",
  description: "Guidance for writing blameless postmortems",
};

type PolicyFixture = "reviewed" | "trusted_team" | "unreadable";

function stubLibrary(policy: PolicyFixture) {
  const observed = {
    publishPosts: [] as string[],
    archivePosts: [] as string[],
    unarchivePosts: [] as string[],
    activatePosts: [] as string[],
    versionPosts: 0,
  };
  const archivedAt: Record<string, string | null> = {
    "deploy-runbook": null,
    "legacy-playbook": "2026-08-10T10:00:00Z",
  };
  const fixtures: Record<string, typeof DEPLOY_RUNBOOK> = {
    "deploy-runbook": DEPLOY_RUNBOOK,
    "legacy-playbook": LEGACY_PLAYBOOK,
  };

  function skillRow(slug: string) {
    return { ...fixtures[slug]!, archived_at: archivedAt[slug] ?? null };
  }

  function skillDetail(slug: string) {
    return {
      ...skillRow(slug),
      versions: (VERSIONS_BY_SLUG[slug] ?? []).map((v) => ({
        ...v,
        content_hash: "hash-" + slug + "-" + v.version,
        created_at: "2026-08-20T10:00:00Z",
      })),
    };
  }

  server.use(
    http.get(CONFIG_URL, () =>
      policy === "unreadable"
        ? HttpResponse.json({ detail: "boom" }, { status: 500 })
        : HttpResponse.json({
            max_rework_attempts: 3,
            card_cooldown_hours: 1,
            commit_message_template: "",
            pr_description_template: "",
            pipeline_config: null,
            enforce_done_merge_gate: true,
            version: 1,
            skills_policy: policy,
          }),
    ),
    http.get(SKILLS_URL, ({ request }) => {
      const includeArchived =
        new URL(request.url).searchParams.get("include_archived") === "true";
      const rows = Object.keys(fixtures)
        .map(skillRow)
        .filter((row) => includeArchived || row.archived_at === null);
      return HttpResponse.json({ skills: rows, count: rows.length });
    }),
    http.get(SKILLS_URL + "/:skillSlug", ({ params }) => {
      const slug = params.skillSlug as string;
      if (!fixtures[slug]) return new HttpResponse(null, { status: 404 });
      return HttpResponse.json(skillDetail(slug));
    }),
    versionHistoryHandler(
      SKILLS_URL,
      (skillSlug) => skillDetail(skillSlug).versions,
    ),
    http.get(SKILLS_URL + "/:skillSlug/versions/:n", ({ params }) =>
      HttpResponse.json({
        files: [
          {
            path: "SKILL.md",
            content: "Body v" + params.n + " of " + params.skillSlug,
          },
        ],
        version: Number(params.n),
        status: "published",
        content_hash: "hash-" + params.skillSlug + "-" + params.n,
      }),
    ),
    http.post(SKILLS_URL + "/:skillSlug/versions", () => {
      observed.versionPosts += 1;
      return HttpResponse.json(
        { id: "ver-4", version: 4, status: "draft" },
        { status: 201 },
      );
    }),
    http.post(
      SKILLS_URL + "/:skillSlug/versions/:n/publish",
      ({ params }) => {
        observed.publishPosts.push(params.skillSlug + "@" + params.n);
        return HttpResponse.json({
          id: "ver-" + params.n,
          version: Number(params.n),
          status: "published",
        });
      },
    ),
    http.post(SKILLS_URL + "/:skillSlug/archive", ({ params }) => {
      const slug = params.skillSlug as string;
      observed.archivePosts.push(slug);
      archivedAt[slug] = "2026-08-24T12:00:00Z";
      return HttpResponse.json(skillDetail(slug));
    }),
    http.post(SKILLS_URL + "/:skillSlug/unarchive", ({ params }) => {
      const slug = params.skillSlug as string;
      observed.unarchivePosts.push(slug);
      archivedAt[slug] = null;
      return HttpResponse.json(skillDetail(slug));
    }),
    http.get(CATALOG_URL, () =>
      HttpResponse.json({ entries: [POSTMORTEM_ENTRY] }),
    ),
    http.post(CATALOG_URL + "/:catalogId/activate", ({ params }) => {
      observed.activatePosts.push(params.catalogId as string);
      return HttpResponse.json(
        {
          id: "skill-3",
          slug: "postmortem-writer",
          name: "Postmortem Writer",
          description: POSTMORTEM_ENTRY.description,
          latest_published_version: 1,
          origin: "catalog:postmortem-writer@3",
          updated_at: "2026-08-24T10:00:00Z",
          versions: [],
        },
        { status: 201 },
      );
    }),
    http.get(APPROVALS_URL, () => HttpResponse.json([])),
  );
  return observed;
}

function renderLibrary() {
  return renderWithProviders(
    <Routes>
      <Route path="/:slug/skills" element={<SkillsLibrary />} />
    </Routes>,
    { routerProps: { initialEntries: ["/" + SLUG + "/skills"] } },
  );
}

async function selectSkill(
  user: ReturnType<typeof userEvent.setup>,
  name: string,
  versionLabel: string,
) {
  await user.click(await screen.findByText(name));
  // Version history rendered => detail loaded.
  await screen.findByText(versionLabel);
}

// The catalog is a section of the one list, so there is nothing to open: wait
// for its row. Nothing is selected, so the row's inline Activate is the only
// Activate on the page.
async function openCatalog(_user: ReturnType<typeof userEvent.setup>) {
  await screen.findByText("Deploy Runbook");
  const catalog = await screen.findByRole("group", {
    name: /^Built-in catalog/,
  });
  await within(catalog).findByRole("option", { name: /Postmortem Writer/ });
}

// The policy arrives asynchronously, so absence must be asserted only after
// it could have landed. Anchoring on a control that the policy would have
// revealed is impossible by definition; instead give the config query the
// same settle window every positive test in this file needs.
async function expectStaysAbsent(query: () => HTMLElement | null) {
  await new Promise((resolve) => setTimeout(resolve, 150));
  expect(query()).not.toBeInTheDocument();
}

// Layered over stubLibrary: deploy-runbook's latest version becomes an agent
// proposal gated by a pending skill_publication approval. Whoever may publish
// a skill may decide a proposal, so Approve and Reject follow the same gate.
function stubPendingProposal() {
  const decided: { id: string; body: Record<string, unknown> }[] = [];
  const approval = {
    id: "apr-skill-1",
    agent_id: "agent-1",
    agent_name: "loop-bot",
    workspace_id: "ws-1",
    board_id: "board-1",
    category: "skill_publication",
    action_description: "Publish version 3 of skill Deploy Runbook",
    action_payload: { slug: "deploy-runbook", version: 3 },
    risk_score: 60,
    status: "pending",
    decided_by_id: null,
    decided_by_name: null,
    decided_at: null,
    decision_reason: null,
    expires_at: "2026-08-25T00:00:00Z",
    execution_id: null,
    created_at: "2026-08-24T08:00:00Z",
    updated_at: "2026-08-24T08:00:00Z",
  };
  const versionsWithProposal = [
    {
      version: 3,
      status: "proposed",
      content_hash: "hash-dr-3",
      created_at: "2026-08-24T08:00:00Z",
    },
    {
      version: 2,
      status: "published",
      content_hash: "hash-dr-2",
      created_at: "2026-08-20T10:00:00Z",
    },
  ];
  server.use(
    http.get(SKILLS_URL + "/deploy-runbook", () =>
      HttpResponse.json({
        ...DEPLOY_RUNBOOK,
        archived_at: null,
        versions: versionsWithProposal,
      }),
    ),
    versionHistoryHandler(SKILLS_URL, () => versionsWithProposal),
    http.get(APPROVALS_URL, () => HttpResponse.json([approval])),
    http.post(APPROVALS_URL + "/:id/decide", async ({ request, params }) => {
      const body = (await request.json()) as Record<string, unknown>;
      decided.push({ id: params.id as string, body });
      return HttpResponse.json({ ...approval, status: body.decision });
    }),
  );
  return { decided };
}

const APPROVE_ACTION = { name: /^approve$/i };
const REJECT_ACTION = { name: /^reject$/i };

// "Disabled or absent" both satisfy the gate; a present-and-operable control
// is the only failure. Waits out the approvals + config queries first so the
// check cannot pass while the banner is still on its way.
async function expectNoOperableProposalDecision() {
  await new Promise((resolve) => setTimeout(resolve, 200));
  for (const action of [APPROVE_ACTION, REJECT_ACTION]) {
    for (const button of screen.queryAllByRole("button", action)) {
      expect(button).toBeDisabled();
    }
  }
}

beforeEach(() => {
  adminState.current.role = "member";
});

describe("SkillsLibrary — member under the trusted_team policy", () => {
  it("offers New skill and opens the authoring dialog", async () => {
    stubLibrary("trusted_team");
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await screen.findByRole("button", { name: /new skill/i }));

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("offers New version and opens the editor pre-filled from the latest version", async () => {
    stubLibrary("trusted_team");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook", "Version 3");
    await user.click(
      await screen.findByRole("button", { name: /new version/i }),
    );

    const dialog = within(await screen.findByRole("dialog"));
    expect(
      await dialog.findByDisplayValue("Body v3 of deploy-runbook"),
    ).toBeInTheDocument();
  });

  it("offers Publish on a draft version and POSTs the publish endpoint", async () => {
    const observed = stubLibrary("trusted_team");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook", "Version 3");
    await user.click(await screen.findByRole("button", { name: /^publish$/i }));

    await waitFor(() => {
      expect(observed.publishPosts).toEqual(["deploy-runbook@3"]);
    });
  });

  it("offers Archive on a live skill and POSTs the archive endpoint", async () => {
    const observed = stubLibrary("trusted_team");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook", "Version 3");
    await user.click(await screen.findByRole("button", { name: /^archive$/i }));

    await waitFor(() => {
      expect(observed.archivePosts).toEqual(["deploy-runbook"]);
    });
  });

  it("offers Unarchive on an archived skill and POSTs the unarchive endpoint", async () => {
    const observed = stubLibrary("trusted_team");
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await screen.findByText("Show archived"));
    await selectSkill(user, "Legacy Playbook", "Version 5");
    await user.click(
      await screen.findByRole("button", { name: /^unarchive$/i }),
    );

    await waitFor(() => {
      expect(observed.unarchivePosts).toEqual(["legacy-playbook"]);
    });
  });

  it("can activate a catalog entry", async () => {
    const observed = stubLibrary("trusted_team");
    const user = userEvent.setup();
    renderLibrary();

    await openCatalog(user);
    await user.click(screen.getByRole("button", { name: /^activate$/i }));

    await waitFor(() => {
      expect(observed.activatePosts).toEqual(["postmortem-writer"]);
    });
  });

  it.each([
    { action: APPROVE_ACTION, decision: "approved" },
    { action: REJECT_ACTION, decision: "rejected" },
  ])(
    "can decide a pending skill proposal: $decision",
    async ({ action, decision }) => {
      stubLibrary("trusted_team");
      const { decided } = stubPendingProposal();
      const user = userEvent.setup();
      renderLibrary();

      await selectSkill(user, "Deploy Runbook", "Version 3");
      const button = await screen.findByRole("button", action);
      await waitFor(() => expect(button).toBeEnabled());
      await user.click(button);

      await waitFor(() => expect(decided).toHaveLength(1));
      expect(decided[0]!.id).toBe("apr-skill-1");
      expect(decided[0]!.body).toMatchObject({ decision });
    },
  );
});

describe("SkillsLibrary — reviewed policy is unchanged", () => {
  it("still hides New skill, New version, Publish and Archive from a member", async () => {
    stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook", "Version 3");

    await expectStaysAbsent(() =>
      screen.queryByRole("button", { name: /new skill/i }),
    );
    expect(
      screen.queryByRole("button", { name: /new version/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^publish$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^archive$/i }),
    ).not.toBeInTheDocument();
  });

  it("still shows every write control to an admin", async () => {
    adminState.current.role = "admin";
    stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook", "Version 3");

    expect(
      screen.getByRole("button", { name: /new skill/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /new version/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^publish$/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^archive$/i }),
    ).toBeInTheDocument();
  });

  it("keeps an admin's controls when the policy cannot be read", async () => {
    adminState.current.role = "owner";
    stubLibrary("unreadable");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook", "Version 3");

    expect(
      screen.getByRole("button", { name: /new skill/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /^publish$/i }),
    ).toBeInTheDocument();
  });

  it("keeps a member read-only when the policy cannot be read", async () => {
    stubLibrary("unreadable");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook", "Version 3");

    await expectStaysAbsent(() =>
      screen.queryByRole("button", { name: /new skill/i }),
    );
    expect(
      screen.queryByRole("button", { name: /^publish$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^archive$/i }),
    ).not.toBeInTheDocument();
  });

  // Until now Activate was operable for every role and a member only earned a
  // 403. It joins the same gate as the other write controls.
  it("gives a member no operable catalog Activate", async () => {
    const observed = stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await openCatalog(user);
    await new Promise((resolve) => setTimeout(resolve, 150));

    const activate = screen.queryByRole("button", { name: /^activate$/i });
    if (activate) {
      expect(activate).toBeDisabled();
    }
    expect(observed.activatePosts).toEqual([]);
  });

  it("still lets an admin activate a catalog entry", async () => {
    adminState.current.role = "admin";
    const observed = stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await openCatalog(user);
    await user.click(screen.getByRole("button", { name: /^activate$/i }));

    await waitFor(() => {
      expect(observed.activatePosts).toEqual(["postmortem-writer"]);
    });
  });

  it("gives a member no operable Approve or Reject on a pending skill proposal", async () => {
    stubLibrary("reviewed");
    const { decided } = stubPendingProposal();
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook", "Version 3");

    await expectNoOperableProposalDecision();
    expect(decided).toEqual([]);
  });

  it("still lets an admin approve a pending skill proposal", async () => {
    adminState.current.role = "admin";
    stubLibrary("reviewed");
    const { decided } = stubPendingProposal();
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook", "Version 3");
    await user.click(await screen.findByRole("button", APPROVE_ACTION));

    await waitFor(() => expect(decided).toHaveLength(1));
    expect(decided[0]!.body).toMatchObject({ decision: "approved" });
    expect(screen.getByRole("button", REJECT_ACTION)).toBeInTheDocument();
  });
});

describe("SkillsLibrary — a viewer never gets write controls", () => {
  beforeEach(() => {
    adminState.current.role = "viewer";
  });

  it("hides New skill, New version, Publish and Archive even under trusted_team", async () => {
    stubLibrary("trusted_team");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook", "Version 3");

    await expectStaysAbsent(() =>
      screen.queryByRole("button", { name: /new skill/i }),
    );
    expect(
      screen.queryByRole("button", { name: /new version/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^publish$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^archive$/i }),
    ).not.toBeInTheDocument();
  });

  it("hides Unarchive on an archived skill even under trusted_team", async () => {
    stubLibrary("trusted_team");
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await screen.findByText("Show archived"));
    await selectSkill(user, "Legacy Playbook", "Version 5");

    await expectStaysAbsent(() =>
      screen.queryByRole("button", { name: /^unarchive$/i }),
    );
  });

  // "Disabled or absent" both satisfy the gate; a present-and-operable
  // Activate is the only failure. The entry itself stays browsable.
  it("gets no operable catalog Activate even under trusted_team", async () => {
    const observed = stubLibrary("trusted_team");
    const user = userEvent.setup();
    renderLibrary();

    await openCatalog(user);
    await new Promise((resolve) => setTimeout(resolve, 150));

    const activate = screen.queryByRole("button", { name: /^activate$/i });
    if (activate) {
      expect(activate).toBeDisabled();
    }
    expect(observed.activatePosts).toEqual([]);
  });

  it.each(["reviewed", "trusted_team"] as const)(
    "gets no operable Approve or Reject on a pending skill proposal under %s",
    async (policy) => {
      stubLibrary(policy);
      const { decided } = stubPendingProposal();
      const user = userEvent.setup();
      renderLibrary();

      await selectSkill(user, "Deploy Runbook", "Version 3");

      await expectNoOperableProposalDecision();
      expect(decided).toEqual([]);
    },
  );
});
