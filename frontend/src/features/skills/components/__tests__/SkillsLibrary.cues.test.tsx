// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, waitFor, within } from "@/test/test-utils";

// Small cues in the library list and header (design spec 7.2, 7.5 and 7.7):
// what each status chip means, where a row's skill came from, how many skills
// wait for a decision, and what Activate does. Explanations live in tooltips,
// never as text on the page until someone asks for them.
vi.mock("@/hooks/useWorkspaceAdmin", async () =>
  (await import("../import/__tests__/import-role-state")).workspaceAdminMock,
);

import { roleState } from "../import/__tests__/import-role-state";
import {
  INCIDENT_TRIAGE,
  POSTMORTEM_ENTRY,
  SLUG,
  findRowItem,
  findSection,
  renderLibrary,
  searchBox,
  skillFixture,
  stubLibrary,
  type SkillFixture,
} from "./skills-library-harness";

beforeEach(() => {
  roleState.current = "admin";
  window.localStorage.clear();
});

async function hoverForTooltip(target: HTMLElement) {
  const user = userEvent.setup();
  await user.hover(target);
  return screen.findByRole("tooltip");
}

describe("SkillsLibrary list: status chip tooltips", () => {
  it.each<[string, SkillFixture, string]>([
    [
      "Draft",
      skillFixture({
        slug: "unpublished",
        name: "Unpublished Skill",
        description: "Never released",
        latest_published_version: null,
        latest_version_status: "draft",
      }),
      "Saved but not published. No agent receives a draft.",
    ],
    [
      "New draft",
      skillFixture({
        slug: "newer-waiting",
        name: "Newer Waiting",
        description: "A newer edit exists",
        latest_published_version: 2,
        latest_version_status: "draft",
        has_pending_proposal: false,
      }),
      "Published, with a newer draft waiting to be published.",
    ],
    [
      "Proposed",
      skillFixture({
        slug: "awaiting",
        name: "Awaiting Skill",
        description: "An agent suggested a change",
        latest_published_version: 1,
        latest_version_status: "proposed",
        has_pending_proposal: true,
      }),
      "Saved by an agent and waiting for a person to approve it. Not published yet.",
    ],
    [
      "Archived",
      skillFixture({
        slug: "retired",
        name: "Retired Skill",
        description: "Kept for the record",
        archived_at: "2026-08-10T10:00:00Z",
      }),
      // Review ruling 6: boards already bound to an archived skill keep
      // receiving it (test_skill_archive.py::test_effective_set_keeps_archived_bound_skill).
      "Hidden from lists. Boards already bound to it keep receiving it. It cannot be bound again until it is unarchived.",
    ],
  ])("explains the %s chip", async (chip, skill, explanation) => {
    stubLibrary({ skills: [skill], entries: [] });
    renderLibrary();
    const row = await findRowItem("workspace", skill.name);

    expect(screen.queryByText(explanation)).not.toBeInTheDocument();
    const tooltip = await hoverForTooltip(within(row).getByText(chip));

    expect(tooltip).toHaveTextContent(explanation);
  });
});

describe("SkillsLibrary list: where a row's skill came from", () => {
  const IMPORTED = skillFixture({
    slug: "brand-guidelines",
    name: "Brand Guidelines",
    description: "Apply the house colours and type",
    origin: "github:anthropics/skills/skills/brand-guidelines",
  });
  const CATALOG_COPY = skillFixture({
    slug: "commit-message-conventions",
    name: "Commit Message Conventions",
    description: "Write commit messages that keep history searchable",
    origin: "catalog:commit-message-conventions@2",
  });

  // A glyph names itself with aria-label; a chip with its text. Either is fine.
  function originMark(row: HTMLElement, name: string) {
    return (
      within(row).queryByLabelText(name) ?? within(row).queryByText(name)
    );
  }

  it("marks a row imported from GitHub and says from where, and how updates arrive", async () => {
    stubLibrary({ skills: [IMPORTED], entries: [] });
    renderLibrary();
    const row = await findRowItem("workspace", IMPORTED.name);

    const mark = originMark(row, "From GitHub");
    expect(mark).not.toBeNull();
    const tooltip = await hoverForTooltip(mark as HTMLElement);

    expect(tooltip).toHaveTextContent(
      "Imported from anthropics/skills. Updates arrive only when someone checks for them and publishes the new draft.",
    );
  });

  it("marks a row copied from the catalog, and says edits stay here", async () => {
    stubLibrary({ skills: [CATALOG_COPY], entries: [] });
    renderLibrary();
    const row = await findRowItem("workspace", CATALOG_COPY.name);

    const mark = originMark(row, "Catalog");
    expect(mark).not.toBeNull();
    const tooltip = await hoverForTooltip(mark as HTMLElement);

    expect(tooltip).toHaveTextContent(
      "Copied from the built-in catalog. Edits here do not change the catalog.",
    );
  });

  it("leaves a skill written in the workspace unmarked", async () => {
    stubLibrary({ skills: [IMPORTED, INCIDENT_TRIAGE], entries: [] });
    renderLibrary();
    await waitFor(async () =>
      expect(
        originMark(await findRowItem("workspace", IMPORTED.name), "From GitHub"),
      ).not.toBeNull(),
    );

    const row = await findRowItem("workspace", INCIDENT_TRIAGE.name);

    expect(originMark(row, "From GitHub")).toBeNull();
    expect(originMark(row, "Catalog")).toBeNull();
  });
});

