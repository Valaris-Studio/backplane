// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, within } from "@/test/test-utils";

// Step 3 of the import dialog. The draft has already landed when this step
// shows: the step reads the receipt back and offers what to do with the draft.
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

import { roleState } from "./import-role-state";
import {
  COPY,
  PDF_FORMS,
  dialogButton,
  expandAllRows,
  inDialog,
  landed,
  listed,
  listedSkillSlugs,
  queryDialogButton,
  reachReview,
  receipt,
  renderImportDialog,
  stepMarkers,
  stubWorkspace,
  toastTexts,
  type ReceiptFixture,
} from "./skill-import-harness";

const NEEDS_PUBLISHER = "Someone who can manage skills has to publish this draft.";
const KEPT_TOAST =
  "Kept as a draft. Publish it from the skill's history when it is ready.";
const PUBLISHED_PDF_FORMS = {
  slug: "pdf-forms",
  name: "PDF Forms",
  origin: "github:anthropics/skills/skills/pdf-forms",
  latest_published_version: 2,
};
const NEW_VERSION = receipt({
  status: "new_version",
  version: 3,
  diff_from_version: 2,
});

beforeEach(() => {
  roleState.current = "admin";
  vi.clearAllMocks();
});

async function reviewOf(
  landedReceipt: ReceiptFixture,
  options: { title?: string; discardStatus?: 204 | 404 | 409 } = {},
) {
  const observed = stubWorkspace({
    imports: [listed([PDF_FORMS]), landed(landedReceipt)],
    skills: landedReceipt.status === "created" ? [] : [PUBLISHED_PDF_FORMS],
    discardStatus: options.discardStatus,
  });
  const rendered = renderImportDialog();
  await reachReview(rendered.user, options.title ?? COPY.createdTitle);
  return { observed, ...rendered };
}

function confirmDiscardDialog() {
  return screen.findByRole("dialog", { name: COPY.discardTitle });
}

describe("SkillImportDialog step 3: a first import", () => {
  it("says the skill was imported as a draft that no agent can use yet", async () => {
    await reviewOf(receipt());

    expect(
      inDialog().getByText(
        "PDF Forms was imported from anthropics/skills at e4bb5d9. It is not published and no agent can use it yet.",
      ),
    ).toBeInTheDocument();
    expect(stepMarkers()).toEqual(["Source", "Pick a skill", "3Review"]);
  });

  it("shows the skill's slug and the version that landed", async () => {
    await reviewOf(receipt());

    expect(inDialog().getAllByText("pdf-forms")).not.toHaveLength(0);
    expect(inDialog().getAllByText(/version 1\b/i)).not.toHaveLength(0);
  });

  it("shows the commit in its short form only", async () => {
    await reviewOf(receipt());

    expect(importDialogText()).toContain("e4bb5d9");
    expect(importDialogText()).not.toContain("e4bb5d960d8");
  });

  it("counts the files, their size, and the binary ones when there are any", async () => {
    await reviewOf(receipt({ binary_files: 2 }));

    expect(
      inDialog().getByText(/^12 files, 148(\.0)? KB, 2 binary$/),
    ).toBeInTheDocument();
  });

  it("leaves binary files out of the count when there are none", async () => {
    await reviewOf(receipt({ binary_files: 0 }));

    expect(inDialog().getByText(/^12 files, 148(\.0)? KB$/)).toBeInTheDocument();
    expect(inDialog().queryByText(/binary/)).not.toBeInTheDocument();
  });

  it("offers Publish, Keep as draft and Discard draft to someone who manages skills", async () => {
    await reviewOf(receipt());

    expect(dialogButton(COPY.publish)).toBeEnabled();
    expect(dialogButton(COPY.keepDraft)).toBeEnabled();
    expect(dialogButton(COPY.discard)).toBeEnabled();
    expect(inDialog().queryByText(NEEDS_PUBLISHER)).not.toBeInTheDocument();
  });
});

function importDialogText() {
  return screen.getByRole("dialog").textContent ?? "";
}

