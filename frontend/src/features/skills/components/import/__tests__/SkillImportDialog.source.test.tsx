// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, within } from "@/test/test-utils";

// Step 1 of the import dialog: name a public GitHub repository, or pick a
// suggested one. Listing a repository spends the same per-person budget as
// importing a skill, so nothing is sent until the person asks for it.
vi.mock("@/hooks/useWorkspaceAdmin", async () =>
  (await import("./import-role-state")).workspaceAdminMock,
);

import { roleState } from "./import-role-state";
import {
  ANTHROPIC_SOURCE,
  COPY,
  PINNED_SOURCE,
  REPOSITORY,
  SOURCE_NOTE,
  deferred,
  dialogButton,
  findStepOne,
  inDialog,
  landed,
  listRepository,
  listed,
  namedSource,
  queryDialogButton,
  renderImportDialog,
  sentFields,
  sourceBox,
  stepMarkers,
  stepTwoHeading,
  stubWorkspace,
  waitForImportCount,
  PDF_FORMS,
  type ImportAnswer,
} from "./skill-import-harness";

const INVALID_SHAPE = "Use owner/repo, owner/repo@ref or a github.com link.";
const SINGLE_SKILL_NOTE =
  "This link points at one skill. It will be imported as a draft.";
const TREE_URL = "https://github.com/anthropics/skills/tree/main/skills/pdf-forms";
const BLOB_URL =
  "https://github.com/anthropics/skills/blob/main/skills/pdf-forms/SKILL.md";

beforeEach(() => {
  roleState.current = "admin";
});

async function findSourcesList() {
  return inDialog().findByRole("list", { name: COPY.suggested });
}

async function findSourceCard(name: string) {
  const cards = within(await findSourcesList()).getAllByRole("listitem");
  const card = cards.find((item) => (item.textContent ?? "").includes(name));
  if (!card) throw new Error('no suggested source card for "' + name + '"');
  return card;
}

describe("SkillImportDialog step 1: the dialog", () => {
  it("opens on the Source step and says that an import lands as a draft", async () => {
    stubWorkspace();
    renderImportDialog();

    const dialog = await findStepOne();

    expect(within(dialog).getByText(COPY.intro)).toBeInTheDocument();
    expect(stepMarkers()).toEqual(["1Source", "2Pick a skill", "3Review"]);
  });

  it("offers one box for the repository, with its placeholder and the public-only note", async () => {
    stubWorkspace();
    renderImportDialog();
    await findStepOne();

    expect(sourceBox()).toHaveAttribute(
      "placeholder",
      "owner/repo, owner/repo@branch or a github.com link",
    );
    expect(sourceBox()).toHaveValue("");
    expect(inDialog().getByText("Public repositories only.")).toBeInTheDocument();
    expect(dialogButton(COPY.findSkills)).toBeInTheDocument();
  });

  it("explains the request budget behind an info tooltip, not as page text", async () => {
    const budgetHelp =
      "Listing a repository and importing a skill each count toward a limit of 10 requests a minute and 60 an hour per person.";
    stubWorkspace();
    const { user } = renderImportDialog();
    await findStepOne();

    expect(screen.queryByText(budgetHelp)).not.toBeInTheDocument();

    await user.hover(dialogButton(budgetHelp));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(budgetHelp);
  });
});

