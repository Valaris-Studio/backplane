// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, within } from "@/test/test-utils";

// Where an imported skill came from (design spec 5.1 and 7.2): an "Origin"
// region in the detail pane, under the description, only for a skill whose
// read carries `source`; and a "From GitHub" chip in the detail header.
// Licensing is out of scope by owner decision: no licence chips, flags or
// warnings. The update check inside the block is in
// SkillsLibrary.updateCheck.test.tsx.
vi.mock("@/hooks/useWorkspaceAdmin", async () =>
  (await import("../import/__tests__/import-role-state")).workspaceAdminMock,
);

import { roleState } from "../import/__tests__/import-role-state";
import {
  INCIDENT_TRIAGE,
  renderLibrary,
  skillFixture,
} from "./skills-library-harness";
import {
  BRAND_GUIDELINES,
  IMPORTED_COMMIT,
  REPOSITORY,
  SKILL_FOLDER,
  SOURCE_URL,
  findOriginRegion,
  importedSource,
  queryOriginRegion,
  readableText,
  settle,
  stubOriginLibrary,
} from "./skill-origin-harness";

const GITHUB_ORIGIN_HELP =
  "Imported from anthropics/skills. Updates arrive only when someone checks for them and publishes the new draft.";
const CATALOG_ORIGIN_HELP =
  "Copied from the built-in catalog. Edits here do not change the catalog.";

beforeEach(() => {
  roleState.current = "admin";
  window.localStorage.clear();
});

function openBrandGuidelines() {
  renderLibrary({ search: "?skill=" + BRAND_GUIDELINES.slug, onImportFrom: vi.fn() });
}

async function findDetailHeading(name: string) {
  return screen.findByRole("heading", { name });
}

describe("SkillsLibrary origin block: what it says about an imported skill", () => {
  it("links the repository and the skill's folder to the tree it was imported from", async () => {
    stubOriginLibrary();
    openBrandGuidelines();

    const region = await findOriginRegion();
    const repositoryLink = within(region).getByRole("link", {
      name: /anthropics\/skills/,
    });

    expect(repositoryLink).toHaveAttribute("href", SOURCE_URL);
    expect(readableText(region)).toContain(SKILL_FOLDER);
  });

  it("names the short commit, the default branch and the version it landed as", async () => {
    stubOriginLibrary();
    openBrandGuidelines();

    const region = await findOriginRegion();

    expect(readableText(region)).toContain(
      "Version 1 was imported at e4bb5d9 from the default branch.",
    );
    // The full id stays in the link, not in the text.
    expect(readableText(region)).not.toContain(IMPORTED_COMMIT);
  });

  it("names the branch or tag a skill follows", async () => {
    stubOriginLibrary({
      source: importedSource({ ref: "v2", ref_kind: "named_ref", version: 3 }),
    });
    openBrandGuidelines();

    expect(readableText(await findOriginRegion())).toContain(
      "Version 3 was imported at e4bb5d9 from v2.",
    );
  });

  it("says a skill imported from a commit id is pinned to that commit", async () => {
    stubOriginLibrary({
      source: importedSource({ ref: IMPORTED_COMMIT, ref_kind: "commit" }),
    });
    openBrandGuidelines();

    expect(readableText(await findOriginRegion())).toContain(
      "Version 1 was imported at e4bb5d9, pinned to that commit.",
    );
  });

  it("explains what the origin means behind an info button", async () => {
    stubOriginLibrary();
    const user = userEvent.setup();
    openBrandGuidelines();
    const region = await findOriginRegion();

    // Not on the page as text until someone asks for it.
    expect(screen.queryByText(GITHUB_ORIGIN_HELP)).not.toBeInTheDocument();

    await user.hover(within(region).getByRole("button", { name: "About origin" }));

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      GITHUB_ORIGIN_HELP,
    );
  });

  it("raises nothing about a licence the source does not state", async () => {
    stubOriginLibrary({
      source: importedSource({
        license: { declared: null, files: [], repo_spdx: null },
      }),
    });
    openBrandGuidelines();

    expect(readableText(await findOriginRegion())).not.toMatch(/licen[cs]e/i);
  });

  it("is written without em dashes", async () => {
    stubOriginLibrary();
    openBrandGuidelines();

    expect(readableText(await findOriginRegion())).not.toMatch(/—/);
  });

  it("is shown to a viewer as well: reading where a skill came from needs no rights", async () => {
    roleState.current = "viewer";
    stubOriginLibrary();
    openBrandGuidelines();

    expect(readableText(await findOriginRegion())).toContain(REPOSITORY);
  });

  it("sits under the description", async () => {
    stubOriginLibrary();
    openBrandGuidelines();

    const region = await findOriginRegion();
    // The list row repeats the description; the pane's is the one under the
    // pane's heading.
    const heading = screen.getByRole("heading", { name: BRAND_GUIDELINES.name });
    const description = screen
      .getAllByText(BRAND_GUIDELINES.description)
      .find(
        (element) =>
          heading.compareDocumentPosition(element) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      ) as HTMLElement;

    expect(description).toBeDefined();
    expect(
      description.compareDocumentPosition(region) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });
});

