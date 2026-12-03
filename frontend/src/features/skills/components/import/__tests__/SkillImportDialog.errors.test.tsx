// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { waitFor } from "@/test/test-utils";

// Every refusal the import route can answer, with the copy the dialog shows
// for it and the way forward it offers. Codes, statuses and context shapes
// are the backend's (import_service.py, skill_service.py).
vi.mock("@/hooks/useWorkspaceAdmin", async () =>
  (await import("./import-role-state")).workspaceAdminMock,
);

import { roleState } from "./import-role-state";
import {
  COPY,
  DOCX_EDITOR,
  PDF_FORMS,
  PDF_FORMS_PATH,
  REPOSITORY,
  chooseCandidate,
  dialogButton,
  inDialog,
  landed,
  listRepository,
  listed,
  queryDialogButton,
  refused,
  renderImportDialog,
  sentFields,
  sourceBox,
  stepMarkers,
  stepTwoHeading,
  stubWorkspace,
  waitForImportCount,
  type ImportAnswer,
} from "./skill-import-harness";

const KB = 1024;
const MB = 1024 * KB;
const LISTING = listed([PDF_FORMS, DOCX_EDITOR]);
const IMPORT_PDF_FORMS = { source: REPOSITORY, path: PDF_FORMS_PATH };

beforeEach(() => {
  roleState.current = "admin";
});

/** Step 1: the listing itself is refused. */
async function listingRefused(refusal: ImportAnswer | "network-failure", typed = REPOSITORY) {
  const observed = stubWorkspace({ imports: [refusal, LISTING] });
  const rendered = renderImportDialog();
  await listRepository(rendered.user, typed);
  await waitForImportCount(observed, 1);
  return { observed, ...rendered };
}

/** Step 2: the listing works and the import of pdf-forms is refused. */
async function importRefused(
  refusal: ImportAnswer | "network-failure",
  afterwards: ImportAnswer = landed(),
) {
  const observed = stubWorkspace({ imports: [LISTING, refusal, afterwards] });
  const rendered = renderImportDialog();
  await listRepository(rendered.user);
  await chooseCandidate(rendered.user);
  await waitForImportCount(observed, 2);
  return { observed, ...rendered };
}

function expectStillOnStepOne() {
  expect(stepMarkers()[0]).toBe("1Source");
  expect(sourceBox()).toBeInTheDocument();
}

function expectStillOnStepTwo() {
  expect(stepMarkers().slice(0, 2)).toEqual(["Source", "2Pick a skill"]);
}

describe("SkillImportDialog errors: the source is refused (step 1, inline)", () => {
  it.each([
    [
      "the text is not a repository",
      refused(422, "invalid_import_source", "The source must be owner/repo, owner/repo@ref or a github.com URL"),
      REPOSITORY,
      "That is not a GitHub repository. Use owner/repo, owner/repo@ref or a github.com link.",
    ],
    [
      "the link is on another host",
      refused(422, "unsupported_source_host", "Only public repositories on https://github.com can be imported"),
      REPOSITORY,
      "Only repositories on github.com can be imported.",
    ],
    [
      "the repository is private or missing",
      refused(404, "source_not_found_or_private", "anthropics/skills was not found or is private"),
      REPOSITORY,
      "anthropics/skills does not exist or is private. Only public repositories can be imported.",
    ],
    [
      "the ref does not exist",
      refused(404, "source_ref_not_found", "anthropics/skills has no ref release-9"),
      REPOSITORY + "@release-9",
      "anthropics/skills has no branch, tag or commit named release-9.",
    ],
    [
      "the commit is not on the default branch",
      refused(
        422,
        "commit_not_on_default_branch",
        "Commit 3f2a9c1 is not on the default branch of anthropics/skills; name the branch or tag that holds it instead",
      ),
      REPOSITORY + "@3f2a9c1d5e7b9a1c3e5f7a9b1c3d5e7f9a1b3c5d",
      "That commit is not on the default branch of anthropics/skills. Use the branch or tag that holds it instead.",
    ],
    [
      "the repository is too large to list",
      refused(422, "repository_too_large", "The repository tree is too large to list"),
      REPOSITORY,
      "anthropics/skills is too large to list, so skills cannot be imported from it.",
    ],
  ])("when %s, says so under the box and keeps the text", async (_case, refusal, typed, copy) => {
    await listingRefused(refusal, typed);

    expect(await inDialog().findByText(copy)).toBeInTheDocument();
    expectStillOnStepOne();
    expect(sourceBox()).toHaveValue(typed);
    expect(dialogButton(COPY.findSkills)).toBeEnabled();
  });

  it("clears the refusal and lists once the text is fixed", async () => {
    const copy =
      "anthropics/skillz does not exist or is private. Only public repositories can be imported.";
    const { observed, user } = await listingRefused(
      refused(404, "source_not_found_or_private", "not found"),
      "anthropics/skillz",
    );
    await inDialog().findByText(copy);

    await user.clear(sourceBox());
    await user.type(sourceBox(), REPOSITORY);
    await user.click(dialogButton(COPY.findSkills));

    await stepTwoHeading();
    expect(inDialog().queryByText(copy)).not.toBeInTheDocument();
    expect(sentFields(observed.importBodies[1])).toEqual({ source: REPOSITORY });
  });
});

