// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { renderWithProviders, screen } from "@/test/test-utils";
import { BoardSkeleton } from "../BoardSkeleton";

afterEach(() => {
  vi.useRealTimers();
});

describe("BoardSkeleton", () => {
  it("has the shape of the board: columns, each with a head and card outlines", () => {
    const { container } = renderWithProviders(<BoardSkeleton />);
    const columns = container.querySelectorAll("[data-skeleton-column]");
    expect(columns.length).toBeGreaterThanOrEqual(3);
    for (const column of columns) {
      expect(column.querySelectorAll("[data-skeleton-card]").length).toBeGreaterThanOrEqual(2);
    }
    expect(container.querySelector("[aria-busy='true']")).toContainElement(columns[0] as HTMLElement);
  });

  it("adds the head's name, sentence and tabs when the head is loading too", () => {
    const { container } = renderWithProviders(<BoardSkeleton withHead />);
    expect(container.querySelector("[data-skeleton-head]")).not.toBeNull();
  });

  it("says what is loading after two seconds, and nothing before", () => {
    vi.useFakeTimers();
    renderWithProviders(<BoardSkeleton />);
    expect(screen.queryByText("Loading the board…")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(screen.getByRole("status")).toHaveTextContent("Loading the board…");
  });
});
