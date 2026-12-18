// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import type { Resource } from "@/types/resource";

const useResourcesMock = vi.fn();
vi.mock("@/features/resources/api/use-resources", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useResources: (...args: unknown[]) => useResourcesMock(...args),
  useTags: () => ({ data: [] }),
}));

const staggerChildren = vi.fn();
vi.mock("@/lib/animations", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  staggerChildren: (...args: unknown[]) => staggerChildren(...args),
}));

import { ResourceList } from "../ResourceList";

function makeResource(overrides: Partial<Resource> = {}): Resource {
  return {
    id: "res-1",
    name: "spec.pdf",
    resource_type: "file",
    parent_id: null,
    board_id: null,
    size_bytes: 2048,
    metadata: { tags: ["contract", "v2"] },
    created_at: "2026-04-24T00:00:00Z",
    updated_at: "2026-04-24T00:00:00Z",
    ...overrides,
  } as Resource;
}

beforeEach(() => {
  window.localStorage.clear();
  staggerChildren.mockClear();
  useResourcesMock.mockReturnValue({
    data: [makeResource(), makeResource({ id: "res-2", name: "Designs", resource_type: "folder", size_bytes: null, metadata: { tags: [] } })],
    isLoading: false,
  });
});

describe("ResourceList as rows", () => {
  it("lists each resource as a row whose name is the link, with its actions beside it named after it", () => {
    renderWithProviders(<ResourceList slug="acme" />);

    const list = screen.getByRole("list", { name: /resources/i });
    const rows = within(list).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    const fileRow = rows.find((row) => within(row).queryByRole("link", { name: /spec\.pdf/ }))!;
    expect(within(fileRow).getByRole("button", { name: "Actions for spec.pdf" })).toBeInTheDocument();
    expect(within(fileRow).getByRole("link", { name: /spec\.pdf/ }).contains(
      within(fileRow).getByRole("button", { name: "Actions for spec.pdf" }),
    )).toBe(false);
  });

  it("states the kind in words, the size as a figure and the tags as plain words", () => {
    renderWithProviders(<ResourceList slug="acme" />);

    // A size carries a decimal and a unit: UI face with tabular numerals (ruling 4), so
    // "67 B" never opens a full monospace cell between figure and unit.
    // Set by the shared Figure, which picks the UI face for a value with a space in it.
    const size = screen.getByText("2.0 KB");
    expect(size).toHaveAttribute("data-figure-face", "ui");
    expect(size.className).toContain("tabular-nums");
    expect(size.className).not.toContain("font-data");
    expect(screen.getByText(/^folder$/i)).toBeInTheDocument();
    expect(screen.getByText(/contract/)).toBeInTheDocument();
  });

  it("keeps the row actions quiet until hover on wide screens, and visible on keyboard focus and at touch size", () => {
    renderWithProviders(<ResourceList slug="acme" />);

    const trigger = screen.getByRole("button", { name: "Actions for spec.pdf" });
    for (const token of ["size-[44px]", "sm:size-[36px]", "sm:opacity-0", "sm:group-hover:opacity-100", "sm:focus-visible:opacity-100"]) {
      expect(trigger.classList.contains(token), token).toBe(true);
    }
  });

  it.each(["list", "grid"])("in the %s view, no row is itself a control around its link and actions", (mode) => {
    window.localStorage.setItem("resource-view-mode", mode);
    renderWithProviders(<ResourceList slug="acme" />);

    const rows = within(screen.getByRole("list", { name: /resources/i })).getAllByRole("listitem");
    for (const row of rows) {
      const buttons = within(row).getAllByRole("button");
      expect(buttons.map((button) => button.getAttribute("aria-label"))).toEqual([
        expect.stringMatching(/^Actions for /),
      ]);
      expect(row.querySelectorAll('[tabindex="0"]')).toHaveLength(0);
    }
  });

  it("labels a file whose size is unknown as a file in the grid, never a folder", () => {
    window.localStorage.setItem("resource-view-mode", "grid");
    useResourcesMock.mockReturnValue({
      data: [makeResource({ id: "res-3", name: "notes.txt", size_bytes: null, metadata: { tags: [] } })],
      isLoading: false,
    });
    renderWithProviders(<ResourceList slug="acme" />);

    const entry = screen.getByRole("link", { name: /notes\.txt/ });
    expect(entry).toHaveTextContent("File");
    expect(entry).not.toHaveTextContent("Folder");
  });

  it("runs no entrance animation", () => {
    renderWithProviders(<ResourceList slug="acme" />);

    expect(staggerChildren).not.toHaveBeenCalled();
  });
});
