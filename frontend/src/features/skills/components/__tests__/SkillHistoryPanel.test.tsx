// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import {
  renderWithProviders,
  screen,
  waitFor,
  within,
  userEvent,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { SkillHistoryPanel } from "@/features/skills/components/SkillHistoryPanel";

// The panel is driven by props only: the caller resolves who may manage skills
// (useCanWriteSkills) and which version is the latest published one, so every
// role and policy combination collapses to `canWriteSkills` here.
const SLUG = "acme";
const SKILL_SLUG = "deploy-runbook";
const SKILL_URL = "/api/workspaces/" + SLUG + "/skills/" + SKILL_SLUG;
const VERSIONS_URL = SKILL_URL + "/versions";
const DIFF_URL = SKILL_URL + "/diff";

type Provenance = {
  user_id: string | null;
  user_name: string | null;
  agent_id: string | null;
  agent_name: string | null;
  credential_id: string | null;
  authentication_method: string | null;
  restored_from_version: number | null;
};

function provenance(overrides: Partial<Provenance> = {}): Provenance {
  return {
    user_id: "user-ada",
    user_name: "Ada Lovelace",
    agent_id: null,
    agent_name: null,
    credential_id: null,
    authentication_method: "session",
    restored_from_version: null,
    ...overrides,
  };
}

function versionRow(
  version: number,
  status: string,
  overrides: Record<string, unknown> = {},
) {
  return {
    id: "ver-" + version,
    version,
    status,
    content_hash: "hash-" + version,
    created_at: "2026-09-0" + version + "T10:00:00Z",
    created_by_user_id: "user-ada",
    created_by_agent_id: null,
    approval_id: null,
    base_version: version > 1 ? version - 1 : null,
    reason: null,
    provenance: provenance(),
    source_board_id: null,
    source_card_id: null,
    source_execution_id: null,
    delegation_id: null,
    // Listings never carry per-version lint results.
    lint_warnings: null,
    ...overrides,
  };
}

// Newest first, exactly as GET /versions returns them. Version 4 is the latest
// published one; 2 and 1 are older published versions.
function mixedStatusVersions() {
  return [
    versionRow(6, "proposed", {
      created_by_user_id: null,
      created_by_agent_id: "agent-1",
      provenance: provenance({
        user_id: null,
        user_name: null,
        agent_id: "agent-1",
        agent_name: "loop-bot",
        credential_id: "key-1",
        authentication_method: "api_key",
      }),
    }),
    versionRow(5, "draft", {
      provenance: provenance({ authentication_method: "iap" }),
    }),
    versionRow(4, "published", { reason: "Tighten the rollback step" }),
    versionRow(3, "rejected", { provenance: null }),
    versionRow(2, "published", {
      provenance: provenance({
        user_id: "user-grace",
        user_name: "Grace Hopper",
        authentication_method: "api_key",
        credential_id: "key-2",
      }),
    }),
    versionRow(1, "published"),
  ];
}

function stubVersions(items: ReturnType<typeof versionRow>[]) {
  const observed = { listRequests: [] as URL[] };
  server.use(
    http.get(VERSIONS_URL, ({ request }) => {
      observed.listRequests.push(new URL(request.url));
      return HttpResponse.json({ items, next_before_version: null });
    }),
  );
  return observed;
}

type DiffFile = {
  path: string;
  change: "added" | "modified" | "deleted";
  before: string | null;
  after: string | null;
  before_executable?: boolean | null;
  after_executable?: boolean | null;
};

function stubDiff(files: DiffFile[]) {
  const observed = { requests: [] as { from: string | null; to: string | null }[] };
  server.use(
    http.get(DIFF_URL, ({ request }) => {
      const params = new URL(request.url).searchParams;
      const from = params.get("from_version");
      const to = params.get("to_version");
      observed.requests.push({ from, to });
      return HttpResponse.json({
        from_version: Number(from),
        to_version: Number(to),
        files,
      });
    }),
  );
  return observed;
}

function renderPanel(
  props: { latestPublishedVersion?: number | null; canWriteSkills?: boolean } = {},
) {
  return renderWithProviders(
    <SkillHistoryPanel
      slug={SLUG}
      skillSlug={SKILL_SLUG}
      latestPublishedVersion={
        props.latestPublishedVersion === undefined
          ? 4
          : props.latestPublishedVersion
      }
      canWriteSkills={props.canWriteSkills ?? false}
    />,
  );
}

async function findRow(version: number) {
  return within(await screen.findByTestId("skill-version-row-" + version));
}

function renderedVersionOrder() {
  return screen
    .getAllByTestId(/^skill-version-row-\d+$/)
    .map((row) => Number(row.getAttribute("data-testid")!.split("-").pop()));
}

async function openChanges(
  user: ReturnType<typeof userEvent.setup>,
  version: number,
) {
  const row = await findRow(version);
  await user.click(row.getByRole("button", { name: /view changes/i }));
}

