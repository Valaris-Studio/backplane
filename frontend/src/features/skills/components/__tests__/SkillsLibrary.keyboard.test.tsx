// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { screen, waitFor, userEvent } from "@/test/test-utils";

// The search box drives the list from the keyboard: focus stays in the input,
// and the active row is the one the input names through aria-activedescendant.
// Rows are buttons with stable ids (a list of buttons, not a listbox).
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    role: "admin",
    isAdmin: true,
    isLoading: false,
    isError: false,
  }),
}));

import {
  activeOption,
  findSection,
  locationSearch,
  renderLibrary,
  searchBox,
  stubLibrary,
} from "./skills-library-harness";

// Default fixtures give three rows across two sections, in this order:
// Release Checklist, Incident Triage (workspace), Postmortem Writer (catalog).
async function renderWithFocusInSearch() {
  const user = userEvent.setup();
  renderLibrary({ onImportFrom: vi.fn() });
  await findSection("workspace");
  await findSection("catalog");
  await user.click(searchBox());
  return user;
}

describe("SkillsLibrary keyboard: focusing the search", () => {
  it("focuses the search box on / without typing the slash into it", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary();
    await findSection("workspace");
    expect(searchBox()).not.toHaveFocus();

    await user.keyboard("/");

    expect(searchBox()).toHaveFocus();
    expect(searchBox()).toHaveValue("");
  });

  it("leaves a / typed into another field alone", async () => {
    stubLibrary();
    const user = userEvent.setup();
    renderLibrary({ beside: <input aria-label="Unrelated field" /> });
    await findSection("workspace");
    const otherField = screen.getByRole("textbox", { name: "Unrelated field" });

    await user.click(otherField);
    await user.keyboard("a/b");

    expect(otherField).toHaveFocus();
    expect(otherField).toHaveValue("a/b");
    // The guard is only meaningful where the shortcut itself works.
    await user.click(document.body);
    await user.keyboard("/");
    expect(searchBox()).toHaveFocus();
  });
});

describe("SkillsLibrary keyboard: moving the active row", () => {
  it("has no active row until an arrow key is pressed", async () => {
    stubLibrary();
    await renderWithFocusInSearch();

    expect(searchBox()).toHaveAttribute("aria-controls");
    expect(activeOption()).toBeNull();
  });

  it("moves down row by row, across the section boundary, and wraps to the top", async () => {
    stubLibrary();
    const user = await renderWithFocusInSearch();

    await user.keyboard("{ArrowDown}");
    expect(activeOption()).toHaveAccessibleName(/Release Checklist/);
    await user.keyboard("{ArrowDown}");
    expect(activeOption()).toHaveAccessibleName(/Incident Triage/);
    await user.keyboard("{ArrowDown}");
    expect(activeOption()).toHaveAccessibleName(/Postmortem Writer/);
    await user.keyboard("{ArrowDown}");
    expect(activeOption()).toHaveAccessibleName(/Release Checklist/);

    expect(activeOption()).toHaveRole("button");
    expect(searchBox()).toHaveFocus();
  });

  it("moves up from the first row to the last", async () => {
    stubLibrary();
    const user = await renderWithFocusInSearch();

    await user.keyboard("{ArrowDown}{ArrowUp}");
    expect(activeOption()).toHaveAccessibleName(/Postmortem Writer/);

    await user.keyboard("{ArrowUp}");
    expect(activeOption()).toHaveAccessibleName(/Incident Triage/);
  });

  it("jumps to the last and first row with End and Home", async () => {
    stubLibrary();
    const user = await renderWithFocusInSearch();

    await user.keyboard("{End}");
    expect(activeOption()).toHaveAccessibleName(/Postmortem Writer/);

    await user.keyboard("{Home}");
    expect(activeOption()).toHaveAccessibleName(/Release Checklist/);
  });

  it("moves only through the rows the query leaves in the list", async () => {
    stubLibrary();
    const user = await renderWithFocusInSearch();

    await user.keyboard("postmortem");
    await findSection("catalog", 1);
    await user.keyboard("{ArrowDown}");
    expect(activeOption()).toHaveAccessibleName(/Postmortem Writer/);

    await user.keyboard("{ArrowDown}");
    expect(activeOption()).toHaveAccessibleName(/Postmortem Writer/);
  });
});

describe("SkillsLibrary keyboard: running the active row", () => {
  it("opens the active workspace skill on Enter", async () => {
    stubLibrary();
    const user = await renderWithFocusInSearch();

    await user.keyboard("{ArrowDown}{ArrowDown}{Enter}");

    await waitFor(() => {
      expect(locationSearch()).toBe("?skill=incident-triage");
    });
    expect(
      await screen.findByRole("heading", { name: "Incident Triage" }),
    ).toBeInTheDocument();
    expect(searchBox()).toHaveFocus();
  });

  it("opens the active catalog entry on Enter without activating it", async () => {
    const observed = stubLibrary();
    const user = await renderWithFocusInSearch();

    await user.keyboard("{End}{Enter}");

    await waitFor(() => {
      expect(locationSearch()).toBe("?catalog=postmortem-writer");
    });
    expect(observed.activatePosts).toEqual([]);
  });

  it("activates the active catalog entry on Ctrl+Enter", async () => {
    const observed = stubLibrary();
    const user = await renderWithFocusInSearch();

    await user.keyboard("{End}{Control>}{Enter}{/Control}");

    await waitFor(() => {
      expect(observed.activatePosts).toEqual(["postmortem-writer"]);
    });
  });

  it("starts an import from the repository row on Enter", async () => {
    stubLibrary();
    const onImportFrom = vi.fn();
    const user = userEvent.setup();
    renderLibrary({ onImportFrom });
    await findSection("workspace");
    await user.click(searchBox());

    await user.keyboard("octo/skills");
    await findSection("github");
    await user.keyboard("{ArrowDown}{Enter}");

    expect(onImportFrom).toHaveBeenCalledTimes(1);
    expect(onImportFrom).toHaveBeenCalledWith(
      expect.objectContaining({ source: "octo/skills" }),
    );
  });

  it("does nothing on Enter while no row is active", async () => {
    stubLibrary();
    const user = await renderWithFocusInSearch();

    await user.keyboard("{Enter}");

    expect(searchBox()).toHaveAttribute("aria-controls");
    expect(locationSearch()).toBe("");
  });
});

describe("SkillsLibrary keyboard: Escape", () => {
  it("clears a query first, then leaves the search box", async () => {
    stubLibrary();
    const user = await renderWithFocusInSearch();
    await user.keyboard("incident");
    await findSection("workspace", 1);

    await user.keyboard("{Escape}");

    expect(searchBox()).toHaveValue("");
    expect(searchBox()).toHaveFocus();
    expect(await findSection("workspace", 2)).toBeInTheDocument();

    await user.keyboard("{Escape}");

    expect(searchBox()).not.toHaveFocus();
  });
});
