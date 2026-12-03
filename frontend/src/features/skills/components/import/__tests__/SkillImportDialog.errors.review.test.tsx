// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, userEvent, within } from "@/test/test-utils";

// Review of the skills frontend, M3 and three Lows of the import dialog.
//   M3   a refusal the dialog has no copy for no longer says "Please try
//        again" when trying again cannot work: a 4xx shows the server's own
//        sentence (written for people), else the generic line; the codes the
//        backend added later get their own copy; and "Get update as draft"
//        no longer dead-ends on a file left out last time that is gone now.
//   L9   a source holding one skill says "1 skill".
//   L14  every suggested source's Browse button says which source it browses.
//   L16  the step indicator marks the current step for assistive technology.
vi.mock("@/hooks/useWorkspaceAdmin", async () =>
  (await import("./import-role-state")).workspaceAdminMock,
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

import { SkillImportDialog } from "@/features/skills/components/import/SkillImportDialog";
import type { SkillImportRequest } from "@/types/skill";
import { roleState } from "./import-role-state";
import {
  ANTHROPIC_SOURCE,
  COPY,
  DOCX_EDITOR,
  PDF_FORMS,
  PDF_FORMS_PATH,
  PINNED_SOURCE,
  REPOSITORY,
  SLUG,
  chooseCandidate,
  dialogButton,
  findStepOne,
  inDialog,
  landed,
  listRepository,
  listed,
  queryDialogButton,
  receipt,
  refused,
  renderImportDialog,
  sentFields,
  stepMarkers,
  stubWorkspace,
  waitForImportCount,
  type ImportAnswer,
  type SourceFixture,
} from "./skill-import-harness";

const LISTING = listed([PDF_FORMS, DOCX_EDITOR]);
const IMPORT_PDF_FORMS = { source: REPOSITORY, path: PDF_FORMS_PATH };
const GENERIC = "Something went wrong. Please try again.";

beforeEach(() => {
  roleState.current = "admin";
  vi.clearAllMocks();
});

async function importRefused(refusal: ImportAnswer, afterwards: ImportAnswer = landed()) {
  const observed = stubWorkspace({ imports: [LISTING, refusal, afterwards] });
  const rendered = renderImportDialog();
  await listRepository(rendered.user);
  await chooseCandidate(rendered.user);
  await waitForImportCount(observed, 2);
  return { observed, ...rendered };
}

async function listingRefused(refusal: ImportAnswer) {
  const observed = stubWorkspace({ imports: [refusal, LISTING] });
  const rendered = renderImportDialog();
  await listRepository(rendered.user);
  await waitForImportCount(observed, 1);
  return { observed, ...rendered };
}

// --- M3: a refusal the dialog has no copy for ------------------------------------

describe("Import errors review: a 4xx the dialog has no copy for", () => {
  const SERVER_SENTENCE =
    "This skill was not imported from GitHub, so it has no source to update from";

  it("shows the server's own sentence while importing, and no Try again", async () => {
    await importRefused(refused(409, "not_imported", SERVER_SENTENCE));

    expect(await inDialog().findByText(SERVER_SENTENCE)).toBeInTheDocument();
    expect(inDialog().queryByText(GENERIC)).not.toBeInTheDocument();
    expect(queryDialogButton(COPY.tryAgain)).not.toBeInTheDocument();
    expect(stepMarkers().slice(0, 2)).toEqual(["Source", "2Pick a skill"]);
  });

  it("shows the server's own sentence while listing, and no Try again", async () => {
    const sentence = "Listing is paused for this workspace";
    await listingRefused(refused(422, "listing_paused", sentence));

    expect(await inDialog().findByText(sentence)).toBeInTheDocument();
    expect(queryDialogButton(COPY.tryAgain)).not.toBeInTheDocument();
  });

  it("falls back to the generic line when the server wrote no sentence", async () => {
    // PIN: nothing to show but the generic line, and still no Try again.
    await importRefused({
      status: 422,
      body: {
        detail: [{ loc: ["body", "path"], msg: "field required" }],
        error_code: "request_shape",
        error_params: {},
        context: null,
      },
    });

    expect(await inDialog().findByText(GENERIC)).toBeInTheDocument();
    expect(queryDialogButton(COPY.tryAgain)).not.toBeInTheDocument();
  });

  it("never shows the raw code", async () => {
    await importRefused(refused(409, "not_imported", SERVER_SENTENCE));
    await inDialog().findByText(SERVER_SENTENCE);

    expect(inDialog().queryByText(/not_imported/)).not.toBeInTheDocument();
  });
});

describe("Import errors review: the draft was discarded while the import ran", () => {
  const DISCARDED = refused(
    409,
    "import_draft_discarded",
    "The imported draft was discarded while this import was in flight; import the skill again",
  );

  it("says so in its own words and offers Try again", async () => {
    await importRefused(DISCARDED);

    expect(
      await inDialog().findByText(
        "The draft was discarded while this import was running. Import it again.",
      ),
    ).toBeInTheDocument();
    expect(dialogButton(COPY.tryAgain)).toBeEnabled();
  });

  it("imports the same skill again on Try again", async () => {
    const { observed, user } = await importRefused(DISCARDED);
    await inDialog().findByText(/^The draft was discarded while this import was running\./);

    await user.click(dialogButton(COPY.tryAgain));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[2])).toEqual(IMPORT_PDF_FORMS);
  });
});