describe("SkillsLibrary origin block: only for imported skills", () => {
  const CATALOG_COPY = skillFixture({
    slug: "commit-message-conventions",
    name: "Commit Message Conventions",
    description: "Write commit messages that keep history searchable",
    origin: "catalog:commit-message-conventions@2",
  });

  it.each([
    ["written in the workspace", INCIDENT_TRIAGE],
    ["copied from the catalog", CATALOG_COPY],
  ])("is absent for a skill %s", async (_label, skill) => {
    stubOriginLibrary({ skill, source: null });
    renderLibrary({ search: "?skill=" + skill.slug, onImportFrom: vi.fn() });

    await findDetailHeading(skill.name);
    await screen.findByText("Body of " + skill.slug);
    await settle();

    expect(queryOriginRegion()).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^Check for updates/ }),
    ).not.toBeInTheDocument();
  });
});

describe("SkillsLibrary detail header: origin chip", () => {
  it("marks an imported skill From GitHub, with the same explanation", async () => {
    stubOriginLibrary();
    const user = userEvent.setup();
    openBrandGuidelines();

    const heading = await findDetailHeading(BRAND_GUIDELINES.name);
    const header = heading.parentElement as HTMLElement;
    const chip = within(header).getByText("From GitHub");

    await user.hover(chip);

    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      GITHUB_ORIGIN_HELP,
    );
  });

  it("keeps the Catalog chip for a catalog copy, with its explanation, and no From GitHub chip", async () => {
    const catalogCopy = skillFixture({
      slug: "commit-message-conventions",
      name: "Commit Message Conventions",
      description: "Write commit messages that keep history searchable",
      origin: "catalog:commit-message-conventions@2",
    });
    stubOriginLibrary({ skill: catalogCopy, source: null });
    const user = userEvent.setup();
    renderLibrary({ search: "?skill=" + catalogCopy.slug });

    const heading = await findDetailHeading(catalogCopy.name);
    const header = heading.parentElement as HTMLElement;

    expect(within(header).queryByText("From GitHub")).not.toBeInTheDocument();
    await user.hover(within(header).getByText("Catalog"));
    expect(await screen.findByRole("tooltip")).toHaveTextContent(
      CATALOG_ORIGIN_HELP,
    );
  });

  it("shows no origin chip for a skill written in the workspace", async () => {
    stubOriginLibrary({ skill: INCIDENT_TRIAGE, source: null });
    renderLibrary({ search: "?skill=" + INCIDENT_TRIAGE.slug });

    const heading = await findDetailHeading(INCIDENT_TRIAGE.name);
    const header = heading.parentElement as HTMLElement;

    expect(within(header).queryByText("From GitHub")).not.toBeInTheDocument();
    expect(within(header).queryByText("Catalog")).not.toBeInTheDocument();
  });
});
