// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it } from "vitest";
import { fireEvent } from "@testing-library/react";
import {
  renderWithProviders,
  screen,
  stubReducedMotion,
  userEvent,
  within,
} from "@/test/test-utils";
import { StackedBars, type StackedBarsBucket } from "../stacked-bars";

const CARDS = { key: "cards", label: "Cards", color: "var(--color-series-1)" };
const MOVES = { key: "moves", label: "Card moves", color: "var(--color-series-2)" };
const NOTES = { key: "notes", label: "Notes and docs", color: "var(--color-series-3)" };

const PARTIAL_NOTE = "Today is still in progress.";

// The chart is presentational: every string arrives finished, as it does for
// Sparkline, so these fixtures spell out what a caller would hand over.
const BUCKETS: StackedBarsBucket[] = [
  {
    id: "2026-11-25",
    label: "Wednesday, November 25: no activity",
    heading: "Wed, Nov 25",
    totalLabel: "0 events",
    axisLabel: "Nov 25",
    segments: [],
    inactive: true,
  },
  {
    id: "2026-11-26",
    label: "Thursday, November 26: 15 events. Card moves 9, Cards 6.",
    heading: "Thu, Nov 26",
    totalLabel: "15 events",
    axisLabel: "Nov 26",
    segments: [
      { ...CARDS, value: 6 },
      { ...MOVES, value: 9 },
      { ...NOTES, value: 0 },
    ],
    href: "/acme/history?until=2026-11-26",
  },
  {
    id: "2026-11-27",
    label: "Friday, November 27: no activity",
    heading: "Fri, Nov 27",
    totalLabel: "0 events",
    axisLabel: "Nov 27",
    segments: [],
    quiet: true,
    href: "/acme/history?until=2026-11-27",
  },
  {
    id: "2026-11-28",
    label: "Saturday, November 28: 1 event. Notes and docs 1.",
    heading: "Sat, Nov 28",
    totalLabel: "1 event",
    axisLabel: "Nov 28",
    segments: [
      { ...CARDS, value: 0 },
      { ...MOVES, value: 0 },
      { ...NOTES, value: 1 },
    ],
    weekend: true,
    href: "/acme/history?until=2026-11-28",
  },
  {
    id: "2026-11-29",
    label: "Sunday, November 29: 12 events. Cards 7, Card moves 3, Notes and docs 2.",
    heading: "Sun, Nov 29",
    totalLabel: "12 events",
    axisLabel: "Today",
    segments: [
      { ...CARDS, value: 7 },
      { ...MOVES, value: 3 },
      { ...NOTES, value: 2 },
    ],
    weekend: true,
    partialLabel: PARTIAL_NOTE,
    href: "/acme/history?until=2026-11-29",
  },
];

const PLOT_LABEL = "Activity per day, last 5 days, 28 events";
const READOUT = "stacked-bars-readout";

// Wednesday predates the data: a slot on the axis and nothing else.
const ACTIVE_BUCKETS = BUCKETS.filter((bucket) => !bucket.inactive);

function renderChart(buckets: StackedBarsBucket[] = BUCKETS) {
  return renderWithProviders(
    <StackedBars
      label={PLOT_LABEL}
      buckets={buckets}
      max={15}
      ticks={[
        { value: 0, label: "0" },
        { value: 5, label: "5" },
        { value: 10, label: "10" },
        { value: 15, label: "15" },
      ]}
      linkLabel="View in history"
    />,
  );
}

function plot() {
  return screen.getByRole("group", { name: PLOT_LABEL });
}

function bars() {
  return within(plot()).getAllByRole("img");
}

function bar(name: RegExp) {
  return within(plot()).getByRole("img", { name });
}

function segmentsOf(element: HTMLElement) {
  return Array.from(
    element.querySelectorAll<HTMLElement>("[data-series]"),
  );
}

function inactiveSlots() {
  return Array.from(
    plot().querySelectorAll<HTMLElement>('[data-inactive="true"]'),
  );
}

afterEach(() => stubReducedMotion(false));