describe("SkillImportDialog errors: GitHub's quota", () => {
  it("says when to try again and holds Try again until then", async () => {
    const resetAt = Math.floor(Date.now() / 1000) + 15 * 60;
    await listingRefused(
      refused(429, "source_rate_limited", "GitHub rate limit reached", {
        reset_at: resetAt,
      }),
    );

    expect(
      await inDialog().findByText(
        /^GitHub is limiting requests from this server\. Try again after .*\d.*\.$/,
      ),
    ).toBeInTheDocument();
    expect(dialogButton(COPY.tryAgain)).toBeDisabled();
    expectStillOnStepOne();
  });

  it("asks for a few minutes when GitHub gave no time, and lets the person try again", async () => {
    const { observed, user } = await listingRefused(
      refused(429, "source_rate_limited", "GitHub rate limit reached", {
        reset_at: null,
      }),
    );

    expect(
      await inDialog().findByText(
        "GitHub is limiting requests from this server. Try again in a few minutes.",
      ),
    ).toBeInTheDocument();

    await user.click(dialogButton(COPY.tryAgain));

    await stepTwoHeading();
    expect(observed.importBodies.map(sentFields)).toEqual([
      { source: REPOSITORY },
      { source: REPOSITORY },
    ]);
  });

  it("shows on step 2 as well, and keeps the person's pick", async () => {
    const { observed, user } = await importRefused(
      refused(429, "source_rate_limited", "GitHub rate limit reached", {
        reset_at: null,
      }),
    );

    expect(
      await inDialog().findByText(
        "GitHub is limiting requests from this server. Try again in a few minutes.",
      ),
    ).toBeInTheDocument();
    expectStillOnStepTwo();

    await user.click(dialogButton(COPY.tryAgain));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[2])).toEqual(IMPORT_PDF_FORMS);
  });
});

describe("SkillImportDialog errors: the per-person import limit", () => {
  it.each([
    [40, "You have made too many import requests. Try again in 40 seconds."],
    [720, "You have made too many import requests. Try again in 12 minutes."],
  ])("says how long to wait for %i seconds and holds Try again", async (retryAfterSeconds, copy) => {
    await listingRefused(
      refused(429, "import_rate_limited", "Too many imports in a short time; try again later", {
        retry_after_seconds: retryAfterSeconds,
      }),
    );

    expect(await inDialog().findByText(copy)).toBeInTheDocument();
    expect(dialogButton(COPY.tryAgain)).toBeDisabled();
    expectStillOnStepOne();
  });

  it("frees Try again once the wait is over, and resends the same request", async () => {
    const { observed, user } = await listingRefused(
      refused(429, "import_rate_limited", "Too many imports in a short time; try again later", {
        retry_after_seconds: 1,
      }),
    );
    await inDialog().findByText(/^You have made too many import requests\./);
    expect(dialogButton(COPY.tryAgain)).toBeDisabled();

    await waitFor(() => expect(dialogButton(COPY.tryAgain)).toBeEnabled(), {
      timeout: 4000,
    });
    await user.click(dialogButton(COPY.tryAgain));

    await stepTwoHeading();
    expect(observed.importBodies.map(sentFields)).toEqual([
      { source: REPOSITORY },
      { source: REPOSITORY },
    ]);
  });
});

