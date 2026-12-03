// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, within, userEvent } from "@/test/test-utils";

// What the detail pane shows is named by the URL (?skill=, ?catalog=,
// ?source=), so a reload or a pasted link lands on the same thing, and the
// approvals inbox and docs have something to link to.
const adminState = { current: { role: "admin" as string | null } };
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    role: adminState.current.role,
    isAdmin:
      adminState.current.role === "admin" ||
      adminState.current.role === "owner",
    isLoading: false,
    isError: false,
  }),
}));

import {
  ANTHROPIC_SOURCE,
  LOCATION_PROBE,
  RELEASE_CHECKLIST,
  findRow,
  findSection,
  locationSearch,
  renderLibrary,
  searchBox,
  skillFixture,
  stubLibrary,
} from "./skills-library-harness";

const SELECT_PROMPT =
  "Select a skill to read it, see its history and find out how to use it.";
// Review M2 follow-up: activating at a slug that was emptied publishes at the
// next number, so the copy names no version.
const CATALOG_DETAIL_NOTE =
  "Activating copies this skill into the workspace and publishes it. You can edit it afterwards.";
const CATALOG_NEEDS_RIGHTS =
  "Only people who can manage skills can activate catalog skills.";

beforeEach(() => {
  adminState.current.role = "admin";
});

describe("SkillsLibrary URL selection: writing the URL", () => {
  it("prompts for a selection and leaves the URL bare until something is chosen", async () => {
    stubLibrary();
    renderLibrary();

    await findSection("workspace");

    expect(screen.getByText(SELECT_PROMPT)).toBeInTheDocument();
    expect(locationSearch()).toBe("");
  });

  // Review M4: opening a skill from the list is its own history entry, so
  // Back returns to the list; moving between skills replaces it
  // (SkillsLibrary.review.test.tsx).
  it("puts a chosen workspace skill in ?skill= as a new history entry", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await user.click(await findRow("workspace", "Incident Triage"));

    await waitFor(() => {
      expect(locationSearch()).toBe("?skill=incident-triage");
    });
    expect(screen.getByTestId(LOCATION_PROBE)).toHaveAttribute(
      "data-navigation-type",
      "PUSH",
    );
    expect(await screen.findByText(/Body of incident-triage/)).toBeInTheDocument();
  });

  it("puts a chosen catalog entry in ?catalog= in place of the skill", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary({ search: "?skill=incident-triage" });

    await user.click(await findRow("catalog", "Postmortem Writer"));

    await waitFor(() => {
      expect(locationSearch()).toBe("?catalog=postmortem-writer");
    });
  });

  it("puts a chosen source in ?source=", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE] });
    const onImportFrom = vi.fn();
    const user = userEvent.setup();
    renderLibrary({ onImportFrom });

    await user.click(await findRow("sources", "Anthropic skills"));

    await waitFor(() => {
      expect(locationSearch()).toBe("?source=anthropics-skills");
    });
    // Selecting a source only shows it; importing starts from Browse.
    expect(onImportFrom).not.toHaveBeenCalled();
  });

  it("opens the workspace copy when an activated catalog entry is chosen", async () => {
    stubLibrary({
      skills: [
        RELEASE_CHECKLIST,
        skillFixture({
          slug: "postmortem-writer-legacy",
          name: "Postmortem Writer (legacy import)",
          origin: "catalog:postmortem-writer@3",
        }),
      ],
    });
    const user = userEvent.setup();
    renderLibrary();

    await findSection("workspace");
    await user.type(searchBox(), "blameless");
    await user.click(await findRow("catalog", "Postmortem Writer"));

    await waitFor(() => {
      expect(locationSearch()).toBe("?skill=postmortem-writer-legacy");
    });
  });

  it("keeps the selection while a search filters the selected skill out of the list", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary({ search: "?skill=incident-triage" });

    await screen.findByText(/Body of incident-triage/);
    await user.type(searchBox(), "release");
    await findSection("workspace", 1);

    expect(locationSearch()).toBe("?skill=incident-triage");
    expect(
      screen.getByRole("heading", { name: "Incident Triage" }),
    ).toBeInTheDocument();
  });
});

