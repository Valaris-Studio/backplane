// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { waitFor, within } from "@/test/test-utils";

// Review of the skills frontend, H1 and M5 (a, b). The "leave files out"
// panel worked only when the server listed every file. The server lists at
// most 50, the LARGEST first, and says how big the planned skill is in
// `bytes_total` beside `files_total`: the panel does its arithmetic and its
// sentence from those two totals, never from the sum of the files it was
// shown. Refusals are announced, and a ticking countdown is not.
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
  refused,
  renderImportDialog,
  sentFields,
  stubWorkspace,
  waitForImportCount,
  type ImportAnswer,
} from "./skill-import-harness";

const KB = 1024;
const MB = 1024 * KB;
const LIMIT_BYTES = 8 * MB;
const LIMIT_FILES = 128;
const LISTING = listed([PDF_FORMS, DOCX_EDITOR]);
const IMPORT_PDF_FORMS = { source: REPOSITORY, path: PDF_FORMS_PATH };
const IMPORT_WITHOUT = "Import without the selected files";
const MORE_NEEDED =
  "Even without every file listed here, this skill is over the limit. Leave out what you can, and you will be asked to leave out more.";

interface ListedFile {
  path: string;
  size: number;
}

function filesOf(count: number, size: number, folder: string): ListedFile[] {
  return Array.from({ length: count }, (_, index) => ({
    path: folder + "/part-" + String(index).padStart(3, "0") + ".bin",
    size,
  }));
}

function overSize(context: {
  files: ListedFile[];
  files_total: number;
  bytes_total?: number;
}): ImportAnswer {
  return refused(
    413,
    "skill_bundle_over_limit",
    "The skill is too large and a skill is limited to 8388608 bytes. Leave files out with exclude and try again.",
    { rule: "max_bundle_bytes", limit: LIMIT_BYTES, ...context },
  );
}

function overCount(context: {
  files: ListedFile[];
  files_total: number;
  bytes_total?: number;
}): ImportAnswer {
  return refused(
    413,
    "skill_bundle_over_limit",
    "The skill has too many files and a skill is limited to 128 files. Leave files out with exclude and try again.",
    { rule: "max_files", limit: LIMIT_FILES, ...context },
  );
}

beforeEach(() => {
  roleState.current = "admin";
});

/** Lists, imports pdf-forms, and meets each answer in turn. */
async function importMeeting(...answers: ImportAnswer[]) {
  const observed = stubWorkspace({ imports: [LISTING, ...answers] });
  const rendered = renderImportDialog();
  await listRepository(rendered.user);
  await chooseCandidate(rendered.user);
  await waitForImportCount(observed, 2);
  return { observed, ...rendered };
}

function fileBox(path: string) {
  return inDialog().getByRole("checkbox", {
    name: new RegExp(path.replace(/[.]/g, "\\.")),
  });
}

function leaveOutList() {
  return inDialog().getByRole("list", { name: "Files to leave out" });
}

function tickedCount(): number {
  return within(leaveOutList())
    .getAllByRole("checkbox")
    .filter((box) => (box as HTMLInputElement).checked).length;
}

function excludeOf(body: Record<string, unknown> | undefined): string[] {
  return [...((sentFields(body).exclude as string[] | undefined) ?? [])].sort();
}

// --- the size rule, when the server lists only the largest files --------------