describe("SkillsLibrary header: skills waiting for review", () => {
  function pending(slug: string, name: string) {
    return skillFixture({
      slug,
      name,
      description: "An agent suggested a change",
      latest_published_version: 1,
      latest_version_status: "proposed",
      has_pending_proposal: true,
    });
  }

  // The approvals list shows every category and cannot be filtered by link,
  // so the figure stays plain text and only the way there is a link: a figure
  // never promises a list that holds a different count.
  it("counts the skills with a proposal waiting and links to where they are decided, without putting the figure on the link", async () => {
    stubLibrary({
      skills: [
        pending("deploy-runbook", "Deploy Runbook"),
        pending("release-notes", "Release Notes"),
        INCIDENT_TRIAGE,
      ],
      entries: [],
    });
    renderLibrary();

    expect(await screen.findByTestId("skills-review-cue")).toHaveTextContent("2 waiting for review");
    expect(screen.getByRole("link", { name: "Open approvals" })).toHaveAttribute(
      "href",
      "/" + SLUG + "/approvals",
    );
    expect(screen.queryByRole("link", { name: /waiting for review/ })).not.toBeInTheDocument();
  });

  it("counts a proposal on an older version too: has_pending_proposal decides, not the newest status", async () => {
    stubLibrary({
      skills: [
        skillFixture({
          slug: "deploy-runbook",
          name: "Deploy Runbook",
          description: "A draft came after the proposal",
          latest_published_version: 1,
          latest_version_status: "draft",
          has_pending_proposal: true,
        }),
      ],
      entries: [],
    });
    renderLibrary();

    expect(await screen.findByTestId("skills-review-cue")).toHaveTextContent(
      "1 waiting for review",
    );
  });

  it("sits in the page header, above the search", async () => {
    stubLibrary({
      skills: [pending("deploy-runbook", "Deploy Runbook")],
      entries: [],
    });
    renderLibrary();

    const cue = await screen.findByTestId("skills-review-cue");
    const title = screen.getByRole("heading", { name: "Skills", level: 1 });

    expect(
      title.compareDocumentPosition(cue) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      cue.compareDocumentPosition(searchBox()) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("is absent when nothing waits", async () => {
    stubLibrary({
      skills: [
        skillFixture({
          ...INCIDENT_TRIAGE,
          latest_version_status: "published",
          has_pending_proposal: false,
        }),
      ],
      entries: [],
    });
    renderLibrary();
    await findSection("workspace");

    expect(screen.queryByText(/waiting for review/)).not.toBeInTheDocument();
  });
});

describe("SkillsLibrary catalog: what Activate does", () => {
  it("explains on the row's Activate that it copies the skill into the workspace", async () => {
    stubLibrary({ skills: [INCIDENT_TRIAGE], entries: [POSTMORTEM_ENTRY] });
    renderLibrary();
    const row = await findRowItem("catalog", POSTMORTEM_ENTRY.name);

    const tooltip = await hoverForTooltip(
      within(row).getByRole("button", { name: "Activate" }),
    );

    expect(tooltip).toHaveTextContent(
      // Review M2 follow-up: an emptied slug is activated at the next number.
      "Copy this skill into the workspace and publish it.",
    );
  });
});
