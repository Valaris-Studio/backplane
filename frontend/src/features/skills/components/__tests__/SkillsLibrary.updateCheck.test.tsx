// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import {
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
  within,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";

// The on-demand update check of an imported skill (design spec 5.2 and 5.3),
// inside the "Origin" region. Owner decision: it runs only when a person
// presses the button, never on load, on selection or on a timer. The last
// result is stored on the skill and read back with it, so it shows to
// everyone without a request. A failed check never hides that stored result.
vi.mock("@/hooks/useWorkspaceAdmin", async () =>
  (await import("../import/__tests__/import-role-state")).workspaceAdminMock,
);
vi.mock("sonner", () => {
  const toast = Object.assign(vi.fn(), {
    success: vi.fn(),
    error: vi.fn(),
    message: vi.fn(),
    info: vi.fn(),
    warning: vi.fn(),
    dismiss: vi.fn(),
  });
  return { toast, Toaster: () => null };
});

import { WorkspaceSkillsPage } from "@/pages/WorkspaceSkillsPage";
import { roleState } from "../import/__tests__/import-role-state";
import {
  INCIDENT_TRIAGE,
  SKILLS_URL,
  SLUG,
  findRow,
  renderLibrary,
  skillFixture,
} from "./skills-library-harness";
import {
  BRAND_GUIDELINES,
  CHECK_BUTTONS,
  IMPORTED_COMMIT,
  REPOSITORY,
  SKILL_FOLDER,
  UPSTREAM_COMMIT,
  checkRefused,
  checked,
  deferred,
  findOriginRegion,
  importedSource,
  originButton,
  queryOriginButton,
  readableText,
  settle,
  sourceGone,
  stubOriginLibrary,
  updateAvailable,
  updateButtons,
  upstreamCheck,
  type CheckAnswer,
} from "./skill-origin-harness";

// Relative times are read against a fixed clock. Only Date is faked, and it
// keeps moving, so countdowns and the network still run in real time.
const NOW = new Date("2026-11-29T12:00:00Z");
function minutesAgo(minutes: number) {
  return new Date(NOW.getTime() - minutes * 60_000).toISOString();
}

const COPY = {
  never: "Never checked for updates.",
  checking: "Checking anthropics/skills on GitHub",
  upToDateDefault:
    "Up to date with the default branch. Checked 5 minutes ago by Dana.",
  upToDateRef: "Up to date with v2. Checked 5 minutes ago by Dana.",
  available:
    "The source has changed since this import (e4bb5d9). Checked 5 minutes ago.",
  goneRepository: "anthropics/skills no longer exists or is now private.",
  goneRef: "anthropics/skills no longer has v2.",
  gonePath: "The skill is no longer at skills/brand-guidelines in anthropics/skills.",
  goneMoved: "It may have moved to skills/brand.",
  goneNote: "The skill in this workspace still works. It will not receive updates.",
  fixedCommit:
    "Imported from a fixed commit, so it has no updates to check. Import it again from a branch or tag to follow the source.",
  archived: "Unarchive this skill to check for updates.",
  importLimit40: "You have made too many import requests. Try again in 40 seconds.",
  importLimit720: "You have made too many import requests. Try again in 12 minutes.",
  githubQuotaNoTime:
    "GitHub is limiting requests from this server. Try again in a few minutes.",
  timeout: "GitHub did not answer in time.",
  unavailable: "GitHub could not be read just now.",
  disabled:
    "Importing skills is turned off on this server. Ask whoever runs this Backplane instance.",
} as const;

const STORED_UP_TO_DATE = upstreamCheck({ checked_at: minutesAgo(5) });

beforeEach(() => {
  roleState.current = "admin";
  window.localStorage.clear();
  vi.useFakeTimers({ toFake: ["Date"], shouldAdvanceTime: true });
  vi.setSystemTime(NOW);
});

afterEach(() => {
  vi.useRealTimers();
});

function openBrandGuidelines(onImportFrom = vi.fn()) {
  renderLibrary({ search: "?skill=" + BRAND_GUIDELINES.slug, onImportFrom });
  return { onImportFrom, user: userEvent.setup() };
}