describe("Leave-out panel review: a skill over the size limit with more files than listed", () => {
  // 500 KB + 49 x 150 KB = 7.7 MB listed; the whole skill is 9.0 MB in 60 files.
  const WALKTHROUGH = { path: "assets/walkthrough.mp4", size: 500 * KB };
  const TABLES = filesOf(49, 150 * KB, "data");
  const LISTED = [WALKTHROUGH, ...TABLES];
  const NINE_MB = overSize({ files: LISTED, files_total: 60, bytes_total: 9 * MB });

  it("states the size of the whole skill, not of the files it lists", async () => {
    await importMeeting(NINE_MB);

    expect(
      await inDialog().findByText(
        "This skill is 9.0 MB. A skill can hold 8.0 MB. Leave some files out to import the rest.",
      ),
    ).toBeInTheDocument();
    expect(inDialog().getByText("9.0 MB of 8.0 MB")).toBeInTheDocument();
    expect(inDialog().queryByText(/^7\.7 MB/)).not.toBeInTheDocument();
  });

  it("says in plain words that only the largest files are shown", async () => {
    await importMeeting(NINE_MB);

    expect(
      await inDialog().findByText("Showing the 50 largest of 60 files."),
    ).toBeInTheDocument();
    expect(inDialog().queryByText(MORE_NEEDED)).not.toBeInTheDocument();
  });

  it("never lets the person send the same refused import with nothing ticked", async () => {
    const { observed } = await importMeeting(NINE_MB);
    await inDialog().findByText(/^This skill is 9\.0 MB\./);

    expect(dialogButton(IMPORT_WITHOUT)).toBeDisabled();
    expect(observed.importBodies).toHaveLength(2);
  });

  it("counts down from the server's total and frees the button once the skill fits", async () => {
    const { user } = await importMeeting(NINE_MB, landed());
    await inDialog().findByText(/^This skill is 9\.0 MB\./);

    await user.click(fileBox(WALKTHROUGH.path));
    // 9216 KB - 500 KB = 8716 KB.
    expect(inDialog().getByText("8.5 MB of 8.0 MB")).toBeInTheDocument();
    expect(dialogButton(IMPORT_WITHOUT)).toBeDisabled();

    for (const table of TABLES.slice(0, 3)) await user.click(fileBox(table.path));
    // 8716 KB - 450 KB = 8266 KB: still over.
    expect(inDialog().getByText("8.1 MB of 8.0 MB")).toBeInTheDocument();
    expect(dialogButton(IMPORT_WITHOUT)).toBeDisabled();

    await user.click(fileBox(TABLES[3]!.path));
    // 8266 KB - 150 KB = 8116 KB.
    expect(inDialog().getByText("7.9 MB of 8.0 MB")).toBeInTheDocument();
    expect(dialogButton(IMPORT_WITHOUT)).toBeEnabled();
  });

  it("imports again without exactly the ticked files", async () => {
    const { observed, user } = await importMeeting(NINE_MB, landed());
    await inDialog().findByText(/^This skill is 9\.0 MB\./);
    const chosen = [WALKTHROUGH, ...TABLES.slice(0, 4)].map((file) => file.path);

    for (const path of chosen) await user.click(fileBox(path));
    await user.click(dialogButton(IMPORT_WITHOUT));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(excludeOf(observed.importBodies[2])).toEqual([...chosen].sort());
    expect({ ...sentFields(observed.importBodies[2]), exclude: undefined }).toEqual({
      ...IMPORT_PDF_FORMS,
      exclude: undefined,
    });
  });
});

describe("Leave-out panel review: leaving out every listed file is not enough", () => {
  // 50 x 200 KB listed (9.8 MB) of a 30 MB skill in 120 files.
  const LISTED = filesOf(50, 200 * KB, "datasets");
  const THIRTY_MB = overSize({ files: LISTED, files_total: 120, bytes_total: 30 * MB });

  it("says more files will need to be left out", async () => {
    await importMeeting(THIRTY_MB);

    expect(await inDialog().findByText(MORE_NEEDED)).toBeInTheDocument();
    expect(
      inDialog().getByText("Showing the 50 largest of 120 files."),
    ).toBeInTheDocument();
  });

  it("lets the person send a selection that does not fit yet, but never an empty one", async () => {
    const { observed, user } = await importMeeting(
      THIRTY_MB,
      overSize({ files: filesOf(50, 190 * KB, "more"), files_total: 119, bytes_total: 30 * MB - 200 * KB }),
    );
    await inDialog().findByText(MORE_NEEDED);
    expect(dialogButton(IMPORT_WITHOUT)).toBeDisabled();

    await user.click(fileBox(LISTED[0]!.path));

    expect(dialogButton(IMPORT_WITHOUT)).toBeEnabled();
    await user.click(dialogButton(IMPORT_WITHOUT));
    await waitForImportCount(observed, 3);
    expect(excludeOf(observed.importBodies[2])).toEqual([LISTED[0]!.path]);
  });
});

// --- the file-count rule (the reviewer's 250-file skill) ----------------------