describe("SkillImportDialog step 3: what the receipt reports", () => {
  it("lists each file that was left out with its size and the reason", async () => {
    const { user } = await reviewOf(
      receipt({
        incomplete: true,
        excluded: [
          {
            path: "assets/demo-recording.mp4",
            size: 3 * 1024 * 1024,
            reason: "over_file_limit",
            role: "content",
          },
          {
            path: "notes/scratch.md",
            size: 2048,
            reason: "excluded_by_caller",
            role: "content",
          },
          {
            path: "assets/icon.png",
            size: 700 * 1024,
            reason: "over_file_limit",
            role: "icon",
          },
        ],
      }),
    );
    await expandAllRows(user);

    // One row per file: a list item or a table row.
    const rowOf = (path: string) => {
      const row = inDialog().getByText(path).closest("li, tr");
      if (!row) throw new Error("no left-out row for " + path);
      return row as HTMLElement;
    };

    expect(rowOf("assets/demo-recording.mp4")).toHaveTextContent(
      "Larger than 512 KB",
    );
    expect(rowOf("assets/demo-recording.mp4")).toHaveTextContent(/3(\.0)? MB/);
    expect(rowOf("assets/demo-recording.mp4")).not.toHaveTextContent("Icon");
    expect(rowOf("notes/scratch.md")).toHaveTextContent("Left out by you");
    expect(rowOf("notes/scratch.md")).toHaveTextContent(/2(\.0)? KB/);
    expect(rowOf("assets/icon.png")).toHaveTextContent("Icon");
  });

  it("warns that an incomplete draft may not work as its author intended", async () => {
    const incompleteNote =
      "This draft is missing files that the original skill has. It may not work as its author intended.";
    const { user } = await reviewOf(
      receipt({
        incomplete: true,
        excluded: [
          {
            path: "assets/demo-recording.mp4",
            size: 3 * 1024 * 1024,
            reason: "over_file_limit",
            role: "content",
          },
        ],
      }),
    );
    await expandAllRows(user);

    expect(inDialog().getByText(incompleteNote)).toBeInTheDocument();
  });

  it("shows no left-out warning for a complete draft", async () => {
    const { user } = await reviewOf(receipt());
    await expandAllRows(user);

    expect(inDialog().queryByText(/missing files/)).not.toBeInTheDocument();
    expect(inDialog().queryByText("Larger than 512 KB")).not.toBeInTheDocument();
  });

  it("lists the addresses found in the skill as text, never as links", async () => {
    const urls = [
      "https://example.com/forms/schema.json",
      "https://downloads.example.org/tool.tar.gz",
    ];
    const { user } = await reviewOf(
      receipt({ outbound_urls: urls, outbound_urls_total: 7 }),
    );
    await expandAllRows(user);

    expect(
      inDialog().getByText(
        "These addresses appear in the skill's text. Nothing was opened or checked.",
      ),
    ).toBeInTheDocument();
    for (const url of urls) {
      expect(inDialog().getByText(url)).toBeInTheDocument();
    }
    const linkTargets = inDialog()
      .queryAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(linkTargets).not.toContain(urls[0]);
    expect(linkTargets).not.toContain(urls[1]);
    expect(
      inDialog().getByText("and 5 more. Open the files to see all of them."),
    ).toBeInTheDocument();
  });

  it("lists the shell commands found in the skill and says nothing was run", async () => {
    const commands = ["pip install pypdf", "python scripts/fill_form.py in.pdf"];
    const { user } = await reviewOf(
      receipt({ shell_commands: commands, shell_commands_total: 2 }),
    );
    await expandAllRows(user);

    expect(
      inDialog().getByText(
        "These shell commands appear in the skill's text. An agent that follows the skill may run them. Nothing was run.",
      ),
    ).toBeInTheDocument();
    for (const command of commands) {
      expect(importDialogText()).toContain(command);
    }
    expect(inDialog().queryByText(/and \d+ more\./)).not.toBeInTheDocument();
  });

  it("shows the server's notes about fields outside the format word for word", async () => {
    const warnings = [
      "Unknown front matter field: allowed-tools",
      "Unknown front matter field: model",
    ];
    const { user } = await reviewOf(receipt({ warnings }));
    await expandAllRows(user);

    expect(
      inDialog().getByText(
        "This skill carries fields outside the Agent Skills format. They are kept as they are.",
      ),
    ).toBeInTheDocument();
    for (const warning of warnings) {
      expect(inDialog().getByText(warning)).toBeInTheDocument();
    }
  });

  it("shows neither intro when the skill has no links, commands or notes", async () => {
    const { user } = await reviewOf(receipt());
    await expandAllRows(user);

    expect(inDialog().queryByText(/These addresses appear/)).not.toBeInTheDocument();
    expect(inDialog().queryByText(/These shell commands appear/)).not.toBeInTheDocument();
    expect(inDialog().queryByText(/outside the Agent Skills format/)).not.toBeInTheDocument();
  });
});

