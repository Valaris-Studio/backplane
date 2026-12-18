// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { screen, waitFor, within, userEvent } from "@/test/test-utils";

// One list replaces the Workspace / From catalog tabs: sections "In this
// workspace", "Built-in catalog" and (when the server lists any) "Suggested
// sources" sit under a single search box that matches across all of them.
//
// Pinned shapes the implementer must match:
//   search input   role="searchbox"
//   section        role="group", named by its heading: title plus match count
//   row            a button, inside an <li> that also holds the row's
//                  chips and inline action
//   SkillsLibrary  optional prop onImportFrom({ source, ref })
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
  PINNED_SOURCE,
  RELEASE_CHECKLIST,
  findRow,
  findRowItem,
  findSection,
  querySection,
  renderLibrary,
  rowButtons,
  rowNames,
  searchBox,
  skillFixture,
  stubLibrary,
  type CatalogEntryFixture,
} from "./skills-library-harness";

beforeEach(() => {
  adminState.current.role = "admin";
});

function catalogEntry(id: string, name: string): CatalogEntryFixture {
  return {
    catalog_id: id,
    catalog_version: 1,
    name,
    description: "Catalog method for " + name,
  };
}

const FIVE_ENTRIES = [
  catalogEntry("alpha-review", "Alpha Review"),
  catalogEntry("bravo-rollout", "Bravo Rollout"),
  catalogEntry("charlie-audit", "Charlie Audit"),
  catalogEntry("delta-handoff", "Delta Handoff"),
  catalogEntry("echo-retro", "Echo Retro"),
];
const FIVE_ENTRY_NAMES = FIVE_ENTRIES.map((entry) => entry.name);

describe("SkillsLibrary single list: sections", () => {
  it("shows workspace skills and catalog entries together, with no tab buttons", async () => {
    stubLibrary();
    renderLibrary();

    const workspace = await findSection("workspace");
    const catalog = await findSection("catalog");

    expect(
      rowNames(workspace, ["Release Checklist", "Incident Triage"]),
    ).toEqual(["Release Checklist", "Incident Triage"]);
    expect(rowNames(catalog, ["Postmortem Writer"])).toEqual([
      "Postmortem Writer",
    ]);
    expect(
      screen.queryByRole("button", { name: /^workspace$/i }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /^from catalog$/i }),
    ).not.toBeInTheDocument();
  });

  it("puts every section in one results group that the search box controls", async () => {
    stubLibrary();
    renderLibrary();

    const workspace = await findSection("workspace");
    const catalog = await findSection("catalog");
    const results = screen.getByRole("group", { name: "Skills, catalog entries and sources" });

    expect(results).toContainElement(workspace);
    expect(results).toContainElement(catalog);
    expect(searchBox()).toHaveAttribute("aria-controls", results.id);
    expect(results.id).not.toBe("");
  });

  it("names each section with its heading and the number of rows it holds", async () => {
    stubLibrary();
    renderLibrary();

    expect(await findSection("workspace", 2)).toBeInTheDocument();
    expect(await findSection("catalog", 1)).toBeInTheDocument();
  });

  it("uses one search box for skills, the catalog and sources", async () => {
    stubLibrary();
    renderLibrary();

    await findSection("workspace");

    expect(searchBox()).toHaveAttribute(
      "placeholder",
      "Search skills, the catalog and sources",
    );
    expect(screen.getAllByRole("searchbox")).toHaveLength(1);
  });
});

