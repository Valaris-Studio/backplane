// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders, userEvent, waitFor } from "@/test/test-utils";

// "Get update as draft" (design spec 5.3) reaches the dialog through the
// page, like every other entry point: the library reports an import request
// and the page opens the dialog with it as `initialSource`. A request that
// names a `path` is a whole import already: the dialog sends it at once,
// lists nothing, and opens on the review (step 3) with the changes since the
// version the source last landed as. Refusals use the dialog's own strips.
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
  COPY,
  PDF_FORMS_PATH,
  REPOSITORY,
  SLUG,
  dialogButton,
  inDialog,
  landed,
  namedSource,
  receipt,
  refused,
  sentFields,
  stepMarkers,
  stubWorkspace,
} from "./skill-import-harness";

const PUBLISHED_PDF_FORMS = {
  slug: "pdf-forms",
  name: "PDF Forms",
  origin: "github:anthropics/skills/skills/pdf-forms",
  latest_published_version: 1,
};
const NEW_DRAFT = receipt({
  status: "new_version",
  version: 2,
  diff_from_version: 1,
});
const NEW_DRAFT_TITLE = "New draft from the source";

const UPDATE_REQUEST = {
  source: REPOSITORY,
  ref: null,
  path: PDF_FORMS_PATH,
} satisfies SkillImportRequest;

beforeEach(() => {
  roleState.current = "admin";
  vi.clearAllMocks();
});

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

describe("SkillImportDialog opened with a skill's path", () => {
  it("imports that skill at once, without listing the repository", async () => {
    const observed = stubWorkspace({
      imports: [landed(NEW_DRAFT)],
      skills: [PUBLISHED_PDF_FORMS],
    });
    openWith(UPDATE_REQUEST);

    expect(
      await inDialog().findByRole("heading", { name: NEW_DRAFT_TITLE }),
    ).toBeInTheDocument();
    await new Promise((settle) => setTimeout(settle, 80));

    expect(observed.importBodies.map(sentFields)).toEqual([
      { source: REPOSITORY, path: PDF_FORMS_PATH },
    ]);
  });

  it("opens on the review step, with the changes since the published version", async () => {
    const observed = stubWorkspace({
      imports: [landed(NEW_DRAFT)],
      skills: [PUBLISHED_PDF_FORMS],
    });
    openWith(UPDATE_REQUEST);

    await inDialog().findByRole("heading", { name: NEW_DRAFT_TITLE });

    expect(stepMarkers()).toEqual(["Source", "Pick a skill", "3Review"]);
    expect(
      inDialog().getByText(
        "Version 2 of PDF Forms holds the source as it is at e4bb5d9. Version 1 stays published until you publish this one.",
      ),
    ).toBeInTheDocument();
    expect(
      await inDialog().findByText("Changes since version 1"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(observed.diffRequests).toEqual(["pdf-forms:1->2"]),
    );
    // Nothing reaches an agent until someone publishes.
    expect(observed.publishPosts).toEqual([]);
  });

  it("sends the branch or tag the skill follows", async () => {
    const observed = stubWorkspace({
      imports: [landed(NEW_DRAFT)],
      skills: [PUBLISHED_PDF_FORMS],
    });
    openWith({ ...UPDATE_REQUEST, ref: "v2" });

    await inDialog().findByRole("heading", { name: NEW_DRAFT_TITLE });

    expect(observed.importBodies).toHaveLength(1);
    expect(namedSource(observed.importBodies[0])).toBe(REPOSITORY + "@v2");
    expect(observed.importBodies[0]?.path).toBe(PDF_FORMS_PATH);
  });

  it("leaves out the files the request names", async () => {
    const observed = stubWorkspace({
      imports: [landed(NEW_DRAFT)],
      skills: [PUBLISHED_PDF_FORMS],
    });
    openWith({ ...UPDATE_REQUEST, exclude: ["assets/form-samples.zip"] });

    await inDialog().findByRole("heading", { name: NEW_DRAFT_TITLE });

    expect(sentFields(observed.importBodies[0])).toEqual({
      source: REPOSITORY,
      path: PDF_FORMS_PATH,
      exclude: ["assets/form-samples.zip"],
    });
  });

  it("says so when the source holds nothing new", async () => {
    const observed = stubWorkspace({
      imports: [
        landed(receipt({ status: "unchanged", version: 1, diff_from_version: null })),
      ],
      skills: [PUBLISHED_PDF_FORMS],
    });
    openWith(UPDATE_REQUEST);

    expect(
      await inDialog().findByRole("heading", { name: "Already up to date" }),
    ).toBeInTheDocument();
    expect(observed.importBodies).toHaveLength(1);
    expect(observed.diffRequests).toEqual([]);
  });

  it("shows a refusal in the dialog and sends the same import again on Try again", async () => {
    const observed = stubWorkspace({
      imports: [
        refused(504, "source_timeout", "GitHub did not answer in time"),
        landed(NEW_DRAFT),
      ],
      skills: [PUBLISHED_PDF_FORMS],
    });
    const user = openWith(UPDATE_REQUEST);

    expect(
      await inDialog().findByText("GitHub did not answer in time. Try again."),
    ).toBeInTheDocument();
    await user.click(dialogButton(COPY.tryAgain));

    await inDialog().findByRole("heading", { name: NEW_DRAFT_TITLE });
    expect(observed.importBodies.map(sentFields)).toEqual([
      { source: REPOSITORY, path: PDF_FORMS_PATH },
      { source: REPOSITORY, path: PDF_FORMS_PATH },
    ]);
  });

  it("still waits on step 1 for a request without a path", async () => {
    const observed = stubWorkspace({ skills: [PUBLISHED_PDF_FORMS] });
    openWith({ source: REPOSITORY, ref: null });

    expect(
      await inDialog().findByRole("textbox", { name: COPY.sourceLabel }),
    ).toHaveValue(REPOSITORY);
    await new Promise((settle) => setTimeout(settle, 80));

    expect(observed.importBodies).toEqual([]);
  });
});