async function expectRegionToSay(text: string) {
  await waitFor(async () =>
    expect(readableText(await findOriginRegion())).toContain(text),
  );
}

/** Opens the skill, presses the check and waits for the answer to show. */
async function checkWith(answer: CheckAnswer, expectedText: string) {
  const observed = stubOriginLibrary({ checks: [answer] });
  const rendered = openBrandGuidelines();
  const region = await findOriginRegion();
  await rendered.user.click(originButton(region, CHECK_BUTTONS.check));
  await expectRegionToSay(expectedText);
  return { observed, region: await findOriginRegion(), ...rendered };
}

describe("SkillsLibrary update check: it never runs on its own", () => {
  it("says a skill was never checked, and asks GitHub nothing on opening it", async () => {
    const observed = stubOriginLibrary({ stored: null });
    openBrandGuidelines();

    const region = await findOriginRegion();
    await expectRegionToSay(COPY.never);
    expect(originButton(region, CHECK_BUTTONS.check)).toBeEnabled();
    await settle();

    expect(observed.checkBodies).toEqual([]);
  });

  it("shows the stored result on opening, with when and by whom, without a request", async () => {
    const observed = stubOriginLibrary({ stored: STORED_UP_TO_DATE });
    openBrandGuidelines();

    await expectRegionToSay(COPY.upToDateDefault);
    expect(
      originButton(await findOriginRegion(), CHECK_BUTTONS.again),
    ).toBeEnabled();
    await settle();

    expect(observed.checkBodies).toEqual([]);
  });

  it("names the branch or tag the skill follows in an up-to-date result", async () => {
    stubOriginLibrary({
      source: importedSource({ ref: "v2", ref_kind: "named_ref" }),
      stored: STORED_UP_TO_DATE,
    });
    openBrandGuidelines();

    await expectRegionToSay(COPY.upToDateRef);
  });

  it("asks nothing when the person moves to another skill and back", async () => {
    const observed = stubOriginLibrary({ others: [INCIDENT_TRIAGE] });
    const { user } = openBrandGuidelines();
    await findOriginRegion();

    await user.click(await findRow("workspace", INCIDENT_TRIAGE.name));
    await screen.findByRole("heading", { name: INCIDENT_TRIAGE.name });
    await user.click(await findRow("workspace", BRAND_GUIDELINES.name));
    await findOriginRegion();
    await settle();

    expect(observed.checkBodies).toEqual([]);
  });
});

describe("SkillsLibrary update check: who may press it", () => {
  it.each([["member"], ["admin"], ["owner"]])(
    "offers Check for updates to a %s",
    async (role) => {
      roleState.current = role;
      stubOriginLibrary();
      openBrandGuidelines();

      expect(
        await within(await findOriginRegion()).findByRole("button", {
          name: CHECK_BUTTONS.check,
        }),
      ).toBeEnabled();
    },
  );

  it("shows a viewer the stored result but no button", async () => {
    roleState.current = "viewer";
    stubOriginLibrary({ stored: STORED_UP_TO_DATE });
    openBrandGuidelines();

    await expectRegionToSay(COPY.upToDateDefault);
    await settle();

    expect(updateButtons(await findOriginRegion())).toEqual([]);
  });

  it("offers no button when the server has importing turned off", async () => {
    stubOriginLibrary({ importEnabled: false });
    openBrandGuidelines();

    await expectRegionToSay(COPY.never);
    await settle();

    expect(updateButtons(await findOriginRegion())).toEqual([]);
  });
});

