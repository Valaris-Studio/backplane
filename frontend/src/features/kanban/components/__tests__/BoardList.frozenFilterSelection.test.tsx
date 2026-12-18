// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";
import type { Board } from "@/types/kanban";

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>(
    "react-router-dom",
  );
  return { ...actual, useParams: () => ({ slug: "acme" }) };
});

const FROZEN: Board = {
  id: "zulu",
  slug: "zulu",
  name: "Zulu",
  description: "",
  tags: [],
  workspace_id: "ws-1",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-01T00:00:00Z",
  card_count: 0,
  column_count: 0,
  last_activity_at: null,
  is_frozen: true,
};

// A thawed board keeps the list non-empty once the filter hides FROZEN, so the
// engaged state still renders rows instead of the frozen empty state.
const THAWED: Board = { ...FROZEN, id: "alpha", slug: "alpha", name: "Alpha", is_frozen: false };

vi.mock("../../api/use-boards", () => ({
  useBoards: () => ({ data: [FROZEN, THAWED], isLoading: false }),
  useCreateBoard: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { BoardList } from "../BoardList";

// Selection is shown by a boundary and a fill, never by hue alone; jsdom
// resolves no Tailwind class to a colour, so these pin the class contract on
// the exact element whose pressed state changes.
const SELECTED = ["border-control", "bg-surface-2", "text-foreground"];

async function engage(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /hide frozen boards/i }));
  // The all-frozen empty state could add a second "Show frozen boards" control;
  // the toolbar toggle is the first one.
  return screen.getAllByRole("button", { name: /show frozen boards/i })[0]!;
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("BoardList — the frozen filter shows its pressed state by boundary and fill", () => {
  it("says frozen in words on the frozen row instead of tinting it", () => {
    renderWithProviders(<BoardList />);
    const frozenRow = Array.from(document.querySelectorAll("[data-board-row]")).find((row) =>
      row.textContent?.includes(FROZEN.name),
    );
    expect(frozenRow?.querySelector('[data-testid="board-frozen"]')).toHaveTextContent(/frozen/i);
  });

  it("draws a boundary and a fill on the engaged toggle", async () => {
    const user = userEvent.setup();
    renderWithProviders(<BoardList />);
    const engaged = await engage(user);
    for (const cls of SELECTED) expect(engaged.className).toContain(cls);
  });

  it("never paints the toggle with the primary green", async () => {
    const user = userEvent.setup();
    renderWithProviders(<BoardList />);
    const engaged = await engage(user);
    expect(engaged.className.split(/\s+/)).not.toContain("text-primary");
  });

  it("rests unbordered and muted while the filter is doing nothing", () => {
    renderWithProviders(<BoardList />);
    const resting = screen.getByRole("button", { name: /hide frozen boards/i });
    const classes = resting.className.split(/\s+/);
    expect(classes).toContain("text-muted-foreground");
    expect(classes).toContain("border-transparent");
    for (const cls of SELECTED) expect(classes).not.toContain(cls);
  });

  it("anchors the selected look to aria-pressed, not to the raw showFrozen flag", async () => {
    const user = userEvent.setup();
    renderWithProviders(<BoardList />);
    // aria-pressed is inverted relative to showFrozen: pressed means frozen
    // boards are HIDDEN, i.e. the filter is actually filtering.
    const engaged = await engage(user);
    expect(engaged).toHaveAttribute("aria-pressed", "true");
    for (const cls of SELECTED) expect(engaged.className).toContain(cls);
  });

  it("transitions the change so the toggle reads as a switch, not a repaint", async () => {
    const user = userEvent.setup();
    renderWithProviders(<BoardList />);
    const resting = screen.getByRole("button", { name: /hide frozen boards/i });
    expect(resting.className).toContain("transition-colors");
    const engaged = await engage(user);
    expect(engaged.className).toContain("transition-colors");
  });

  it("never dims either state with opacity", async () => {
    const user = userEvent.setup();
    renderWithProviders(<BoardList />);
    const resting = screen.getByRole("button", { name: /hide frozen boards/i });
    expect(resting.className).not.toMatch(/opacity-/);
    const engaged = await engage(user);
    expect(engaged.className).not.toMatch(/opacity-/);
  });
});