describe("StackedBars structure", () => {
  it("is one labelled group holding one bar per bucket the data covers, in order", () => {
    renderChart();

    expect(bars().map((element) => element.getAttribute("aria-label"))).toEqual(
      ACTIVE_BUCKETS.map((bucket) => bucket.label),
    );
  });

  it("names every bar with its day and total, so no bar depends on colour or height", () => {
    renderChart();

    expect(bar(/^Thursday, November 26: 15 events/)).toBeInTheDocument();
    expect(bar(/^Sunday, November 29: 12 events/)).toBeInTheDocument();
  });

  it("draws one segment per non-zero series, sized in proportion to its count", () => {
    renderChart();

    const thursday = segmentsOf(bar(/^Thursday/));
    // flex-grow carries the count, so heights need no measuring.
    expect(
      Object.fromEntries(
        thursday.map((segment) => [
          segment.dataset.series,
          segment.style.flexGrow,
        ]),
      ),
    ).toEqual({ cards: "6", moves: "9" });

    const saturday = segmentsOf(bar(/^Saturday/));
    expect(saturday.map((segment) => segment.dataset.series)).toEqual(["notes"]);
  });

  it("fills only its share of the axis, leaving headroom above a shorter bar", () => {
    renderChart();

    // Sunday has 12 against an axis top of 15. Either the stack is given 80%
    // of the track, or an empty spacer takes the missing 3 units of flex-grow.
    const sundaySegments = segmentsOf(bar(/^Sunday/));
    const stacked = sundaySegments.reduce(
      (sum, segment) => sum + Number(segment.style.flexGrow),
      0,
    );
    expect(stacked).toBe(12);
    const stack = sundaySegments[0]!.parentElement!;
    const share = stack.style.height.endsWith("%")
      ? parseFloat(stack.style.height) / 100
      : stacked /
        Array.from(stack.children).reduce(
          (sum, child) =>
            sum + Number((child as HTMLElement).style.flexGrow || 0),
          0,
        );
    expect(share).toBeCloseTo(0.8, 5);
  });

  it("paints each segment with the colour the caller assigned", () => {
    renderChart();

    const [cards] = segmentsOf(bar(/^Thursday/)).filter(
      (segment) => segment.dataset.series === "cards",
    );
    // Read off the style attribute so a background or a custom property both do.
    expect(cards!.getAttribute("style")).toContain("var(--color-series-1)");
  });

  it("shows the axis ticks and the bucket labels it was given", () => {
    renderChart();

    for (const tick of ["0", "5", "10", "15"]) {
      expect(screen.getByText(tick)).toBeInTheDocument();
    }
    expect(screen.getByText("Nov 26")).toBeInTheDocument();
    expect(screen.getByText("Today")).toBeInTheDocument();
  });

  it("renders nothing for an empty bucket list", () => {
    renderChart([]);

    expect(screen.queryByRole("group", { name: PLOT_LABEL })).toBeNull();
  });
});

describe("StackedBars quiet, absent and partial buckets", () => {
  it("marks a quiet day with a baseline marker and no segments", () => {
    renderChart();

    const friday = bar(/^Friday, November 27: no activity$/);
    expect(friday).toHaveAttribute("data-quiet", "true");
    expect(segmentsOf(friday)).toHaveLength(0);
    expect(
      within(friday).getByTestId("stacked-bars-quiet-marker"),
    ).toBeInTheDocument();
  });

  it("keeps the slot of a bucket before the data begins but draws nothing in it", () => {
    renderChart();

    const [wednesday] = inactiveSlots();
    expect(inactiveSlots()).toHaveLength(1);
    expect(wednesday).not.toHaveAttribute("data-quiet", "true");
    expect(segmentsOf(wednesday!)).toHaveLength(0);
    expect(
      within(wednesday!).queryByTestId("stacked-bars-quiet-marker"),
    ).toBeNull();
    // Still holds its place, so the axis labels stay under their days.
    expect(screen.getByText("Nov 25")).toBeInTheDocument();
  });

  it("does not announce a bucket before the data begins as a day with no activity", () => {
    renderChart();

    expect(
      within(plot()).queryByRole("img", { name: /^Wednesday/ }),
    ).toBeNull();
    expect(
      within(plot()).queryAllByRole("img", { name: /no activity$/ }),
    ).toHaveLength(1);
  });

  it("does not put a quiet marker on a day that has events", () => {
    renderChart();

    expect(screen.getAllByTestId("stacked-bars-quiet-marker")).toHaveLength(1);
  });

  it("tells assistive tech that the partial bucket is still in progress", () => {
    renderChart();

    const today = bar(/^Sunday/);
    expect(today).toHaveAttribute("data-partial", "true");
    expect(today).toHaveAccessibleDescription(PARTIAL_NOTE);
  });

  it("describes only the partial bucket that way", () => {
    renderChart();

    for (const element of bars().slice(0, -1)) {
      expect(element).not.toHaveAttribute("data-partial", "true");
      expect(element).not.toHaveAccessibleDescription(PARTIAL_NOTE);
    }
  });
});