describe("SkillImportDialog errors: GitHub is slow, away or unreachable", () => {
  it.each([
    [
      "GitHub did not answer in time",
      refused(504, "source_timeout", "GitHub did not answer in time"),
      "GitHub did not answer in time. Try again.",
    ],
    [
      "GitHub could not be read",
      refused(502, "source_unavailable", "GitHub answered 500"),
      "GitHub could not be read just now. Try again.",
    ],
    [
      "the server could not be reached",
      "network-failure" as const,
      "The server could not be reached. Check your connection and try again.",
    ],
  ])("when %s while listing, says so and lists again on Try again", async (_case, refusal, copy) => {
    const { observed, user } = await listingRefused(refusal);

    expect(await inDialog().findByText(copy)).toBeInTheDocument();
    expectStillOnStepOne();

    await user.click(dialogButton(COPY.tryAgain));

    await stepTwoHeading();
    expect(sentFields(observed.importBodies[1])).toEqual({ source: REPOSITORY });
  });

  it.each([
    [
      "GitHub did not answer in time",
      refused(504, "source_timeout", "GitHub did not answer in time"),
      "GitHub did not answer in time. Try again.",
    ],
    [
      "the server could not be reached",
      "network-failure" as const,
      "The server could not be reached. Check your connection and try again.",
    ],
  ])("when %s while importing, stays on the pick and imports the same skill on Try again", async (_case, refusal, copy) => {
    const { observed, user } = await importRefused(refusal);

    expect(await inDialog().findByText(copy)).toBeInTheDocument();
    expectStillOnStepTwo();

    await user.click(dialogButton(COPY.tryAgain));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[2])).toEqual(IMPORT_PDF_FORMS);
  });
});

describe("SkillImportDialog errors: the skill moved since the listing", () => {
  const moved = (candidates: string[]) =>
    refused(404, "skill_not_found_at_path", "anthropics/skills has no SKILL.md at skills/pdf-forms", {
      candidates,
      candidates_total: 14,
    });

  it("offers the nearest folders and imports the one that is picked", async () => {
    const { observed, user } = await importRefused(
      moved(["document-skills/pdf-forms", "skills/pdf-forms-v2"]),
    );

    expect(
      await inDialog().findByText(/There is no skill at skills\/pdf-forms any more\./),
    ).toBeInTheDocument();
    expect(inDialog().getByText(/Did you mean one of these\?/)).toBeInTheDocument();
    expectStillOnStepTwo();

    await user.click(dialogButton("document-skills/pdf-forms"));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[2])).toEqual({
      source: REPOSITORY,
      path: "document-skills/pdf-forms",
    });
  });

  it("suggests nothing when the server found no near folder, and lists again on request", async () => {
    const { observed, user } = await importRefused(moved([]), LISTING);

    await inDialog().findByText(/There is no skill at skills\/pdf-forms any more\./);
    expect(inDialog().queryByText(/Did you mean one of these\?/)).not.toBeInTheDocument();

    await user.click(dialogButton("List again"));

    await waitForImportCount(observed, 3);
    expect(sentFields(observed.importBodies[2])).toEqual({ source: REPOSITORY });
  });
});