describe("SkillImportDialog step 3: a new version of an imported skill", () => {
  it("says which version holds the source and which one stays published", async () => {
    await reviewOf(NEW_VERSION, { title: "New draft from the source" });

    expect(
      inDialog().getByText(
        "Version 3 of PDF Forms holds the source as it is at e4bb5d9. Version 2 stays published until you publish this one.",
      ),
    ).toBeInTheDocument();
  });

  it("shows the changes since the previous version without being asked", async () => {
    const { observed } = await reviewOf(NEW_VERSION, {
      title: "New draft from the source",
    });

    expect(
      await inDialog().findByText("Changes since version 2"),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(observed.diffRequests).toEqual(["pdf-forms:2->3"]),
    );
    expect(await inDialog().findByText(/SKILL\.md/)).toBeInTheDocument();
  });

  it("asks for no diff on a first import", async () => {
    const { observed, user } = await reviewOf(receipt());
    await expandAllRows(user);

    expect(inDialog().queryByText(/^Changes since version/)).not.toBeInTheDocument();
    expect(observed.diffRequests).toEqual([]);
  });

  it("publishes the new version, not the one that was already published", async () => {
    const { observed, user } = await reviewOf(NEW_VERSION, {
      title: "New draft from the source",
    });

    await user.click(dialogButton(COPY.publish));

    await waitFor(() => expect(observed.publishPosts).toEqual(["pdf-forms@3"]));
  });

  it("says a discard removes only the new version", async () => {
    const { user } = await reviewOf(NEW_VERSION, {
      title: "New draft from the source",
    });

    await user.click(dialogButton(COPY.discard));

    const confirm = await confirmDiscardDialog();
    expect(
      within(confirm).getByText(
        "Version 3 is removed. Published version 2 is not affected.",
      ),
    ).toBeInTheDocument();
  });
});

describe("SkillImportDialog step 3: nothing changed at the source", () => {
  const UNCHANGED = receipt({ status: "unchanged", version: 2 });

  it("says nothing was imported", async () => {
    await reviewOf(UNCHANGED, { title: "Already up to date" });

    expect(
      inDialog().getByText(
        "PDF Forms already holds this skill as it is at the source. Nothing was imported.",
      ),
    ).toBeInTheDocument();
  });

  it("offers Open skill and none of the draft actions", async () => {
    await reviewOf(UNCHANGED, { title: "Already up to date" });

    expect(dialogButton("Open skill")).toBeInTheDocument();
    expect(queryDialogButton(COPY.publish)).not.toBeInTheDocument();
    expect(queryDialogButton(COPY.keepDraft)).not.toBeInTheDocument();
    expect(queryDialogButton(COPY.discard)).not.toBeInTheDocument();
  });

  it("opens the skill and closes, publishing and discarding nothing", async () => {
    const { observed, onImported, onOpenChange, user } = await reviewOf(
      UNCHANGED,
      { title: "Already up to date" },
    );

    await user.click(dialogButton("Open skill"));

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(onImported).toHaveBeenCalledWith("pdf-forms");
    expect(observed.publishPosts).toEqual([]);
    expect(observed.discardDeletes).toEqual([]);
    expect(toastTexts()).not.toContain(KEPT_TOAST);
  });
});

