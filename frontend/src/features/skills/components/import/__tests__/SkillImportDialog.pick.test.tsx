// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { within } from "@/test/test-utils";

// Step 2 of the import dialog: the skills a repository holds, as cards. The
// person picks one and imports it as a draft.
vi.mock("@/hooks/useWorkspaceAdmin", async () =>
  (await import("./import-role-state")).workspaceAdminMock,
);

import { roleState } from "./import-role-state";
import {
  COMMIT,
  COPY,
  DOCX_EDITOR,
  PDF_FORMS,
  PDF_FORMS_PATH,
  PINNED_SOURCE,
  REPOSITORY,
  SLIDE_DECKS,
  candidate,
  candidateCard,
  chooseCandidate,
  dialogButton,
  findStepOne,
  inDialog,
  landed,
  listRepository,
  listed,
  queryCandidateCard,
  renderImportDialog,
  sentFields,
  sourceBox,
  stepMarkers,
  stepTwoHeading,
  stubWorkspace,
  unreadCandidate,
  type CandidateFixture,
} from "./skill-import-harness";

const FILTER_PLACEHOLDER = "Filter by name, description or folder";
// One sentence in the spec; the heading and its explanation may be two elements.
const MORE_SKILLS_HEADING = /More skills \(listed by folder\)/;
const MORE_SKILLS_NOTE =
  /Names and descriptions are read for the first 30 skills only\./;
const NEEDS_PUBLISHER_NOTE =
  "You can import a draft. Someone who can manage skills has to publish it.";
const DESCRIBED_LIMIT = 30;

beforeEach(() => {
  roleState.current = "admin";
});

function describedCandidates(count: number): CandidateFixture[] {
  return Array.from({ length: count }, (_, index) => {
    const number = String(index + 1).padStart(2, "0");
    return candidate("skills/method-" + number, {
      name: "method-" + number,
      description: "Checklist number " + number,
    });
  });
}

async function listCandidates(
  candidates: CandidateFixture[],
  candidatesTotal = candidates.length,
) {
  const observed = stubWorkspace({
    imports: [listed(candidates, candidatesTotal), landed()],
  });
  const rendered = renderImportDialog();
  await listRepository(rendered.user);
  await stepTwoHeading();
  return { observed, ...rendered };
}

function filterBox() {
  return inDialog().getByRole("searchbox");
}

