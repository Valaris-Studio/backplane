// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import type { Workspace } from "@/types/workspace";
import type { WorkspaceSortMode } from "../../hooks/use-workspace-sort";
import { WorkspaceDirectoryRow } from "../WorkspaceDirectoryRow";

const NOW = new Date("2026-12-11T12:00:00Z");

function makeWorkspace(overrides: Partial<Workspace> = {}): Workspace {
  return {
    id: "ws-1",
    name: "Acme Platform",
    slug: "acme-platform",
    created_by: "u1",
    created_at: "2026-05-01T00:00:00Z",
    updated_at: "2026-05-01T00:00:00Z",
    board_count: 4,
    card_count: 128,
    last_activity_at: "2026-12-11T11:00:00Z",
    ...overrides,
  };
}

function renderRow(workspace: Workspace, sortMode?: WorkspaceSortMode) {
  return renderWithProviders(
    <table>
      <tbody>
        <WorkspaceDirectoryRow workspace={workspace} sortMode={sortMode} now={NOW} />
      </tbody>
    </table>,
  );
}

function cellFor(container: HTMLElement, field: string) {
  return container.querySelector(`[data-sort-field="${field}"]`) as HTMLElement;
}

describe("WorkspaceDirectoryRow", () => {
  it("opens the workspace through a real link on its name, the only interactive element in the row", () => {
    renderRow(makeWorkspace());
    const row = screen.getByRole("row");
    const link = within(row).getByRole("link", { name: "Acme Platform" });
    expect(link).toHaveAttribute("href", "/acme-platform");
    expect(within(row).getAllByRole("link")).toHaveLength(1);
    expect(within(row).queryByRole("button")).toBeNull();
  });

  it("keeps the row the containing block of its row-wide link overlay in WebKit too", () => {
    // jsdom has no layout. WebKit ignores position:relative on <tr>, so without the
    // transform the last row's overlay covered the whole page in Safari.
    renderRow(makeWorkspace());
    expect(screen.getByRole("row").className).toMatch(/\[transform:translate\(0\)\]/);
  });

  it("makes the name the row header so each figure is announced with its workspace", () => {
    renderRow(makeWorkspace());
    expect(screen.getByRole("rowheader")).toHaveTextContent("Acme Platform");
  });

  it("hides the address when it is just the name made into an address", () => {
    renderRow(makeWorkspace());
    expect(screen.getByText("/acme-platform")).not.toBeVisible();
  });

  it("describes every row's link with the workspace's address, shown or not, and names it on hover", () => {
    renderRow(makeWorkspace());
    const link = screen.getByRole("link", { name: "Acme Platform" });
    expect(link).toHaveAccessibleDescription(/^\/acme-platform\b/);
    expect(link.getAttribute("title")).toMatch(/^Acme Platform, at \/acme-platform\n/);
  });

  it("keeps the creation date for everyone where the Created column gives way", () => {
    // Midday UTC is 1 May in every zone the suite may run in.
    renderRow(makeWorkspace({ created_at: "2026-05-01T12:00:00Z" }));
    const link = screen.getByRole("link", { name: "Acme Platform" });
    expect(link).toHaveAccessibleDescription(/Created May 1, 2026/);
    expect(link.getAttribute("title")).toMatch(/\nCreated May 1, 2026/);
    const note = screen.getByRole("rowheader").querySelector(".sr-only")!;
    expect(note).toHaveTextContent(/^Created May 1, 2026/);
    // jsdom has no layout: displayed only while the column is hidden, so it is never read twice.
    expect(note.className).toMatch(/(^|\s)hidden(\s|$)/);
    expect(note.className).toMatch(/md:max-\[900px\]:inline/);
  });

  it("keeps a shown address whole on hover and while its row has keyboard focus", () => {
    renderRow(makeWorkspace({ name: "Finanzas", slug: "operaciones-internas" }));
    const link = screen.getByRole("link", { name: "Finanzas" });
    expect(link).toHaveAccessibleDescription(/^\/operaciones-internas\b/);
    expect(link.getAttribute("title")).toMatch(/^Finanzas, at \/operaciones-internas\n/);
    // jsdom has no layout: the header cell drops its one-line truncation while it holds focus.
    expect(screen.getByRole("rowheader").className).toMatch(/has-\[:focus-visible\]:whitespace-normal/);
  });

  it("states the absolute activity and creation moments as visually hidden text, not only a hover title", () => {
    const { container } = renderRow(makeWorkspace());
    expect(cellFor(container, "activity").querySelector("time .sr-only")).toHaveTextContent(/^Last activity .*2026/);
    expect(cellFor(container, "created").querySelector("time .sr-only")).toHaveTextContent(/^Created .*2026/);
  });

  it("lifts both times above the row's stretched link so their exact-moment titles show on hover", () => {
    // jsdom has no stacking: the classes are the contract (section 26, item 1).
    const { container } = renderRow(makeWorkspace());
    for (const field of ["activity", "created"]) {
      const time = cellFor(container, field).querySelector("time")!;
      expect(time.className).toMatch(/(^|\s)relative(\s|$)/);
      expect(time.className).toMatch(/(^|\s)z-\[1\](\s|$)/);
      expect(time.getAttribute("title")).toMatch(/2026/);
    }
  });

  it("writes the creation date as the shared short date, with the year only for another year", () => {
    const created = (createdAt: string) => {
      const { container, unmount } = renderRow(makeWorkspace({ created_at: createdAt }));
      const text = cellFor(container, "created").querySelector("time")!.firstElementChild!.textContent;
      unmount();
      return text;
    };
    expect(created("2026-05-01T12:00:00Z")).toMatch(/May 1$/);
    expect(created("2025-03-20T12:00:00Z")).toMatch(/Mar 20, 2025$/);
  });

  it("shows the address beside the name when it says something the name does not", () => {
    renderRow(makeWorkspace({ name: "Finanzas", slug: "operaciones-internas" }));
    expect(screen.getByText("/operaciones-internas")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Finanzas" })).toHaveAttribute("href", "/operaciones-internas");
  });

  it("shows board and card counts as figures", () => {
    const { container } = renderRow(makeWorkspace());
    expect(cellFor(container, "boards")).toHaveTextContent(/\b4\b/);
    expect(cellFor(container, "cards")).toHaveTextContent(/\b128\b/);
  });

  it("writes zero cards in words instead of a bare zero", () => {
    const { container } = renderRow(makeWorkspace({ card_count: 0 }));
    expect(cellFor(container, "cards")).toHaveTextContent(/no cards/i);
    expect(cellFor(container, "cards")).not.toHaveTextContent(/\b0\b/);
  });

  it("leaves the count cells empty when the counts are unknown", () => {
    const { container } = renderRow(makeWorkspace({ board_count: null, card_count: null }));
    expect(cellFor(container, "boards")).toHaveTextContent("");
    expect(cellFor(container, "cards")).toHaveTextContent("");
  });

  it("states the last activity in words, with the exact moment on the time element", () => {
    const { container } = renderRow(makeWorkspace());
    const activity = cellFor(container, "activity");
    const time = activity.querySelector("time")!;
    expect(time).toHaveAttribute("datetime", "2026-12-11T11:00:00.000Z");
    expect(time.getAttribute("title")).toMatch(/last activity/i);
    expect(time.textContent).not.toBe("");
  });

  it("says recent activity in words and older activity as a short date", () => {
    const label = (lastActivity: string) => {
      const { container, unmount } = renderRow(makeWorkspace({ last_activity_at: lastActivity }));
      const text = cellFor(container, "activity").querySelector("time")!.firstElementChild!.textContent;
      unmount();
      return text;
    };
    expect(label("2026-12-11T11:47:00Z")).toBe("13 min. ago");
    expect(label("2026-12-11T09:00:00Z")).toBe("3 hr. ago");
    expect(label("2026-12-08T12:00:00Z")).toBe("3 days ago");
    expect(label("2026-10-23T12:00:00Z")).toBe("Oct 23");
  });

  it("says yesterday only for the previous calendar day in the person's time zone", () => {
    const labelAt = (lastActivity: Date, now: Date) => {
      const { container, unmount } = renderWithProviders(
        <table><tbody>
          <WorkspaceDirectoryRow workspace={makeWorkspace({ last_activity_at: lastActivity.toISOString() })} now={now} />
        </tbody></table>,
      );
      const text = cellFor(container, "activity").querySelector("time")!.firstElementChild!.textContent;
      unmount();
      return text;
    };
    const local = (day: number, hour: number, minute = 0) => new Date(2026, 11, day, hour, minute);
    // 25 hours across two midnights happened the day before yesterday.
    expect(labelAt(local(7, 23, 30), local(9, 0, 30))).toBe("2 days ago");
    // 47 hours from Monday 08:00 to Wednesday 07:00: also two calendar days.
    expect(labelAt(local(7, 8), local(9, 7))).toBe("2 days ago");
    // 47 hours across a single midnight is yesterday.
    expect(labelAt(local(8, 0, 30), local(9, 23, 30))).toBe("yesterday");
    // Under a day, the elapsed time, even across midnight.
    expect(labelAt(local(8, 23, 30), local(9, 0, 30))).toBe("1 hr. ago");
  });

  it("falls back to the row's own update time when no activity was ever recorded, as the activity sort does", () => {
    const { container } = renderRow(makeWorkspace({ last_activity_at: null, updated_at: "2026-12-01T12:00:00Z" }));
    expect(cellFor(container, "activity").querySelector("time")).toHaveAttribute("datetime", "2026-12-01T12:00:00.000Z");
  });

  it("places recent activity near now on the recency track and stale activity far along it", () => {
    const position = (lastActivity: string) => {
      const { container, unmount } = renderRow(makeWorkspace({ last_activity_at: lastActivity }));
      const dot = container.querySelector<HTMLElement>("[data-recency-dot]")!;
      const left = parseFloat(dot.style.left);
      unmount();
      return left;
    };
    expect(position("2026-12-11T11:50:00Z")).toBeLessThan(10);
    expect(position("2026-09-01T12:00:00Z")).toBeGreaterThan(80);
  });

  it("reads zone-less activity timestamps as UTC on the track", () => {
    const { container } = renderRow(makeWorkspace({ last_activity_at: "2026-12-11T11:00:00" }));
    const dot = container.querySelector<HTMLElement>("[data-recency-dot]")!;
    // One hour ago is the end of the first of six segments.
    expect(parseFloat(dot.style.left)).toBeCloseTo(100 / 6, 1);
  });

  it("shows the creation date with an explicit created cue", () => {
    const { container } = renderRow(makeWorkspace());
    const created = cellFor(container, "created");
    const time = created.querySelector("time")!;
    expect(time).toHaveAttribute("datetime", "2026-05-01T00:00:00.000Z");
    expect(time.getAttribute("title")).toMatch(/created/i);
    expect(created).toHaveTextContent(/created/i);
  });

  it("marks the column the table is currently sorted on, name included", () => {
    const activeField = (mode?: WorkspaceSortMode) => {
      const { container, unmount } = renderRow(makeWorkspace(), mode);
      const active = container.querySelectorAll('[data-sort-active="true"]');
      const fields = Array.from(active, (cell) => cell.getAttribute("data-sort-field"));
      unmount();
      return fields;
    };
    expect(activeField("activity")).toEqual(["activity"]);
    expect(activeField("created")).toEqual(["created"]);
    expect(activeField("cards")).toEqual(["cards"]);
    expect(activeField("boards")).toEqual(["boards"]);
    expect(activeField("name")).toEqual(["name"]);
    expect(activeField(undefined)).toEqual([]);
  });
});