describe("SkillImportDialog step 3: Publish", () => {
  it("publishes the landed version, confirms it in a toast, closes and reports the skill", async () => {
    const { observed, onImported, onOpenChange, user } = await reviewOf(receipt());

    await user.click(dialogButton(COPY.publish));

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(observed.publishPosts).toEqual(["pdf-forms@1"]);
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(onImported).toHaveBeenCalledWith("pdf-forms");
    expect(toastTexts()).toContain("Published version 1 of PDF Forms");
    expect(observed.discardDeletes).toEqual([]);
  });

  it("does not report the skill before the publish has answered", async () => {
    const { onImported } = await reviewOf(receipt());

    expect(onImported).not.toHaveBeenCalled();
  });
});

describe("SkillImportDialog step 3: Keep as draft", () => {
  it("closes without another request, reports the skill and says where to publish it later", async () => {
    const { observed, onImported, onOpenChange, user } = await reviewOf(receipt());

    await user.click(dialogButton(COPY.keepDraft));

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(onImported).toHaveBeenCalledTimes(1);
    expect(onImported).toHaveBeenCalledWith("pdf-forms");
    expect(toastTexts()).toContain(KEPT_TOAST);
    expect(observed.publishPosts).toEqual([]);
    expect(observed.discardDeletes).toEqual([]);
  });
});