describe("SkillImportDialog step 1: what the box accepts", () => {
  it.each([
    ["owner/repo", "anthropics/skills", "anthropics/skills"],
    ["owner/repo@ref", "anthropics/skills@v1.2", "anthropics/skills@v1.2"],
    [
      "a repository URL",
      "https://github.com/anthropics/skills",
      "https://github.com/anthropics/skills",
    ],
    [
      "a tree URL that names only a branch",
      "https://github.com/anthropics/skills/tree/main",
      "https://github.com/anthropics/skills/tree/main",
    ],
  ])("lists the skills of %s without naming a path", async (_form, typed, named) => {
    const observed = stubWorkspace();
    const { user } = renderImportDialog();

    await listRepository(user, typed);

    await waitForImportCount(observed, 1);
    expect(namedSource(observed.importBodies[0])).toBe(named);
    const sent = sentFields(observed.importBodies[0]);
    expect(sent).not.toHaveProperty("path");
    expect(sent).not.toHaveProperty("slug");
    expect(sent).not.toHaveProperty("exclude");
  });

  it("sends the listing when Enter is pressed in the box", async () => {
    const observed = stubWorkspace();
    const { user } = renderImportDialog();
    await findStepOne();

    await user.type(sourceBox(), REPOSITORY + "{Enter}");

    await waitForImportCount(observed, 1);
    expect(sentFields(observed.importBodies[0])).toEqual({ source: REPOSITORY });
  });

  it("ignores spaces around the pasted text", async () => {
    const observed = stubWorkspace();
    const { user } = renderImportDialog();

    await listRepository(user, "  " + REPOSITORY + "  ");

    await waitForImportCount(observed, 1);
    expect(sentFields(observed.importBodies[0])).toEqual({ source: REPOSITORY });
  });

  it.each([
    ["free text", "pdf forms please"],
    ["a single word", "anthropics"],
    ["another host", "https://gitlab.com/anthropics/skills"],
    ["a URL with a query", "https://github.com/anthropics/skills?tab=readme"],
    ["a URL with a fragment", "https://github.com/anthropics/skills#readme"],
    ["an at sign without a ref", "anthropics/skills@"],
    ["a GitHub page that is not a repository", "https://github.com/anthropics"],
  ])("refuses %s in place and sends nothing", async (_case, typed) => {
    const observed = stubWorkspace();
    const { user } = renderImportDialog();

    await listRepository(user, typed);

    expect(await inDialog().findByText(INVALID_SHAPE)).toBeInTheDocument();
    expect(sourceBox()).toBeInvalid();
    expect(observed.importBodies).toEqual([]);
    expect(stepMarkers()[0]).toBe("1Source");
  });

  it("drops the refusal once the text is fixed", async () => {
    const observed = stubWorkspace();
    const { user } = renderImportDialog();
    await listRepository(user, "anthropics");
    await inDialog().findByText(INVALID_SHAPE);

    await user.clear(sourceBox());
    await user.type(sourceBox(), REPOSITORY);

    expect(inDialog().queryByText(INVALID_SHAPE)).not.toBeInTheDocument();
    await user.click(dialogButton(COPY.findSkills));
    await waitForImportCount(observed, 1);
  });
});

describe("SkillImportDialog step 1: nothing is listed until asked", () => {
  it("sends no request when the dialog opens, with or without suggested sources", async () => {
    const observed = stubWorkspace({ sources: [ANTHROPIC_SOURCE, PINNED_SOURCE] });
    renderImportDialog();

    await findSourcesList();

    expect(observed.importBodies).toEqual([]);
  });

  it("sends no request while the person types or pastes", async () => {
    const observed = stubWorkspace();
    const { user } = renderImportDialog();
    await findStepOne();

    await user.type(sourceBox(), REPOSITORY);
    await user.clear(sourceBox());
    await user.click(sourceBox());
    await user.paste(TREE_URL);
    await user.tab();

    expect(observed.importBodies).toEqual([]);
  });

  it("opens with the source it was given filled in, and still waits for the button", async () => {
    const observed = stubWorkspace();
    renderImportDialog({ source: REPOSITORY, ref: null });
    await findStepOne();

    expect(sourceBox()).toHaveValue(REPOSITORY);
    expect(observed.importBodies).toEqual([]);
    expect(stepMarkers()[0]).toBe("1Source");
  });

  it("lists a prefilled pinned source at its ref once the button is pressed", async () => {
    const observed = stubWorkspace();
    const { user } = renderImportDialog({
      source: PINNED_SOURCE.source,
      ref: PINNED_SOURCE.ref,
    });
    await findStepOne();
    expect((sourceBox() as HTMLInputElement).value).toContain(
      PINNED_SOURCE.source,
    );

    await user.click(dialogButton(COPY.findSkills));

    await waitForImportCount(observed, 1);
    expect(namedSource(observed.importBodies[0])).toBe("acme-eng/playbooks@v2");
    expect(sentFields(observed.importBodies[0])).not.toHaveProperty("path");
  });

  it("opens empty when the request names no source", async () => {
    stubWorkspace();
    renderImportDialog({ source: "", ref: null });
    await findStepOne();

    expect(sourceBox()).toHaveValue("");
  });
});