describe("SkillImportDialog step 2: the listing", () => {
  it("names the repository and the commit that was read, linking to that commit on GitHub", async () => {
    await listCandidates([PDF_FORMS, DOCX_EDITOR, SLIDE_DECKS]);

    const commitUrl = "https://github.com/anthropics/skills/tree/" + COMMIT;
    const commitLink = inDialog()
      .getAllByRole("link")
      .find((link) => link.getAttribute("href") === commitUrl);
    if (!commitLink) throw new Error("no link to " + commitUrl);
    expect(commitLink).toHaveAccessibleName();
    expect(commitLink).toHaveAttribute("target", "_blank");
    expect(commitLink.getAttribute("rel") ?? "").toContain("noopener");
    expect(inDialog().getByText("3 skills found")).toBeInTheDocument();
    expect(stepMarkers()).toEqual(["Source", "2Pick a skill", "3Review"]);
  });

  it("shows a candidate with its name, description, folder, file count and size", async () => {
    await listCandidates([PDF_FORMS, DOCX_EDITOR]);

    const card = within(candidateCard("pdf-forms"));

    expect(card.getByText("pdf-forms")).toBeInTheDocument();
    expect(card.getByText("Fill and extract PDF forms.")).toBeInTheDocument();
    expect(card.getByText(PDF_FORMS_PATH)).toBeInTheDocument();
    expect(card.getByText("12 files")).toBeInTheDocument();
    expect(card.getByText(/^148(\.0)? KB$/)).toBeInTheDocument();
  });

  it("calls a skill at the top of the repository 'Repository root'", async () => {
    await listCandidates([
      candidate(".", { name: "whole-repo-skill", description: "One skill." }),
    ]);

    expect(
      within(candidateCard("whole-repo-skill")).getByText("Repository root"),
    ).toBeInTheDocument();
  });

  it("shows a candidate that could not be read with the server's reason, and does not let it be picked", async () => {
    const serverReason = "SKILL.md has no name in its front matter";
    await listCandidates([
      PDF_FORMS,
      candidate("skills/broken-skill", {
        name: null,
        description: null,
        warning: serverReason,
      }),
    ]);

    const broken = candidateCard("broken-skill");

    expect(broken).toHaveTextContent(
      "This skill cannot be read: " + serverReason,
    );
    expect(broken).toBeDisabled();
    expect(broken).not.toHaveTextContent("Description not read.");
  });

  it("flags a candidate over the file or size limit and still lets it be picked", async () => {
    const { user } = await listCandidates([
      candidate("skills/many-files", { files: 129 }),
      candidate("skills/heavy-assets", { bytes: 8 * 1024 * 1024 + 1 }),
      candidate("skills/at-the-limit", { files: 128, bytes: 8 * 1024 * 1024 }),
    ]);

    expect(candidateCard("many-files")).toHaveTextContent("Over 128 files");
    expect(candidateCard("many-files")).not.toHaveTextContent(/Over 8(\.0)? MB/);
    expect(candidateCard("heavy-assets")).toHaveTextContent(/Over 8(\.0)? MB/);
    expect(candidateCard("at-the-limit")).not.toHaveTextContent(/Over /);

    await user.click(candidateCard("many-files"));
    expect(candidateCard("many-files")).toHaveAttribute("aria-pressed", "true");
    expect(dialogButton(COPY.importAsDraft)).toBeEnabled();
  });

  it("marks a candidate this workspace already imported, and still lets it be picked", async () => {
    stubWorkspace({
      imports: [listed([PDF_FORMS, DOCX_EDITOR])],
      skills: [
        {
          slug: "pdf-forms",
          name: "PDF Forms",
          // skill_origin lowercases the owner and the repository.
          origin: "github:anthropics/skills/" + PDF_FORMS_PATH,
          latest_published_version: 2,
        },
      ],
    });
    const { user } = renderImportDialog();
    await listRepository(user, "Anthropics/Skills");
    await inDialog().findByText("2 skills found");

    expect(candidateCard("pdf-forms")).toHaveTextContent(/Already imported/);
    expect(candidateCard("docx-editor")).not.toHaveTextContent(
      /Already imported/,
    );
    expect(candidateCard("pdf-forms")).toBeEnabled();
  });

  it("says what a skill is when the repository holds none, and offers the way back", async () => {
    const { user } = await listCandidates([]);

    expect(
      inDialog().getByText(
        "No skills found in anthropics/skills. A skill is a folder that contains a SKILL.md file.",
      ),
    ).toBeInTheDocument();

    await user.click(dialogButton(COPY.back));

    await findStepOne();
    expect(sourceBox()).toHaveValue(REPOSITORY);
  });
});

