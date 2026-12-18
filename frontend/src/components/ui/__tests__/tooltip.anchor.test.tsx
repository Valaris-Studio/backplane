// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Tooltip, TooltipContent } from "../tooltip";

// A tip sits beside its trigger, one at a time, and Escape dismisses it. The
// rail's names once opened at the viewport's corner: the anchor was read
// while its ref was detached for the re-render that opened the tip.

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function RailItem({ name }: { name: string }) {
  return (
    <Tooltip>
      <a href={`/${name}`}>{name}</a>
      <TooltipContent side="right">{name}</TooltipContent>
    </Tooltip>
  );
}

describe("Tooltip anchoring", () => {
  it("opens beside its trigger on focus and on hover, not at the corner", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      DOMRect.fromRect({ x: 10, y: 200, width: 36, height: 36 }),
    );
    render(<RailItem name="Boards" />);
    const link = screen.getByRole("link", { name: "Boards" });

    act(() => link.focus());
    expect(screen.getByRole("tooltip").style.left).toBe("46px");
    expect(screen.getByRole("tooltip").style.top).toBe("218px");

    act(() => link.blur());
    fireEvent.mouseEnter(link.parentElement as HTMLElement);
    expect(screen.getByRole("tooltip").style.left).toBe("46px");
  });

  it("shows one tip at a time: the one last focused or pointed at", () => {
    render(
      <>
        <RailItem name="Notes" />
        <RailItem name="Runners" />
      </>,
    );
    act(() => screen.getByRole("link", { name: "Notes" }).focus());
    fireEvent.mouseEnter(screen.getByRole("link", { name: "Runners" }).parentElement as HTMLElement);

    expect(screen.getAllByRole("tooltip")).toHaveLength(1);
    expect(screen.getByRole("tooltip")).toHaveTextContent("Runners");
  });

  it("dismisses an open tip with Escape", () => {
    render(<RailItem name="Boards" />);
    act(() => screen.getByRole("link", { name: "Boards" }).focus());
    expect(screen.getByRole("tooltip")).toBeInTheDocument();

    fireEvent.keyDown(document.activeElement as HTMLElement, { key: "Escape" });
    expect(screen.queryByRole("tooltip")).toBeNull();
  });
});
