// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { within } from "@/test/test-utils";

// A workspace row carries at most one status chip, by priority:
// Archived > Proposed > Draft > New draft > none (plainly published).
// `latest_version_status` and `has_pending_proposal` are new on the list item
// and optional: a payload without them still yields Archived and Draft.
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    role: "admin",
    isAdmin: true,
    isLoading: false,
    isError: false,
  }),
}));

import {
  findRowItem,
  renderLibrary,
  skillFixture,
  stubLibrary,
  type SkillFixture,
} from "./skills-library-harness";

const STATUS_CHIPS = ["Archived", "Proposed", "Draft", "New draft"];

// Descriptions avoid every chip word so a chip is the only possible match.
const PLAIN = skillFixture({
  slug: "plain-skill",
  name: "Plain Skill",
  description: "Lives in the workspace",
  latest_published_version: 2,
});

async function chipsOnRow(name: string) {
  const item = await findRowItem("workspace", name);
  return STATUS_CHIPS.filter(
    (chip) => within(item).queryByText(chip) !== null,
  );
}

async function renderRows(...skills: SkillFixture[]) {
  stubLibrary({ skills, entries: [] });
  renderLibrary();
}

describe("SkillsLibrary list status chip: against today's list payload", () => {
  it("marks a skill with no published version as Draft and leaves a published one bare", async () => {
    await renderRows(
      PLAIN,
      skillFixture({
        slug: "unpublished",
        name: "Unpublished Skill",
        description: "Never released",
        latest_published_version: null,
      }),
    );

    expect(await chipsOnRow("Unpublished Skill")).toEqual(["Draft"]);
    expect(await chipsOnRow("Plain Skill")).toEqual([]);
  });

  it("marks an archived skill as Archived even when it was never published", async () => {
    await renderRows(
      skillFixture({
        slug: "retired",
        name: "Retired Skill",
        description: "Kept for the record",
        latest_published_version: null,
        archived_at: "2026-08-10T10:00:00Z",
      }),
    );

    expect(await chipsOnRow("Retired Skill")).toEqual(["Archived"]);
  });
});

describe("SkillsLibrary list status chip: with the new list fields", () => {
  it("marks a skill with a pending proposal as Proposed", async () => {
    await renderRows(
      skillFixture({
        slug: "awaiting",
        name: "Awaiting Skill",
        description: "An agent suggested a change",
        latest_published_version: 1,
        latest_version_status: "proposed",
        has_pending_proposal: true,
      }),
    );

    expect(await chipsOnRow("Awaiting Skill")).toEqual(["Proposed"]);
  });

  it("prefers Proposed over Draft for an unpublished skill with a pending proposal", async () => {
    await renderRows(
      skillFixture({
        slug: "first-proposal",
        name: "First Proposal",
        description: "Nothing released so far",
        latest_published_version: null,
        latest_version_status: "proposed",
        has_pending_proposal: true,
      }),
    );

    expect(await chipsOnRow("First Proposal")).toEqual(["Proposed"]);
  });

  it("marks a published skill whose newest version is a draft as New draft", async () => {
    await renderRows(
      skillFixture({
        slug: "newer-waiting",
        name: "Newer Waiting",
        description: "A newer edit exists",
        latest_published_version: 2,
        latest_version_status: "draft",
        has_pending_proposal: false,
      }),
    );

    expect(await chipsOnRow("Newer Waiting")).toEqual(["New draft"]);
  });

  it("prefers Archived over every other status", async () => {
    await renderRows(
      skillFixture({
        slug: "retired-proposal",
        name: "Retired Proposal",
        description: "Kept for the record",
        latest_published_version: null,
        latest_version_status: "proposed",
        has_pending_proposal: true,
        archived_at: "2026-08-10T10:00:00Z",
      }),
    );

    expect(await chipsOnRow("Retired Proposal")).toEqual(["Archived"]);
  });

  it("shows no chip for a published skill whose newest version is the published one", async () => {
    await renderRows(
      skillFixture({
        ...PLAIN,
        latest_version_status: "published",
        has_pending_proposal: false,
      }),
      skillFixture({
        slug: "newer-waiting",
        name: "Newer Waiting",
        description: "A newer edit exists",
        latest_published_version: 2,
        latest_version_status: "draft",
      }),
    );

    expect(await chipsOnRow("Newer Waiting")).toEqual(["New draft"]);
    expect(await chipsOnRow("Plain Skill")).toEqual([]);
  });
});
