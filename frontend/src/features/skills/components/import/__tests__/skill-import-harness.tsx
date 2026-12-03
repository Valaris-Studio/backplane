// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { useState } from "react";
import { toast } from "sonner";
import { vi } from "vitest";
import {
  renderWithProviders,
  screen,
  waitFor,
  within,
  userEvent,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { useSkills } from "@/features/skills/api/use-skills";
import { SkillImportDialog } from "@/features/skills/components/import/SkillImportDialog";

// Shared fixtures for the SkillImportDialog suites. The role mock and the
// sonner mock stay in each test file: vi.mock is hoisted per file.
//
// Pinned shapes the implementer must match:
//   dialog            role="dialog"; on step 1 it is named "Import a skill"
//   step indicator    the house WizardSteps: a list whose items read
//                     "1Source", "2Pick a skill", "3Review", a finished step
//                     losing its number to the check mark
//   suggested sources role="list" named "Suggested sources", one listitem per
//                     source holding its texts and a "Browse" button
//   candidate card    role="button" with aria-pressed, named by its title
//   step heading      role="heading", focused when its step shows

type User = ReturnType<typeof userEvent.setup>;

export const SLUG = "acme";
const WORKSPACE_URL = "/api/workspaces/" + SLUG;
const SKILLS_URL = WORKSPACE_URL + "/skills";

export const REPOSITORY = "anthropics/skills";
export const COMMIT = "e4bb5d960d87126ff3b3a8af1a104b7db67560ba";
export const COMMIT_SHORT = "e4bb5d9";
export const PDF_FORMS_PATH = "skills/pdf-forms";
const KB = 1024;
const MB = 1024 * KB;
export const BYTES_148_KB = 148 * KB;

// --- GET /skill-sources (confirmed against the dev backend) -----------------

export interface SourceFixture {
  id: string;
  source: string;
  ref: string | null;
  name: string;
  publisher: string;
  description: string;
  url: string;
  license_spdx: string | null;
  tags: string[];
  skills_count: number | null;
  highlights: { path: string; name: string; description: string }[];
  note: string | null;
}

export const ANTHROPIC_SOURCE: SourceFixture = {
  id: "anthropics-skills",
  source: REPOSITORY,
  ref: null,
  name: "Anthropic Skills",
  publisher: "Anthropic",
  description: "Example skills for documents, spreadsheets and slides.",
  url: "https://github.com/anthropics/skills",
  license_spdx: null,
  tags: ["documents", "office"],
  skills_count: null,
  highlights: [
    {
      path: "skills/docx",
      name: "docx",
      description: "Create, read and edit Word documents.",
    },
    {
      path: "skills/xlsx",
      name: "xlsx",
      description: "Create, read and edit Excel spreadsheets.",
    },
  ],
  note: null,
};

export const SOURCE_NOTE = "Maintained by an individual and may be partial.";

export const PINNED_SOURCE: SourceFixture = {
  id: "acme-playbooks",
  source: "acme-eng/playbooks",
  ref: "v2",
  name: "Acme Playbooks",
  publisher: "Acme Engineering",
  description: "Operational runbooks for on-call teams.",
  url: "https://github.com/acme-eng/playbooks",
  license_spdx: "MIT",
  tags: ["operations"],
  skills_count: 4,
  highlights: [],
  note: SOURCE_NOTE,
};

// --- POST /skills/import answers ---------------------------------------------

export interface CandidateFixture {
  path: string;
  name: string | null;
  description: string | null;
  files: number;
  bytes: number;
  warning: string | null;
}

export function candidate(
  path: string,
  overrides: Partial<CandidateFixture> = {},
): CandidateFixture {
  const folder = path.split("/").at(-1) ?? path;
  return {
    path,
    name: folder,
    description: "Guidance for " + folder,
    files: 3,
    bytes: 2 * KB,
    warning: null,
    ...overrides,
  };
}

export const PDF_FORMS = candidate(PDF_FORMS_PATH, {
  description: "Fill and extract PDF forms.",
  files: 12,
  bytes: BYTES_148_KB,
});
export const DOCX_EDITOR = candidate("skills/docx-editor", {
  description: "Create and edit Word documents.",
});
export const SLIDE_DECKS = candidate("skills/slide-decks", {
  description: "Build presentation decks.",
});

/** Candidates past the first 30 come back unread: no name, no description. */
export function unreadCandidate(path: string): CandidateFixture {
  return candidate(path, { name: null, description: null });
}

export interface ReceiptFixture {
  status: "created" | "new_version" | "unchanged";
  skill: { slug: string; name: string };
  version: number;
  commit: string;
  tree_sha: string;
  files: number;
  bytes: number;
  binary_files: number;
  incomplete: boolean;
  excluded: {
    path: string;
    size: number;
    reason: "over_file_limit" | "excluded_by_caller";
    role: "icon" | "content";
  }[];
  license: { declared: string | null; files: string[]; repo_spdx: string | null };
  warnings: string[];
  outbound_urls: string[];
  outbound_urls_total: number;
  shell_commands: string[];
  shell_commands_total: number;
  diff_from_version: number | null;
}

export function receipt(overrides: Partial<ReceiptFixture> = {}): ReceiptFixture {
  return {
    status: "created",
    skill: { slug: "pdf-forms", name: "PDF Forms" },
    version: 1,
    commit: COMMIT,
    tree_sha: "9c1f0e7d4b2a6c8e0f1a3b5d7e9f2c4a6b8d0e1f",
    files: 12,
    bytes: BYTES_148_KB,
    binary_files: 0,
    incomplete: false,
    excluded: [],
    license: { declared: null, files: [], repo_spdx: null },
    warnings: [],
    outbound_urls: [],
    outbound_urls_total: 0,
    shell_commands: [],
    shell_commands_total: 0,
    diff_from_version: null,
    ...overrides,
  };
}

export interface ImportAnswer {
  status: number;
  body: unknown;
}
type ImportBody = Record<string, unknown>;
type ImportResponder =
  | ImportAnswer
  | "network-failure"
  | ((body: ImportBody) => ImportAnswer | Promise<ImportAnswer>);

/** A listing answers 200 (confirmed on the dev backend). */
export function listed(
  candidates: CandidateFixture[],
  candidatesTotal = candidates.length,
): ImportAnswer {
  return {
    status: 200,
    body: { commit: COMMIT, candidates, candidates_total: candidatesTotal },
  };
}

/** A landed draft answers 201; an unchanged upstream answers 200. */
export function landed(landedReceipt: ReceiptFixture = receipt()): ImportAnswer {
  return {
    status: landedReceipt.status === "unchanged" ? 200 : 201,
    body: landedReceipt,
  };
}

/** The error envelope every refusal uses (confirmed on the dev backend). */
export function refused(
  status: number,
  errorCode: string,
  detail: string,
  context: unknown = null,
): ImportAnswer {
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

// --- workspace stub -----------------------------------------------------------

interface WorkspaceSkill {
  slug: string;
  name: string;
  origin: string | null;
  latest_published_version: number | null;
}

interface StubOptions {
  /** Answers to POST /skills/import, in order; the last one repeats. */
  imports?: ImportResponder[];
  sources?: SourceFixture[];
  skills?: WorkspaceSkill[];
  policy?: "reviewed" | "trusted_team";
  /** Status of DELETE /skills/{slug}/versions/{n}. */
  discardStatus?: 204 | 404 | 409;
}

function skillRead(skill: WorkspaceSkill) {
  return {
    id: "skill-" + skill.slug,
    description: "",
    archived_at: null,
    updated_at: "2026-11-20T10:00:00Z",
    toolsets: [],
    latest_version_status:
      skill.latest_published_version === null ? "draft" : "published",
    has_pending_proposal: false,
    ...skill,
  };
}

export function stubWorkspace({
  imports = [listed([PDF_FORMS, DOCX_EDITOR, SLIDE_DECKS])],
  sources = [],
  skills = [],
  policy = "reviewed",
  discardStatus = 204,
}: StubOptions = {}) {
  const observed = {
    importBodies: [] as ImportBody[],
    skillListFetches: 0,
    publishPosts: [] as string[],
    discardDeletes: [] as string[],
    diffRequests: [] as string[],
  };
  let liveSkills = [...skills];

  server.use(
    http.get(WORKSPACE_URL + "/config", () =>
      HttpResponse.json({ skills_policy: policy }),
    ),
    http.get(WORKSPACE_URL + "/skill-sources", () =>
      HttpResponse.json({
        import_enabled: true,
        limits: {
          max_files: 128,
          max_bundle_bytes: 8 * MB,
          max_file_bytes: 512 * KB,
        },
        sources,
      }),
    ),
    http.get(SKILLS_URL, () => {
      observed.skillListFetches += 1;
      return HttpResponse.json({
        skills: liveSkills.map(skillRead),
        count: liveSkills.length,
      });
    }),
    http.post(SKILLS_URL + "/import", async ({ request }) => {
      const body = (await request.json()) as ImportBody;
      const responder =
        imports[Math.min(observed.importBodies.length, imports.length - 1)];
      observed.importBodies.push(body);
      if (responder === undefined || responder === "network-failure") {
        return HttpResponse.error();
      }
      const answer =
        typeof responder === "function" ? await responder(body) : responder;
      const landedReceipt = answer.body as Partial<ReceiptFixture>;
      if (answer.status === 201 && landedReceipt.skill) {
        const landedSkill = landedReceipt.skill;
        const stored = liveSkills.find(
          (skill) => skill.slug === landedSkill.slug,
        );
        liveSkills = [
          ...liveSkills.filter((skill) => skill.slug !== landedSkill.slug),
          { origin: null, latest_published_version: null, ...stored, ...landedSkill },
        ];
      }
      return HttpResponse.json(answer.body as object, { status: answer.status });
    }),
    http.delete(SKILLS_URL + "/:skillSlug/versions/:n", ({ params }) => {
      observed.discardDeletes.push(params.skillSlug + "@" + params.n);
      if (discardStatus === 404) {
        return HttpResponse.json(
          {
            detail: "Skill not found",
            error_code: "not_found",
            error_params: {},
            context: null,
          },
          { status: 404 },
        );
      }
      if (discardStatus === 409) {
        return HttpResponse.json(
          {
            detail: "Only a draft can be discarded",
            error_code: "skill_version_not_draft",
            error_params: {},
            context: null,
          },
          { status: 409 },
        );
      }
      liveSkills = liveSkills.filter((skill) => skill.slug !== params.skillSlug);
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(SKILLS_URL + "/:skillSlug/versions/:n/publish", ({ params }) => {
      observed.publishPosts.push(params.skillSlug + "@" + params.n);
      return HttpResponse.json({
        id: "ver-" + params.n,
        version: Number(params.n),
        status: "published",
        content_hash: "hash-" + params.n,
        created_at: "2026-11-20T10:00:00Z",
        reason: null,
        provenance: null,
        lint_warnings: [],
      });
    }),
    http.get(SKILLS_URL + "/:skillSlug/diff", ({ request, params }) => {
      const query = new URL(request.url).searchParams;
      const fromVersion = Number(query.get("from_version"));
      const toVersion = Number(query.get("to_version"));
      observed.diffRequests.push(
        params.skillSlug + ":" + fromVersion + "->" + toVersion,
      );
      return HttpResponse.json({
        from_version: fromVersion,
        to_version: toVersion,
        files: [
          {
            path: "SKILL.md",
            change: "modified",
            before: "Fill the form by hand.",
            after: "Fill the form with the helper script.",
            before_executable: false,
            after_executable: false,
          },
        ],
      });
    }),
  );
  return observed;
}

/** The fields a request carries, ignoring ones sent as null. */
export function sentFields(body: ImportBody | undefined): ImportBody {
  return Object.fromEntries(
    Object.entries(body ?? {}).filter(([, value]) => value !== null),
  );
}

/**
 * The source a request names as one string. `owner/repo@ref` may travel whole
 * in `source` or split across `source` and `ref`: the backend takes both.
 */
export function namedSource(body: ImportBody | undefined): string {
  const ref = typeof body?.ref === "string" ? "@" + body.ref : "";
  return String(body?.source) + ref;
}

// --- rendering ----------------------------------------------------------------

const SKILLS_PROBE = "skills-probe";

// Stands in for the library's list: it shares the list query the dialog has
// to invalidate after a landing or a discard.
function SkillsListProbe() {
  const { data } = useSkills(SLUG);
  return (
    <span data-testid={SKILLS_PROBE}>
      {(data?.skills ?? []).map((skill) => skill.slug).join(",")}
    </span>
  );
}

export function listedSkillSlugs() {
  return screen.getByTestId(SKILLS_PROBE).textContent;
}

interface DialogHostProps {
  initialSource?: { source: string; ref: string | null } | null;
  onImported: (skillSlug: string) => void;
  onOpenChange: (open: boolean) => void;
}

export const REOPEN_BUTTON = "Reopen import";

// Owns `open` the way the page does, so closing really unmounts the content.
function DialogHost({ initialSource, onImported, onOpenChange }: DialogHostProps) {
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        {REOPEN_BUTTON}
      </button>
      <SkillImportDialog
        workspaceSlug={SLUG}
        open={open}
        onOpenChange={(next: boolean) => {
          onOpenChange(next);
          setOpen(next);
        }}
        initialSource={initialSource}
        onImported={onImported}
      />
      <SkillsListProbe />
    </>
  );
}

export function renderImportDialog(
  initialSource?: DialogHostProps["initialSource"],
) {
  const onImported = vi.fn<(skillSlug: string) => void>();
  const onOpenChange = vi.fn<(open: boolean) => void>();
  renderWithProviders(
    <DialogHost
      initialSource={initialSource}
      onImported={onImported}
      onOpenChange={onOpenChange}
    />,
  );
  return { onImported, onOpenChange, user: userEvent.setup() };
}

// --- queries ------------------------------------------------------------------

export const COPY = {
  title: "Import a skill",
  intro:
    "A skill is imported as an unpublished draft. Nothing reaches an agent until someone publishes it.",
  sourceLabel: "GitHub repository",
  findSkills: "Find skills",
  importThisSkill: "Import this skill",
  suggested: "Suggested sources",
  importAsDraft: "Import as draft",
  back: "Back",
  publish: "Publish",
  keepDraft: "Keep as draft",
  discard: "Discard draft",
  discardTitle: "Discard this draft?",
  createdTitle: "Imported as a draft",
  tryAgain: /^Try again/,
} as const;

export function importDialog() {
  return screen.getByRole("dialog");
}

export function inDialog() {
  return within(importDialog());
}

export async function findStepOne() {
  return screen.findByRole("dialog", { name: COPY.title });
}

export function sourceBox() {
  return inDialog().getByRole("textbox", { name: COPY.sourceLabel });
}

export function dialogButton(name: string | RegExp) {
  return inDialog().getByRole("button", { name });
}

export function queryDialogButton(name: string | RegExp) {
  return inDialog().queryByRole("button", { name });
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function candidateCard(title: string) {
  return inDialog().getByRole("button", {
    name: new RegExp(escapeRegExp(title)),
  });
}

export function queryCandidateCard(title: string) {
  return inDialog().queryByRole("button", {
    name: new RegExp(escapeRegExp(title)),
  });
}

export function stepTwoHeading(source = REPOSITORY) {
  return inDialog().findByRole("heading", {
    name: new RegExp(escapeRegExp(source + " at " + COMMIT_SHORT)),
  });
}

/** What each step marker reads: a finished step shows a check, not a number. */
export function stepMarkers() {
  const indicator = inDialog()
    .getAllByRole("list")
    .find((list) => (list.textContent ?? "").includes("Pick a skill"));
  if (!indicator) throw new Error("the dialog shows no step indicator");
  return within(indicator)
    .getAllByRole("listitem")
    .map((item) => (item.textContent ?? "").replace("→", "").trim());
}

/** Opens every collapsed row, so a section reads the same open or closed. */
export async function expandAllRows(user: User) {
  for (let pass = 0; pass < 10; pass += 1) {
    const collapsed = inDialog()
      .queryAllByRole("button", { expanded: false })
      .at(0);
    if (!collapsed) return;
    await user.click(collapsed);
  }
}

export function toastTexts() {
  const spies = [toast, toast.success, toast.message, toast.info].filter(
    (spy) => vi.isMockFunction(spy),
  );
  return spies.flatMap((spy) =>
    vi.mocked(spy).mock.calls.map((call) => String(call[0])),
  );
}

// --- flows --------------------------------------------------------------------

export async function listRepository(user: User, text = REPOSITORY) {
  await findStepOne();
  await user.type(sourceBox(), text);
  await user.click(dialogButton(COPY.findSkills));
}

export async function chooseCandidate(user: User, title = "pdf-forms") {
  await stepTwoHeading();
  await user.click(candidateCard(title));
  await user.click(dialogButton(COPY.importAsDraft));
}

/** Lists the repository, imports pdf-forms and waits for the review step. */
export async function reachReview(user: User, title: string = COPY.createdTitle) {
  await listRepository(user);
  await chooseCandidate(user);
  return inDialog().findByRole("heading", { name: title });
}

export async function waitForImportCount(
  observed: { importBodies: unknown[] },
  count: number,
) {
  await waitFor(() => expect(observed.importBodies).toHaveLength(count));
}