describe("SkillImportDialog step 1: a link to one skill", () => {
  it.each([
    ["a tree URL to the skill folder", TREE_URL],
    ["a blob URL to its SKILL.md", BLOB_URL],
  ])("announces that %s imports that skill and renames the button", async (_form, url) => {
    stubWorkspace({ imports: [landed()] });
    const { user } = renderImportDialog();
    await findStepOne();
    expect(inDialog().queryByText(SINGLE_SKILL_NOTE)).not.toBeInTheDocument();

    await user.click(sourceBox());
    await user.paste(url);

    expect(await inDialog().findByText(SINGLE_SKILL_NOTE)).toBeInTheDocument();
    expect(dialogButton(COPY.importThisSkill)).toBeInTheDocument();
    expect(queryDialogButton(COPY.findSkills)).not.toBeInTheDocument();
  });

  it.each([
    ["a tree URL to the skill folder", TREE_URL],
    ["a blob URL to its SKILL.md", BLOB_URL],
  ])("imports from %s with one request that carries the link as pasted", async (_form, url) => {
    const observed = stubWorkspace({ imports: [landed()] });
    const { user } = renderImportDialog();
    await findStepOne();
    await user.click(sourceBox());
    await user.paste(url);

    await user.click(dialogButton(COPY.importThisSkill));

    expect(
      await inDialog().findByRole("heading", { name: COPY.createdTitle }),
    ).toBeInTheDocument();
    // The backend reads the ref and the path out of the link. A second,
    // path-less request would be a listing and spend another budget unit.
    expect(observed.importBodies.map(sentFields)).toEqual([{ source: url }]);
    expect(stepMarkers()).toEqual(["Source", "Pick a skill", "3Review"]);
  });

  it("goes back to listing when the link is replaced by a repository", async () => {
    stubWorkspace();
    const { user } = renderImportDialog();
    await findStepOne();
    await user.click(sourceBox());
    await user.paste(TREE_URL);
    await inDialog().findByText(SINGLE_SKILL_NOTE);

    await user.clear(sourceBox());
    await user.type(sourceBox(), REPOSITORY);

    expect(inDialog().queryByText(SINGLE_SKILL_NOTE)).not.toBeInTheDocument();
    expect(dialogButton(COPY.findSkills)).toBeInTheDocument();
  });
});