describe("SkillImportDialog errors: the slug", () => {
  const SLUG_TAKEN_COPY =
    /is already used by another skill in this workspace\. Choose a different slug for the imported skill\./;
  const slugTaken = refused(
    409,
    "slug_taken",
    "The slug pdf-forms is taken by another skill; pass a different slug",
    { suggested_slug: "pdf-forms-anthropics" },
  );

  function slugBox() {
    return inDialog().getByRole("textbox", { name: "Slug" });
  }

  it("offers the server's suggested slug when the skill's own slug is taken", async () => {
    await importRefused(slugTaken);

    expect(await inDialog().findByText(SLUG_TAKEN_COPY)).toBeInTheDocument();
    expect(slugBox()).toHaveValue("pdf-forms-anthropics");
    expect(dialogButton("Import as pdf-forms-anthropics")).toBeEnabled();
    expectStillOnStepTwo();
  });

  it("imports again under the suggested slug", async () => {
    const { observed, user } = await importRefused(slugTaken);
    await inDialog().findByText(SLUG_TAKEN_COPY);

    await user.click(dialogButton("Import as pdf-forms-anthropics"));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[2])).toEqual({
      ...IMPORT_PDF_FORMS,
      slug: "pdf-forms-anthropics",
    });
  });

  it("imports under a slug the person typed instead", async () => {
    const { observed, user } = await importRefused(slugTaken);
    await inDialog().findByText(SLUG_TAKEN_COPY);

    await user.clear(slugBox());
    await user.type(slugBox(), "pdf-forms-finance");
    await user.click(dialogButton("Import as pdf-forms-finance"));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[2])).toEqual({
      ...IMPORT_PDF_FORMS,
      slug: "pdf-forms-finance",
    });
  });

  it.each([["PDF Forms"], ["pdf--forms"], ["-pdf"], ["pdf_forms"], [""]])(
    "does not send the slug '%s'",
    async (badSlug) => {
      const { observed, user } = await importRefused(slugTaken);
      await inDialog().findByText(SLUG_TAKEN_COPY);

      await user.clear(slugBox());
      if (badSlug !== "") await user.type(slugBox(), badSlug);

      const resendButtons = inDialog()
        .getAllByRole("button", { name: /^Import as\b/ })
        .filter((button) => button.textContent !== COPY.importAsDraft);
      for (const button of resendButtons) await user.click(button);
      await new Promise((settle) => setTimeout(settle, 30));
      expect(observed.importBodies).toHaveLength(2);
    },
  );

  it("asks again when the second slug is taken too", async () => {
    const { user } = await importRefused(
      slugTaken,
      refused(
        409,
        "slug_taken",
        "The slug pdf-forms-anthropics is taken by another skill; pass a different slug",
        { suggested_slug: "pdf-forms-anthropics-anthropics" },
      ),
    );
    await inDialog().findByText(SLUG_TAKEN_COPY);

    await user.click(dialogButton("Import as pdf-forms-anthropics"));

    await waitFor(() =>
      expect(slugBox()).toHaveValue("pdf-forms-anthropics-anthropics"),
    );
    expect(
      inDialog().getByText(
        "The slug pdf-forms-anthropics is already used by another skill in this workspace. Choose a different slug for the imported skill.",
      ),
    ).toBeInTheDocument();
  });

  it("asks for a slug when none can be made from the skill's name", async () => {
    const { observed, user } = await importRefused(
      refused(422, "slug_not_derivable", "No slug can be made from the name 日本語; pass slug"),
    );

    const box = await inDialog().findByRole("textbox", { name: "Slug" });
    expect(box).toHaveValue("");
    expectStillOnStepTwo();

    await user.type(box, "japanese-style-guide");
    await user.click(dialogButton("Import as japanese-style-guide"));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[2])).toEqual({
      ...IMPORT_PDF_FORMS,
      slug: "japanese-style-guide",
    });
  });
});