describe("SkillsLibrary update check: pressing it", () => {
  it("sends one request without a body and shows that it is checking", async () => {
    const answer = deferred<CheckAnswer>();
    const observed = stubOriginLibrary({ checks: [() => answer.promise] });
    const { user } = openBrandGuidelines();
    const region = await findOriginRegion();

    await user.click(originButton(region, CHECK_BUTTONS.check));

    await expectRegionToSay(COPY.checking);
    expect(originButton(region, CHECK_BUTTONS.check)).toBeDisabled();
    await waitFor(() => expect(observed.checkBodies).toHaveLength(1));
    expect(["", "{}"]).toContain(observed.checkBodies[0]);

    answer.resolve(checked(upstreamCheck({ checked_at: minutesAgo(5) })));
    await expectRegionToSay(COPY.upToDateDefault);
  });

  it("sends one request when the button is pressed twice", async () => {
    const answer = deferred<CheckAnswer>();
    const observed = stubOriginLibrary({ checks: [() => answer.promise] });
    const { user } = openBrandGuidelines();
    const region = await findOriginRegion();

    await user.dblClick(originButton(region, CHECK_BUTTONS.check));
    answer.resolve(checked(upstreamCheck()));
    await expectRegionToSay("Up to date with the default branch.");
    await settle();

    expect(observed.checkBodies).toHaveLength(1);
  });

  it("shows the new answer in place of the stored one, with who checked", async () => {
    const observed = stubOriginLibrary({
      stored: STORED_UP_TO_DATE,
      checks: [
        checked(
          updateAvailable({
            checked_at: minutesAgo(0),
            checked_by: { user_id: "user-dev", user_name: "Dev" },
          }),
        ),
      ],
    });
    const { user } = openBrandGuidelines();
    await expectRegionToSay(COPY.upToDateDefault);

    await user.click(originButton(await findOriginRegion(), CHECK_BUTTONS.again));

    await expectRegionToSay("The source has changed since this import (e4bb5d9).");
    expect(readableText(await findOriginRegion())).not.toContain(
      COPY.upToDateDefault,
    );
    expect(observed.checkBodies).toHaveLength(1);
  });
});

describe("SkillsLibrary update check: what a result says", () => {
  it("offers the update as a draft and the comparison on GitHub when the source changed", async () => {
    stubOriginLibrary({ stored: updateAvailable({ checked_at: minutesAgo(5) }) });
    openBrandGuidelines();

    await expectRegionToSay(COPY.available);
    const region = await findOriginRegion();

    expect(originButton(region, CHECK_BUTTONS.getUpdate)).toBeEnabled();
    expect(
      within(region).getByRole("link", { name: "View on GitHub" }),
    ).toHaveAttribute(
      "href",
      "https://github.com/anthropics/skills/compare/" +
        IMPORTED_COMMIT +
        "..." +
        UPSTREAM_COMMIT,
    );
  });

  it("shows a viewer that the source changed, without offering the update", async () => {
    roleState.current = "viewer";
    stubOriginLibrary({ stored: updateAvailable({ checked_at: minutesAgo(5) }) });
    openBrandGuidelines();

    await expectRegionToSay(COPY.available);

    expect(updateButtons(await findOriginRegion())).toEqual([]);
  });

  it.each([
    [
      "the repository is gone or private",
      sourceGone("source_not_found_or_private"),
      importedSource(),
      COPY.goneRepository,
    ],
    [
      "the branch or tag is gone",
      sourceGone("source_ref_not_found"),
      importedSource({ ref: "v2", ref_kind: "named_ref" }),
      COPY.goneRef,
    ],
    [
      "the skill's folder is gone",
      sourceGone("skill_not_found_at_path"),
      importedSource(),
      COPY.gonePath,
    ],
  ])(
    "says so when %s, and that the skill still works",
    async (_label, stored, source, line) => {
      stubOriginLibrary({ stored, source });
      openBrandGuidelines();

      await expectRegionToSay(line);
      const region = await findOriginRegion();

      expect(readableText(region)).toContain(COPY.goneNote);
      expect(readableText(region)).not.toContain("It may have moved");
      expect(originButton(region, CHECK_BUTTONS.again)).toBeEnabled();
    },
  );

  it("names the nearest folder the skill may have moved to", async () => {
    stubOriginLibrary({
      stored: sourceGone("skill_not_found_at_path", [
        "skills/brand",
        "skills/brand-kit",
      ]),
    });
    openBrandGuidelines();

    await expectRegionToSay(COPY.goneMoved);
    const text = readableText(await findOriginRegion());
    expect(text).toContain(COPY.gonePath);
    expect(text.indexOf(COPY.gonePath)).toBeLessThan(text.indexOf(COPY.goneMoved));
    // Only the nearest candidate is named.
    expect(text).not.toContain("skills/brand-kit");
  });
});