describe("SkillImportDialog step 2: skills past the first 30", () => {
  const unread = [
    unreadCandidate("skills/terraform-review"),
    unreadCandidate("skills/release-train"),
  ];

  it("lists them by folder under a note that says why they have no description", async () => {
    await listCandidates([...describedCandidates(DESCRIBED_LIMIT), ...unread]);

    expect(inDialog().getByText(MORE_SKILLS_HEADING)).toBeInTheDocument();
    expect(inDialog().getByText(MORE_SKILLS_NOTE)).toBeInTheDocument();
    const card = within(candidateCard("terraform-review"));
    expect(card.getByText("terraform-review")).toBeInTheDocument();
    expect(card.getByText("skills/terraform-review")).toBeInTheDocument();
    expect(card.getByText("Description not read.")).toBeInTheDocument();
    expect(card.getByText("3 files")).toBeInTheDocument();
  });

  it("places them after every described skill", async () => {
    await listCandidates([...describedCandidates(DESCRIBED_LIMIT), ...unread]);

    const note = inDialog().getByText(MORE_SKILLS_HEADING);
    const lastDescribed = candidateCard("method-30");
    const firstUnread = candidateCard("terraform-review");

    expect(
      lastDescribed.compareDocumentPosition(note) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      note.compareDocumentPosition(firstUnread) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("shows no such note when every skill was read", async () => {
    await listCandidates(describedCandidates(DESCRIBED_LIMIT));

    expect(inDialog().queryByText(MORE_SKILLS_HEADING)).not.toBeInTheDocument();
    expect(inDialog().queryByText(MORE_SKILLS_NOTE)).not.toBeInTheDocument();
    expect(inDialog().queryByText("Description not read.")).not.toBeInTheDocument();
  });

  it("imports one of them by its folder", async () => {
    const { observed, user } = await listCandidates([
      ...describedCandidates(DESCRIBED_LIMIT),
      ...unread,
    ]);

    await user.click(candidateCard("release-train"));
    await user.click(dialogButton(COPY.importAsDraft));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[1])).toEqual({
      source: REPOSITORY,
      path: "skills/release-train",
    });
  });

  it("says how many filter matches come from the folder name alone", async () => {
    const { user } = await listCandidates([
      ...describedCandidates(DESCRIBED_LIMIT),
      ...unread,
    ]);

    await user.type(filterBox(), "terraform");

    expect(candidateCard("terraform-review")).toBeInTheDocument();
    expect(queryCandidateCard("release-train")).not.toBeInTheDocument();
    expect(
      inDialog().getByText("1 of these is matched by folder name only."),
    ).toBeInTheDocument();
  });
});

describe("SkillImportDialog step 2: the filter box", () => {
  const nine = [
    PDF_FORMS,
    DOCX_EDITOR,
    SLIDE_DECKS,
    candidate("skills/incident-review", {
      name: "incident-review",
      description: "Write a blameless postmortem.",
    }),
    candidate("ops/runbooks/oncall-handover", {
      name: "handover",
      description: "Hand the pager to the next person.",
    }),
    ...describedCandidates(4),
  ];

  it("appears only when there are more than 8 candidates", async () => {
    await listCandidates(nine.slice(0, 8));

    expect(inDialog().queryByRole("searchbox")).not.toBeInTheDocument();
  });

  it("carries the placeholder that says what it searches", async () => {
    await listCandidates(nine);

    expect(filterBox()).toHaveAttribute("placeholder", FILTER_PLACEHOLDER);
  });

  it.each([
    ["name", "docx", "docx-editor"],
    ["description", "postmortem", "incident-review"],
    ["folder", "runbooks", "handover"],
    ["any letter case", "POSTMORTEM", "incident-review"],
  ])("narrows the cards by %s", async (_field, typed, expectedTitle) => {
    const { user } = await listCandidates(nine);

    await user.type(filterBox(), typed);

    expect(candidateCard(expectedTitle)).toBeInTheDocument();
    expect(queryCandidateCard("slide-decks")).not.toBeInTheDocument();
    expect(queryCandidateCard("method-01")).not.toBeInTheDocument();
  });

  it("brings every card back when it is cleared, and sends nothing", async () => {
    const { observed, user } = await listCandidates(nine);
    await user.type(filterBox(), "docx");

    await user.clear(filterBox());

    expect(candidateCard("slide-decks")).toBeInTheDocument();
    expect(candidateCard("method-01")).toBeInTheDocument();
    expect(observed.importBodies).toHaveLength(1);
  });
});

describe("SkillImportDialog step 2: a truncated listing", () => {
  it("says how many skills are shown out of the total, and how to reach the rest", async () => {
    const shown = describedCandidates(12);
    await listCandidates(shown, 40);

    expect(inDialog().getByText("40 skills found")).toBeInTheDocument();
    expect(
      inDialog().getByText(
        "Showing 12 of 40 skills. To import one that is not listed, paste the link to its folder on GitHub.",
      ),
    ).toBeInTheDocument();
  });

  it("says nothing of the kind when the listing is complete", async () => {
    await listCandidates(describedCandidates(12));

    expect(inDialog().queryByText(/^Showing \d+ of/)).not.toBeInTheDocument();
  });
});

describe("SkillImportDialog step 2: importing the picked skill", () => {
  it("keeps Import as draft off until a card is picked", async () => {
    const { user } = await listCandidates([PDF_FORMS, DOCX_EDITOR]);

    expect(dialogButton(COPY.importAsDraft)).toBeDisabled();
    expect(candidateCard("pdf-forms")).toHaveAttribute("aria-pressed", "false");

    await user.click(candidateCard("pdf-forms"));

    expect(candidateCard("pdf-forms")).toHaveAttribute("aria-pressed", "true");
    expect(candidateCard("docx-editor")).toHaveAttribute("aria-pressed", "false");
    expect(dialogButton(COPY.importAsDraft)).toBeEnabled();
  });

  it("sends nothing when a card is only picked", async () => {
    const { observed, user } = await listCandidates([PDF_FORMS, DOCX_EDITOR]);

    await user.click(candidateCard("pdf-forms"));
    await user.click(candidateCard("docx-editor"));

    expect(observed.importBodies).toHaveLength(1);
  });

  it("imports the picked skill by its path, with no slug and nothing left out", async () => {
    const { observed, user } = await listCandidates([PDF_FORMS, DOCX_EDITOR]);

    await chooseCandidate(user, "pdf-forms");

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(observed.importBodies.map(sentFields)).toEqual([
      { source: REPOSITORY },
      { source: REPOSITORY, path: PDF_FORMS_PATH },
    ]);
  });

  it("imports a skill at the top of the repository with the path '.'", async () => {
    const { observed, user } = await listCandidates([
      candidate(".", { name: "whole-repo-skill" }),
    ]);

    await chooseCandidate(user, "whole-repo-skill");

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    expect(sentFields(observed.importBodies[1])).toEqual({
      source: REPOSITORY,
      path: ".",
    });
  });

  it("imports from a pinned source at the same ref the listing used", async () => {
    const observed = stubWorkspace({
      imports: [listed([PDF_FORMS]), landed()],
      sources: [PINNED_SOURCE],
    });
    const { user } = renderImportDialog();
    const sources = await inDialog().findByRole("list", { name: COPY.suggested });
    await user.click(within(sources).getByRole("button", { name: /browse/i }));
    await stepTwoHeading(PINNED_SOURCE.source);

    await user.click(candidateCard("pdf-forms"));
    await user.click(dialogButton(COPY.importAsDraft));

    await inDialog().findByRole("heading", { name: COPY.createdTitle });
    const sent = sentFields(observed.importBodies[1]);
    expect(sent.path).toBe(PDF_FORMS_PATH);
    expect(String(sent.source) + (sent.ref ? "@" + sent.ref : "")).toBe(
      "acme-eng/playbooks@v2",
    );
  });

  it("returns to the Source step with the repository still in the box, and lists nothing again", async () => {
    const { observed, user } = await listCandidates([PDF_FORMS, DOCX_EDITOR]);

    await user.click(dialogButton(COPY.back));

    await findStepOne();
    expect(sourceBox()).toHaveValue(REPOSITORY);
    expect(stepMarkers()[0]).toBe("1Source");
    expect(observed.importBodies).toHaveLength(1);
  });
});

describe("SkillImportDialog step 2: who may publish", () => {
  it("tells a member who cannot publish that the draft will need a publisher", async () => {
    roleState.current = "member";
    await listCandidates([PDF_FORMS]);

    expect(await inDialog().findByText(NEEDS_PUBLISHER_NOTE)).toBeInTheDocument();
    expect(dialogButton(COPY.importAsDraft)).toBeInTheDocument();
  });

  it("says nothing of the kind to an admin", async () => {
    await listCandidates([PDF_FORMS]);

    expect(inDialog().queryByText(NEEDS_PUBLISHER_NOTE)).not.toBeInTheDocument();
  });

  it("says nothing of the kind to a member who may publish under the workspace policy", async () => {
    roleState.current = "member";
    stubWorkspace({ imports: [listed([PDF_FORMS])], policy: "trusted_team" });
    const { user } = renderImportDialog();
    await listRepository(user);
    await stepTwoHeading();
    // The policy read settles after the listing: wait for the rights to land.
    await new Promise((settle) => setTimeout(settle, 60));

    expect(inDialog().queryByText(NEEDS_PUBLISHER_NOTE)).not.toBeInTheDocument();
  });
});