async function findDiffFile(path: string) {
  const diff = within(await screen.findByTestId("skill-version-diff"));
  const file = await waitFor(() => {
    const match = diff
      .queryAllByTestId("skill-diff-file")
      .find((candidate) => within(candidate).queryByText(path));
    expect(match, "no diff entry for " + path).toBeDefined();
    return match!;
  });
  return within(file);
}

describe("SkillHistoryPanel: the version list", () => {
  it("has a History heading", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel();

    expect(
      await screen.findByRole("heading", { name: /^history$/i }),
    ).toBeInTheDocument();
  });

  it("lists versions newest first, in the order the listing returns them", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel();

    await findRow(6);
    expect(renderedVersionOrder()).toEqual([6, 5, 4, 3, 2, 1]);
  });

  it.each([
    { version: 6, label: "Proposed" },
    { version: 5, label: "Draft" },
    { version: 4, label: "Published" },
    { version: 3, label: "Rejected" },
  ])("shows version $version with its number and status", async ({ version, label }) => {
    stubVersions(mixedStatusVersions());
    renderPanel();

    const row = await findRow(version);
    expect(row.getByText("Version " + version)).toBeInTheDocument();
    expect(row.getByText(label)).toBeInTheDocument();
  });

  it("names the person who made a version", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel();

    expect((await findRow(4)).getByText(/Ada Lovelace/)).toBeInTheDocument();
    expect((await findRow(2)).getByText(/Grace Hopper/)).toBeInTheDocument();
  });

  it("names the agent when an agent made the version", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel();

    expect((await findRow(6)).getByText(/loop-bot/)).toBeInTheDocument();
  });

  it("says 'Unknown author' when a version carries no provenance", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel();

    expect((await findRow(3)).getByText(/unknown author/i)).toBeInTheDocument();
  });

  // The credential kind is shown in words a non-engineer reads: a browser
  // session (whatever tier signed the person in) versus an API key. The raw
  // identifiers never reach the screen.
  it.each([
    { version: 4, method: "session", expected: /signed in/i, other: /api key/i },
    { version: 5, method: "iap", expected: /signed in/i, other: /api key/i },
    { version: 2, method: "api_key", expected: /api key/i, other: /signed in/i },
  ])(
    "labels authentication method $method in plain language",
    async ({ version, expected, other }) => {
      stubVersions(mixedStatusVersions());
      renderPanel();

      const row = await findRow(version);
      expect(row.getByText(expected)).toBeInTheDocument();
      expect(row.queryByText(other)).not.toBeInTheDocument();
      expect(row.queryByText(/api_key|\bsession\b|\biap\b/)).not.toBeInTheDocument();
    },
  );

  it("shows no credential label when the method was not recorded", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel();

    const row = await findRow(3);
    expect(row.queryByText(/signed in/i)).not.toBeInTheDocument();
    expect(row.queryByText(/api key/i)).not.toBeInTheDocument();
  });

  it("carries each version's creation time as a machine-readable time", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel();

    const row = await screen.findByTestId("skill-version-row-4");
    const time = row.querySelector("time");
    expect(time).not.toBeNull();
    expect(time).toHaveAttribute("datetime", "2026-09-04T10:00:00Z");
    expect(time!.textContent!.trim()).not.toBe("");
  });

  it("shows the reason when one was given and nothing in its place otherwise", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel();

    expect(
      (await findRow(4)).getByText(/Tighten the rollback step/),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/Tighten the rollback step/)).toHaveLength(1);
    const withoutReason = await screen.findByTestId("skill-version-row-1");
    expect(withoutReason.textContent).not.toMatch(/null|undefined/);
  });

  it("says which version a restored version came from", async () => {
    stubVersions([
      versionRow(3, "published", {
        provenance: provenance({ restored_from_version: 1 }),
      }),
      versionRow(2, "published"),
      versionRow(1, "published"),
    ]);
    renderPanel({ latestPublishedVersion: 3 });

    expect(
      (await findRow(3)).getByText(/restored from version 1/i),
    ).toBeInTheDocument();
    expect(screen.getAllByText(/restored from version/i)).toHaveLength(1);
  });

  it("is fully readable without write access", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel({ canWriteSkills: false });

    await findRow(1);
    expect(renderedVersionOrder()).toEqual([6, 5, 4, 3, 2, 1]);
    expect(
      (await findRow(2)).getByRole("button", { name: /view changes/i }),
    ).toBeEnabled();
  });

  it("says so when the skill has no versions", async () => {
    stubVersions([]);
    renderPanel({ latestPublishedVersion: null });

    expect(await screen.findByText(/no versions yet/i)).toBeInTheDocument();
    expect(screen.queryByTestId(/^skill-version-row-/)).not.toBeInTheDocument();
  });

  it("reports a listing failure instead of an empty history", async () => {
    server.use(
      http.get(VERSIONS_URL, () =>
        HttpResponse.json({ detail: "boom" }, { status: 500 }),
      ),
    );
    renderPanel();

    expect(
      await screen.findByText(/history could not be loaded/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/no versions yet/i)).not.toBeInTheDocument();
  });
});