describe("SkillsLibrary update check: what cannot be checked", () => {
  it("explains a skill imported from a commit id has nothing to check, and offers no check", async () => {
    const observed = stubOriginLibrary({
      source: importedSource({ ref: IMPORTED_COMMIT, ref_kind: "commit" }),
    });
    openBrandGuidelines();

    await expectRegionToSay(COPY.fixedCommit);
    await settle();

    expect(updateButtons(await findOriginRegion())).toEqual([]);
    expect(readableText(await findOriginRegion())).not.toContain(COPY.never);
    expect(observed.checkBodies).toEqual([]);
  });

  it("explains the same when the server refuses the check as a fixed commit, with no retry", async () => {
    const { observed, region } = await checkWith(
      checkRefused(
        422,
        "fixed_commit",
        "Skill brand-guidelines was imported from a commit id, which never moves; import it again from a branch or tag to follow the source",
      ),
      COPY.fixedCommit,
    );

    expect(updateButtons(region)).toEqual([]);
    expect(observed.checkBodies).toHaveLength(1);
  });

  it("asks for an archived skill to be unarchived first, and offers no check", async () => {
    const archived = skillFixture({
      ...BRAND_GUIDELINES,
      archived_at: "2026-11-20T10:00:00Z",
    });
    const observed = stubOriginLibrary({ skill: archived });
    renderLibrary({ search: "?skill=" + archived.slug, onImportFrom: vi.fn() });

    await expectRegionToSay(COPY.archived);
    await settle();

    expect(updateButtons(await findOriginRegion())).toEqual([]);
    expect(observed.checkBodies).toEqual([]);
  });

  it("asks the same when the server refuses the check because the skill was archived", async () => {
    const { region } = await checkWith(
      checkRefused(
        422,
        "skill_archived",
        "Skill brand-guidelines is archived; unarchive it before checking it for updates",
      ),
      COPY.archived,
    );

    expect(updateButtons(region)).toEqual([]);
  });

  it("says importing is turned off when the server refuses for that reason, with no retry", async () => {
    const { region } = await checkWith(
      checkRefused(403, "skills_import_disabled", "Importing skills is turned off on this server"),
      COPY.disabled,
    );

    expect(updateButtons(region)).toEqual([]);
  });
});