describe("SkillImportDialog step 3: Discard draft", () => {
  it("asks first, saying a first import is removed and can be imported again", async () => {
    const { observed, user } = await reviewOf(receipt());

    await user.click(dialogButton(COPY.discard));

    const confirm = await confirmDiscardDialog();
    expect(
      within(confirm).getByText(
        "The imported skill is removed from the workspace. You can import it again later.",
      ),
    ).toBeInTheDocument();
    expect(observed.discardDeletes).toEqual([]);
  });

  it("keeps the draft and the review open when the question is cancelled", async () => {
    const { observed, onOpenChange, user } = await reviewOf(receipt());
    await user.click(dialogButton(COPY.discard));
    const confirm = await confirmDiscardDialog();

    await user.click(within(confirm).getByRole("button", { name: "Cancel" }));

    expect(
      await screen.findByRole("heading", { name: COPY.createdTitle }),
    ).toBeInTheDocument();
    expect(observed.discardDeletes).toEqual([]);
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it.each([
    ["the server removed it", 204 as const],
    ["the skill was already gone", 404 as const],
  ])("deletes the draft version, closes and refreshes the list when %s", async (_case, discardStatus) => {
    const { observed, onImported, onOpenChange, user } = await reviewOf(
      receipt(),
      { discardStatus },
    );
    const listFetchesBefore = observed.skillListFetches;
    await user.click(dialogButton(COPY.discard));
    const confirm = await confirmDiscardDialog();

    await user.click(within(confirm).getByRole("button", { name: COPY.discard }));

    await waitFor(() => expect(onOpenChange).toHaveBeenLastCalledWith(false));
    expect(observed.discardDeletes).toEqual(["pdf-forms@1"]);
    await waitFor(() =>
      expect(observed.skillListFetches).toBeGreaterThan(listFetchesBefore),
    );
    expect(onImported).not.toHaveBeenCalled();
    expect(observed.publishPosts).toEqual([]);
    expect(toastTexts()).not.toContain(KEPT_TOAST);
  });

  it("takes the discarded skill out of the list", async () => {
    const { user } = await reviewOf(receipt());
    await waitFor(() => expect(listedSkillSlugs()).toBe("pdf-forms"));
    await user.click(dialogButton(COPY.discard));
    const confirm = await confirmDiscardDialog();

    await user.click(within(confirm).getByRole("button", { name: COPY.discard }));

    await waitFor(() => expect(listedSkillSlugs()).toBe(""));
  });

  it("stays open when the version turns out not to be a draft any more", async () => {
    const { observed, onOpenChange, user } = await reviewOf(receipt(), {
      discardStatus: 409,
    });
    await user.click(dialogButton(COPY.discard));
    const confirm = await confirmDiscardDialog();

    await user.click(within(confirm).getByRole("button", { name: COPY.discard }));

    await waitFor(() => expect(observed.discardDeletes).toEqual(["pdf-forms@1"]));
    await new Promise((settle) => setTimeout(settle, 60));
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });
});

describe("SkillImportDialog step 3: a member who can import but not publish", () => {
  beforeEach(() => {
    roleState.current = "member";
  });

  it("sees why there is no Publish, and can still keep or discard the draft", async () => {
    await reviewOf(receipt());

    expect(await inDialog().findByText(NEEDS_PUBLISHER)).toBeInTheDocument();
    expect(queryDialogButton(COPY.publish)).not.toBeInTheDocument();
    expect(dialogButton(COPY.keepDraft)).toBeEnabled();
    expect(dialogButton(COPY.discard)).toBeEnabled();
    expect(dialogButton("Copy link")).toBeInTheDocument();
  });

  it("can keep the draft", async () => {
    const { observed, onImported, user } = await reviewOf(receipt());

    await user.click(dialogButton(COPY.keepDraft));

    await waitFor(() => expect(onImported).toHaveBeenCalledWith("pdf-forms"));
    expect(observed.publishPosts).toEqual([]);
  });

  it("can discard the draft they imported", async () => {
    const { observed, user } = await reviewOf(receipt());
    await user.click(dialogButton(COPY.discard));
    const confirm = await confirmDiscardDialog();

    await user.click(within(confirm).getByRole("button", { name: COPY.discard }));

    await waitFor(() => expect(observed.discardDeletes).toEqual(["pdf-forms@1"]));
  });
});

describe("SkillImportDialog step 3: licensing is out of scope", () => {
  const LICENCE_WORDING = /licen[cs]e/i;

  it.each([
    ["states no licence", { declared: null, files: [], repo_spdx: null }],
    [
      "sits in a repository GitHub cannot classify",
      { declared: null, files: [], repo_spdx: "NOASSERTION" },
    ],
  ])("raises nothing about licensing when the skill %s", async (_case, license) => {
    const { user } = await reviewOf(receipt({ license }));
    await expandAllRows(user);

    expect(inDialog().queryByText(LICENCE_WORDING)).not.toBeInTheDocument();
    expect(inDialog().queryByText(/NOASSERTION/)).not.toBeInTheDocument();
    expect(dialogButton(COPY.publish)).toBeEnabled();
  });

  it("asks for no licence confirmation before publishing", async () => {
    const { observed, user } = await reviewOf(
      receipt({ license: { declared: null, files: [], repo_spdx: null } }),
    );

    expect(inDialog().queryByRole("checkbox")).not.toBeInTheDocument();
    await user.click(dialogButton(COPY.publish));

    await waitFor(() => expect(observed.publishPosts).toEqual(["pdf-forms@1"]));
    expect(screen.queryByText(LICENCE_WORDING)).not.toBeInTheDocument();
  });

  it("shows a stated licence as plain information at most, with no warning beside it", async () => {
    const { user } = await reviewOf(
      receipt({
        license: {
          declared: "Apache-2.0",
          files: ["LICENSE.txt"],
          repo_spdx: "Apache-2.0",
        },
      }),
    );
    await expandAllRows(user);

    expect(inDialog().queryByText(/No licen[cs]e was found/i)).not.toBeInTheDocument();
    expect(inDialog().queryByText(/Check that you may use/i)).not.toBeInTheDocument();
    expect(inDialog().queryByText(/not recognised/i)).not.toBeInTheDocument();
    expect(inDialog().queryByRole("checkbox")).not.toBeInTheDocument();
    expect(dialogButton(COPY.publish)).toBeEnabled();
  });

  it("reports a left-out licence file like any other file", async () => {
    const { user } = await reviewOf(
      receipt({
        incomplete: true,
        excluded: [
          {
            path: "LICENSE.txt",
            size: 11 * 1024,
            reason: "excluded_by_caller",
            role: "content",
          },
        ],
      }),
    );
    await expandAllRows(user);

    const licenceMentions = inDialog().getAllByText(LICENCE_WORDING);
    for (const mention of licenceMentions) {
      expect(mention.textContent ?? "").toMatch(/LICENSE\.txt/);
      expect(mention.textContent ?? "").not.toMatch(/warning|permission|may not|check/i);
    }
    expect(dialogButton(COPY.publish)).toBeEnabled();
  });
});