describe("StackedBars readout", () => {
  it("shows nothing until a bar is pointed at", () => {
    renderChart();

    expect(screen.queryByTestId(READOUT)).toBeNull();
  });

  it("lists every non-zero series of the hovered bar with its count, largest first", async () => {
    const user = userEvent.setup();
    renderChart();

    await user.hover(bar(/^Sunday/));

    const readout = screen.getByTestId(READOUT);
    expect(readout).toHaveTextContent("Sun, Nov 29");
    expect(readout).toHaveTextContent("12 events");
    expect(
      within(readout)
        .getAllByRole("listitem")
        .map((row) => row.textContent?.replace(/\s+/g, " ").trim()),
    ).toEqual(["Cards 7", "Card moves 3", "Notes and docs 2"]);
  });

  it("leaves zero series out of the list", async () => {
    const user = userEvent.setup();
    renderChart();

    await user.hover(bar(/^Thursday/));

    const rows = within(screen.getByTestId(READOUT)).getAllByRole("listitem");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Card moves");
    expect(rows[0]).toHaveTextContent("9");
    expect(rows[1]).toHaveTextContent("Cards");
    expect(rows[1]).toHaveTextContent("6");
  });

  it("makes a quiet day hoverable too", async () => {
    const user = userEvent.setup();
    renderChart();

    await user.hover(bar(/^Friday/));

    const readout = screen.getByTestId(READOUT);
    expect(readout).toHaveTextContent("Fri, Nov 27");
    expect(readout).toHaveTextContent("0 events");
    expect(within(readout).queryAllByRole("listitem")).toHaveLength(0);
  });

  it("follows the pointer from bar to bar and clears when it leaves", async () => {
    const user = userEvent.setup();
    renderChart();

    await user.hover(bar(/^Thursday/));
    expect(screen.getByTestId(READOUT)).toHaveTextContent("Thu, Nov 26");

    await user.hover(bar(/^Sunday/));
    expect(screen.getByTestId(READOUT)).toHaveTextContent("Sun, Nov 29");
    expect(screen.getAllByTestId(READOUT)).toHaveLength(1);

    await user.unhover(bar(/^Sunday/));
    expect(screen.queryByTestId(READOUT)).toBeNull();
  });

  it("links the readout to the bucket's destination", async () => {
    const user = userEvent.setup();
    renderChart();

    await user.hover(bar(/^Thursday/));

    expect(
      within(screen.getByTestId(READOUT)).getByRole("link", {
        name: "View in history",
      }),
    ).toHaveAttribute("href", "/acme/history?until=2026-11-26");
  });

  it("offers no link for a bucket without a destination", async () => {
    const user = userEvent.setup();
    renderChart(
      BUCKETS.map((bucket) =>
        bucket.id === "2026-11-27" ? { ...bucket, href: undefined } : bucket,
      ),
    );

    await user.hover(bar(/^Friday/));

    expect(screen.getByTestId(READOUT)).toHaveTextContent("Fri, Nov 27");
    expect(
      within(screen.getByTestId(READOUT)).queryByRole("link"),
    ).toBeNull();
  });

  it("opens no readout for a bucket before the data begins, hovered or tapped", async () => {
    const user = userEvent.setup();
    renderChart();
    const [wednesday] = inactiveSlots();

    await user.hover(wednesday!);
    expect(screen.queryByTestId(READOUT)).toBeNull();

    fireEvent.click(wednesday!);
    expect(screen.queryByTestId(READOUT)).toBeNull();
  });

  it("selects a bar on tap, with no hover to rely on", () => {
    renderChart();

    // A bare click is what a touch screen delivers: no pointer enter first.
    fireEvent.click(bar(/^Saturday/));

    const readout = screen.getByTestId(READOUT);
    expect(readout).toHaveTextContent("Sat, Nov 28");
    expect(readout).toHaveTextContent("1 event");
    expect(
      within(readout).getByRole("link", { name: "View in history" }),
    ).toHaveAttribute("href", "/acme/history?until=2026-11-28");
  });
});

