// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderWithProviders, screen, userEvent, within } from "@/test/test-utils";
import type { Board } from "@/types/kanban";

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>(
    "react-router-dom",
  );
  return { ...actual, useParams: () => ({ slug: "acme" }) };
});

// Noon UTC keeps each date on the same calendar day in every test machine's time zone.
const boards: Board[] = [
  {
    id: "b-1",
    slug: "alpha",
    name: "Alpha",
    description: "Payments work",
    tags: ["payments"],
    workspace_id: "ws-1",
    created_at: "2026-01-01T12:00:00Z",
    updated_at: "2026-01-01T12:00:00Z",
    card_count: 2,
    column_count: 3,
    last_activity_at: "2026-02-01T12:00:00Z",
  },
  {
    id: "b-2",
    slug: "zulu",
    name: "Zulu",
    description: "Infra hardening",
    tags: [],
    workspace_id: "ws-1",
    created_at: "2026-03-01T12:00:00Z",
    updated_at: "2026-03-01T12:00:00Z",
    card_count: 40,
    column_count: 5,
    last_activity_at: "2026-07-01T12:00:00Z",
  },
];

vi.mock("../../api/use-boards", () => ({
  useBoards: () => ({ data: boards, isLoading: false }),
  // CreateBoardDialog (rendered closed) still calls the mutation hook.
  useCreateBoard: () => ({ mutate: vi.fn(), isPending: false }),
}));

import { BoardList } from "../BoardList";

function boardNamesInOrder(): string[] {
  return screen
    .getAllByText(/^(Alpha|Zulu)$/)
    .map((el) => el.textContent ?? "");
}

beforeEach(() => {
  window.localStorage.clear();
});

