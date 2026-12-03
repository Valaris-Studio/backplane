// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { screen, within } from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import {
  SKILLS_URL,
  skillFixture,
  stubLibrary,
  type SkillFixture,
} from "./skills-library-harness";

// Fixtures for the origin block and the on-demand update check of an imported
// skill (design spec sections 5 and 7.2). Shapes are the ones the dev backend
// answers for GET /skills/{slug} (`source`, `upstream_check`) and
// POST /skills/{slug}/upstream-check, confirmed with curl on 2026-11-29.
//
// The role mock stays in each test file (vi.mock is hoisted per file); they
// all load `../import/__tests__/import-role-state`.

export const REPOSITORY = "anthropics/skills";
export const SKILL_FOLDER = "skills/brand-guidelines";
export const IMPORTED_COMMIT = "e4bb5d960d87126ff3b3a8af1a104b7db67560ba";
export const IMPORTED_COMMIT_SHORT = "e4bb5d9";
export const IMPORTED_TREE = "1dc8bd3584b80568edae7da16382363e24ecf0f0";
export const UPSTREAM_COMMIT = "7c1d2e3f4a5b6c7d8e9f0a1b2c3d4e5f6a7b8c9d";
export const UPSTREAM_TREE = "0a9b8c7d6e5f4a3b2c1d0e9f8a7b6c5d4e3f2a1b";
export const SOURCE_URL =
  "https://github.com/anthropics/skills/tree/" +
  IMPORTED_COMMIT +
  "/" +
  SKILL_FOLDER;

export const BRAND_GUIDELINES = skillFixture({
  slug: "brand-guidelines",
  name: "Brand Guidelines",
  description: "Apply the house colours and type to any artifact",
  latest_published_version: 1,
  // Built by the backend as "github:{owner}/{repo}/{folder}", lowercased.
  origin: "github:" + REPOSITORY + "/" + SKILL_FOLDER,
  latest_version_status: "published",
  has_pending_proposal: false,
});

export interface ExcludedFileFixture {
  path: string;
  size: number;
  reason: "over_file_limit" | "excluded_by_caller";
  role: "icon" | "content";
}

/** `source` of a skill read: the provenance of its newest imported version. */
export interface ImportedSourceFixture {
  source: string;
  source_url: string;
  ref: string | null;
  ref_kind: "default_branch" | "named_ref" | "commit";
  commit: string;
  // The path of SKILL.md in the repository, not of the folder.
  skill_path: string;
  tree_sha: string;
  license: { declared: string | null; files: string[]; repo_spdx: string | null };
  imported_at: string;
  incomplete: boolean;
  excluded: ExcludedFileFixture[];
  version: number;
}

export function importedSource(
  overrides: Partial<ImportedSourceFixture> = {},
): ImportedSourceFixture {
  return {
    source: REPOSITORY,
    source_url: SOURCE_URL,
    ref: null,
    ref_kind: "default_branch",
    commit: IMPORTED_COMMIT,
    skill_path: SKILL_FOLDER + "/SKILL.md",
    tree_sha: IMPORTED_TREE,
    license: { declared: null, files: [], repo_spdx: null },
    imported_at: "2026-11-12T12:00:00+00:00",
    incomplete: false,
    excluded: [],
    version: 1,
    ...overrides,
  };
}

export interface UpstreamCheckFixture {
  result: "up_to_date" | "update_available" | "source_gone";
  checked_at: string;
  checked_by: { user_id: string; user_name: string };
  imported: { commit: string; tree_sha: string; version: number };
  upstream: { commit: string; tree_sha: string } | null;
  gone_reason:
    | "source_not_found_or_private"
    | "source_ref_not_found"
    | "skill_not_found_at_path"
    | null;
  candidates: string[];
}

export function upstreamCheck(
  overrides: Partial<UpstreamCheckFixture> = {},
): UpstreamCheckFixture {
  return {
    result: "up_to_date",
    checked_at: "2026-11-29T11:55:00+00:00",
    checked_by: { user_id: "user-dana", user_name: "Dana" },
    imported: { commit: IMPORTED_COMMIT, tree_sha: IMPORTED_TREE, version: 1 },
    upstream: { commit: IMPORTED_COMMIT, tree_sha: IMPORTED_TREE },
    gone_reason: null,
    candidates: [],
    ...overrides,
  };
}

export function updateAvailable(
  overrides: Partial<UpstreamCheckFixture> = {},
): UpstreamCheckFixture {
  return upstreamCheck({
    result: "update_available",
    upstream: { commit: UPSTREAM_COMMIT, tree_sha: UPSTREAM_TREE },
    ...overrides,
  });
}

export function sourceGone(
  goneReason: NonNullable<UpstreamCheckFixture["gone_reason"]>,
  candidates: string[] = [],
): UpstreamCheckFixture {
  return upstreamCheck({
    result: "source_gone",
    upstream: null,
    gone_reason: goneReason,
    candidates,
  });
}