describe("StackedBars keyboard", () => {
  it("is a single tab stop", async () => {
    const user = userEvent.setup();
    renderChart();

    await user.tab();
    expect(plot()).toHaveFocus();

    await user.tab();
    expect(plot()).not.toHaveFocus();
    expect(plot().contains(document.activeElement)).toBe(false);
  });

  it("jumps to the last and first bar with End and Home, skipping what predates the data", async () => {
    const user = userEvent.setup();
    renderChart();
    plot().focus();

    await user.keyboard("{End}");
    expect(screen.getByTestId(READOUT)).toHaveTextContent("Sun, Nov 29");

    await user.keyboard("{Home}");
    expect(screen.getByTestId(READOUT)).toHaveTextContent("Thu, Nov 26");
  });

  it("steps one bar at a time with the arrow keys, quiet days included", async () => {
    const user = userEvent.setup();
    renderChart();
    plot().focus();

    await user.keyboard("{End}{ArrowLeft}");
    expect(screen.getByTestId(READOUT)).toHaveTextContent("Sat, Nov 28");

    await user.keyboard("{ArrowLeft}");
    expect(screen.getByTestId(READOUT)).toHaveTextContent("Fri, Nov 27");

    await user.keyboard("{ArrowRight}{ArrowRight}");
    expect(screen.getByTestId(READOUT)).toHaveTextContent("Sun, Nov 29");
  });

  it("stops at both ends instead of wrapping", async () => {
    const user = userEvent.setup();
    renderChart();
    plot().focus();

    await user.keyboard("{End}{ArrowRight}");
    expect(screen.getByTestId(READOUT)).toHaveTextContent("Sun, Nov 29");

    // The first bar the data covers is the end: nothing before it to land on.
    await user.keyboard("{Home}{ArrowLeft}");
    expect(screen.getByTestId(READOUT)).toHaveTextContent("Thu, Nov 26");
  });

  it("never lands on or announces a bucket before the data begins", async () => {
    const user = userEvent.setup();
    const { container } = renderChart([
      { ...BUCKETS[0]!, id: "2026-11-24", label: "Tuesday, November 24: no activity", heading: "Tue, Nov 24", axisLabel: "Nov 24" },
      ...BUCKETS,
    ]);
    plot().focus();
    const live = container.querySelector('[aria-live="polite"]');

    await user.keyboard("{End}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}{ArrowLeft}");

    expect(screen.getByTestId(READOUT)).toHaveTextContent("Thu, Nov 26");
    expect(live).toHaveTextContent(BUCKETS[1]!.label);
    expect(live).not.toHaveTextContent(/Wednesday|Tuesday/);
  });

  it("announces the focused bar through a polite live region", async () => {
    const user = userEvent.setup();
    const { container } = renderChart();
    plot().focus();

    await user.keyboard("{End}");

    const live = container.querySelector('[aria-live="polite"]');
    expect(live).not.toBeNull();
    expect(live).toHaveTextContent(BUCKETS[4]!.label);

    await user.keyboard("{ArrowLeft}");
    expect(live).toHaveTextContent(BUCKETS[3]!.label);
  });

  it("pins the readout with Enter and moves focus to its link", async () => {
    const user = userEvent.setup();
    renderChart();
    plot().focus();

    await user.keyboard("{End}{Enter}");

    const link = within(screen.getByTestId(READOUT)).getByRole("link", {
      name: "View in history",
    });
    expect(link).toHaveFocus();
    expect(link).toHaveAttribute("href", "/acme/history?until=2026-11-29");
  });

  it("pins with Space as well", async () => {
    const user = userEvent.setup();
    renderChart();
    plot().focus();

    await user.keyboard("{Home}{ArrowRight}[Space]");

    expect(
      within(screen.getByTestId(READOUT)).getByRole("link", {
        name: "View in history",
      }),
    ).toHaveFocus();
  });

  it("clears the readout with Escape", async () => {
    const user = userEvent.setup();
    renderChart();
    plot().focus();

    await user.keyboard("{End}");
    expect(screen.getByTestId(READOUT)).toBeInTheDocument();

    await user.keyboard("{Escape}");
    expect(screen.queryByTestId(READOUT)).toBeNull();
  });

  it("releases a pinned readout with Escape and hands focus back to the plot", async () => {
    const user = userEvent.setup();
    renderChart();
    plot().focus();

    await user.keyboard("{End}{Enter}");
    await user.keyboard("{Escape}");

    expect(screen.queryByTestId(READOUT)).toBeNull();
    expect(plot()).toHaveFocus();
  });

  it("clears the readout when focus leaves the chart", async () => {
    const user = userEvent.setup();
    renderChart();
    plot().focus();
    await user.keyboard("{End}");

    await user.tab();

    expect(screen.queryByTestId(READOUT)).toBeNull();
  });
});

