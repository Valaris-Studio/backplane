// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import userEvent from "@testing-library/user-event";
import { screen } from "@testing-library/react";
import { renderWithProviders } from "@/test/test-utils";
import type { ActivityEntityType } from "@/types/activity";
import { ActivityTypeFilter } from "../ActivityTypeFilter";

const PRESENT: ActivityEntityType[] = ["card", "note", "board"];

describe("ActivityTypeFilter", () => {
  it("renders one chip per entity type present in the feed, plus an all chip", () => {
    const { container } = renderWithProviders(
      <ActivityTypeFilter
        entityTypes={PRESENT}
        selected={null}
        onSelect={vi.fn()}
      />,
    );

    // Chips are derived from the feed rather than from the full entity-type
    // enum, so no chip can ever filter the list down to nothing.
    expect(
      container.querySelectorAll("[data-activity-type-chip]"),
    ).toHaveLength(PRESENT.length + 1);
  });

  it("names skill activity, and never shows a raw catalog key for a type the catalog does not know yet", () => {
    renderWithProviders(
      <ActivityTypeFilter
        entityTypes={["card", "skill" as ActivityEntityType, "future_type" as ActivityEntityType]}
        selected={null}
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByTestId("activity-type-chip-skill")).toHaveTextContent("Skill");
    expect(screen.getByTestId("activity-type-chip-future_type")).toHaveTextContent("future_type");
    expect(screen.queryByText(/activity\.entityTypes\./)).not.toBeInTheDocument();
  });

  it("reports the clicked entity type to the caller", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithProviders(
      <ActivityTypeFilter
        entityTypes={PRESENT}
        selected={null}
        onSelect={onSelect}
      />,
    );

    await user.click(screen.getByTestId("activity-type-chip-note"));

    expect(onSelect).toHaveBeenCalledWith("note");
  });

  it("clears the selection when the all chip is clicked", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithProviders(
      <ActivityTypeFilter
        entityTypes={PRESENT}
        selected="note"
        onSelect={onSelect}
      />,
    );

    await user.click(screen.getByTestId("activity-type-chip-all"));

    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it("deselects when the already-selected chip is clicked again", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    renderWithProviders(
      <ActivityTypeFilter
        entityTypes={PRESENT}
        selected="note"
        onSelect={onSelect}
      />,
    );

    await user.click(screen.getByTestId("activity-type-chip-note"));

    expect(onSelect).toHaveBeenCalledWith(null);
  });

  it("marks only the selected chip as pressed", () => {
    renderWithProviders(
      <ActivityTypeFilter
        entityTypes={PRESENT}
        selected="card"
        onSelect={vi.fn()}
      />,
    );

    expect(screen.getByTestId("activity-type-chip-card")).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByTestId("activity-type-chip-all")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("renders nothing when the feed holds a single entity type — a filter with one option filters nothing", () => {
    const { container } = renderWithProviders(
      <ActivityTypeFilter
        entityTypes={["card"]}
        selected={null}
        onSelect={vi.fn()}
      />,
    );

    expect(container.querySelector("[data-activity-type-chip]")).toBeNull();
  });

  // Design review long tail: in the narrow side column the chips wrapped onto a line of
  // their own, centred under the heading. They keep one line and scroll sideways instead.
  it("keeps the chips on one line, scrolling sideways when the column is too narrow", () => {
    renderWithProviders(
      <ActivityTypeFilter
        entityTypes={["card", "note", "member", "column", "loop_template" as ActivityEntityType]}
        selected={null}
        onSelect={vi.fn()}
      />,
    );

    const group = screen.getByRole("group");
    expect(group.className).not.toMatch(/\bflex-wrap\b/);
    expect(group.className).toContain("overflow-x-auto");
  });

  // Accessibility review F14: the 28px chips are 44px tall to a finger.
  it("makes every chip a full touch target", () => {
    renderWithProviders(<ActivityTypeFilter entityTypes={["card", "note"]} selected={null} onSelect={vi.fn()} />);

    for (const chip of screen.getAllByRole("button")) expect(chip.className).toContain("pointer-coarse:h-[44px]");
  });
});

describe("RecentActivity places the chips", () => {
  it("on their own row under the heading, not squeezed beside it", async () => {
    const { RecentActivity } = await import("../RecentActivity");
    const activity = (id: string, entity_type: ActivityEntityType) => ({
      id,
      workspace_id: "ws",
      board_id: "b1",
      actor_id: "u1",
      actor_name: "Ada",
      actor_email: null,
      agent_id: null,
      entity_type,
      entity_id: `${id}-entity`,
      action: "created" as const,
      summary: `created ${entity_type}`,
      changes: null,
      via_api_key: null,
      entity_title: null,
      created_at: "2026-12-11T10:00:00Z",
    });
    renderWithProviders(
      <RecentActivity slug="acme" activities={[activity("a1", "card"), activity("a2", "note")]} />,
    );

    const heading = screen.getByRole("heading", { name: /^Recent activity$/i });
    const group = screen.getByRole("group");
    expect(heading.parentElement!.contains(group)).toBe(false);
    // F14: the way to the whole history is a full touch target.
    const history = screen.getAllByRole("link").find((link) => link.getAttribute("href") === "/acme/history")!;
    expect(history.className).toContain("pointer-coarse:min-h-[44px]");
  });
});
