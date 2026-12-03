// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { screen, userEvent } from "@/test/test-utils";

// Two defects of the detail pane, pinned:
//   1. SKILL.md frontmatter was rendered as body text above the content.
//   2. A skill whose only version is an unpublished draft showed no content,
//      because the preview was tied to the latest PUBLISHED version.
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    role: "admin",
    isAdmin: true,
    isLoading: false,
    isError: false,
  }),
}));

import {
  findRow,
  renderLibrary,
  skillFixture,
  stubLibrary,
} from "./skills-library-harness";

const FLAKY_TRIAGE = skillFixture({
  slug: "flaky-test-triage",
  name: "Flaky Test Triage",
  description: "Find out why a test fails only sometimes",
  latest_published_version: 1,
});

const FLAKY_TRIAGE_MARKDOWN = [
  "---",
  "name: flaky-test-triage",
  "description: Find out why a test fails only sometimes",
  "license: MIT",
  "---",
  "",
  "# Triage steps",
  "",
  "Rerun the test in isolation before reading the logs.",
].join("\n");

const IMPORTED_DRAFT = skillFixture({
  slug: "imported-draft",
  name: "Imported Draft",
  description: "Arrived from a repository",
  latest_published_version: null,
});

describe("SkillsLibrary detail: SKILL.md frontmatter", () => {
  it("renders the body without the frontmatter block", async () => {
    stubLibrary({
      skills: [FLAKY_TRIAGE],
      entries: [],
      skillMarkdownBySlug: { "flaky-test-triage": FLAKY_TRIAGE_MARKDOWN },
    });
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await findRow("workspace", "Flaky Test Triage"));

    expect(
      await screen.findByText(
        "Rerun the test in isolation before reading the logs.",
      ),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Triage steps" }),
    ).toBeInTheDocument();
    // The raw "key: value" lines must not survive as text anywhere.
    expect(screen.queryByText(/name:\s*flaky-test-triage/)).toBeNull();
    expect(screen.queryByText(/description:\s*Find out why/)).toBeNull();
    expect(screen.queryByText(/license:\s*MIT/)).toBeNull();
    // Name and description still reach the reader through the header.
    expect(
      screen.getByRole("heading", { name: "Flaky Test Triage" }),
    ).toBeInTheDocument();
  });

  it("leaves a SKILL.md without frontmatter untouched, rules included", async () => {
    stubLibrary({
      skills: [FLAKY_TRIAGE],
      entries: [],
      skillMarkdownBySlug: {
        "flaky-test-triage": [
          "Opening line of the method.",
          "",
          "---",
          "",
          "status: this line is body text, not frontmatter",
        ].join("\n"),
      },
    });
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await findRow("workspace", "Flaky Test Triage"));

    expect(
      await screen.findByText("Opening line of the method."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("status: this line is body text, not frontmatter"),
    ).toBeInTheDocument();
  });
});

describe("SkillsLibrary detail: draft-only skill", () => {
  it("shows the draft's content, marked as a draft", async () => {
    const observed = stubLibrary({
      skills: [IMPORTED_DRAFT],
      entries: [],
      versionsBySlug: { "imported-draft": [{ version: 1, status: "draft" }] },
      skillMarkdownBySlug: {
        "imported-draft": "Draft body that nobody has published",
      },
    });
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await findRow("workspace", "Imported Draft"));

    expect(
      await screen.findByText("Draft body that nobody has published"),
    ).toBeInTheDocument();
    expect(observed.versionRequests).toContain("imported-draft@1");
    expect(screen.getByText("Showing version 1 (draft)")).toBeInTheDocument();
    expect(
      screen.getByText("This skill is not published yet"),
    ).toBeInTheDocument();
  });

  it("shows the newest version when several exist and none is published", async () => {
    const observed = stubLibrary({
      skills: [IMPORTED_DRAFT],
      entries: [],
      versionsBySlug: {
        "imported-draft": [
          { version: 3, status: "draft" },
          { version: 2, status: "rejected" },
          { version: 1, status: "draft" },
        ],
      },
    });
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await findRow("workspace", "Imported Draft"));

    expect(
      await screen.findByText("Showing version 3 (draft)"),
    ).toBeInTheDocument();
    expect(observed.versionRequests).toContain("imported-draft@3");
  });

  it("keeps showing the published version of a skill that has a newer draft", async () => {
    const observed = stubLibrary({
      skills: [
        skillFixture({
          slug: "deploy-runbook",
          name: "Deploy Runbook",
          description: "How to roll a release out safely",
          latest_published_version: 2,
        }),
      ],
      entries: [],
      versionsBySlug: {
        "deploy-runbook": [
          { version: 3, status: "draft" },
          { version: 2, status: "published" },
        ],
      },
    });
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await findRow("workspace", "Deploy Runbook"));

    expect(await screen.findByText(/Body of deploy-runbook/)).toBeInTheDocument();
    expect(observed.versionRequests).toContain("deploy-runbook@2");
    expect(
      screen.queryByText("This skill is not published yet"),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/^Showing version 3/)).not.toBeInTheDocument();
  });
});
