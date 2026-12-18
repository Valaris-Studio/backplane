// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { fireEvent } from "@testing-library/react";
import { renderWithProviders, screen } from "@/test/test-utils";
import type { NoteSummary } from "@/types/note";
import { NoteRow } from "../NoteRow";
import { NoteCard } from "../NoteCard";

// A note in the list is an address (F29): its title is a real link to ?note=<id>, stretched
// over the entry, named by the title alone. A plain click still opens the note in place; a
// new tab, a copied address or a middle click get the link. The kind words carry no control
// of their own; their explanation travels as the link's description and shows on hover and focus.

const HREF = "/acme/notes?note=n1";

function summary(overrides: Partial<NoteSummary> = {}): NoteSummary {
  return {
    id: "n1",
    workspace_id: "ws-1",
    board_id: null,
    card_id: null,
    title: "Plan for the sync",
    preview: "Agenda: who takes the review",
    pinned: false,
    kind: "plan",
    failure_class: null,
    findings: null,
    source_execution_id: null,
    created_by: "u1",
    created_at: "2026-04-01T00:00:00Z",
    updated_at: "2026-04-01T00:00:00Z",
    ...overrides,
  };
}

describe.each([
  ["NoteRow", NoteRow],
  ["NoteCard", NoteCard],
] as const)("%s", (_name, Entry) => {
  it("is a link to the note's address, named by its title alone, stretched over the entry", () => {
    renderWithProviders(<Entry note={summary()} href={HREF} authorName="Ana" onOpen={() => {}} />);

    const link = screen.getByRole("link", { name: "Plan for the sync" });
    expect(link).toHaveAttribute("href", HREF);
    expect(link).toHaveClass("after:absolute", "after:inset-0");
    expect(link).not.toHaveTextContent("Agenda");
    expect(screen.getByText("Agenda: who takes the review").closest("a")).toBeNull();
    expect(screen.queryAllByRole("button")).toHaveLength(0);
  });

  it("opens in place on a plain click or Enter, and leaves modified clicks to the browser", () => {
    const onOpen = vi.fn();
    renderWithProviders(<Entry note={summary()} href={HREF} authorName="Ana" onOpen={onOpen} />);
    const link = screen.getByRole("link", { name: "Plan for the sync" });

    const plain = fireEvent.click(link);
    expect(plain).toBe(false);
    expect(onOpen).toHaveBeenCalledTimes(1);

    for (const modifier of [{ metaKey: true }, { ctrlKey: true }, { shiftKey: true }]) {
      expect(fireEvent.click(link, modifier)).toBe(true);
    }
    expect(onOpen).toHaveBeenCalledTimes(1);
  });

  it("describes the link with what its markers mean, without a control inside the entry", () => {
    renderWithProviders(
      <Entry note={summary({ kind: "review_verdict", failure_class: "LOGIC" })} href={HREF} authorName="Ana" onOpen={() => {}} />,
    );

    const link = screen.getByRole("link", { name: "Plan for the sync" });
    expect(link).toHaveAccessibleDescription(/agent runner/i);
    expect(link).toHaveAccessibleDescription(/reviewer|verdict/i);
    expect(link).toHaveAccessibleDescription(/the code is wrong/i);
    const entry = link.closest("[data-note-entry]")!;
    expect(entry.querySelectorAll('button, [tabindex]:not([tabindex="-1"])')).toHaveLength(0);
  });

  it("shows the same explanation as a tooltip tied to the marker", () => {
    renderWithProviders(<Entry note={summary()} href={HREF} authorName="Ana" onOpen={() => {}} />);

    const tip = screen.getByRole("tooltip", { hidden: true });
    expect(tip).toHaveTextContent(/agent runner/i);
    expect(tip).toHaveTextContent(/implementation plan/i);
  });

  it("adds nothing for a person's plain note", () => {
    renderWithProviders(<Entry note={summary({ kind: "user_note" })} href={HREF} authorName="Ana" onOpen={() => {}} />);

    expect(screen.getByRole("link", { name: "Plan for the sync" })).not.toHaveAccessibleDescription();
    expect(screen.queryByRole("tooltip", { hidden: true })).not.toBeInTheDocument();
  });
});
