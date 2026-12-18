// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { screen, within, userEvent } from "@/test/test-utils";

// What a suggested source says about itself: no licence (out of scope by
// owner decision), the skills it is known to hold, and its caution only as a
// tooltip beside the name.
vi.mock("@/hooks/useWorkspaceAdmin", () => ({
  useWorkspaceAdmin: () => ({
    role: "admin",
    isAdmin: true,
    isLoading: false,
    isError: false,
  }),
}));

import {
  ANTHROPIC_SOURCE,
  PINNED_SOURCE,
  findRow,
  findRowItem,
  renderLibrary,
  stubLibrary,
  type SourceFixture,
} from "./skills-library-harness";

const NOTE = "Skills here run shell scripts";
const OFFICE_SOURCE: SourceFixture = {
  ...ANTHROPIC_SOURCE,
  note: NOTE,
  highlights: [
    { path: "skills/docx", name: "docx", description: "Word documents" },
    { path: "skills/pdf", name: "pdf", description: "PDF files" },
    { path: "skills/xlsx", name: "xlsx", description: "Spreadsheets" },
  ],
};

async function openSourceDetail(source: SourceFixture) {
  renderLibrary({ search: "?source=" + source.id, onImportFrom: vi.fn() });
  const heading = await screen.findByRole("heading", { name: source.name });
  // The pane is the card around the heading; the list is a sibling card.
  const pane = heading.closest("li") === null ? heading.parentElement : null;
  if (!pane?.parentElement?.parentElement) throw new Error("no detail pane");
  return pane.parentElement.parentElement as HTMLElement;
}

describe("SkillsLibrary suggested source detail", () => {
  it.each([
    ["states none", PINNED_SOURCE],
    ["states one", OFFICE_SOURCE],
  ])("says nothing about licences when the source %s", async (_label, source) => {
    stubLibrary({ sources: [source] });
    await openSourceDetail(source);

    expect(screen.queryByText(/licen[cs]e/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/Apache-2\.0/)).not.toBeInTheDocument();
  });

  it("lists the skills the source is known to include", async () => {
    stubLibrary({ sources: [OFFICE_SOURCE] });
    const pane = await openSourceDetail(OFFICE_SOURCE);

    expect(
      within(pane).getByText("Includes: docx, pdf, xlsx"),
    ).toBeInTheDocument();
  });

  it("leaves the line out for a source with no known skills", async () => {
    stubLibrary({ sources: [PINNED_SOURCE] });
    const pane = await openSourceDetail(PINNED_SOURCE);

    expect(within(pane).queryByText(/^Includes/)).not.toBeInTheDocument();
  });

  it("keeps a source's note behind an info tooltip beside its name, in the pane and on the row", async () => {
    stubLibrary({ sources: [OFFICE_SOURCE] });
    const user = userEvent.setup();
    const pane = await openSourceDetail(OFFICE_SOURCE);
    const row = await findRowItem("sources", OFFICE_SOURCE.name);

    // Not on the page as text until someone asks for it.
    expect(screen.queryByText(NOTE)).not.toBeInTheDocument();

    for (const container of [pane, row]) {
      const info = within(container).getByRole("button", { name: NOTE });
      await user.hover(info);
      expect(await screen.findByRole("tooltip")).toHaveTextContent(NOTE);
      await user.unhover(info);
    }
  });

  it("shows no info tooltip for a source without a note", async () => {
    stubLibrary({ sources: [PINNED_SOURCE] });
    const pane = await openSourceDetail(PINNED_SOURCE);
    const row = await findRowItem("sources", PINNED_SOURCE.name);

    expect(within(pane).queryByRole("tooltip")).not.toBeInTheDocument();
    // Beside the row's own button, Browse is its only control.
    const rowButton = await findRow("sources", PINNED_SOURCE.name);
    expect(
      within(row)
        .getAllByRole("button")
        .filter((button) => button !== rowButton),
    ).toHaveLength(1);
  });

  it("starts an import from Browse skills in the pane", async () => {
    stubLibrary({ sources: [PINNED_SOURCE] });
    const onImportFrom = vi.fn();
    const user = userEvent.setup();
    renderLibrary({ search: "?source=" + PINNED_SOURCE.id, onImportFrom });

    await user.click(
      await screen.findByRole("button", { name: "Browse skills" }),
    );

    expect(onImportFrom).toHaveBeenCalledWith({
      source: PINNED_SOURCE.source,
      ref: PINNED_SOURCE.ref,
    });
  });
});