describe("SkillsLibrary update check: refusals that pass", () => {
  it.each([
    [40, COPY.importLimit40],
    [720, COPY.importLimit720],
  ])(
    "says how long to wait after our import limit (%i seconds) and holds Check again",
    async (retryAfterSeconds, line) => {
      const { region } = await checkWith(
        checkRefused(429, "import_rate_limited", "Too many imports in a short time; try again later", {
          retry_after_seconds: retryAfterSeconds,
        }),
        line,
      );

      expect(originButton(region, CHECK_BUTTONS.again)).toBeDisabled();
    },
  );

  it("frees Check again once our limit has passed, and checks again", async () => {
    const observed = stubOriginLibrary({
      checks: [
        checkRefused(429, "import_rate_limited", "Too many imports in a short time; try again later", {
          retry_after_seconds: 1,
        }),
        checked(upstreamCheck()),
      ],
    });
    const { user } = openBrandGuidelines();
    await user.click(originButton(await findOriginRegion(), CHECK_BUTTONS.check));
    await expectRegionToSay("You have made too many import requests.");
    const region = await findOriginRegion();
    expect(originButton(region, CHECK_BUTTONS.again)).toBeDisabled();

    await waitFor(
      () => expect(originButton(region, CHECK_BUTTONS.again)).toBeEnabled(),
      { timeout: 4000 },
    );
    await user.click(originButton(region, CHECK_BUTTONS.again));

    await expectRegionToSay("Up to date with the default branch.");
    expect(observed.checkBodies).toHaveLength(2);
  });

  it("says when GitHub's quota resets and holds Check again until then", async () => {
    const resetAt = Math.floor(Date.now() / 1000) + 15 * 60;
    const { region } = await checkWith(
      checkRefused(429, "source_rate_limited", "GitHub rate limit reached", {
        reset_at: resetAt,
      }),
      "GitHub is limiting requests from this server. Try again after ",
    );

    // The time is shown in the reader's zone and locale: only its shape is pinned.
    expect(readableText(region)).toMatch(
      /GitHub is limiting requests from this server\. Try again after [^.]*\d[^.]*\./,
    );
    expect(originButton(region, CHECK_BUTTONS.again)).toBeDisabled();
  });

  it("asks for a few minutes when GitHub gave no reset time, and lets the person check again", async () => {
    const { region } = await checkWith(
      checkRefused(429, "source_rate_limited", "GitHub rate limit reached", {
        reset_at: null,
      }),
      COPY.githubQuotaNoTime,
    );

    expect(originButton(region, CHECK_BUTTONS.again)).toBeEnabled();
  });

  it.each([
    [checkRefused(504, "source_timeout", "GitHub did not answer in time"), COPY.timeout],
    [checkRefused(502, "source_unavailable", "GitHub answered 500"), COPY.unavailable],
  ])("says GitHub could not be read and checks again on request", async (refusal, line) => {
    const observed = stubOriginLibrary({
      checks: [refusal, checked(upstreamCheck())],
    });
    const { user } = openBrandGuidelines();
    await user.click(originButton(await findOriginRegion(), CHECK_BUTTONS.check));
    await expectRegionToSay(line);

    await user.click(originButton(await findOriginRegion(), CHECK_BUTTONS.again));

    await expectRegionToSay("Up to date with the default branch.");
    expect(observed.checkBodies).toHaveLength(2);
  });

  it("keeps the stored result on screen when a new check fails", async () => {
    stubOriginLibrary({
      stored: STORED_UP_TO_DATE,
      checks: [checkRefused(504, "source_timeout", "GitHub did not answer in time")],
    });
    const { user } = openBrandGuidelines();
    await expectRegionToSay(COPY.upToDateDefault);

    await user.click(originButton(await findOriginRegion(), CHECK_BUTTONS.again));

    await expectRegionToSay(COPY.timeout);
    expect(readableText(await findOriginRegion())).toContain(COPY.upToDateDefault);
  });

  it("keeps a stored source-gone result on screen when a new check fails", async () => {
    stubOriginLibrary({
      stored: sourceGone("source_not_found_or_private"),
      checks: [checkRefused(502, "source_unavailable", "GitHub answered 500")],
    });
    const { user } = openBrandGuidelines();
    await expectRegionToSay(COPY.goneRepository);

    await user.click(originButton(await findOriginRegion(), CHECK_BUTTONS.again));

    await expectRegionToSay(COPY.unavailable);
    const region = await findOriginRegion();
    expect(readableText(region)).toContain(COPY.goneRepository);
    expect(queryOriginButton(region, CHECK_BUTTONS.again)).toBeInTheDocument();
  });
});