describe("SkillsLibrary URL selection: reading the URL", () => {
  it("opens the skill named by ?skill= with no click", async () => {
    const observed = stubLibrary();
    renderLibrary({ search: "?skill=release-checklist" });

    expect(
      await screen.findByRole("heading", { name: "Release Checklist" }),
    ).toBeInTheDocument();
    expect(
      await screen.findByText(/Body of release-checklist/),
    ).toBeInTheDocument();
    expect(observed.versionRequests).toContain("release-checklist@2");
    expect(locationSearch()).toBe("?skill=release-checklist");
  });

  it("opens the catalog entry named by ?catalog= with what activating does", async () => {
    const observed = stubLibrary();
    const user = userEvent.setup();
    renderLibrary({ search: "?catalog=postmortem-writer" });

    const heading = await screen.findByRole("heading", {
      name: "Postmortem Writer",
    });
    // The detail pane is the heading's card, not a list row.
    expect(heading.closest("li")).toBeNull();
    expect(screen.getByText(CATALOG_DETAIL_NOTE)).toBeInTheDocument();
    expect(screen.queryByText(CATALOG_NEEDS_RIGHTS)).not.toBeInTheDocument();

    const activateButtons = screen
      .getAllByRole("button", { name: "Activate" })
      .filter((button) => button.closest("li") === null);
    expect(activateButtons).toHaveLength(1);
    await user.click(activateButtons[0]!);

    await waitFor(() => {
      expect(observed.activatePosts).toEqual(["postmortem-writer"]);
    });
  });

  it("tells someone without skill rights why a catalog entry cannot be activated", async () => {
    adminState.current.role = "viewer";
    const observed = stubLibrary();
    renderLibrary({ search: "?catalog=postmortem-writer" });

    await screen.findByRole("heading", { name: "Postmortem Writer" });

    expect(await screen.findByText(CATALOG_NEEDS_RIGHTS)).toBeInTheDocument();
    const operableActivate = screen
      .queryAllByRole("button", { name: "Activate" })
      .filter((button) => !(button as HTMLButtonElement).disabled);
    expect(operableActivate).toEqual([]);
    expect(observed.activatePosts).toEqual([]);
  });

  it("opens the source named by ?source=", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE] });
    renderLibrary({ search: "?source=anthropics-skills", onImportFrom: vi.fn() });

    const heading = await screen.findByRole("heading", {
      name: "Anthropic skills",
    });

    expect(heading.closest("li")).toBeNull();
    expect(locationSearch()).toBe("?source=anthropics-skills");
  });

  it("falls back to the prompt when ?skill= names nothing in the workspace", async () => {
    stubLibrary();
    renderLibrary({ search: "?skill=no-such-skill" });

    await findSection("workspace");

    expect(await screen.findByText(SELECT_PROMPT)).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Back to skills" }),
    ).not.toBeInTheDocument();
  });
});

describe("SkillsLibrary URL selection: back to the list", () => {
  it("offers Back to skills only while something is selected, and it clears the URL", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await findSection("workspace");
    expect(
      screen.queryByRole("button", { name: "Back to skills" }),
    ).not.toBeInTheDocument();

    await user.click(await findRow("workspace", "Incident Triage"));
    await user.click(
      await screen.findByRole("button", { name: "Back to skills" }),
    );

    await waitFor(() => {
      expect(locationSearch()).toBe("");
    });
    expect(await screen.findByText(SELECT_PROMPT)).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Incident Triage" }),
    ).not.toBeInTheDocument();
  });

  // jsdom applies no stylesheet and answers `matches: false` to every media
  // query, so "the list is hidden below lg" cannot be observed here. What can
  // be pinned: the list is hidden with CSS, never unmounted, so a wide screen
  // (and every suite that clicks from one skill to the next) keeps its rows.
  it("keeps the list mounted beside the detail pane while a skill is selected", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary({ search: "?skill=incident-triage" });

    await screen.findByRole("button", { name: "Back to skills" });
    const workspace = await findSection("workspace", 2);
    await user.click(
      within(workspace).getByRole("option", { name: /Release Checklist/ }),
    );

    await waitFor(() => {
      expect(locationSearch()).toBe("?skill=release-checklist");
    });
  });
});