describe("Leave-out panel review: a skill over the file count with more files than listed", () => {
  const LISTED = filesOf(50, 4 * KB, "examples");
  const TWO_HUNDRED_FIFTY = overCount({
    files: LISTED,
    files_total: 250,
    bytes_total: 250 * 4 * KB,
  });

  it("counts from the server's total and says only some files are shown", async () => {
    await importMeeting(TWO_HUNDRED_FIFTY);

    expect(
      await inDialog().findByText(
        "This skill has 250 files. A skill can hold 128. Leave some out to import the rest.",
      ),
    ).toBeInTheDocument();
    expect(inDialog().getByText("250 of 128 files")).toBeInTheDocument();
    expect(
      inDialog().getByText("Showing the 50 largest of 250 files."),
    ).toBeInTheDocument();
    expect(inDialog().getByText(MORE_NEEDED)).toBeInTheDocument();
    expect(dialogButton(IMPORT_WITHOUT)).toBeDisabled();
  });

  it("lets the person send what they ticked even though more must go", async () => {
    const { observed, user } = await importMeeting(
      TWO_HUNDRED_FIFTY,
      overCount({ files: filesOf(50, 4 * KB, "more"), files_total: 249, bytes_total: 249 * 4 * KB }),
    );
    await inDialog().findByText("250 of 128 files");

    await user.click(fileBox(LISTED[0]!.path));

    expect(inDialog().getByText("249 of 128 files")).toBeInTheDocument();
    expect(dialogButton(IMPORT_WITHOUT)).toBeEnabled();
    await user.click(dialogButton(IMPORT_WITHOUT));
    await waitForImportCount(observed, 3);
    expect(excludeOf(observed.importBodies[2])).toEqual([LISTED[0]!.path]);
  });
});

describe("Leave-out panel review: the server asks again until the skill fits", () => {
  // 140 files, ten listed per answer: ten are not enough the first time.
  const ROUND_ONE = filesOf(10, 9 * KB, "round-one");
  const ROUND_TWO = filesOf(10, 8 * KB, "round-two");

  it("starts each new list unticked, keeps what was left out, and sends the union", async () => {
    const { observed, user } = await importMeeting(
      overCount({ files: ROUND_ONE, files_total: 140, bytes_total: 140 * 8 * KB }),
      overCount({ files: ROUND_TWO, files_total: 130, bytes_total: 130 * 8 * KB }),
      landed(),
    );
    await inDialog().findByText("140 of 128 files");
    expect(inDialog().getByText(MORE_NEEDED)).toBeInTheDocument();

    for (const file of ROUND_ONE) await user.click(fileBox(file.path));
    expect(inDialog().getByText("130 of 128 files")).toBeInTheDocument();
    await user.click(dialogButton(IMPORT_WITHOUT));

    await inDialog().findByText(
      "This skill has 130 files. A skill can hold 128. Leave some out to import the rest.",
    );
    expect(inDialog().getByText("130 of 128 files")).toBeInTheDocument();
    expect(tickedCount()).toBe(0);
    // Ten listed and 130 - 10 fits: the "more" line goes away.
    expect(inDialog().queryByText(MORE_NEEDED)).not.toBeInTheDocument();
    expect(dialogButton(IMPORT_WITHOUT)).toBeDisabled();

    await user.click(fileBox(ROUND_TWO[0]!.path));
    expect(dialogButton(IMPORT_WITHOUT)).toBeDisabled();
    await user.click(fileBox(ROUND_TWO[1]!.path));
    expect(inDialog().getByText("128 of 128 files")).toBeInTheDocument();
    expect(dialogButton(IMPORT_WITHOUT)).toBeEnabled();
    await user.click(dialogButton(IMPORT_WITHOUT));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(excludeOf(observed.importBodies[2])).toEqual(
      ROUND_ONE.map((file) => file.path).sort(),
    );
    const unionSent = observed.importBodies[3]?.exclude as string[];
    expect(new Set(unionSent).size).toBe(unionSent.length);
    expect([...unionSent].sort()).toEqual(
      [...ROUND_ONE, ROUND_TWO[0]!, ROUND_TWO[1]!].map((file) => file.path).sort(),
    );
  });
});

// --- an older backend sends no bytes_total ------------------------------------