describe("StackedBars reduced motion", () => {
  it("renders the same bars, names and readout when motion is reduced", async () => {
    stubReducedMotion(true);
    const user = userEvent.setup();
    renderChart();

    expect(bars().map((element) => element.getAttribute("aria-label"))).toEqual(
      ACTIVE_BUCKETS.map((bucket) => bucket.label),
    );
    expect(segmentsOf(bar(/^Sunday/))).toHaveLength(3);

    await user.hover(bar(/^Sunday/));
    expect(screen.getByTestId(READOUT)).toHaveTextContent("12 events");
  });
});

// Bars do not animate in. A staggered scaleY entrance used to keep restarting
// on the global trend and drew bars at a fraction of their height for seconds,
// under a summary that printed the real figures.
describe("StackedBars draws every bar in place", () => {
  it("renders each bar at its real height at once, with motion allowed", () => {
    stubReducedMotion(false);
    renderChart();
    const sunday = segmentsOf(bar(/^Sunday/))[0]!.parentElement as HTMLElement;
    const thursday = segmentsOf(bar(/^Thursday/))[0]!.parentElement as HTMLElement;

    expect(sunday.style.height).toBe(`${(12 / 15) * 100}%`);
    expect(thursday.style.height).toBe("100%");
    for (const stack of [sunday, thursday]) {
      expect(stack.style.transform).toBe("");
      expect(stack.className).not.toMatch(/transition/);
    }
  });
});

describe("StackedBars plot height", () => {
  function renderWithPlotClass(plotClassName?: string) {
    return renderWithProviders(
      <StackedBars
        label={PLOT_LABEL}
        buckets={BUCKETS}
        max={15}
        ticks={[{ value: 0, label: "0" }, { value: 15, label: "15" }]}
        linkLabel="View in history"
        plotClassName={plotClassName}
      />,
    );
  }

  // The plot group fills its parent, so the parent carries the height.
  function plotArea() {
    return plot().parentElement!;
  }

  it("keeps its usual height when the caller says nothing", () => {
    renderWithPlotClass();

    expect(plotArea()).toHaveClass("h-[140px]", "sm:h-[168px]");
  });

  it("lets the caller give the plot more height, replacing the default for that breakpoint", () => {
    renderWithPlotClass("sm:h-[240px] lg:h-[280px]");

    expect(plotArea()).toHaveClass("h-[140px]", "sm:h-[240px]", "lg:h-[280px]");
    expect(plotArea()).not.toHaveClass("sm:h-[168px]");
    expect(bars()).toHaveLength(ACTIVE_BUCKETS.length);
  });
});