export interface CheckAnswer {
  status: number;
  body: unknown;
}

export type CheckResponder =
  | CheckAnswer
  | (() => CheckAnswer | Promise<CheckAnswer>);

export function checked(check: UpstreamCheckFixture): CheckAnswer {
  return { status: 200, body: check };
}

/** The error envelope every refusal uses (confirmed on the dev backend). */
export function checkRefused(
  status: number,
  errorCode: string,
  detail: string,
  context: unknown = null,
): CheckAnswer {
  return {
    status,
    body: { detail, error_code: errorCode, error_params: {}, context },
  };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

interface VersionFixture {
  version: number;
  status: string;
}

interface OriginLibraryOptions {
  /** The skill the tests open. Listed first. */
  skill?: SkillFixture;
  /** Further list rows, never imported. */
  others?: SkillFixture[];
  source?: ImportedSourceFixture | null;
  stored?: UpstreamCheckFixture | null;
  versions?: VersionFixture[];
  /** Answers to POST .../upstream-check, in order; the last one repeats. */
  checks?: CheckResponder[];
  importEnabled?: boolean;
  policy?: "reviewed" | "trusted_team";
}

/**
 * The library's REST surface with one imported skill whose read carries
 * `source` and `upstream_check`. A successful check is stored on the skill,
 * as the backend does, so a re-read after the check agrees with it.
 */
export function stubOriginLibrary({
  skill = BRAND_GUIDELINES,
  others = [],
  source = importedSource(),
  stored = null,
  versions,
  checks = [checked(upstreamCheck())],
  importEnabled = true,
  policy = "reviewed",
}: OriginLibraryOptions = {}) {
  const skillVersions: VersionFixture[] =
    versions ??
    (skill.latest_published_version === null
      ? [{ version: 1, status: "draft" }]
      : [{ version: skill.latest_published_version, status: "published" }]);
  const library = stubLibrary({
    skills: [skill, ...others],
    entries: [],
    // A sources route that answers, so `import_enabled` is what decides.
    sources: [],
    importEnabled,
    policy,
    versionsBySlug: { [skill.slug]: skillVersions },
  });
  const observed = {
    ...library,
    checkBodies: [] as string[],
    importBodies: [] as unknown[],
  };
  let storedCheck = stored;

  server.use(
    http.get(SKILLS_URL + "/" + skill.slug, () =>
      HttpResponse.json({
        ...skill,
        created_at: "2026-11-12T12:00:00+00:00",
        versions: skillVersions.map((version) => ({
          ...version,
          id: "ver-" + version.version,
          content_hash: "hash-" + version.version,
          created_at: "2026-11-12T12:00:00+00:00",
        })),
        lint_warnings: [],
        source,
        upstream_check: storedCheck,
      }),
    ),
    http.post(SKILLS_URL + "/" + skill.slug + "/upstream-check", async ({
      request,
    }) => {
      const responder =
        checks[Math.min(observed.checkBodies.length, checks.length - 1)];
      observed.checkBodies.push(await request.text());
      if (responder === undefined) return HttpResponse.error();
      const answer =
        typeof responder === "function" ? await responder() : responder;
      if (answer.status === 200) {
        storedCheck = answer.body as UpstreamCheckFixture;
      }
      return HttpResponse.json(answer.body as object, {
        status: answer.status,
      });
    }),
    // The detail pane must never import by itself: it hands the request to
    // whoever owns the import dialog.
    http.post(SKILLS_URL + "/import", async ({ request }) => {
      observed.importBodies.push(await request.json());
      return HttpResponse.json(
        { detail: "unexpected", error_code: "unexpected", context: null },
        { status: 500 },
      );
    }),
  );
  return observed;
}

// --- queries ------------------------------------------------------------------

export const ORIGIN_REGION = "Origin";

export function findOriginRegion() {
  return screen.findByRole("region", { name: ORIGIN_REGION });
}

export function queryOriginRegion() {
  return screen.queryByRole("region", { name: ORIGIN_REGION });
}

/** Text as a reader gets it: one line, however the markup splits it. */
export function readableText(element: HTMLElement): string {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

export function originButton(region: HTMLElement, name: string | RegExp) {
  return within(region).getByRole("button", { name });
}

export function queryOriginButton(region: HTMLElement, name: string | RegExp) {
  return within(region).queryByRole("button", { name });
}

// Every button the update check can offer, by the names spec 5.2 gives them.
export const CHECK_BUTTONS = {
  check: /^Check for updates/,
  again: /^Check again/,
  getUpdate: /^Get update as draft/,
} as const;

export function updateButtons(region: HTMLElement) {
  return Object.values(CHECK_BUTTONS).flatMap((name) =>
    within(region).queryAllByRole("button", { name }),
  );
}

/** Lets a request that would fire on its own reach the stub before asserting
 * that none did. */
export function settle(ms = 120) {
  return new Promise((done) => setTimeout(done, ms));
}