describe("Leave-out panel review: a backend that sends no bytes_total", () => {
  const LISTED = filesOf(50, 150 * KB, "data");
  const NO_TOTAL = overSize({ files: LISTED, files_total: 60 });

  it("names the limit but no size, and shows no counter", async () => {
    await importMeeting(NO_TOTAL);

    expect(
      await inDialog().findByText(
        "This skill is larger than 8.0 MB, the most a skill can hold. Leave some files out to import the rest.",
      ),
    ).toBeInTheDocument();
    expect(inDialog().queryByText(/ of 8\.0 MB$/)).not.toBeInTheDocument();
    // The sum of the listed files (7.3 MB) is never presented as the size.
    expect(inDialog().queryByText(/7\.3 MB/)).not.toBeInTheDocument();
  });

  it("does not claim the listed files are the largest", async () => {
    await importMeeting(NO_TOTAL);

    expect(await inDialog().findByText("Showing 50 of 60 files.")).toBeInTheDocument();
    expect(inDialog().queryByText(/largest/)).not.toBeInTheDocument();
  });

  it("lets the person send a selection, never an empty one", async () => {
    const { observed, user } = await importMeeting(NO_TOTAL, landed());
    await inDialog().findByText(/^This skill is larger than 8\.0 MB/);
    expect(dialogButton(IMPORT_WITHOUT)).toBeDisabled();

    await user.click(fileBox(LISTED[0]!.path));
    expect(dialogButton(IMPORT_WITHOUT)).toBeEnabled();
    await user.click(dialogButton(IMPORT_WITHOUT));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(excludeOf(observed.importBodies[2])).toEqual([LISTED[0]!.path]);
  });
});

// --- M5 (a): a refusal is announced -------------------------------------------

function alertsSaying(text: string) {
  return inDialog()
    .queryAllByRole("alert")
    .filter((alert) => (alert.textContent ?? "").includes(text));
}

describe("Leave-out panel review: refusals reach a screen reader", () => {
  it("announces the over-limit refusal", async () => {
    await importMeeting(
      overSize({
        files: filesOf(5, 2 * MB, "assets"),
        files_total: 5,
        bytes_total: 10 * MB,
      }),
    );
    const sentence =
      "This skill is 10.0 MB. A skill can hold 8.0 MB. Leave some files out to import the rest.";
    await inDialog().findByText(sentence);

    expect(alertsSaying(sentence)).toHaveLength(1);
  });

  it("announces the refusal of file names a Windows runner cannot write", async () => {
    await importMeeting(
      refused(422, "unsupported_file_names", "The skill holds files a Windows runner cannot write", {
        paths: ["scripts/aux.py"],
        paths_total: 1,
      }),
    );
    const sentence = "These file names cannot be written on a Windows runner:";
    await inDialog().findByText(sentence);

    expect(alertsSaying(sentence)).toHaveLength(1);
  });

  it("describes the slug box with the refusal as well as the hint", async () => {
    await importMeeting(
      refused(409, "slug_taken", "The slug pdf-forms is taken by another skill; pass a different slug", {
        suggested_slug: "pdf-forms-anthropics",
      }),
    );
    const box = await inDialog().findByRole("textbox", { name: "Slug" });

    expect(box).toHaveAccessibleDescription(
      expect.stringContaining(
        // The first import named no slug, so the refusal names none either.
        "This skill's slug is already used by another skill in this workspace. Choose a different slug for the imported skill.",
      ),
    );
    expect(box).toHaveAccessibleDescription(
      expect.stringContaining(
        "Lowercase letters and numbers, with single hyphens between them.",
      ),
    );
  });
});

// --- M5 (b): a countdown is not a live region ---------------------------------

function liveRegionAround(element: Element) {
  return element.closest(
    '[role="status"], [role="alert"], [role="log"], [aria-live]:not([aria-live="off"])',
  );
}

describe("Leave-out panel review: the retry countdown is not read out every second", () => {
  it("keeps the counting Try again button out of the live region, and the refusal in it", async () => {
    await importMeeting(
      refused(429, "import_rate_limited", "Too many imports in a short time; try again later", {
        retry_after_seconds: 40,
      }),
    );
    const sentence = "You have made too many import requests. Try again in 40 seconds.";
    const message = await inDialog().findByText(sentence);

    const countdown = dialogButton(COPY.tryAgain);
    await waitFor(() => expect(countdown).toHaveTextContent(/^Try again in \d+ s$/));
    expect(liveRegionAround(countdown)).toBeNull();
    expect(liveRegionAround(message)).not.toBeNull();
  });
});