// --- M3: "Get update as draft" and a file left out last time that is gone ------

const PUBLISHED_PDF_FORMS = {
  slug: "pdf-forms",
  name: "PDF Forms",
  origin: "github:anthropics/skills/skills/pdf-forms",
  latest_published_version: 1,
};
const NEW_DRAFT = receipt({ status: "new_version", version: 2, diff_from_version: 1 });
const EXCLUDE_GONE =
  "Some files left out of the last import are no longer in the skill:";
const CONTINUE = "Continue the import";

function openWith(initialSource: SkillImportRequest) {
  renderWithProviders(
    <SkillImportDialog
      workspaceSlug={SLUG}
      open
      onOpenChange={vi.fn()}
      initialSource={initialSource}
      onImported={vi.fn()}
    />,
  );
  return userEvent.setup();
}

function staleExclude(unmatched: string[]) {
  return refused(
    422,
    "exclude_matches_no_file",
    "exclude names no file of the skill: " + unmatched.join(", "),
    { unmatched, unmatched_total: unmatched.length },
  );
}

describe("Import errors review: an update whose left-out file is gone upstream", () => {
  it("names the files that are gone instead of the generic line", async () => {
    stubWorkspace({
      imports: [staleExclude(["assets/old-logo.png"]), landed(NEW_DRAFT)],
      skills: [PUBLISHED_PDF_FORMS],
    });
    openWith({
      source: REPOSITORY,
      ref: null,
      path: PDF_FORMS_PATH,
      exclude: ["assets/old-logo.png", "assets/brand-deck.pptx"],
    });

    expect(await inDialog().findByText(EXCLUDE_GONE)).toBeInTheDocument();
    expect(inDialog().getByText("assets/old-logo.png")).toBeInTheDocument();
    expect(inDialog().queryByText(GENERIC)).not.toBeInTheDocument();
    expect(dialogButton(CONTINUE)).toBeEnabled();
  });

  it("continues without the gone files and keeps leaving out the rest", async () => {
    const observed = stubWorkspace({
      imports: [staleExclude(["assets/old-logo.png"]), landed(NEW_DRAFT)],
      skills: [PUBLISHED_PDF_FORMS],
    });
    const user = openWith({
      source: REPOSITORY,
      ref: null,
      path: PDF_FORMS_PATH,
      exclude: ["assets/old-logo.png", "assets/brand-deck.pptx"],
    });
    await inDialog().findByText(EXCLUDE_GONE);

    await user.click(dialogButton(CONTINUE));

    await inDialog().findByRole("heading", { name: "New draft from the source" });
    expect(observed.importBodies.map(sentFields)).toEqual([
      {
        ...IMPORT_PDF_FORMS,
        exclude: ["assets/old-logo.png", "assets/brand-deck.pptx"],
      },
      { ...IMPORT_PDF_FORMS, exclude: ["assets/brand-deck.pptx"] },
    ]);
  });

  it("sends nothing to leave out when every file left out last time is gone", async () => {
    const observed = stubWorkspace({
      imports: [staleExclude(["assets/old-logo.png"]), landed(NEW_DRAFT)],
      skills: [PUBLISHED_PDF_FORMS],
    });
    const user = openWith({
      source: REPOSITORY,
      ref: null,
      path: PDF_FORMS_PATH,
      exclude: ["assets/old-logo.png"],
    });
    await inDialog().findByText(EXCLUDE_GONE);

    await user.click(dialogButton(CONTINUE));

    await inDialog().findByRole("heading", { name: "New draft from the source" });
    const resent = sentFields(observed.importBodies[1]);
    expect(resent.exclude ?? []).toEqual([]);
    expect({ ...resent, exclude: undefined }).toEqual({
      ...IMPORT_PDF_FORMS,
      exclude: undefined,
    });
  });
});