describe("SkillsLibrary single list: catalog section", () => {
  it("shows the first three entries not yet activated and reveals the rest on demand", async () => {
    stubLibrary({
      // Slug identity marks "alpha-review" as already activated.
      skills: [
        RELEASE_CHECKLIST,
        skillFixture({ slug: "alpha-review", name: "Alpha Review copy" }),
      ],
      entries: FIVE_ENTRIES,
    });
    const user = userEvent.setup();
    renderLibrary();

    const catalog = await findSection("catalog", 5);
    expect(rowNames(catalog, FIVE_ENTRY_NAMES)).toEqual([
      "Bravo Rollout",
      "Charlie Audit",
      "Delta Handoff",
    ]);

    await user.click(
      within(catalog).getByRole("button", { name: "Show all 5" }),
    );

    await waitFor(() => {
      expect(rowNames(catalog, FIVE_ENTRY_NAMES)).toEqual(FIVE_ENTRY_NAMES);
    });
    expect(
      within(catalog).queryByRole("button", { name: /^show all/i }),
    ).not.toBeInTheDocument();
  });

  it("offers no Show all when every entry is already listed", async () => {
    stubLibrary({ entries: FIVE_ENTRIES.slice(0, 3) });
    renderLibrary();

    const catalog = await findSection("catalog", 3);

    expect(rowNames(catalog, FIVE_ENTRY_NAMES)).toHaveLength(3);
    expect(
      within(catalog).queryByRole("button", { name: /^show all/i }),
    ).not.toBeInTheDocument();
  });

  it("lists every matching entry when there is a query, activated ones included", async () => {
    stubLibrary({
      skills: [
        RELEASE_CHECKLIST,
        skillFixture({ slug: "alpha-review", name: "Alpha Review copy" }),
      ],
      entries: FIVE_ENTRIES,
    });
    const user = userEvent.setup();
    renderLibrary();

    await findSection("catalog");
    await user.type(searchBox(), "catalog method");

    const catalog = await findSection("catalog", 5);
    expect(rowNames(catalog, FIVE_ENTRY_NAMES)).toEqual(FIVE_ENTRY_NAMES);
  });

  it("marks an activated entry with a chip in place of its Activate button", async () => {
    stubLibrary({
      skills: [skillFixture({ slug: "alpha-review", name: "Alpha Review copy" })],
      entries: FIVE_ENTRIES.slice(0, 2),
    });
    const user = userEvent.setup();
    renderLibrary();

    await findSection("catalog");
    await user.type(searchBox(), "catalog method");

    const activatedItem = await findRowItem("catalog", "Alpha Review");
    const freshItem = await findRowItem("catalog", "Bravo Rollout");

    expect(within(activatedItem).getByText("Activated")).toBeInTheDocument();
    expect(
      within(activatedItem).queryByRole("button", { name: "Activate" }),
    ).not.toBeInTheDocument();
    expect(
      within(freshItem).getByRole("button", { name: "Activate" }),
    ).toBeEnabled();
    expect(within(freshItem).queryByText("Activated")).not.toBeInTheDocument();
  });

  it("says the catalog could not be loaded and recovers on Retry", async () => {
    const observed = stubLibrary({ catalogFails: true });
    const user = userEvent.setup();
    renderLibrary();

    expect(
      await screen.findByRole("heading", { level: 3, name: "The catalog could not be loaded." }),
    ).toBeInTheDocument();
    // The other section is unaffected.
    expect(await findRow("workspace", "Release Checklist")).toBeInTheDocument();

    observed.catalogFails = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));

    expect(await findRow("catalog", "Postmortem Writer")).toBeInTheDocument();
    expect(
      screen.queryByText("The catalog could not be loaded."),
    ).not.toBeInTheDocument();
  });
});

describe("SkillsLibrary single list: search", () => {
  it("matches names and descriptions in every section at once", async () => {
    stubLibrary({
      skills: [
        RELEASE_CHECKLIST,
        skillFixture({
          slug: "retro-notes",
          name: "Retro Notes",
          description: "Write a blameless summary after each sprint",
        }),
      ],
    });
    const user = userEvent.setup();
    renderLibrary();

    await findSection("workspace");
    // Hits the workspace skill by description and the catalog entry by
    // description; the query is in neither name.
    await user.type(searchBox(), "BLAMELESS");

    const workspace = await findSection("workspace", 1);
    const catalog = await findSection("catalog", 1);
    expect(rowNames(workspace, ["Retro Notes"])).toEqual(["Retro Notes"]);
    expect(rowNames(catalog, ["Postmortem Writer"])).toEqual([
      "Postmortem Writer",
    ]);
  });

  it("hides a section with no match while another section has one", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await findSection("workspace");
    await user.type(searchBox(), "postmortem");

    expect(await findSection("catalog", 1)).toBeInTheDocument();
    await waitFor(() => {
      expect(querySection("workspace")).not.toBeInTheDocument();
    });
  });

  it("explains that nothing matches and clears the search from there", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();

    await findSection("workspace");
    await user.type(searchBox(), "zzzz");

    expect(
      await screen.findByText('Nothing matches "zzzz"'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Check the spelling, or paste a GitHub repository such as owner/repo to look for skills in it.",
      ),
    ).toBeInTheDocument();
    expect(querySection("workspace")).not.toBeInTheDocument();
    expect(querySection("catalog")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clear search" }));

    expect(searchBox()).toHaveValue("");
    expect(await findSection("workspace", 2)).toBeInTheDocument();
    expect(screen.queryByText(/^Nothing matches/)).not.toBeInTheDocument();
  });
});