describe("BoardList — search and sort controls", () => {
  it("orders by activity (most recent first) by default", () => {
    renderWithProviders(<BoardList />);
    expect(boardNamesInOrder()).toEqual(["Zulu", "Alpha"]);
  });

  it("filters boards by name, description, or tag", async () => {
    const user = userEvent.setup();
    renderWithProviders(<BoardList />);
    const search = screen.getByRole("textbox", { name: /search/i });

    await user.type(search, "payments");
    expect(boardNamesInOrder()).toEqual(["Alpha"]);

    await user.clear(search);
    await user.type(search, "infra");
    expect(boardNamesInOrder()).toEqual(["Zulu"]);
  });

  it("puts the recency scale over the activity track, and every row's track at the scale's width", () => {
    const { container } = renderWithProviders(<BoardList />);
    const activityHeader = screen.getByRole("columnheader", { name: /Last activity/ });
    const scale = activityHeader.querySelector("[data-recency-mark]")?.parentElement;
    expect(scale).not.toBeNull();
    const tracks = container.querySelectorAll("[data-board-row] [data-recency-tick]");
    expect(tracks.length).toBeGreaterThan(0);
    const track = tracks[0]!.parentElement!;
    const widthOf = (element: Element) => element.className.split(/\s+/).find((cls) => /w-\[\d+px\]$/.test(cls));
    expect(widthOf(track)).toBeDefined();
    expect(widthOf(track)).toBe(widthOf(scale!));
  });

  it("says when in the product's one form: a relative time within a month, a short date after", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-07-15T12:00:00Z"));
    try {
      renderWithProviders(<BoardList />);
      // The visible words; the exact moment follows as hidden text.
      const visibleWords = (time: HTMLElement) => time.querySelector("span:not(.sr-only)")?.textContent;
      const activity = screen.getAllByTestId("board-activity").map(visibleWords);
      const created = screen.getAllByTestId("board-created").map(visibleWords);
      // Zulu, most recent first: active 14 days ago, created 1 March; Alpha active 1 February, created 1 January.
      expect(activity).toEqual(["14 days ago", "Feb 1"]);
      expect(created).toEqual(["Mar 1", "Jan 1"]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("names the sort control with the order it shows, so the visible word is part of its name", () => {
    renderWithProviders(<BoardList />);
    const sort = screen.getByRole("button", { name: /^Sort by:\s*Activity$/ });
    expect(sort).not.toHaveAttribute("aria-label");
    expect(sort.className).toContain("min-w-[44px]");
  });

  it("lays rows out on one grid with explicit table roles, so a row contains its stretched link", () => {
    renderWithProviders(<BoardList />);
    const table = screen.getByRole("table", { name: /boards/i });
    const rows = within(table).getAllByRole("row");
    expect(rows.length).toBe(3);
    for (const row of rows) expect(row.className).toContain("grid-cols-[minmax(0,1fr)_80px_112px]");
  });

  it("names the create action as the panel does: New board", () => {
    renderWithProviders(<BoardList />);
    expect(screen.getByRole("button", { name: "New board" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Create board" })).toBeNull();
  });

  it("lays the boards out as a table with column headers, the sorted one marked", () => {
    renderWithProviders(<BoardList />);
    const table = screen.getByRole("table", { name: /boards/i });
    // The label only: the activity header also holds the decorative recency scale.
    const headers = within(table)
      .getAllByRole("columnheader")
      .map((th) => (th.querySelector("button") ?? th).textContent);
    expect(headers).toEqual(["Board", "Cards", "Columns", "Last activity", "Created"]);
    expect(within(table).getByRole("columnheader", { name: "Last activity" })).toHaveAttribute(
      "aria-sort",
      "descending",
    );
    expect(within(table).getByRole("columnheader", { name: "Board" })).not.toHaveAttribute("aria-sort");
  });

  it("shows every board at once, with no staggered entrance hiding rows from the accessibility tree", () => {
    renderWithProviders(<BoardList />);
    expect(screen.getByRole("link", { name: "Alpha" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Zulu" })).toBeInTheDocument();
  });

  it("re-orders when sorting by name", async () => {
    const user = userEvent.setup();
    renderWithProviders(<BoardList />);

    await user.click(screen.getByRole("button", { name: /^Sort by:/ }));
    await user.click(await screen.findByRole("menuitemradio", { name: /name/i }));
    expect(boardNamesInOrder()).toEqual(["Alpha", "Zulu"]);
  });

  it("sorts from a button inside a column header, a second press flipping the direction", async () => {
    const user = userEvent.setup();
    renderWithProviders(<BoardList />);
    const table = screen.getByRole("table", { name: /boards/i });

    await user.click(within(table).getByRole("button", { name: "Board" }));
    expect(boardNamesInOrder()).toEqual(["Alpha", "Zulu"]);
    expect(within(table).getByRole("columnheader", { name: "Board" })).toHaveAttribute("aria-sort", "ascending");

    await user.click(within(table).getByRole("button", { name: "Board" }));
    expect(boardNamesInOrder()).toEqual(["Zulu", "Alpha"]);
    expect(within(table).getByRole("columnheader", { name: "Board" })).toHaveAttribute("aria-sort", "descending");
  });

  it("offers no sort button on the columns header, which has no sort", () => {
    renderWithProviders(<BoardList />);
    const table = screen.getByRole("table", { name: /boards/i });
    expect(within(within(table).getByRole("columnheader", { name: "Columns" })).queryByRole("button")).toBeNull();
  });

  it("joins the tab order with the scroller only while the table overflows", () => {
    const { unmount } = renderWithProviders(<BoardList />);
    const scroller = screen.getByRole("table", { name: /boards/i }).parentElement!;
    expect(scroller).not.toHaveAttribute("tabindex");
    unmount();

    const scrollWidth = vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(900);
    const clientWidth = vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(390);
    try {
      renderWithProviders(<BoardList />);
      const region = screen.getByRole("region", { name: /boards/i });
      expect(region).toHaveAttribute("tabindex", "0");
      expect(within(region).getByRole("table")).toBeInTheDocument();
    } finally {
      scrollWidth.mockRestore();
      clientWidth.mockRestore();
    }
  });

  it("announces the number of boards once the search pauses, clearing the old message first", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
      renderWithProviders(<BoardList />);
      const status = screen.getByTestId("board-list-result-status");
      expect(status).toHaveAttribute("role", "status");
      expect(status).toBeEmptyDOMElement();

      await user.type(screen.getByRole("textbox", { name: /search/i }), "payments");
      expect(status).toBeEmptyDOMElement();
      await act(async () => {
        vi.advanceTimersByTime(1500);
      });
      expect(status).toHaveTextContent("1 board");
    } finally {
      vi.useRealTimers();
    }
  });
});