describe("SkillImportDialog errors: the skill holds too much", () => {
  const files = [
    { path: "SKILL.md", size: 4 * KB },
    { path: "assets/walkthrough.mp4", size: 5 * MB },
    { path: "assets/sample-forms.zip", size: 4 * MB },
    { path: "LICENSE.txt", size: 11 * KB },
    { path: "reference/fields.md", size: 485 * KB },
  ];
  const tooManyFiles = refused(
    413,
    "skill_bundle_over_limit",
    "The skill has 130 files and a skill is limited to 128 files. Leave files out with exclude and try again.",
    { rule: "max_files", limit: 128, files, files_total: 130 },
  );
  // 4 KB + 5 MB + 4 MB + 11 KB + 485 KB = 9.5 MB (rounded to one decimal).
  // Review H1: the panel states and counts from `bytes_total`, never from the
  // sum of the listed files; here every file is listed, so the two agree.
  const tooLarge = refused(
    413,
    "skill_bundle_over_limit",
    "The skill is 9949184 bytes and a skill is limited to 8388608 bytes. Leave files out with exclude and try again.",
    {
      rule: "max_bundle_bytes",
      limit: 8 * MB,
      files,
      files_total: files.length,
      bytes_total: files.reduce((sum, file) => sum + file.size, 0),
    },
  );

  function fileCheckbox(path: string) {
    return inDialog().getByRole("checkbox", { name: new RegExp(path.replace(/[.]/g, "\\.")) });
  }

  it("explains the file limit and lists the files, largest first, to leave some out", async () => {
    await importRefused(tooManyFiles);

    expect(
      await inDialog().findByText(
        "This skill has 130 files. A skill can hold 128. Leave some out to import the rest.",
      ),
    ).toBeInTheDocument();
    expectStillOnStepTwo();

    const boxes = inDialog().getAllByRole("checkbox");
    const order = [
      "assets/walkthrough.mp4",
      "assets/sample-forms.zip",
      "reference/fields.md",
      "LICENSE.txt",
    ].map((path) => boxes.indexOf(fileCheckbox(path)));
    expect(order).not.toContain(-1);
    expect(order).toEqual([...order].sort((a, b) => a - b));
  });

  it("never offers SKILL.md for leaving out", async () => {
    await importRefused(tooManyFiles);
    await inDialog().findByText(/^This skill has 130 files\./);

    const manifestBox = inDialog().queryByRole("checkbox", { name: /SKILL\.md/ });
    if (manifestBox) expect(manifestBox).toBeDisabled();
    expect(fileCheckbox("assets/walkthrough.mp4")).toBeEnabled();
  });

  it("counts the files that would be kept as files are ticked", async () => {
    const { user } = await importRefused(tooManyFiles);
    await inDialog().findByText(/^This skill has 130 files\./);

    expect(inDialog().getByText("130 of 128 files")).toBeInTheDocument();
    expect(dialogButton("Import without the selected files")).toBeDisabled();

    await user.click(fileCheckbox("assets/walkthrough.mp4"));
    expect(inDialog().getByText("129 of 128 files")).toBeInTheDocument();
    expect(dialogButton("Import without the selected files")).toBeDisabled();

    await user.click(fileCheckbox("assets/sample-forms.zip"));
    expect(inDialog().getByText("128 of 128 files")).toBeInTheDocument();
    expect(dialogButton("Import without the selected files")).toBeEnabled();
  });

  it("imports again without the ticked files", async () => {
    const { observed, user } = await importRefused(tooManyFiles);
    await inDialog().findByText(/^This skill has 130 files\./);

    await user.click(fileCheckbox("assets/walkthrough.mp4"));
    await user.click(fileCheckbox("assets/sample-forms.zip"));
    await user.click(dialogButton("Import without the selected files"));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    const sent = sentFields(observed.importBodies[2]);
    expect({ ...sent, exclude: [...(sent.exclude as string[])].sort() }).toEqual({
      ...IMPORT_PDF_FORMS,
      exclude: ["assets/sample-forms.zip", "assets/walkthrough.mp4"],
    });
  });

  it("explains the size limit and counts the size that would be kept", async () => {
    const { observed, user } = await importRefused(tooLarge);

    expect(
      await inDialog().findByText(
        /^This skill is 9\.5 MB\. A skill can hold 8(\.0)? MB\. Leave some files out to import the rest\.$/,
      ),
    ).toBeInTheDocument();
    expect(inDialog().getByText(/^9\.5 MB of 8(\.0)? MB$/)).toBeInTheDocument();
    expect(dialogButton("Import without the selected files")).toBeDisabled();

    await user.click(fileCheckbox("assets/walkthrough.mp4"));

    expect(inDialog().getByText(/^4\.5 MB of 8(\.0)? MB$/)).toBeInTheDocument();
    await user.click(dialogButton("Import without the selected files"));
    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[2])).toEqual({
      ...IMPORT_PDF_FORMS,
      exclude: ["assets/walkthrough.mp4"],
    });
  });

  it("leaves a licence file out like any other file, with no warning", async () => {
    const { user } = await importRefused(tooManyFiles);
    await inDialog().findByText(/^This skill has 130 files\./);

    await user.click(fileCheckbox("LICENSE.txt"));

    expect(fileCheckbox("LICENSE.txt")).toBeChecked();
    for (const mention of inDialog().getAllByText(/licen[cs]e/i)) {
      expect(mention.textContent ?? "").toMatch(/LICENSE\.txt/);
    }
    expect(inDialog().queryByRole("alertdialog")).not.toBeInTheDocument();
  });

  it("says a folder is too large to look at, with nothing to tick", async () => {
    await importRefused(
      refused(
        413,
        "skill_bundle_over_limit",
        "The skill directory holds 2400 files and an import considers at most 2000.",
        { rule: "max_directory_files", limit: 2000, files_total: 2400 },
      ),
    );

    expect(
      await inDialog().findByText(
        /^This folder holds 2,?400 files, more than an import can look at \(2,?000\)\.$/,
      ),
    ).toBeInTheDocument();
    expect(inDialog().queryByRole("checkbox")).not.toBeInTheDocument();
    expect(queryDialogButton("Import without the selected files")).not.toBeInTheDocument();
    expectStillOnStepTwo();
  });

  it("says an oversized SKILL.md cannot be imported", async () => {
    await importRefused(refused(413, "payload_too_large", "SKILL.md exceeds 524288 bytes"));

    expect(
      await inDialog().findByText(
        "The skill's SKILL.md is larger than 512 KB and cannot be imported.",
      ),
    ).toBeInTheDocument();
    expect(inDialog().queryByRole("checkbox")).not.toBeInTheDocument();
    expectStillOnStepTwo();
  });
});

