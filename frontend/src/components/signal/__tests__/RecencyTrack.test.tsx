// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render } from "@testing-library/react";
import i18n from "@/i18n/config";
import { RecencyTrack, RecencyTrackScale, recencyTrackPosition } from "@/components/signal";

const HOUR_MS = 3_600_000;
const NOW = new Date("2026-12-11T12:00:00Z");

function hoursAgo(hours: number) {
  return new Date(NOW.getTime() - hours * HOUR_MS);
}

function leftPercent(element: Element | null) {
  if (!(element instanceof HTMLElement)) throw new Error("element missing");
  return Number.parseFloat(element.style.left);
}

describe("recencyTrackPosition", () => {
  it.each([
    ["now", 0, 0],
    ["1 hour", 1, 1 / 6],
    ["1 day", 24, 2 / 6],
    ["1 week", 168, 3 / 6],
    ["1 month", 720, 4 / 6],
    ["3 months", 2160, 5 / 6],
    ["about 6 months", 4400, 1],
  ])("puts the %s cut on its segment boundary", (_name, hours, expected) => {
    expect(recencyTrackPosition(hoursAgo(hours), NOW)).toBeCloseTo(expected, 10);
  });

  it("interpolates linearly inside a segment", () => {
    expect(recencyTrackPosition(hoursAgo(0.5), NOW)).toBeCloseTo(0.5 / 6, 10);
    expect(recencyTrackPosition(hoursAgo(12.5), NOW)).toBeCloseTo((1 + 11.5 / 23) / 6, 10);
    expect(recencyTrackPosition(hoursAgo(26), NOW)).toBeCloseTo((2 + 2 / 144) / 6, 10);
  });

  it("matches the sketch generator for a known row", () => {
    // pista("hace 3 d") in espacios.py: 72 h -> (2 + 48/144) / 6 = 38.9 %
    expect(recencyTrackPosition(hoursAgo(72), NOW) * 100).toBeCloseTo(38.9, 1);
  });

  it("clamps anything older than about six months to the end", () => {
    expect(recencyTrackPosition(hoursAgo(10_000), NOW)).toBe(1);
    expect(recencyTrackPosition(new Date("2001-01-01T00:00:00Z"), NOW)).toBe(1);
  });

  it("clamps a timestamp from the future to now", () => {
    expect(recencyTrackPosition(new Date(NOW.getTime() + 5 * HOUR_MS), NOW)).toBe(0);
  });

  it("increases monotonically with age", () => {
    const ages = [0, 0.2, 1, 3, 24, 50, 168, 400, 720, 1500, 2160, 3000, 4400, 9000];
    const positions = ages.map((hours) => recencyTrackPosition(hoursAgo(hours), NOW));

    positions.slice(1).forEach((position, index) => {
      expect(position).toBeGreaterThanOrEqual(positions[index] ?? Number.NaN);
    });
  });
});

describe("RecencyTrack", () => {
  it("is decorative", () => {
    const { container } = render(<RecencyTrack at={hoursAgo(3)} now={NOW} />);

    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
  });

  it("places the dot at the position of the last activity", () => {
    const { container } = render(<RecencyTrack at={hoursAgo(24)} now={NOW} />);

    expect(leftPercent(container.querySelector("[data-recency-dot]"))).toBeCloseTo(100 * (2 / 6), 5);
  });

  it("accepts an ISO timestamp string", () => {
    const { container } = render(<RecencyTrack at={hoursAgo(168).toISOString()} now={NOW} />);

    expect(leftPercent(container.querySelector("[data-recency-dot]"))).toBeCloseTo(50, 5);
  });

  it("draws six equal segments", () => {
    const { container } = render(<RecencyTrack at={null} now={NOW} />);
    const ticks = [...container.querySelectorAll("[data-recency-tick]")].map(leftPercent);

    expect(ticks).toHaveLength(6);
    ticks.forEach((left, index) => expect(left).toBeCloseTo((100 * index) / 6, 5));
  });

  it("renders an empty track without a dot when there is no activity", () => {
    const { container } = render(<RecencyTrack at={null} now={NOW} />);

    expect(container.firstElementChild).toBeInTheDocument();
    expect(container.querySelector("[data-recency-dot]")).toBeNull();
  });

  it("treats an unparseable timestamp as no activity", () => {
    const { container } = render(<RecencyTrack at="not a date" now={NOW} />);

    expect(container.querySelector("[data-recency-dot]")).toBeNull();
  });

  it("lets clicks through to the row link it sits over", () => {
    // Its parts are positioned, so they would paint above a row's stretched link and swallow its clicks.
    const { container } = render(<RecencyTrack at={hoursAgo(3)} now={NOW} />);
    const track = container.firstElementChild as HTMLElement;

    expect(track).toHaveClass("pointer-events-none");
    expect(track.querySelector(".pointer-events-auto")).toBeNull();
  });

  it("merges a caller className", () => {
    const { container } = render(<RecencyTrack at={null} className="w-60" />);

    expect(container.firstElementChild).toHaveClass("w-60");
  });
});

describe("RecencyTrackScale", () => {
  afterEach(async () => {
    cleanup();
    await i18n.changeLanguage("en");
  });

  it("labels the cuts now, 1 day, 1 week, 1 month and 3 months on the track's boundaries", () => {
    const { container } = render(<RecencyTrackScale />);
    const marks = [...container.querySelectorAll("[data-recency-mark]")];

    expect(marks.map((mark) => mark.textContent)).toEqual(["now", "1 day", "1 wk", "1 mo", "3 mo"]);
    expect(marks.map((mark) => Math.round(leftPercent(mark) * 6) / 100)).toEqual([0, 2, 3, 4, 5]);
  });

  it("centres the inner labels on their ticks and hangs the outer ones off theirs", () => {
    // "3 meses" centred beside "1 mes" needs a 40.4px segment; hanging it off its tick frees the pair.
    const { container } = render(<RecencyTrackScale />);
    const centred = [...container.querySelectorAll("[data-recency-mark]")].map((mark) =>
      mark.classList.contains("-translate-x-1/2"),
    );

    expect(centred).toEqual([false, true, true, true, false]);
  });

  it("lets clicks through to the header controls around it", () => {
    const { container } = render(<RecencyTrackScale />);
    const scale = container.firstElementChild as HTMLElement;

    expect(scale).toHaveClass("pointer-events-none");
    expect(scale.querySelector(".pointer-events-auto")).toBeNull();
  });

  it("is decorative and set at the label size", () => {
    const { container } = render(<RecencyTrackScale />);

    expect(container.firstElementChild).toHaveAttribute("aria-hidden", "true");
    expect(container.firstElementChild).toHaveClass("text-fine", "text-muted-foreground");
  });

  it("speaks Spanish and Brazilian Portuguese", async () => {
    await i18n.changeLanguage("es");
    const { container, unmount } = render(<RecencyTrackScale />);
    expect([...container.querySelectorAll("[data-recency-mark]")].map((mark) => mark.textContent)).toEqual([
      "ahora",
      "1 día",
      "1 sem",
      "1 mes",
      "3 meses",
    ]);
    unmount();

    await i18n.changeLanguage("pt-BR");
    const portuguese = render(<RecencyTrackScale />);
    expect(
      [...portuguese.container.querySelectorAll("[data-recency-mark]")].map((mark) => mark.textContent),
    ).toEqual(["agora", "1 dia", "1 sem", "1 mês", "3 meses"]);
  });
});