describe("SkillsLibrary update check: Get update as draft", () => {
  async function pressGetUpdate(
    source = importedSource(),
    onImportFrom = vi.fn(),
  ) {
    const observed = stubOriginLibrary({
      source,
      stored: updateAvailable({ checked_at: minutesAgo(5) }),
    });
    const { user } = openBrandGuidelines(onImportFrom);
    await user.click(
      originButton(await findOriginRegion(), CHECK_BUTTONS.getUpdate),
    );
    return { observed, onImportFrom };
  }

  it("asks the page to import the same folder again from the default branch", async () => {
    const { observed, onImportFrom } = await pressGetUpdate();

    expect(onImportFrom).toHaveBeenCalledTimes(1);
    expect(onImportFrom).toHaveBeenCalledWith({
      source: REPOSITORY,
      ref: null,
      path: SKILL_FOLDER,
    });
    // The page's import dialog sends the import, not the detail pane.
    await settle();
    expect(observed.importBodies).toEqual([]);
    expect(observed.checkBodies).toEqual([]);
  });

  it("keeps the branch or tag the skill follows", async () => {
    const { onImportFrom } = await pressGetUpdate(
      importedSource({ ref: "v2", ref_kind: "named_ref" }),
    );

    expect(onImportFrom).toHaveBeenCalledWith({
      source: REPOSITORY,
      ref: "v2",
      path: SKILL_FOLDER,
    });
  });

  it("names the repository root as '.' for a skill at the top of the repository", async () => {
    const { onImportFrom } = await pressGetUpdate(
      importedSource({ skill_path: "SKILL.md" }),
    );

    expect(onImportFrom).toHaveBeenCalledWith({
      source: REPOSITORY,
      ref: null,
      path: ".",
    });
  });

  it("leaves out again only the files the person left out last time", async () => {
    const { onImportFrom } = await pressGetUpdate(
      importedSource({
        excluded: [
          {
            path: "assets/brand-deck.pptx",
            size: 9_000_000,
            reason: "excluded_by_caller",
            role: "content",
          },
          {
            path: "assets/huge-font.ttf",
            size: 700_000,
            reason: "over_file_limit",
            role: "content",
          },
        ],
      }),
    );

    expect(onImportFrom).toHaveBeenCalledWith({
      source: REPOSITORY,
      ref: null,
      path: SKILL_FOLDER,
      exclude: ["assets/brand-deck.pptx"],
    });
  });
});

describe("Workspace Skills page: Get update as draft lands a new draft and shows its changes", () => {
  it("opens the import dialog on the review of version 2, with the diff from version 1", async () => {
    const observed = stubOriginLibrary({
      stored: updateAvailable({ checked_at: minutesAgo(5) }),
    });
    const importBodies: unknown[] = [];
    const diffRequests: string[] = [];
    server.use(
      http.post(SKILLS_URL + "/import", async ({ request }) => {
        importBodies.push(await request.json());
        return HttpResponse.json(
          {
            status: "new_version",
            skill: { slug: BRAND_GUIDELINES.slug, name: BRAND_GUIDELINES.name },
            version: 2,
            commit: UPSTREAM_COMMIT,
            tree_sha: "0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b",
            files: 3,
            bytes: 4096,
            binary_files: 0,
            incomplete: false,
            excluded: [],
            license: { declared: null, files: [], repo_spdx: null },
            warnings: [],
            outbound_urls: [],
            outbound_urls_total: 0,
            shell_commands: [],
            shell_commands_total: 0,
            diff_from_version: 1,
          },
          { status: 201 },
        );
      }),
      http.get(SKILLS_URL + "/:skillSlug/diff", ({ request, params }) => {
        const query = new URL(request.url).searchParams;
        diffRequests.push(
          params.skillSlug +
            ":" +
            query.get("from_version") +
            "->" +
            query.get("to_version"),
        );
        return HttpResponse.json({
          from_version: Number(query.get("from_version")),
          to_version: Number(query.get("to_version")),
          files: [
            {
              path: "SKILL.md",
              change: "modified",
              before: "Use the old palette.",
              after: "Use the new palette.",
              before_executable: false,
              after_executable: false,
            },
          ],
        });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(
      <Routes>
        <Route path="/:slug/skills" element={<WorkspaceSkillsPage />} />
      </Routes>,
      {
        routerProps: {
          initialEntries: ["/" + SLUG + "/skills?skill=" + BRAND_GUIDELINES.slug],
        },
      },
    );

    await user.click(
      originButton(await findOriginRegion(), CHECK_BUTTONS.getUpdate),
    );

    const dialog = within(await screen.findByRole("dialog"));
    expect(
      await dialog.findByRole("heading", { name: "New draft from the source" }),
    ).toBeInTheDocument();
    expect(importBodies).toHaveLength(1);
    expect(importBodies[0]).toEqual({ source: REPOSITORY, path: SKILL_FOLDER });
    expect(await dialog.findByText("Changes since version 1")).toBeInTheDocument();
    await waitFor(() =>
      expect(diffRequests).toEqual([BRAND_GUIDELINES.slug + ":1->2"]),
    );
    expect(observed.checkBodies).toEqual([]);
  });
});
