// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, it, expect, vi } from "vitest";
import { act, render } from "@testing-library/react";
import { renderWithProviders, screen } from "@/test/test-utils";
import { blockBody, INDEX_CSS, topLevelDeclarations, withoutComments } from "./theme-color-math";
import { Skeleton, SkeletonRegion } from "../skeleton";

// A calm placeholder (comp 09-estados): nothing shows for a fast load, then a
// still block on the raised step breathes a few times and settles.
describe("Skeleton", () => {
  it("uses the delayed, settling skeleton animation and nothing that sweeps or loops", () => {
    const { container } = render(<Skeleton className="h-10 w-full" />);
    const block = container.firstElementChild as HTMLElement;

    expect(block).toHaveClass("animate-skeleton", "bg-surface-2", "h-10", "w-full");
    expect(block.className).not.toMatch(/animate-(pulse|shimmer)|before:/);
  });

  it("stays out of the accessibility tree", () => {
    const { container } = render(<Skeleton />);
    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });
});

describe("the skeleton animation token", () => {
  const css = withoutComments(INDEX_CSS);
  const animation = topLevelDeclarations(blockBody(css, "@theme {"))["--animate-skeleton"] ?? "";

  it("reveals after about 300ms and breathes a finite number of times", () => {
    const delays = [...animation.matchAll(/\b(\d+)ms\b/g)].map((match) => Number(match[1]));
    expect(delays).toContain(300);
    expect(animation).not.toMatch(/infinite/);
    expect(animation).toMatch(/skeleton-reveal/);
    expect(animation).toMatch(/skeleton-breathe/);
  });

  it("keeps the reveal but drops the breathing under reduced motion", () => {
    const reduced = blockBody(css, "@media (prefers-reduced-motion: reduce) {");
    const rule = reduced.slice(reduced.indexOf(".animate-skeleton"));

    expect(rule).toMatch(/skeleton-reveal/);
    expect(rule.slice(0, rule.indexOf("}"))).not.toMatch(/skeleton-breathe/);
  });
});

describe("SkeletonRegion", () => {
  // Comp 09: a still skeleton, and after two seconds a sentence that says what
  // is loading. The sentence lives in a status region outside the busy one, so
  // assistive technology announces it instead of waiting for the busy region.
  afterEach(() => {
    vi.useRealTimers();
  });

  it("marks the loading region busy and holds the placeholders in it", () => {
    const { container } = renderWithProviders(
      <SkeletonRegion label="Loading the board">
        <Skeleton className="h-10" />
      </SkeletonRegion>,
    );
    const region = container.querySelector("[aria-busy=true]") as HTMLElement;

    expect(region).not.toBeNull();
    expect(region.querySelector(".animate-skeleton")).not.toBeNull();
  });

  it("says nothing for the first two seconds, then shows and announces what is loading", () => {
    vi.useFakeTimers();
    renderWithProviders(
      <SkeletonRegion label="Loading the board">
        <Skeleton className="h-10" />
      </SkeletonRegion>,
    );
    const status = screen.getByRole("status");
    expect(status).toHaveTextContent("");

    act(() => {
      vi.advanceTimersByTime(1999);
    });
    expect(status).toHaveTextContent("");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(status).toHaveTextContent("Loading the board");
    expect(status).not.toHaveClass("sr-only");
    expect(status.closest("[aria-busy=true]")).toBeNull();
  });

  it("falls back to the shared loading label and takes the caller's layout classes", () => {
    vi.useFakeTimers();
    const { container } = renderWithProviders(<SkeletonRegion className="grid gap-2" />);
    act(() => {
      vi.advanceTimersByTime(2000);
    });

    expect(screen.getByRole("status")).toHaveTextContent("Loading...");
    expect(container.querySelector("[aria-busy=true]")).toHaveClass("grid", "gap-2");
  });
});
