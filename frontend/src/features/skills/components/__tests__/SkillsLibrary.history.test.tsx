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

// The History section inside the library's skill detail. Reading it is open to
// everyone who can read the skill; Restore follows the same single gate as
// every other skill write (useCanWriteSkills): role is mocked, the policy comes
// from the real GET /config through MSW, as in SkillsLibrary.skillsPolicy.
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

const SLUG = "acme";
const CONFIG_URL = "/api/workspaces/" + SLUG + "/config";
const SKILLS_URL = "/api/workspaces/" + SLUG + "/skills";
const CATALOG_URL = "/api/workspaces/" + SLUG + "/skill-catalog";
const APPROVALS_URL = "/api/workspaces/" + SLUG + "/approvals";

type VersionFixture = {
  version: number;
  status: string;
  restoredFrom?: number;
  reason?: string | null;
};

function stubLibrary(policy: "reviewed" | "trusted_team") {
  // deploy-runbook: v3 is an unpublished draft, v2 the latest published, v1 an
  // older published version, so v1 is the only restorable one to begin with.
  const versions: Record<string, VersionFixture[]> = {
    "deploy-runbook": [
      { version: 3, status: "draft" },
      { version: 2, status: "published", reason: "Add the canary step" },
      { version: 1, status: "published" },
    ],
    "incident-triage": [{ version: 1, status: "published" }],
  };
  const latestPublished: Record<string, number> = {
    "deploy-runbook": 2,
    "incident-triage": 1,
  };
  const names: Record<string, string> = {
    "deploy-runbook": "Deploy Runbook",
    "incident-triage": "Incident Triage",
  };
  const observed = {
    restorePosts: [] as { target: string; body: Record<string, unknown> | null }[],
    publishPosts: [] as string[],
    historyFetches: [] as string[],
    diffRequests: [] as string[],
  };

  function skillRow(slug: string) {
    return {
      id: "skill-" + slug,
      slug,
      name: names[slug]!,
      description: "About " + names[slug]!,
      latest_published_version: latestPublished[slug]!,
      origin: null,
      archived_at: null,
      updated_at: "2026-09-01T10:00:00Z",
      toolsets: [],
    };
  }

  function versionRead(slug: string, fixture: VersionFixture) {
    return {
      id: "ver-" + slug + "-" + fixture.version,
      version: fixture.version,
      status: fixture.status,
      content_hash: "hash-" + slug + "-" + fixture.version,
      created_at: "2026-09-0" + fixture.version + "T10:00:00Z",
      created_by_user_id: "user-ada",
      created_by_agent_id: null,
      approval_id: null,
      base_version: null,
      reason: fixture.reason ?? null,
      provenance: {
        user_id: "user-ada",
        user_name: "Ada Lovelace",
        agent_id: null,
        agent_name: null,
        credential_id: null,
        authentication_method: "session",
        restored_from_version: fixture.restoredFrom ?? null,
      },
      source_board_id: null,
      source_card_id: null,
      source_execution_id: null,
      delegation_id: null,
      lint_warnings: [],
    };
  }

  server.use(
    http.get(CONFIG_URL, () =>
      HttpResponse.json({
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
    http.get(SKILLS_URL, () => {
      const rows = Object.keys(names).map(skillRow);
      return HttpResponse.json({ skills: rows, count: rows.length });
    }),
    http.get(SKILLS_URL + "/:skillSlug", ({ params }) => {
      const slug = params.skillSlug as string;
      if (!names[slug]) return new HttpResponse(null, { status: 404 });
      return HttpResponse.json({
        ...skillRow(slug),
        versions: versions[slug]!.map((fixture) => versionRead(slug, fixture)),
        lint_warnings: [],
      });
    }),
    http.get(SKILLS_URL + "/:skillSlug/versions", ({ params }) => {
      const slug = params.skillSlug as string;
      observed.historyFetches.push(slug);
      return HttpResponse.json({
        items: versions[slug]!.map((fixture) => ({
          ...versionRead(slug, fixture),
          lint_warnings: null,
        })),
        next_before_version: null,
      });
    }),
    http.get(SKILLS_URL + "/:skillSlug/diff", ({ request, params }) => {
      const query = new URL(request.url).searchParams;
      const from = query.get("from_version");
      const to = query.get("to_version");
      observed.diffRequests.push(params.skillSlug + ":" + from + ">" + to);
      return HttpResponse.json({
        from_version: Number(from),
        to_version: Number(to),
        files: [
          {
            path: "SKILL.md",
            change: "modified",
            before: "Roll out to all regions at once\n",
            after: "Roll out one region at a time\n",
            before_executable: false,
            after_executable: false,
          },
        ],
      });
    }),
    http.get(SKILLS_URL + "/:skillSlug/versions/:n", ({ params }) =>
      HttpResponse.json({
        ...versionRead(params.skillSlug as string, {
          version: Number(params.n),
          status: "published",
        }),
        files: [
          {
            path: "SKILL.md",
            content: "Body v" + params.n + " of " + params.skillSlug,
            sha256: "sha",
            size: 10,
            executable: false,
          },
        ],
        toolsets: [],
      }),
    ),
    http.post(
      SKILLS_URL + "/:skillSlug/versions/:n/restore",
      async ({ request, params }) => {
        const slug = params.skillSlug as string;
        const raw = await request.text();
        observed.restorePosts.push({
          target: slug + "@" + params.n,
          body: raw === "" ? null : (JSON.parse(raw) as Record<string, unknown>),
        });
        const next = Math.max(...versions[slug]!.map((v) => v.version)) + 1;
        const restored: VersionFixture = {
          version: next,
          status: "published",
          restoredFrom: Number(params.n),
        };
        versions[slug]!.unshift(restored);
        latestPublished[slug] = next;
        return HttpResponse.json(versionRead(slug, restored), { status: 201 });
      },
    ),
    http.post(SKILLS_URL + "/:skillSlug/versions/:n/publish", ({ params }) => {
      const slug = params.skillSlug as string;
      const published = versions[slug]!.find(
        (v) => v.version === Number(params.n),
      )!;
      observed.publishPosts.push(slug + "@" + params.n);
      published.status = "published";
      latestPublished[slug] = Math.max(latestPublished[slug]!, published.version);
      return HttpResponse.json(versionRead(slug, published));
    }),
    http.get(CATALOG_URL, () => HttpResponse.json({ entries: [] })),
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
) {
  await user.click(await screen.findByText(name));
}

async function findRow(version: number) {
  return within(await screen.findByTestId("skill-version-row-" + version));
}

function renderedVersionOrder() {
  return screen
    .getAllByTestId(/^skill-version-row-\d+$/)
    .map((row) => Number(row.getAttribute("data-testid")!.split("-").pop()));
}

const RESTORE = { name: /restore/i };
const PUBLISH = { name: /^publish$/i };

// Restore depends on a policy that arrives asynchronously: assert absence only
// after the same settle window the policy tests in this feature use.
async function settlePolicy() {
  await new Promise((resolve) => setTimeout(resolve, 150));
}

beforeEach(() => {
  adminState.current.role = "admin";
});

describe("SkillsLibrary: History section", () => {
  it("shows nothing about history until a skill is selected", async () => {
    const observed = stubLibrary("reviewed");
    renderLibrary();

    await screen.findByText("Deploy Runbook");
    expect(
      screen.queryByRole("heading", { name: /^history$/i }),
    ).not.toBeInTheDocument();
    expect(observed.historyFetches).toEqual([]);
  });

  it("shows the selected skill's versions, newest first, with who, how and why", async () => {
    stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");

    expect(
      await screen.findByRole("heading", { name: /^history$/i }),
    ).toBeInTheDocument();
    const published = await findRow(2);
    expect(renderedVersionOrder()).toEqual([3, 2, 1]);
    expect(published.getByText("Version 2")).toBeInTheDocument();
    expect(published.getByText("Published")).toBeInTheDocument();
    expect(published.getByText(/Ada Lovelace/)).toBeInTheDocument();
    expect(published.getByText(/signed in/i)).toBeInTheDocument();
    expect(published.getByText(/Add the canary step/)).toBeInTheDocument();
  });

  it("reads history from the versions listing of the selected skill", async () => {
    const observed = stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");
    await findRow(1);

    expect(observed.historyFetches).toContain("deploy-runbook");
    expect(observed.historyFetches).not.toContain("incident-triage");
  });

  it("follows the selection to another skill", async () => {
    stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");
    await findRow(3);
    await selectSkill(user, "Incident Triage");

    await waitFor(() => expect(renderedVersionOrder()).toEqual([1]));
  });

  it.each([
    { role: "viewer", policy: "reviewed" as const },
    { role: "member", policy: "reviewed" as const },
    { role: "viewer", policy: "trusted_team" as const },
  ])(
    "lets a $role under $policy read history and open a diff, with no Restore",
    async ({ role, policy }) => {
      adminState.current.role = role;
      const observed = stubLibrary(policy);
      const user = userEvent.setup();
      renderLibrary();

      await selectSkill(user, "Deploy Runbook");
      const row = await findRow(2);
      await user.click(row.getByRole("button", { name: /view changes/i }));

      const diff = within(await screen.findByTestId("skill-version-diff"));
      expect(
        await diff.findByText("Roll out one region at a time"),
      ).toBeInTheDocument();
      expect(observed.diffRequests).toEqual(["deploy-runbook:1>2"]);

      await settlePolicy();
      expect(screen.queryByRole("button", RESTORE)).not.toBeInTheDocument();
      expect(observed.restorePosts).toEqual([]);
    },
  );
});

describe("SkillsLibrary: Restore follows the skills write gate", () => {
  it.each([
    { role: "admin", policy: "reviewed" as const },
    { role: "owner", policy: "reviewed" as const },
    { role: "member", policy: "trusted_team" as const },
  ])(
    "offers a $role under $policy Restore only on the older published version",
    async ({ role, policy }) => {
      adminState.current.role = role;
      stubLibrary(policy);
      const user = userEvent.setup();
      renderLibrary();

      await selectSkill(user, "Deploy Runbook");

      const older = await findRow(1);
      expect(await older.findByRole("button", RESTORE)).toBeEnabled();
      // v2 is the latest published version, v3 an unpublished draft.
      expect(
        (await findRow(2)).queryByRole("button", RESTORE),
      ).not.toBeInTheDocument();
      expect(
        (await findRow(3)).queryByRole("button", RESTORE),
      ).not.toBeInTheDocument();
    },
  );

  it("offers no Restore when the only published version is the latest one", async () => {
    stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Incident Triage");
    await findRow(1);
    await settlePolicy();

    expect(screen.queryByRole("button", RESTORE)).not.toBeInTheDocument();
  });

  it("restores through the confirmation and moves the latest marker to the new version", async () => {
    const observed = stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");
    const older = await findRow(1);
    await user.click(await older.findByRole("button", RESTORE));
    const dialog = within(
      await screen.findByRole("dialog", { name: /restore version 1/i }),
    );
    await user.type(
      dialog.getByRole("textbox", { name: /reason/i }),
      "The canary step was wrong",
    );
    await user.click(dialog.getByRole("button", { name: /^restore/i }));

    const restored = await findRow(4);
    expect(observed.restorePosts).toEqual([
      {
        target: "deploy-runbook@1",
        body: { reason: "The canary step was wrong" },
      },
    ]);
    expect(renderedVersionOrder()).toEqual([4, 3, 2, 1]);
    expect(restored.getByText(/restored from version 1/i)).toBeInTheDocument();

    // The library's notion of "latest published" comes from the skill list:
    // it must refresh too, or the new version would offer to restore itself
    // and the previous latest would stay locked.
    await waitFor(() =>
      expect(restored.queryByRole("button", RESTORE)).not.toBeInTheDocument(),
    );
    expect(
      await (await findRow(2)).findByRole("button", RESTORE),
    ).toBeEnabled();
  });

  it("previews the restored content once the restore lands", async () => {
    stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");
    expect(
      await screen.findByText("Body v2 of deploy-runbook"),
    ).toBeInTheDocument();
    const older = await findRow(1);
    await user.click(await older.findByRole("button", RESTORE));
    const dialog = within(await screen.findByRole("dialog"));
    await user.click(dialog.getByRole("button", { name: /^restore/i }));

    // The detail preview shows the latest published version, now version 4.
    expect(
      await screen.findByText("Body v4 of deploy-runbook"),
    ).toBeInTheDocument();
  });
});

describe("SkillsLibrary: History is the only list of versions", () => {
  it("replaces the old version list instead of sitting beside it", async () => {
    stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");
    await findRow(1);
    await settlePolicy();

    // One heading about history, and it is the panel's.
    const historyHeadings = screen.getAllByRole("heading", { name: /history/i });
    expect(historyHeadings).toHaveLength(1);
    expect(historyHeadings[0]).toHaveTextContent(/^history$/i);
    expect(screen.queryByText(/^version history$/i)).not.toBeInTheDocument();
    // The old rows were labelled with a bare "v3"; none of them remain.
    expect(screen.queryByText(/^v\d+$/)).not.toBeInTheDocument();
  });

  it("shows each version exactly once", async () => {
    stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");
    await findRow(1);
    await settlePolicy();

    expect(renderedVersionOrder()).toEqual([3, 2, 1]);
    for (const version of [3, 2, 1]) {
      expect(screen.getAllByText("Version " + version)).toHaveLength(1);
    }
    // Statuses are not repeated by a second list either.
    expect(screen.getAllByText("Draft")).toHaveLength(1);
    expect(screen.getAllByText("Published")).toHaveLength(2);
  });

  // Guard pin: New version belonged to the old list's header. It is not a
  // per-version control, so it must survive the list being replaced.
  it("still offers New version to someone who may manage skills", async () => {
    stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");

    const newVersion = await screen.findByRole("button", { name: /new version/i });
    await waitFor(() => expect(newVersion).toBeEnabled());
    expect(screen.getAllByRole("button", { name: /new version/i })).toHaveLength(1);
  });
});

describe("SkillsLibrary: Publish lives in the History row", () => {
  it.each([
    { role: "admin", policy: "reviewed" as const },
    { role: "owner", policy: "reviewed" as const },
    { role: "member", policy: "trusted_team" as const },
  ])(
    "offers a $role under $policy Publish on the draft row only",
    async ({ role, policy }) => {
      adminState.current.role = role;
      stubLibrary(policy);
      const user = userEvent.setup();
      renderLibrary();

      await selectSkill(user, "Deploy Runbook");

      const draft = await findRow(3);
      expect(await draft.findByRole("button", PUBLISH)).toBeEnabled();
      expect(screen.getAllByRole("button", PUBLISH)).toHaveLength(1);
      expect(
        (await findRow(2)).queryByRole("button", PUBLISH),
      ).not.toBeInTheDocument();
    },
  );

  it.each([
    { role: "member", policy: "reviewed" as const },
    { role: "viewer", policy: "reviewed" as const },
    { role: "viewer", policy: "trusted_team" as const },
  ])("offers a $role under $policy no Publish", async ({ role, policy }) => {
    adminState.current.role = role;
    const observed = stubLibrary(policy);
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");
    await findRow(3);
    await settlePolicy();

    expect(screen.queryByRole("button", PUBLISH)).not.toBeInTheDocument();
    expect(observed.publishPosts).toEqual([]);
  });

  it("publishes the draft from its row and the row then reads Published", async () => {
    const observed = stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");
    const draft = await findRow(3);
    await user.click(await draft.findByRole("button", PUBLISH));

    await waitFor(() =>
      expect(observed.publishPosts).toEqual(["deploy-runbook@3"]),
    );
    expect(await draft.findByText("Published")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", PUBLISH)).not.toBeInTheDocument(),
    );
  });

  it("makes the previous latest version restorable once the draft is published", async () => {
    stubLibrary("reviewed");
    const user = userEvent.setup();
    renderLibrary();

    await selectSkill(user, "Deploy Runbook");
    const draft = await findRow(3);
    expect(
      (await findRow(2)).queryByRole("button", RESTORE),
    ).not.toBeInTheDocument();
    await user.click(await draft.findByRole("button", PUBLISH));

    // Version 3 is now the latest published one: it has no Restore, and
    // version 2 gains one.
    expect(
      await (await findRow(2)).findByRole("button", RESTORE),
    ).toBeEnabled();
    expect(draft.queryByRole("button", RESTORE)).not.toBeInTheDocument();
  });
});
