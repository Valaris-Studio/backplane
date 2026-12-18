// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { screen, within } from "@/test/test-utils";

// The registry speaks the shared signal language: a skill's state is a lamp
// beside its word, the review cue is a clause of the status sentence, and the
// skill's own text reads in the prose voice.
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
} from "./skills-library-harness";

const PROPOSED = skillFixture({
  slug: "deploy-runbook",
  name: "Deploy Runbook",
  description: "An agent suggested a change",
  latest_published_version: 1,
  latest_version_status: "proposed",
  has_pending_proposal: true,
});

const UNPUBLISHED = skillFixture({
  slug: "first-steps",
  name: "First Steps",
  description: "Never released",
  latest_published_version: null,
});

describe("SkillsLibrary in the signal language", () => {
  it("draws a proposal as waiting and a draft as quiet, each beside its word", async () => {
    stubLibrary({ skills: [PROPOSED, UNPUBLISHED], entries: [] });
    renderLibrary();

    const proposedRow = await findRowItem("workspace", "Deploy Runbook");
    expect(within(proposedRow).getByText("Proposed").closest("[data-status]")).toHaveAttribute(
      "data-status",
      "waiting",
    );
    const draftRow = await findRowItem("workspace", "First Steps");
    expect(within(draftRow).getByText("Draft").closest("[data-status]")).toHaveAttribute(
      "data-status",
      "idle",
    );
  });

  it("draws the review figure with the waiting lamp beside its words", async () => {
    stubLibrary({ skills: [PROPOSED], entries: [] });
    renderLibrary();

    const cue = await screen.findByTestId("skills-review-cue");
    expect(cue).toHaveTextContent("1 waiting for review");
    expect(cue.querySelector('[data-lamp="waiting"]')).not.toBeNull();
  });

  it("leads New skill with the plus, like every other New action", async () => {
    stubLibrary({ skills: [PROPOSED], entries: [] });
    renderLibrary();

    const newSkill = await screen.findByRole("button", { name: "New skill" });
    expect(newSkill.querySelector("svg")).not.toBeNull();
  });

  it("reads the skill's own text in the prose voice", async () => {
    stubLibrary({
      skills: [UNPUBLISHED],
      entries: [],
      skillMarkdownBySlug: { "first-steps": "Rerun the test in isolation before reading the logs." },
    });
    renderLibrary({ search: "?skill=first-steps" });

    const body = await screen.findByText("Rerun the test in isolation before reading the logs.");
    expect(body.closest(".signal-prose")).not.toBeNull();
  });
});