// --- L9, L14: the suggested sources on step 1 ---------------------------------

const ONE_SKILL_SOURCE: SourceFixture = {
  ...PINNED_SOURCE,
  id: "acme-single",
  source: "acme-eng/one-skill",
  ref: null,
  name: "Acme Single",
  skills_count: 1,
  note: null,
};

function suggestedSourceItem(name: string) {
  const list = inDialog().getByRole("list", { name: COPY.suggested });
  const item = within(list)
    .getAllByRole("listitem")
    .find((candidate) => (candidate.textContent ?? "").includes(name));
  if (!item) throw new Error("no suggested source named " + name);
  return item;
}

describe("Import errors review: suggested sources", () => {
  it("counts one skill in the singular", async () => {
    stubWorkspace({ sources: [ONE_SKILL_SOURCE, PINNED_SOURCE] });
    renderImportDialog();
    await findStepOne();

    const single = await inDialog().findByText("Acme Single");
    expect(within(suggestedSourceItem("Acme Single")).getByText("1 skill")).toBeInTheDocument();
    expect(single).toBeInTheDocument();
    expect(
      within(suggestedSourceItem(PINNED_SOURCE.name)).getByText("4 skills"),
    ).toBeInTheDocument();
  });

  it("describes each Browse button with the source it browses", async () => {
    stubWorkspace({ sources: [ANTHROPIC_SOURCE, PINNED_SOURCE] });
    renderImportDialog();
    await findStepOne();
    await inDialog().findByText(ANTHROPIC_SOURCE.name);

    for (const source of [ANTHROPIC_SOURCE, PINNED_SOURCE]) {
      const browse = within(suggestedSourceItem(source.name)).getByRole("button", {
        name: "Browse",
      });
      expect(browse).toHaveAccessibleDescription(
        expect.stringContaining(source.name),
      );
    }
  });
});

// --- L16: the current step ------------------------------------------------------

function stepItems() {
  const indicator = inDialog()
    .getAllByRole("list")
    .find((list) => (list.textContent ?? "").includes("Pick a skill"));
  if (!indicator) throw new Error("the dialog shows no step indicator");
  return within(indicator).getAllByRole("listitem");
}

describe("Import errors review: the step indicator", () => {
  it("marks the current step, and only that one, as the current step", async () => {
    stubWorkspace();
    const { user } = renderImportDialog();
    await findStepOne();

    expect(stepItems().map((item) => item.getAttribute("aria-current"))).toEqual([
      "step",
      null,
      null,
    ]);

    await listRepository(user);
    await inDialog().findByRole("button", { name: /pdf-forms/ });

    expect(stepItems().map((item) => item.getAttribute("aria-current"))).toEqual([
      null,
      "step",
      null,
    ]);
  });
});