describe("SkillImportDialog step 1: suggested sources", () => {
  it("shows each source as a card with its name, publisher, description and known skills", async () => {
    stubWorkspace({ sources: [ANTHROPIC_SOURCE, PINNED_SOURCE] });
    renderImportDialog();

    const card = within(await findSourceCard(ANTHROPIC_SOURCE.name));

    expect(card.getByText(ANTHROPIC_SOURCE.name)).toBeInTheDocument();
    expect(card.getAllByText(/Anthropic(?! Skills)/)).not.toHaveLength(0);
    expect(card.getByText(ANTHROPIC_SOURCE.description)).toBeInTheDocument();
    expect(card.getAllByText(/docx/)).not.toHaveLength(0);
    expect(card.getAllByText(/xlsx/)).not.toHaveLength(0);
    expect(card.getByRole("button", { name: /browse/i })).toBeInTheDocument();
  });

  it("keeps the order the server sent", async () => {
    stubWorkspace({ sources: [PINNED_SOURCE, ANTHROPIC_SOURCE] });
    renderImportDialog();

    const cards = within(await findSourcesList()).getAllByRole("listitem");

    expect(cards[0]).toHaveTextContent(PINNED_SOURCE.name);
    expect(cards[1]).toHaveTextContent(ANTHROPIC_SOURCE.name);
  });

  it("keeps a source's note behind an info tooltip", async () => {
    stubWorkspace({ sources: [ANTHROPIC_SOURCE, PINNED_SOURCE] });
    const { user } = renderImportDialog();
    const card = within(await findSourceCard(PINNED_SOURCE.name));

    expect(screen.queryByText(SOURCE_NOTE)).not.toBeInTheDocument();

    await user.hover(card.getByRole("button", { name: SOURCE_NOTE }));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(SOURCE_NOTE);
  });

  it("gives a source without a note no info control", async () => {
    stubWorkspace({ sources: [ANTHROPIC_SOURCE] });
    renderImportDialog();

    const card = within(await findSourceCard(ANTHROPIC_SOURCE.name));

    expect(card.getAllByRole("button")).toHaveLength(1);
  });

  it("lists a source only when its Browse button is pressed, at the ref the source pins", async () => {
    const observed = stubWorkspace({ sources: [ANTHROPIC_SOURCE, PINNED_SOURCE] });
    const { user } = renderImportDialog();
    const card = within(await findSourceCard(PINNED_SOURCE.name));
    expect(observed.importBodies).toEqual([]);

    await user.click(card.getByRole("button", { name: /browse/i }));

    await stepTwoHeading(PINNED_SOURCE.source);
    expect(observed.importBodies).toHaveLength(1);
    expect(namedSource(observed.importBodies[0])).toBe("acme-eng/playbooks@v2");
    expect(sentFields(observed.importBodies[0])).not.toHaveProperty("path");
  });

  it("leaves the section out when the server suggests no sources", async () => {
    stubWorkspace({ sources: [] });
    renderImportDialog();
    await findStepOne();
    await waitFor(() => expect(sourceBox()).toBeInTheDocument());

    expect(inDialog().queryByText(COPY.suggested)).not.toBeInTheDocument();
    expect(
      inDialog().queryByRole("list", { name: COPY.suggested }),
    ).not.toBeInTheDocument();
  });
});

describe("SkillImportDialog step 1: while GitHub is being read", () => {
  it("says which repository is being read and offers Cancel", async () => {
    const answer = deferred<ImportAnswer>();
    stubWorkspace({ imports: [() => answer.promise] });
    const { user } = renderImportDialog();

    await listRepository(user);

    expect(
      await inDialog().findByText("Reading anthropics/skills on GitHub"),
    ).toBeInTheDocument();
    expect(dialogButton("Cancel")).toBeInTheDocument();

    answer.resolve(listed([PDF_FORMS]));
    await stepTwoHeading();
  });

  it("does not send a second request while one is in flight", async () => {
    const answer = deferred<ImportAnswer>();
    const observed = stubWorkspace({ imports: [() => answer.promise] });
    const { user } = renderImportDialog();
    await findStepOne();

    await user.type(sourceBox(), REPOSITORY + "{Enter}");
    await inDialog().findByText("Reading anthropics/skills on GitHub");
    await user.keyboard("{Enter}");

    expect(observed.importBodies).toHaveLength(1);
    answer.resolve(listed([PDF_FORMS]));
    await stepTwoHeading();
  });

  it("returns to the source, text kept, when the read is cancelled, and ignores the late answer", async () => {
    const answer = deferred<ImportAnswer>();
    stubWorkspace({ imports: [() => answer.promise] });
    const { user } = renderImportDialog();
    await listRepository(user);
    await inDialog().findByText("Reading anthropics/skills on GitHub");

    await user.click(dialogButton("Cancel"));

    expect(await inDialog().findByRole("button", { name: COPY.findSkills })).toBeEnabled();
    expect(sourceBox()).toHaveValue(REPOSITORY);

    answer.resolve(listed([PDF_FORMS]));
    await new Promise((settle) => setTimeout(settle, 60));
    expect(stepMarkers()[0]).toBe("1Source");
    expect(inDialog().queryByText("Fill and extract PDF forms.")).not.toBeInTheDocument();
  });
});
