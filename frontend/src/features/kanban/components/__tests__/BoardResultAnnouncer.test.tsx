// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act } from "@testing-library/react";
import { renderWithProviders, screen } from "@/test/test-utils";
import { BoardResultAnnouncer } from "../BoardFilterBar";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("BoardResultAnnouncer", () => {
  it("says nothing when the board first loads", () => {
    renderWithProviders(<BoardResultAnnouncer visibleCount={8} totalCount={8} filterSignature="none" />);
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
  });

  it("announces the result count once filtering pauses, and clears before each new count", () => {
    const { rerender } = renderWithProviders(
      <BoardResultAnnouncer visibleCount={8} totalCount={8} filterSignature="none" />,
    );
    rerender(<BoardResultAnnouncer visibleCount={3} totalCount={8} filterSignature="blocked" />);
    act(() => vi.advanceTimersByTime(1000));
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(500));
    expect(screen.getByRole("status")).toHaveTextContent("3 of 8 cards shown");

    rerender(<BoardResultAnnouncer visibleCount={1} totalCount={8} filterSignature="blocked+mine" />);
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(1400));
    expect(screen.getByRole("status")).toHaveTextContent("1 of 8 cards shown");
  });
});