describe("SkillImportDialog errors: files that cannot be imported", () => {
  const unwritable = ["scripts/aux.py", "notes/what?.md"];

  it("names the files a Windows runner cannot write and imports without them", async () => {
    const { observed, user } = await importRefused(
      refused(
        422,
        "unsupported_file_names",
        "The skill holds files a Windows runner cannot write; leave them out with exclude: scripts/aux.py, notes/what?.md",
        { paths: unwritable, paths_total: 2 },
      ),
    );

    expect(
      await inDialog().findByText(/These file names cannot be written on a Windows runner:/),
    ).toBeInTheDocument();
    for (const path of unwritable) {
      expect(inDialog().getByText(path)).toBeInTheDocument();
    }
    expect(inDialog().getByText(/Import the skill without them\?/)).toBeInTheDocument();
    expectStillOnStepTwo();

    await user.click(dialogButton("Import without these files"));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[2])).toEqual({
      ...IMPORT_PDF_FORMS,
      exclude: unwritable,
    });
  });

  it("offers no shortcut when the server could not name every such file", async () => {
    await importRefused(
      refused(422, "unsupported_file_names", "The skill holds files a Windows runner cannot write", {
        paths: unwritable,
        paths_total: 61,
      }),
    );

    await inDialog().findByText(/These file names cannot be written on a Windows runner:/);
    expect(inDialog().getByText(/Too many to leave out here\./)).toBeInTheDocument();
    expect(queryDialogButton("Import without these files")).not.toBeInTheDocument();
  });

  it("names file paths that are too long and imports without them", async () => {
    const longPath = "reference/" + "nested/".repeat(4) + "very-long-name.md";
    const { observed, user } = await importRefused(
      refused(422, "file_path_too_long", "A file path is limited to 1024 characters", {
        paths: [longPath],
        paths_total: 1,
      }),
    );

    expect(
      await inDialog().findByText(/These file paths are longer than 1024 characters:/),
    ).toBeInTheDocument();
    expect(inDialog().getByText(longPath)).toBeInTheDocument();

    await user.click(dialogButton("Import without these files"));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[2])).toEqual({
      ...IMPORT_PDF_FORMS,
      exclude: [longPath],
    });
  });

  it("names links, submodules and Git LFS files and offers no way around them", async () => {
    await importRefused(
      refused(
        422,
        "unsupported_tree_entries",
        "The skill holds symbolic links or submodules, which cannot be imported: vendor/toolkit",
        { paths: ["vendor/toolkit", "assets/model.bin"], paths_total: 2 },
      ),
    );

    expect(
      await inDialog().findByText(
        /This skill holds symbolic links, submodules or Git LFS files, which cannot be imported:/,
      ),
    ).toBeInTheDocument();
    expect(inDialog().getByText("vendor/toolkit")).toBeInTheDocument();
    expect(inDialog().getByText("assets/model.bin")).toBeInTheDocument();
    expect(queryDialogButton("Import without these files")).not.toBeInTheDocument();
    expectStillOnStepTwo();
  });
});