describe("SkillHistoryPanel: paging", () => {
  function stubTwoPages() {
    const observed = { cursors: [] as (string | null)[] };
    server.use(
      http.get(VERSIONS_URL, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get("before_version");
        observed.cursors.push(cursor);
        if (cursor === null) {
          return HttpResponse.json({
            items: [
              versionRow(5, "published"),
              versionRow(4, "published"),
              versionRow(3, "published"),
            ],
            next_before_version: 3,
          });
        }
        if (cursor === "3") {
          return HttpResponse.json({
            items: [versionRow(2, "published"), versionRow(1, "published")],
            next_before_version: null,
          });
        }
        return HttpResponse.json({ detail: "unexpected cursor" }, { status: 400 });
      }),
    );
    return observed;
  }

  it("offers to load older versions when the listing has another page", async () => {
    stubTwoPages();
    renderPanel({ latestPublishedVersion: 5 });

    await findRow(5);
    expect(renderedVersionOrder()).toEqual([5, 4, 3]);
    expect(
      screen.getByRole("button", { name: /load older versions/i }),
    ).toBeEnabled();
  });

  it("loads the next page with the cursor the listing handed back and appends it", async () => {
    const observed = stubTwoPages();
    const user = userEvent.setup();
    renderPanel({ latestPublishedVersion: 5 });

    await findRow(5);
    await user.click(screen.getByRole("button", { name: /load older versions/i }));

    await findRow(1);
    expect(renderedVersionOrder()).toEqual([5, 4, 3, 2, 1]);
    expect(observed.cursors).toContain("3");
  });

  it("stops offering more once the last page is in", async () => {
    stubTwoPages();
    const user = userEvent.setup();
    renderPanel({ latestPublishedVersion: 5 });

    await findRow(5);
    await user.click(screen.getByRole("button", { name: /load older versions/i }));
    await findRow(1);

    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: /load older versions/i }),
      ).not.toBeInTheDocument(),
    );
  });

  it("offers nothing to load on a single-page history", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel();

    await findRow(1);
    expect(
      screen.queryByRole("button", { name: /load older versions/i }),
    ).not.toBeInTheDocument();
  });
});