describe("SkillsLibrary single list: Import from GitHub row", () => {
  it.each([
    ["an owner/repo pair", "octo/skills"],
    ["an owner/repo pair with a ref", "octo/skills@main"],
    ["a github.com link", "https://github.com/octo/skills"],
  ])("adds the row when the query is %s", async (_label, query) => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary({ onImportFrom: vi.fn() });

    await findSection("workspace");
    await user.type(searchBox(), query);

    const github = await findSection("github");
    const rows = rowButtons(github);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent("Look for skills in " + query);
    // The repository row is a result, so the no-match block stays away.
    expect(screen.queryByText(/^Nothing matches/)).not.toBeInTheDocument();
  });

  it("hands the typed repository to onImportFrom when the row is chosen", async () => {
    stubLibrary();
    const onImportFrom = vi.fn();
    const user = userEvent.setup();
    renderLibrary({ onImportFrom });

    await findSection("workspace");
    await user.type(searchBox(), "octo/skills");
    await user.click(await findRow("github", "Look for skills in octo/skills"));

    expect(onImportFrom).toHaveBeenCalledTimes(1);
    expect(onImportFrom).toHaveBeenCalledWith(
      expect.objectContaining({ source: "octo/skills" }),
    );
  });

  it("adds no repository row for plain words", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary({ onImportFrom: vi.fn() });

    await findSection("workspace");
    await user.type(searchBox(), "release");

    expect(await findSection("workspace", 1)).toBeInTheDocument();
    expect(querySection("github")).not.toBeInTheDocument();
  });

  it("adds no repository row for a link on another host", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary({ onImportFrom: vi.fn() });

    await findSection("workspace");
    await user.type(searchBox(), "https://gitlab.com/octo/skills");

    expect(await screen.findByText(/^Nothing matches/)).toBeInTheDocument();
    expect(querySection("github")).not.toBeInTheDocument();
  });
});

describe("SkillsLibrary single list: suggested sources", () => {
  it("lists the sources the server suggests as a third section", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE, PINNED_SOURCE] });
    renderLibrary({ onImportFrom: vi.fn() });

    const sources = await findSection("sources", 2);

    expect(
      rowNames(sources, ["Anthropic skills", "Acme playbooks"]),
    ).toEqual(["Anthropic skills", "Acme playbooks"]);
    expect(
      within(sources).getByText(ANTHROPIC_SOURCE.description),
    ).toBeInTheDocument();
  });

  it.each([
    ["the route does not exist yet", { sources: "missing" as const }],
    ["the request fails", { sources: "failing" as const }],
    ["the server lists no sources", { sources: [] }],
    [
      "import is turned off on the server",
      { sources: [ANTHROPIC_SOURCE], importEnabled: false },
    ],
  ])("leaves the section out when %s", async (_label, stubOptions) => {
    stubLibrary(stubOptions);
    renderLibrary({ onImportFrom: vi.fn() });

    // The catalog section proves the list rendered; give the sources request
    // the same window before asserting its section never appears.
    await findSection("catalog");
    await new Promise((resolve) => setTimeout(resolve, 150));

    expect(querySection("sources")).not.toBeInTheDocument();
    expect(
      screen.queryByText("Suggested sources could not be loaded."),
    ).not.toBeInTheDocument();
  });

  it("hands a source and its pinned ref to onImportFrom from the row's Browse button", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE, PINNED_SOURCE] });
    const onImportFrom = vi.fn();
    const user = userEvent.setup();
    renderLibrary({ onImportFrom });

    const pinnedItem = await findRowItem("sources", "Acme playbooks");
    await user.click(within(pinnedItem).getByRole("button", { name: "Browse" }));

    expect(onImportFrom).toHaveBeenCalledTimes(1);
    expect(onImportFrom).toHaveBeenCalledWith({
      source: "acme-eng/playbooks",
      ref: "v2",
    });
    // Nothing else opens: no dialog is mounted by the library itself.
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("finds a source through a skill it contains and says which one", async () => {
    stubLibrary({ sources: [ANTHROPIC_SOURCE, PINNED_SOURCE] });
    const user = userEvent.setup();
    renderLibrary({ onImportFrom: vi.fn() });

    await findSection("sources");
    await user.type(searchBox(), "pdf-forms");

    const sources = await findSection("sources", 1);
    expect(rowNames(sources, ["Anthropic skills", "Acme playbooks"])).toEqual([
      "Anthropic skills",
    ]);
    expect(within(sources).getByText("Contains: pdf-forms")).toBeInTheDocument();
  });
});

describe("SkillsLibrary single list: empty workspace", () => {
  const EMPTY_DESCRIPTION =
    "A skill is a method your agents can follow, written once and reused. Start from the built-in catalog, import one from GitHub, or write your own.";

  it("tells someone who can manage skills how to start, with the catalog below", async () => {
    stubLibrary({ skills: [] });
    renderLibrary();

    expect(await screen.findByText("No skills yet")).toBeInTheDocument();
    expect(screen.getByText(EMPTY_DESCRIPTION)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Browse the catalog" }),
    ).toBeInTheDocument();
    // The catalog stays reachable from the empty state.
    expect(await findRow("catalog", "Postmortem Writer")).toBeInTheDocument();
    expect(querySection("workspace")).not.toBeInTheDocument();
  });

  it("tells a reader only that nothing has been added, with no actions", async () => {
    adminState.current.role = "viewer";
    stubLibrary({ skills: [] });
    renderLibrary();

    expect(await screen.findByText("No skills yet")).toBeInTheDocument();
    expect(
      await screen.findByText("No one has added a skill to this workspace yet."),
    ).toBeInTheDocument();
    expect(screen.queryByText(EMPTY_DESCRIPTION)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Browse the catalog" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "New skill" }),
    ).not.toBeInTheDocument();
  });
});