describe("SkillImportDialog errors: the skill itself is refused", () => {
  it("says an archived skill has to be unarchived first", async () => {
    await importRefused(
      refused(
        422,
        "skill_archived",
        "Skill pdf-forms is archived; unarchive it before importing it again",
      ),
    );

    expect(
      await inDialog().findByText(
        "pdf-forms is archived. Unarchive it before importing it again.",
      ),
    ).toBeInTheDocument();
    expectStillOnStepTwo();
  });

  it("shows the server's own words for a SKILL.md it could not accept", async () => {
    const serverDetail = "SKILL.md front matter: description is required";
    await importRefused(refused(422, "validation_error", serverDetail));

    expect(await inDialog().findByText(serverDetail)).toBeInTheDocument();
    expectStillOnStepTwo();
  });
});

describe("SkillImportDialog errors: the person may not import here", () => {
  it.each([
    [
      "importing is turned off on the server",
      "admin",
      refused(403, "skills_import_disabled", "Importing skills is turned off on this server"),
      "Importing skills is turned off on this server. Ask whoever runs this Backplane instance.",
    ],
    [
      // A stale page: the role was member when the dialog opened.
      "the person has become a viewer",
      "member",
      refused(403, "forbidden", "Access denied"),
      "You can read skills in this workspace but not import them. Ask a workspace admin for the member role.",
    ],
  ])("when %s, the message takes over the dialog and only Close is left", async (_case, role, refusal, copy) => {
    roleState.current = role;
    const { onOpenChange, user } = await listingRefused(refusal);

    expect(await inDialog().findByText(copy)).toBeInTheDocument();
    expect(
      inDialog().queryByRole("textbox", { name: COPY.sourceLabel }),
    ).not.toBeInTheDocument();
    expect(queryDialogButton(COPY.findSkills)).not.toBeInTheDocument();
    expect(queryDialogButton(COPY.tryAgain)).not.toBeInTheDocument();

    await user.click(inDialog().getAllByRole("button", { name: "Close" })[0]!);

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
  });
});

describe("SkillImportDialog errors: house style", () => {
  it("never leaves the person with the raw error code", async () => {
    await listingRefused(refused(504, "source_timeout", "GitHub did not answer in time"));
    await inDialog().findByText("GitHub did not answer in time. Try again.");

    expect(inDialog().queryByText(/source_timeout/)).not.toBeInTheDocument();
  });
});