describe("SkillHistoryPanel: what changed in a version", () => {
  it("shows no diff until a version is selected", async () => {
    stubVersions(mixedStatusVersions());
    const diff = stubDiff([]);
    renderPanel();

    await findRow(1);
    expect(screen.queryByTestId("skill-version-diff")).not.toBeInTheDocument();
    expect(diff.requests).toEqual([]);
  });

  it("diffs the selected version against the version numbered just before it", async () => {
    stubVersions(mixedStatusVersions());
    const diff = stubDiff([
      { path: "SKILL.md", change: "modified", before: "old\n", after: "new\n" },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    await screen.findByTestId("skill-version-diff");
    await waitFor(() => expect(diff.requests).toEqual([{ from: "3", to: "4" }]));
  });

  it("says which two versions are being compared", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([
      { path: "SKILL.md", change: "modified", before: "old\n", after: "new\n" },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    const diff = within(await screen.findByTestId("skill-version-diff"));
    expect(
      await diff.findByText(/changes in version 4/i),
    ).toBeInTheDocument();
    expect(diff.getByText(/compared with version 3/i)).toBeInTheDocument();
  });

  it("shows an added file as added, with its new text", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([
      {
        path: "references/checklist.md",
        change: "added",
        before: null,
        after: "Confirm the canary is healthy",
      },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    const file = await findDiffFile("references/checklist.md");
    expect(file.getByText(/^added$/i)).toBeInTheDocument();
    expect(file.getByText(/Confirm the canary is healthy/)).toBeInTheDocument();
  });

  it("shows a deleted file as removed, with the text it had", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([
      {
        path: "references/old-notes.md",
        change: "deleted",
        before: "Page the on-call by phone",
        after: null,
      },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    const file = await findDiffFile("references/old-notes.md");
    expect(file.getByText(/^removed$/i)).toBeInTheDocument();
    expect(file.getByText(/Page the on-call by phone/)).toBeInTheDocument();
    // The wire value is "deleted"; people read "Removed".
    expect(file.queryByText(/^deleted$/i)).not.toBeInTheDocument();
  });

  it("shows a modified file as a line diff of before and after", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([
      {
        path: "SKILL.md",
        change: "modified",
        before: "# Deploy\nRoll out to all regions at once\nWatch the dashboard\n",
        after: "# Deploy\nRoll out one region at a time\nWatch the dashboard\n",
      },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    const file = await findDiffFile("SKILL.md");
    expect(file.getByText(/^modified$/i)).toBeInTheDocument();
    // Reuses the shared LineDiff, so the product has one diff look.
    const lineDiff = within(file.getByTestId("line-diff"));
    expect(
      lineDiff.getByText("Roll out to all regions at once"),
    ).toBeInTheDocument();
    expect(lineDiff.getByText("Roll out one region at a time")).toBeInTheDocument();
    // Unchanged lines appear once, as context, not once per side.
    expect(lineDiff.getAllByText("Watch the dashboard")).toHaveLength(1);
  });

  it("lists every changed file of the version", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([
      { path: "SKILL.md", change: "modified", before: "a\n", after: "b\n" },
      { path: "references/new.md", change: "added", before: null, after: "n" },
      { path: "references/gone.md", change: "deleted", before: "g", after: null },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    await findDiffFile("references/gone.md");
    expect(screen.getAllByTestId("skill-diff-file")).toHaveLength(3);
  });

  it("says a file was marked executable when that is its only change", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([
      {
        path: "scripts/deploy.sh",
        change: "modified",
        before: "#!/bin/sh\necho deploy\n",
        after: "#!/bin/sh\necho deploy\n",
        before_executable: false,
        after_executable: true,
      },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    const file = await findDiffFile("scripts/deploy.sh");
    expect(file.getByText(/marked as executable/i)).toBeInTheDocument();
    expect(file.queryByText(/no longer marked as executable/i)).not.toBeInTheDocument();
    // Identical text must not be reported as "the versions are identical":
    // something did change, and the file says what.
    expect(file.queryByTestId("line-diff-identical")).not.toBeInTheDocument();
    expect(file.queryByTestId("line-diff")).not.toBeInTheDocument();
  });

  it("says a file is no longer executable when that is its only change", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([
      {
        path: "scripts/deploy.sh",
        change: "modified",
        before: "#!/bin/sh\necho deploy\n",
        after: "#!/bin/sh\necho deploy\n",
        before_executable: true,
        after_executable: false,
      },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    const file = await findDiffFile("scripts/deploy.sh");
    expect(
      file.getByText(/no longer marked as executable/i),
    ).toBeInTheDocument();
    expect(file.queryByTestId("line-diff-identical")).not.toBeInTheDocument();
  });

  it("reports the executable change alongside the text change when both happened", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([
      {
        path: "scripts/deploy.sh",
        change: "modified",
        before: "echo old\n",
        after: "echo new\n",
        before_executable: false,
        after_executable: true,
      },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    const file = await findDiffFile("scripts/deploy.sh");
    expect(file.getByTestId("line-diff")).toBeInTheDocument();
    expect(file.getByText(/marked as executable/i)).toBeInTheDocument();
  });

  it("makes no executable claim for a diff that predates the executable fields", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([
      { path: "SKILL.md", change: "modified", before: "old\n", after: "new\n" },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    const file = await findDiffFile("SKILL.md");
    expect(file.queryByText(/executable/i)).not.toBeInTheDocument();
  });

  // GET /diff requires from_version >= 1, so there is nothing to diff the
  // first version against: the panel says so and sends no request.
  it("shows a first-version state for version 1 without asking for a diff", async () => {
    stubVersions(mixedStatusVersions());
    const diff = stubDiff([]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 1);

    const panel = within(await screen.findByTestId("skill-version-diff"));
    expect(
      await panel.findByText(/this is the first version/i),
    ).toBeInTheDocument();
    expect(panel.queryByTestId("skill-diff-file")).not.toBeInTheDocument();
    expect(diff.requests).toEqual([]);
  });

  it("says nothing changed when the two versions carry the same files", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    const panel = within(await screen.findByTestId("skill-version-diff"));
    expect(await panel.findByText(/no file changes/i)).toBeInTheDocument();
    expect(panel.queryByTestId("skill-diff-file")).not.toBeInTheDocument();
  });

  it("switches the diff when another version is selected", async () => {
    stubVersions(mixedStatusVersions());
    const diff = stubDiff([
      { path: "SKILL.md", change: "modified", before: "old\n", after: "new\n" },
    ]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);
    await screen.findByText(/changes in version 4/i);
    await openChanges(user, 2);

    expect(await screen.findByText(/changes in version 2/i)).toBeInTheDocument();
    expect(screen.queryByText(/changes in version 4/i)).not.toBeInTheDocument();
    expect(screen.getAllByTestId("skill-version-diff")).toHaveLength(1);
    await waitFor(() =>
      expect(diff.requests).toContainEqual({ from: "1", to: "2" }),
    );
  });

  it("marks which version's changes are showing", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([]);
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);
    await screen.findByTestId("skill-version-diff");

    expect(
      (await findRow(4)).getByRole("button", { name: /view changes/i }),
    ).toHaveAttribute("aria-expanded", "true");
    expect(
      (await findRow(2)).getByRole("button", { name: /view changes/i }),
    ).toHaveAttribute("aria-expanded", "false");
  });

  it("reports a diff failure instead of an empty change list", async () => {
    stubVersions(mixedStatusVersions());
    server.use(
      http.get(DIFF_URL, () =>
        HttpResponse.json({ detail: "boom" }, { status: 500 }),
      ),
    );
    const user = userEvent.setup();
    renderPanel();

    await openChanges(user, 4);

    expect(
      await screen.findByText(/changes could not be loaded/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/no file changes/i)).not.toBeInTheDocument();
  });

  it("lets a reader without write access open a diff", async () => {
    stubVersions(mixedStatusVersions());
    stubDiff([
      {
        path: "references/checklist.md",
        change: "added",
        before: null,
        after: "Confirm the canary is healthy",
      },
    ]);
    const user = userEvent.setup();
    renderPanel({ canWriteSkills: false });

    await openChanges(user, 2);

    const file = await findDiffFile("references/checklist.md");
    expect(file.getByText(/Confirm the canary is healthy/)).toBeInTheDocument();
  });
});

describe("SkillHistoryPanel: which versions offer Restore", () => {
  const RESTORE = { name: /restore/i };

  it("offers Restore on published versions older than the latest published one", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel({ canWriteSkills: true, latestPublishedVersion: 4 });

    expect((await findRow(2)).getByRole("button", RESTORE)).toBeEnabled();
    expect((await findRow(1)).getByRole("button", RESTORE)).toBeEnabled();
  });

  it("offers no Restore on the latest published version", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel({ canWriteSkills: true, latestPublishedVersion: 4 });

    await findRow(1);
    expect(
      (await findRow(4)).queryByRole("button", RESTORE),
    ).not.toBeInTheDocument();
  });

  it.each([
    { version: 6, status: "proposed" },
    { version: 5, status: "draft" },
    { version: 3, status: "rejected" },
  ])("offers no Restore on a $status version", async ({ version }) => {
    stubVersions(mixedStatusVersions());
    renderPanel({ canWriteSkills: true, latestPublishedVersion: 4 });

    await findRow(1);
    expect(
      (await findRow(version)).queryByRole("button", RESTORE),
    ).not.toBeInTheDocument();
  });

  it("offers exactly one Restore per restorable version and none elsewhere", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel({ canWriteSkills: true, latestPublishedVersion: 4 });

    await findRow(1);
    expect(screen.getAllByRole("button", RESTORE)).toHaveLength(2);
  });

  it("offers no Restore at all without write access", async () => {
    stubVersions(mixedStatusVersions());
    renderPanel({ canWriteSkills: false, latestPublishedVersion: 4 });

    await findRow(1);
    expect(screen.queryByRole("button", RESTORE)).not.toBeInTheDocument();
  });

  it("offers no Restore when nothing is published", async () => {
    stubVersions([versionRow(2, "draft"), versionRow(1, "rejected")]);
    renderPanel({ canWriteSkills: true, latestPublishedVersion: null });

    await findRow(1);
    expect(screen.queryByRole("button", RESTORE)).not.toBeInTheDocument();
  });
});

describe("SkillHistoryPanel: publishing a draft", () => {
  const PUBLISH = { name: /^publish$/i };

  type PublishOutcome =
    | { kind: "published" }
    | { kind: "error"; status: number; detail: string; error_code?: string };

  // Version 3 is a draft on top of two published versions. The panel owns the
  // publish call (the existing usePublishSkillVersion hook), so a successful
  // publish must come back through the refetched listing.
  function stubSkillWithDraft(firstOutcome: PublishOutcome = { kind: "published" }) {
    const versions = [
      versionRow(3, "draft"),
      versionRow(2, "published"),
      versionRow(1, "published"),
    ];
    const observed = { posts: [] as string[] };
    let outcome = firstOutcome;
    server.use(
      http.get(VERSIONS_URL, () =>
        HttpResponse.json({ items: versions, next_before_version: null }),
      ),
      http.post(VERSIONS_URL + "/:version/publish", ({ params }) => {
        observed.posts.push(params.version as string);
        const settled = outcome;
        outcome = { kind: "published" };
        if (settled.kind === "error") {
          return HttpResponse.json(
            { detail: settled.detail, error_code: settled.error_code },
            { status: settled.status },
          );
        }
        versions[0] = versionRow(3, "published");
        return HttpResponse.json(versions[0]);
      }),
    );
    return observed;
  }

  it("offers Publish on a draft version", async () => {
    stubSkillWithDraft();
    renderPanel({ canWriteSkills: true, latestPublishedVersion: 2 });

    expect((await findRow(3)).getByRole("button", PUBLISH)).toBeEnabled();
  });

  it.each([
    { version: 6, status: "proposed" },
    { version: 4, status: "published" },
    { version: 3, status: "rejected" },
    { version: 1, status: "published" },
  ])("offers no Publish on a $status version", async ({ version }) => {
    stubVersions(mixedStatusVersions());
    renderPanel({ canWriteSkills: true, latestPublishedVersion: 4 });

    await findRow(1);
    expect(
      (await findRow(version)).queryByRole("button", PUBLISH),
    ).not.toBeInTheDocument();
    // Version 5 is the only draft in this history.
    expect(screen.getAllByRole("button", PUBLISH)).toHaveLength(1);
    expect((await findRow(5)).getByRole("button", PUBLISH)).toBeInTheDocument();
  });

  it("offers no Publish without write access", async () => {
    stubSkillWithDraft();
    renderPanel({ canWriteSkills: false, latestPublishedVersion: 2 });

    await findRow(3);
    expect(screen.queryByRole("button", PUBLISH)).not.toBeInTheDocument();
  });

  it("POSTs publish for that version and the row then reads Published", async () => {
    const observed = stubSkillWithDraft();
    const user = userEvent.setup();
    renderPanel({ canWriteSkills: true, latestPublishedVersion: 2 });

    const draft = await findRow(3);
    expect(draft.getByText("Draft")).toBeInTheDocument();
    await user.click(draft.getByRole("button", PUBLISH));

    await waitFor(() => expect(observed.posts).toEqual(["3"]));
    expect(await draft.findByText("Published")).toBeInTheDocument();
    expect(draft.queryByText("Draft")).not.toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByRole("button", PUBLISH)).not.toBeInTheDocument(),
    );
  });

  it("publishes straight away, with no confirmation step", async () => {
    const observed = stubSkillWithDraft();
    const user = userEvent.setup();
    renderPanel({ canWriteSkills: true, latestPublishedVersion: 2 });

    await user.click((await findRow(3)).getByRole("button", PUBLISH));

    await waitFor(() => expect(observed.posts).toEqual(["3"]));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("shows a publish failure and leaves the draft publishable", async () => {
    const observed = stubSkillWithDraft({
      kind: "error",
      status: 409,
      detail: "version was rejected by another decision",
      error_code: "conflict",
    });
    const user = userEvent.setup();
    renderPanel({ canWriteSkills: true, latestPublishedVersion: 2 });

    const draft = await findRow(3);
    await user.click(draft.getByRole("button", PUBLISH));

    // errors.conflict through resolveApiErrorMessage, as the library did.
    expect(
      await screen.findByText("This item changed. Refresh and try again."),
    ).toBeInTheDocument();
    expect(observed.posts).toEqual(["3"]);
    expect(draft.getByText("Draft")).toBeInTheDocument();
    await waitFor(() =>
      expect(draft.getByRole("button", PUBLISH)).toBeEnabled(),
    );
  });
});

describe("SkillHistoryPanel: statuses the old version list rendered", () => {
  it("labels an archived version as Archived", async () => {
    stubVersions([versionRow(2, "published"), versionRow(1, "archived")]);
    renderPanel({ canWriteSkills: true, latestPublishedVersion: 2 });

    const archived = await findRow(1);
    expect(archived.getByText("Archived")).toBeInTheDocument();
    // Only a published version can be restored.
    expect(
      archived.queryByRole("button", { name: /restore/i }),
    ).not.toBeInTheDocument();
  });
});

describe("SkillHistoryPanel: restoring a version", () => {
  type RestoreOutcome =
    | { kind: "created" }
    | { kind: "unchanged" }
    | { kind: "error"; status: number; detail: string; error_code?: string };

  // Three published versions, 3 being the latest. A 201 appends version 4 so
  // the refetched listing really is different from the first one.
  function stubRestorableSkill(firstOutcome: RestoreOutcome = { kind: "created" }) {
    const versions = [
      versionRow(3, "published"),
      versionRow(2, "published"),
      versionRow(1, "published"),
    ];
    const observed = {
      listFetches: 0,
      posts: [] as { version: string; body: Record<string, unknown> | null }[],
    };
    let outcome = firstOutcome;
    server.use(
      http.get(VERSIONS_URL, () => {
        observed.listFetches += 1;
        return HttpResponse.json({ items: versions, next_before_version: null });
      }),
      http.post(VERSIONS_URL + "/:version/restore", async ({ request, params }) => {
        const raw = await request.text();
        observed.posts.push({
          version: params.version as string,
          body: raw === "" ? null : (JSON.parse(raw) as Record<string, unknown>),
        });
        const settled = outcome;
        // Only the first call follows the scripted outcome; a retry succeeds.
        outcome = { kind: "created" };
        if (settled.kind === "error") {
          return HttpResponse.json(
            { detail: settled.detail, error_code: settled.error_code },
            { status: settled.status },
          );
        }
        if (settled.kind === "unchanged") {
          return HttpResponse.json(versions[0], { status: 200 });
        }
        const restored = versionRow(versions[0]!.version + 1, "published", {
          created_at: "2026-09-09T10:00:00Z",
          reason: observed.posts.at(-1)!.body?.reason ?? null,
          provenance: provenance({
            restored_from_version: Number(params.version),
          }),
        });
        versions.unshift(restored);
        return HttpResponse.json(restored, { status: 201 });
      }),
    );
    return observed;
  }

  function sentReason(post: { body: Record<string, unknown> | null }) {
    return post.body?.reason ?? null;
  }

  async function openRestoreDialog(
    user: ReturnType<typeof userEvent.setup>,
    version: number,
  ) {
    const row = await findRow(version);
    await user.click(row.getByRole("button", { name: /restore/i }));
    return within(await screen.findByRole("dialog"));
  }

  function confirmButton(dialog: ReturnType<typeof within>) {
    return dialog.getByRole("button", { name: /^restore/i });
  }

  function renderRestorable() {
    return renderPanel({ canWriteSkills: true, latestPublishedVersion: 3 });
  }

  it("asks for confirmation before sending anything", async () => {
    const observed = stubRestorableSkill();
    const user = userEvent.setup();
    renderRestorable();

    await openRestoreDialog(user, 1);

    expect(
      screen.getByRole("dialog", { name: /restore version 1/i }),
    ).toBeInTheDocument();
    expect(observed.posts).toEqual([]);
  });

  it("says plainly what restoring does", async () => {
    stubRestorableSkill();
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);

    // The old content is not put back in place: it is published again under a
    // new number, and boards following the latest version pick it up.
    expect(
      dialog.getByText(/content of version 1 becomes a new published version/i),
    ).toBeInTheDocument();
    expect(
      dialog.getByText(/boards that follow the latest version will get it/i),
    ).toBeInTheDocument();
  });

  it("offers an optional reason limited to 1024 characters", async () => {
    stubRestorableSkill();
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);

    const reason = dialog.getByRole("textbox", { name: /reason/i });
    expect(reason).toHaveAttribute("maxlength", "1024");
    expect(reason).not.toBeRequired();
    expect(reason).toHaveValue("");
    // Confirm is available straight away: the reason is not a gate.
    expect(confirmButton(dialog)).toBeEnabled();
  });

  it("does not let a reason grow past 1024 characters", async () => {
    stubRestorableSkill();
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);
    const reason = dialog.getByRole("textbox", { name: /reason/i });
    await user.click(reason);
    await user.paste("x".repeat(1100));

    expect((reason as HTMLInputElement | HTMLTextAreaElement).value).toHaveLength(
      1024,
    );
  });

  it("cancelling closes the confirmation and restores nothing", async () => {
    const observed = stubRestorableSkill();
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);
    await user.click(dialog.getByRole("button", { name: /cancel/i }));

    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
    expect(observed.posts).toEqual([]);
  });

  it("confirming POSTs restore for the chosen version", async () => {
    const observed = stubRestorableSkill();
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 2);
    await user.click(confirmButton(dialog));

    await waitFor(() => expect(observed.posts).toHaveLength(1));
    expect(observed.posts[0]!.version).toBe("2");
  });

  it("sends the typed reason, trimmed", async () => {
    const observed = stubRestorableSkill();
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);
    await user.type(
      dialog.getByRole("textbox", { name: /reason/i }),
      "  Version 3 broke the rollback step  ",
    );
    await user.click(confirmButton(dialog));

    await waitFor(() => expect(observed.posts).toHaveLength(1));
    expect(observed.posts[0]!.body).toEqual({
      reason: "Version 3 broke the rollback step",
    });
  });

  it.each([
    { label: "left empty", typed: "" },
    { label: "only whitespace", typed: "   " },
  ])("sends no reason when the field is $label", async ({ typed }) => {
    const observed = stubRestorableSkill();
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);
    if (typed) {
      await user.type(dialog.getByRole("textbox", { name: /reason/i }), typed);
    }
    await user.click(confirmButton(dialog));

    await waitFor(() => expect(observed.posts).toHaveLength(1));
    // An absent body, an absent key and an explicit null all mean "no reason"
    // to the endpoint; an empty string would be stored as a reason.
    expect(sentReason(observed.posts[0]!)).toBeNull();
  });

  it("on 201 closes the confirmation and shows the new version on top", async () => {
    stubRestorableSkill({ kind: "created" });
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);
    await user.click(confirmButton(dialog));

    const restored = await findRow(4);
    expect(restored.getByText("Version 4")).toBeInTheDocument();
    expect(restored.getByText(/restored from version 1/i)).toBeInTheDocument();
    expect(renderedVersionOrder()).toEqual([4, 3, 2, 1]);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("on 201 does not claim the version was already current", async () => {
    stubRestorableSkill({ kind: "created" });
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);
    await user.click(confirmButton(dialog));

    await findRow(4);
    expect(
      screen.queryByText(/already the current version/i),
    ).not.toBeInTheDocument();
  });

  it("on 200 says the version is already current and adds nothing", async () => {
    const observed = stubRestorableSkill({ kind: "unchanged" });
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);
    await user.click(confirmButton(dialog));

    const notice = await screen.findByText(/already the current version/i);
    expect(observed.posts).toHaveLength(1);
    expect(renderedVersionOrder()).toEqual([3, 2, 1]);
    // Neutral, not a failure: nothing went wrong, nothing needed doing.
    expect(notice.closest('[role="alert"]')).toBeNull();
    expect(notice.className).not.toMatch(/destructive/);
    expect(
      screen.queryByText(/something went wrong/i),
    ).not.toBeInTheDocument();
  });

  it.each([
    {
      label: "422, the version is not published",
      status: 422,
      detail: "Only a published version can be restored",
      error_code: "validation_error",
      catalog: "Some information is invalid. Review it and try again.",
    },
    {
      label: "403, the caller may not manage skills",
      status: 403,
      detail: "Skill writes require admin access",
      error_code: "forbidden",
      catalog: "You do not have permission to do that.",
    },
    {
      label: "409, the version number collided",
      status: 409,
      detail: "Skill version number already taken",
      error_code: "conflict",
      catalog: "This item changed. Refresh and try again.",
    },
    {
      label: "500 with no error code",
      status: 500,
      detail: "boom",
      error_code: undefined,
      catalog: "Something went wrong. Please try again.",
    },
  ])(
    "on $label shows the error in the confirmation and keeps it usable",
    async ({ status, detail, error_code, catalog }) => {
      const observed = stubRestorableSkill({
        kind: "error",
        status,
        detail,
        error_code,
      });
      const user = userEvent.setup();
      renderRestorable();

      const dialog = await openRestoreDialog(user, 1);
      await user.type(
        dialog.getByRole("textbox", { name: /reason/i }),
        "Roll back",
      );
      await user.click(confirmButton(dialog));

      // The house pattern is resolveApiErrorMessage: the localized catalog
      // string for a known error code. A callsite that opts into the server's
      // own sentence (preferDetail) is equally acceptable here.
      await waitFor(() => {
        const shown =
          dialog.queryByText(catalog) ??
          (status === 500 ? null : dialog.queryByText(detail));
        expect(shown, "no error shown in the dialog").not.toBeNull();
      });
      expect(screen.getByRole("dialog")).toBeInTheDocument();
      expect(dialog.getByRole("textbox", { name: /reason/i })).toHaveValue(
        "Roll back",
      );
      await waitFor(() => expect(confirmButton(dialog)).toBeEnabled());
      expect(
        screen.queryByText(/already the current version/i),
      ).not.toBeInTheDocument();
      expect(observed.posts).toHaveLength(1);
      expect(renderedVersionOrder()).toEqual([3, 2, 1]);
    },
  );

  it("can retry from the same confirmation after a failure", async () => {
    const observed = stubRestorableSkill({
      kind: "error",
      status: 409,
      detail: "Skill version number already taken",
      error_code: "conflict",
    });
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);
    await user.click(confirmButton(dialog));
    await waitFor(() => expect(observed.posts).toHaveLength(1));
    await waitFor(() => expect(confirmButton(dialog)).toBeEnabled());
    await user.click(confirmButton(dialog));

    await findRow(4);
    expect(observed.posts).toHaveLength(2);
    expect(renderedVersionOrder()).toEqual([4, 3, 2, 1]);
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );
  });

  it("does not carry a failed attempt's error or reason into the next confirmation", async () => {
    stubRestorableSkill({
      kind: "error",
      status: 403,
      detail: "Skill writes require admin access",
      error_code: "forbidden",
    });
    const user = userEvent.setup();
    renderRestorable();

    const first = await openRestoreDialog(user, 1);
    await user.type(first.getByRole("textbox", { name: /reason/i }), "Roll back");
    await user.click(confirmButton(first));
    await waitFor(() => expect(confirmButton(first)).toBeEnabled());
    await user.click(first.getByRole("button", { name: /cancel/i }));
    await waitFor(() =>
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument(),
    );

    const second = await openRestoreDialog(user, 2);

    expect(second.getByRole("textbox", { name: /reason/i })).toHaveValue("");
    expect(
      second.queryByText("You do not have permission to do that."),
    ).not.toBeInTheDocument();
    expect(
      second.queryByText("Skill writes require admin access"),
    ).not.toBeInTheDocument();
  });

  it("sends one restore even when Confirm is clicked twice", async () => {
    const observed = stubRestorableSkill();
    const user = userEvent.setup();
    renderRestorable();

    const dialog = await openRestoreDialog(user, 1);
    const confirm = confirmButton(dialog);
    await user.dblClick(confirm);

    await findRow(4);
    expect(observed.posts).toHaveLength(1);
  });
});
