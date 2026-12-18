// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse, server } from "@/test/msw-server";
import {
  act,
  renderWithProviders,
  screen,
  stubReducedMotion,
  userEvent,
  waitFor,
  within,
} from "@/test/test-utils";
import type { ActivityTrendRead } from "@/types/dashboard";
import {
  AGENTS_FOLD_KEY,
  ATLAS,
  CARLA,
  LAST_DAY,
  PANEL_TOTAL,
  PEOPLE_FOLD_KEY,
  buildTrendResponse,
  emptyResponse,
  panelResponse,
  stubBrowserTimeZone,
} from "../../__tests__/activity-trend-fixtures";
import { ActivityTrendPanel } from "../ActivityTrendPanel";

// The panel keeps its view through the same mechanism the dashboard's activity
// chip and the History page use. The provider's own registry is covered by its
// suites; here only the contract (key and stored value) matters.
const navigation = vi.hoisted(() => ({
  current: null as null | {
    readView: ReturnType<typeof vi.fn>;
    writeView: ReturnType<typeof vi.fn>;
  },
}));

vi.mock("@/providers/ReturnNavigationProvider", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("@/providers/ReturnNavigationProvider")
  >()),
  useReturnNavigation: () => navigation.current,
}));

const VIEW_KEY = "dashboard-activity-trend:acme";
const DELIVERY_ID = "40000000-0000-4000-8000-000000000001";
const RESEARCH_ID = "40000000-0000-4000-8000-000000000002";
const STAMP = "2026-10-19T10:00:00Z";

function board(id: string, name: string, slug: string) {
  return {
    id,
    slug,
    workspace_id: "30000000-0000-4000-8000-000000000001",
    name,
    description: "",
    tags: [],
    has_definition: false,
    created_at: STAMP,
    updated_at: STAMP,
  };
}

type Responder = (url: URL) => Response | Promise<Response>;

let trendRequests: URL[] = [];
let respond: Responder;
let timeZoneStub: ReturnType<typeof stubBrowserTimeZone>;

function serve(next: Responder) {
  respond = next;
}

function json(body: ActivityTrendRead) {
  return HttpResponse.json(body);
}

const servePanelData: Responder = (url) =>
  json(panelResponse(Number(url.searchParams.get("days"))));

beforeEach(() => {
  trendRequests = [];
  navigation.current = null;
  serve(servePanelData);
  stubReducedMotion(true);
  timeZoneStub = stubBrowserTimeZone("America/Santiago");
  server.use(
    http.get("/api/workspaces/:slug/activity-trend", ({ request }) => {
      const url = new URL(request.url);
      trendRequests.push(url);
      return respond(url);
    }),
    http.get("/api/workspaces/:slug/boards", () =>
      HttpResponse.json([
        board(DELIVERY_ID, "Delivery", "delivery"),
        board(RESEARCH_ID, "Research", "research"),
      ]),
    ),
  );
});

afterEach(() => {
  timeZoneStub.mockRestore();
  stubReducedMotion(false);
});

function renderPanel() {
  return renderWithProviders(<ActivityTrendPanel slug="acme" />);
}

function plotNamed(name: RegExp) {
  return screen.findByRole("group", { name });
}

function loadedPlot() {
  return plotNamed(/^Activity per day, last 30 days, 177 events$/);
}

function barsIn(plot: HTMLElement) {
  return within(plot).getAllByRole("img");
}

function rangeChip(days: 7 | 30 | 90) {
  return within(screen.getByRole("group", { name: "Trend range" })).getByRole(
    "button",
    { name: `${days} days` },
  );
}

function colorBy(option: "Type" | "Person") {
  return within(screen.getByRole("group", { name: "Color by" })).getByRole(
    "button",
    { name: option },
  );
}

function legend() {
  return screen.getByRole("group", {
    name: "Series. Select one to show only it",
  });
}

function legendChip(name: string) {
  return within(legend()).getByRole("button", {
    name: new RegExp(`\\b${name}\\b`),
  });
}

function peopleFilter() {
  return screen.getByRole("button", { name: /People and agents/ });
}

function typesFilter() {
  return screen.getByRole("button", { name: /Types/i });
}

function boardFilter() {
  // Other buttons can mention a board; the select is the one with a listbox.
  const select = screen
    .getAllByRole("button", { name: /board/i })
    .find((button) => button.getAttribute("aria-haspopup") === "listbox");
  if (!select) throw new Error("No board select rendered");
  return select;
}

type User = ReturnType<typeof userEvent.setup>;

// A multi-select menu may stay open or close after a choice; either is fine.
async function menuItem(user: User, trigger: () => HTMLElement, name: RegExp) {
  if (screen.queryAllByRole("menuitemcheckbox").length === 0) {
    await user.click(trigger());
  }
  return screen.getByRole("menuitemcheckbox", { name });
}

function total() {
  return screen.getByTestId("trend-total");
}

function lastStoredView() {
  return navigation.current!.writeView.mock.calls
    .filter(([key]) => key === VIEW_KEY)
    .at(-1)?.[1];
}

function useStoredView(stored: unknown) {
  navigation.current = {
    readView: vi.fn((key: string) => (key === VIEW_KEY ? stored : undefined)),
    writeView: vi.fn(),
  };
}

describe("ActivityTrendPanel header and ranges", () => {
  it("is titled in sentence case", async () => {
    renderPanel();

    expect(screen.getByText("Activity trend")).toBeInTheDocument();
    await loadedPlot();
  });

  it("offers 7, 30 and 90 days and opens on 30", async () => {
    renderPanel();
    await loadedPlot();

    expect(rangeChip(7)).toHaveAttribute("aria-pressed", "false");
    expect(rangeChip(30)).toHaveAttribute("aria-pressed", "true");
    expect(rangeChip(90)).toHaveAttribute("aria-pressed", "false");
  });

  it("asks for 30 days in the browser's time zone, for every board", async () => {
    renderPanel();
    await loadedPlot();

    expect(trendRequests).toHaveLength(1);
    expect(trendRequests[0]!.pathname).toBe(
      "/api/workspaces/acme/activity-trend",
    );
    expect(trendRequests[0]!.searchParams.get("days")).toBe("30");
    expect(trendRequests[0]!.searchParams.get("tz")).toBe("America/Santiago");
    expect(trendRequests[0]!.searchParams.has("board_id")).toBe(false);
  });

  it("draws one bar per day", async () => {
    renderPanel();

    expect(barsIn(await loadedPlot())).toHaveLength(30);
  });

  it("refetches and redraws seven bars for the 7 day range", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(rangeChip(7));

    // Thu 26 (4) and today (12) are the only active days in the last week.
    const plot = await plotNamed(/^Activity per day, last 7 days, 16 events$/);
    expect(barsIn(plot)).toHaveLength(7);
    expect(rangeChip(7)).toHaveAttribute("aria-pressed", "true");
    expect(rangeChip(30)).toHaveAttribute("aria-pressed", "false");
    expect(trendRequests.at(-1)!.searchParams.get("days")).toBe("7");
    expect(total()).toHaveTextContent("16");
  });

  it("keeps the previous bars on screen while a new range loads", async () => {
    const user = userEvent.setup();
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    serve(async (url) => {
      if (url.searchParams.get("days") === "7") await gate;
      return servePanelData(url);
    });
    renderPanel();
    await loadedPlot();

    await user.click(rangeChip(7));
    await waitFor(() => expect(trendRequests).toHaveLength(2));

    expect(screen.queryByTestId("trend-skeleton")).toBeNull();
    expect(
      screen.getByRole("group", { name: /^Activity per day, last 30 days/ }),
    ).toBeInTheDocument();

    release();
    await plotNamed(/^Activity per day, last 7 days, 16 events$/);
  });

  describe("90 days", () => {
    async function openQuarter() {
      const user = userEvent.setup();
      renderPanel();
      await loadedPlot();
      await user.click(rangeChip(90));
      const plot = await plotNamed(
        /^Activity per week, last 90 days, 177 events$/,
      );
      return { user, plot };
    }

    it("requests 91 days and folds them into 13 weekly slots, naming only the weeks the workspace existed", async () => {
      const { plot } = await openQuarter();

      expect(trendRequests.at(-1)!.searchParams.get("days")).toBe("91");
      // Created Thu 15 Oct: the six weeks ending 6 Sep to 11 Oct keep their
      // place on the axis but are not bars to read.
      expect(barsIn(plot)).toHaveLength(7);
      expect(barsIn(plot)[0]).toHaveAccessibleName(/^Oct 12 to Oct 18: /);
      expect(rangeChip(90)).toHaveAttribute("aria-pressed", "true");
    });

    it("does not announce the weeks before the workspace existed as weeks with no activity", async () => {
      const user = userEvent.setup();
      const { plot } = await openQuarter();

      expect(
        within(plot).queryByRole("img", { name: /^Aug 31 to Sep 6/ }),
      ).toBeNull();
      plot.focus();
      await user.keyboard("{Home}");
      expect(screen.getByTestId("stacked-bars-readout")).toHaveTextContent(
        "Oct 12 to Oct 18",
      );
    });

    it("names each weekly bar by its first and last day", async () => {
      const { plot } = await openQuarter();

      expect(
        within(plot).getByRole("img", {
          name: /^Nov 16 to Nov 22: no activity$/,
        }),
      ).toBeInTheDocument();
      // 26 + 135 from the weekend of 14 and 15 Nov.
      expect(
        within(plot).getByRole("img", { name: /^Nov 9 to Nov 15: 161 events/ }),
      ).toBeInTheDocument();
    });

    it("labels the block holding today as this week", async () => {
      await openQuarter();

      expect(screen.getByText("This week")).toBeInTheDocument();
      expect(screen.queryByText("Today")).toBeNull();
    });

    it("speaks of weeks in the summary facts", async () => {
      await openQuarter();

      const busiest = screen.getByTestId("trend-fact-busiest");
      expect(busiest).toHaveTextContent("Busiest week");
      expect(busiest).toHaveTextContent("Week of Nov 9");
      expect(busiest).toHaveTextContent("161");
      // Weeks before the workspace existed (created 15 Oct) are not quiet.
      const quiet = screen.getByTestId("trend-fact-quiet");
      expect(quiet).toHaveTextContent("Quiet weeks");
      expect(quiet).toHaveTextContent("5");
    });
  });
});

describe("ActivityTrendPanel summary row", () => {
  it("shows the total for the range with its unit", async () => {
    renderPanel();
    await loadedPlot();

    expect(total()).toHaveTextContent(String(PANEL_TOTAL));
    expect(screen.getByTestId("trend-summary")).toHaveTextContent(
      /177\s*events/,
    );
  });

  it("shows the change against the previous period", async () => {
    renderPanel();
    await loadedPlot();

    // 177 now against 150 in the 30 days before.
    expect(
      screen.getByText("↑ 18% vs previous 30 days"),
    ).toBeInTheDocument();
  });

  it("words a decrease with a down arrow", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(rangeChip(7));

    // 16 now against 150 before.
    expect(
      await screen.findByText("↓ 89% vs previous 7 days"),
    ).toBeInTheDocument();
  });

  it("says so instead of dividing by zero when the previous period was empty", async () => {
    serve((url) =>
      json(panelResponse(Number(url.searchParams.get("days")), { previous: [] })),
    );
    renderPanel();
    await loadedPlot();

    expect(
      screen.getByText("No activity in the previous 30 days"),
    ).toBeInTheDocument();
    expect(screen.queryByText(/vs previous/)).toBeNull();
  });

  it("caps a huge increase at 10x or more", async () => {
    serve((url) =>
      json(
        panelResponse(Number(url.searchParams.get("days")), {
          previous: [{ family: "cards", actor: CARLA.key, count: 3 }],
        }),
      ),
    );
    renderPanel();
    await loadedPlot();

    expect(
      screen.getByText("↑ 10x or more vs previous 30 days"),
    ).toBeInTheDocument();
  });

  it("names the busiest day and its count", async () => {
    renderPanel();
    await loadedPlot();

    const busiest = screen.getByTestId("trend-fact-busiest");
    expect(busiest).toHaveTextContent("Busiest day");
    expect(busiest).toHaveTextContent("Sun, Nov 15");
    expect(busiest).toHaveTextContent("135");
  });

  it("counts the quiet days", async () => {
    renderPanel();
    await loadedPlot();

    const quiet = screen.getByTestId("trend-fact-quiet");
    expect(quiet).toHaveTextContent("Quiet days");
    expect(quiet).toHaveTextContent("26");
  });

  it("splits the activity between people and agents", async () => {
    renderPanel();
    await loadedPlot();

    // runner-atlas made 113 of the 177 events.
    const split = screen.getByTestId("trend-fact-split");
    expect(split).toHaveTextContent("People and agents");
    expect(split).toHaveTextContent("36% people · 64% agents");
  });
});

describe("ActivityTrendPanel bars", () => {
  it("describes a day in one sentence: date, total and the breakdown, largest first", async () => {
    renderPanel();
    const plot = await loadedPlot();

    expect(
      within(plot).getByRole("img", {
        name: /^Saturday, November 14: 26 events\. Card moves 9, Notes and docs 8, Cards 6, Agent runs 2, Setup 1\.?$/,
      }),
    ).toBeInTheDocument();
  });

  it("says a quiet day had no activity instead of skipping it", async () => {
    renderPanel();
    const plot = await loadedPlot();

    expect(
      within(plot).getByRole("img", {
        name: /^Monday, November 16: no activity$/,
      }),
    ).toBeInTheDocument();
    expect(
      within(plot).getAllByRole("img", { name: /: no activity$/ }),
    ).toHaveLength(26);
  });

  it("labels the last bar as today and describes it as still in progress", async () => {
    renderPanel();
    const plot = await loadedPlot();

    const today = barsIn(plot).at(-1)!;
    expect(today).toHaveAccessibleName(/12 events/);
    expect(today).toHaveAccessibleDescription("Today is still in progress.");
    expect(screen.getByText("Today")).toBeInTheDocument();
  });

  it("opens a readout listing every series of the hovered day", async () => {
    const user = userEvent.setup();
    renderPanel();
    const plot = await loadedPlot();

    await user.hover(
      within(plot).getByRole("img", { name: /^Saturday, November 14/ }),
    );

    const readout = screen.getByTestId("stacked-bars-readout");
    expect(readout).toHaveTextContent("Sat, Nov 14");
    expect(readout).toHaveTextContent("26 events");
    expect(
      within(readout)
        .getAllByRole("listitem")
        .map((row) => row.textContent?.replace(/\s+/g, " ").trim()),
    ).toEqual([
      "Card moves 9",
      "Notes and docs 8",
      "Cards 6",
      "Agent runs 2",
      "Setup 1",
    ]);
  });

  it("links a day to the History page, up to that day", async () => {
    const user = userEvent.setup();
    renderPanel();
    const plot = await loadedPlot();

    await user.hover(
      within(plot).getByRole("img", { name: /^Saturday, November 14/ }),
    );

    expect(
      within(screen.getByTestId("stacked-bars-readout")).getByRole("link", {
        name: "View in history",
      }),
    ).toHaveAttribute("href", "/acme/history?until=2026-11-14");
  });

  it("reaches the same link from the keyboard", async () => {
    const user = userEvent.setup();
    renderPanel();
    const plot = await loadedPlot();
    plot.focus();

    await user.keyboard("{End}{Enter}");

    const link = within(screen.getByTestId("stacked-bars-readout")).getByRole(
      "link",
      { name: "View in history" },
    );
    expect(link).toHaveFocus();
    expect(link).toHaveAttribute("href", `/acme/history?until=${LAST_DAY}`);
  });

  it("links a weekly bar to the last day of its block", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    await user.click(rangeChip(90));
    const plot = await plotNamed(/^Activity per week, last 90 days/);

    await user.hover(
      within(plot).getByRole("img", { name: /^Nov 9 to Nov 15/ }),
    );

    const readout = screen.getByTestId("stacked-bars-readout");
    expect(readout).toHaveTextContent("Nov 9 to Nov 15");
    expect(
      within(readout).getByRole("link", { name: "View in history" }),
    ).toHaveAttribute("href", "/acme/history?until=2026-11-15");
  });

  it("keeps the board's context: a board filter links to that board's history, up to the day", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    await user.click(colorBy("Person"));
    await user.click(legendChip("Carla Méndez"));

    // History has no person filter, so isolating someone adds nothing to the link.
    await user.hover(
      within(await plotNamed(/52 events$/)).getByRole("img", {
        name: /^Saturday, November 14/,
      }),
    );
    expect(
      within(screen.getByTestId("stacked-bars-readout")).getByRole("link", {
        name: "View in history",
      }),
    ).toHaveAttribute("href", "/acme/history?until=2026-11-14");

    await user.click(boardFilter());
    await user.click(await screen.findByRole("option", { name: "Delivery" }));
    await waitFor(() =>
      expect(trendRequests.at(-1)!.searchParams.get("board_id")).toBe(DELIVERY_ID),
    );
    await user.hover(
      within(await plotNamed(/52 events$/)).getByRole("img", {
        name: /^Saturday, November 14/,
      }),
    );

    expect(
      within(screen.getByTestId("stacked-bars-readout")).getByRole("link", {
        name: "View in history",
      }),
    ).toHaveAttribute(
      "href",
      `/acme/boards/${DELIVERY_ID}/history?until=2026-11-14`,
    );
  });
});

describe("ActivityTrendPanel legend", () => {
  it("lists every family in stack order with its total", async () => {
    renderPanel();
    await loadedPlot();

    const chips = within(legend()).getAllByRole("button");
    expect(chips).toHaveLength(6);
    const expected: [string, string][] = [
      ["Cards", "40"],
      ["Card moves", "95"],
      ["Notes and docs", "8"],
      ["Agent runs", "33"],
      ["Setup", "1"],
      ["People and access", "0"],
    ];
    expected.forEach(([name, count], index) => {
      expect(chips[index]).toHaveTextContent(name);
      expect(chips[index]).toHaveTextContent(count);
    });
  });

  it("carries the full series name as a title, for when the chip truncates", async () => {
    renderPanel();
    await loadedPlot();

    expect(
      within(legend()).getByTitle("People and access"),
    ).toBeInTheDocument();
  });

  it("isolates a series on click and scopes every number to it", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(legendChip("Card moves"));

    expect(legendChip("Card moves")).toHaveAttribute("aria-pressed", "true");
    expect(legendChip("Cards")).toHaveAttribute("aria-pressed", "false");
    expect(legendChip("Agent runs")).toHaveAttribute("aria-pressed", "false");
    expect(total()).toHaveTextContent("95");
    // moves: 95 now against 100 before.
    expect(screen.getByText("↓ 5% vs previous 30 days")).toBeInTheDocument();
    const plot = await plotNamed(/^Activity per day, last 30 days, 95 events$/);
    expect(
      within(plot).getByRole("img", {
        name: /^Saturday, November 14: 9 events\. Card moves 9\.?$/,
      }),
    ).toBeInTheDocument();
    // Thu 26 had only card edits: with moves isolated it reads as quiet.
    expect(screen.getByTestId("trend-fact-quiet")).toHaveTextContent("27");
  });

  it("filters in the browser, without another request", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(legendChip("Card moves"));
    await plotNamed(/95 events$/);

    expect(trendRequests).toHaveLength(1);
  });

  it("restores everything when the isolated series is clicked again", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(legendChip("Card moves"));
    await user.click(legendChip("Card moves"));

    expect(total()).toHaveTextContent("177");
    await loadedPlot();
    expect(typesFilter()).toHaveTextContent("All types");
  });

  it.each([
    ["Control", "{Control>}", "{/Control}"],
    ["Meta", "{Meta>}", "{/Meta}"],
  ])("hides a single series on %s click without isolating it", async (_key, press, release) => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.keyboard(press);
    await user.click(legendChip("Cards"));
    await user.keyboard(release);

    expect(legendChip("Cards")).toHaveAttribute("aria-pressed", "false");
    expect(legendChip("Card moves")).toHaveAttribute("aria-pressed", "true");
    expect(legendChip("Notes and docs")).toHaveAttribute("aria-pressed", "true");
    // 177 less the 40 card edits.
    expect(total()).toHaveTextContent("137");
  });

  it("shares one state with the types menu: a legend choice shows there", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(legendChip("Card moves"));

    expect(typesFilter()).toHaveTextContent("Card moves");
    expect(typesFilter()).not.toHaveTextContent("All types");
    expect(await menuItem(user, typesFilter, /Card moves/)).toHaveAttribute(
      "aria-checked",
      "true",
    );
    expect(await menuItem(user, typesFilter, /Notes and docs/)).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("shares one state with the types menu: a menu choice shows in the legend", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(await menuItem(user, typesFilter, /Agent runs/));

    expect(legendChip("Agent runs")).toHaveAttribute("aria-pressed", "true");
    expect(legendChip("Card moves")).toHaveAttribute("aria-pressed", "false");
    expect(total()).toHaveTextContent("33");
  });
});

describe("ActivityTrendPanel colour by person", () => {
  async function openByPerson() {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    await user.click(colorBy("Person"));
    return user;
  }

  it("opens coloured by type", async () => {
    renderPanel();
    await loadedPlot();

    expect(colorBy("Type")).toHaveAttribute("aria-pressed", "true");
    expect(colorBy("Person")).toHaveAttribute("aria-pressed", "false");
  });

  it("re-colours by person without another request and without changing the totals", async () => {
    await openByPerson();

    expect(colorBy("Person")).toHaveAttribute("aria-pressed", "true");
    expect(colorBy("Type")).toHaveAttribute("aria-pressed", "false");
    expect(total()).toHaveTextContent("177");
    expect(trendRequests).toHaveLength(1);
  });

  it("lists the actors by activity, agents as their own series", async () => {
    await openByPerson();

    const chips = within(legend()).getAllByRole("button");
    expect(chips).toHaveLength(3);
    expect(chips[0]).toHaveTextContent("runner-atlas");
    expect(chips[0]).toHaveTextContent("113");
    expect(chips[1]).toHaveTextContent("Carla Méndez");
    expect(chips[1]).toHaveTextContent("52");
    expect(chips[2]).toHaveTextContent("Tomás Rivera");
    expect(chips[2]).toHaveTextContent("12");
  });

  it("marks an agent as an agent in words, not only with an icon", async () => {
    await openByPerson();

    expect(legendChip("runner-atlas")).toHaveAccessibleName(/\bAgent\b/);
    expect(legendChip("Carla Méndez")).not.toHaveAccessibleName(/\bAgent\b/);
  });

  it("breaks each bar down by person", async () => {
    await openByPerson();

    expect(
      screen.getByRole("img", {
        name: /^Saturday, November 14: 26 events\. Carla Méndez 16, Tomás Rivera 8, runner-atlas 2\.?$/,
      }),
    ).toBeInTheDocument();
  });

  it("carries a long name in full as a title", async () => {
    const longName = "Maximiliano Fernández-Villanueva de la Torre y Alcázar";
    serve(() =>
      json(
        buildTrendResponse({
          days: 30,
          workspaceCreatedOn: "2026-10-15",
          actors: [{ key: "user:long", kind: "user", name: longName }],
          cells: [{ day: LAST_DAY, family: "cards", actor: "user:long", count: 7 }],
        }),
      ),
    );
    const user = userEvent.setup();
    renderPanel();
    await plotNamed(/7 events$/);
    await user.click(colorBy("Person"));

    expect(within(legend()).getByTitle(longName)).toBeInTheDocument();
  });

  it("shows the top five, then one others series, and names a removed agent", async () => {
    const counts = [50, 40, 30, 20, 10, 5, 3];
    const actors = counts.map((_, index) =>
      index === 0
        ? { key: "agent:gone", kind: "agent" as const, name: null }
        : { key: `user:p${index}`, kind: "user" as const, name: `Person ${index}` },
    );
    serve(() =>
      json(
        buildTrendResponse({
          days: 30,
          workspaceCreatedOn: "2026-10-15",
          actors,
          cells: actors.map((actor, index) => ({
            day: LAST_DAY,
            family: "cards",
            actor: actor.key,
            count: counts[index]!,
          })),
        }),
      ),
    );
    const user = userEvent.setup();
    renderPanel();
    await plotNamed(/158 events$/);
    await user.click(colorBy("Person"));

    const chips = within(legend()).getAllByRole("button");
    expect(chips).toHaveLength(6);
    expect(chips[0]).toHaveTextContent("Removed agent");
    expect(chips[4]).toHaveTextContent("Person 4");
    expect(chips[5]).toHaveTextContent("2 others");
    expect(chips[5]).toHaveTextContent("8");
    expect(screen.queryByText("Person 5")).toBeNull();
  });

  it("shares one state with the people menu", async () => {
    const user = await openByPerson();

    await user.click(legendChip("Carla Méndez"));

    expect(total()).toHaveTextContent("52");
    expect(peopleFilter()).toHaveTextContent("1 selected");
    expect(await menuItem(user, peopleFilter, /Carla Méndez/)).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });
});

describe("ActivityTrendPanel filters", () => {
  it("starts unfiltered, with no reset on offer", async () => {
    renderPanel();
    await loadedPlot();

    expect(peopleFilter()).toHaveTextContent("Everyone");
    expect(typesFilter()).toHaveTextContent("All types");
    expect(boardFilter()).toHaveTextContent("All boards");
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
  });

  it("lists people and agents to choose from, agents marked", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    const atlas = await menuItem(user, peopleFilter, /runner-atlas/);
    expect(atlas).toHaveAccessibleName(/\bAgent\b/);
    expect(atlas).toHaveTextContent("113");
    const carla = await menuItem(user, peopleFilter, /Carla Méndez/);
    expect(carla).not.toHaveAccessibleName(/\bAgent\b/);
    expect(carla).toHaveTextContent("52");
    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(3);
  });

  it("narrows everything to one person, in the browser", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(await menuItem(user, peopleFilter, /Carla Méndez/));

    expect(total()).toHaveTextContent("52");
    expect(peopleFilter()).toHaveTextContent("1 selected");
    await plotNamed(/^Activity per day, last 30 days, 52 events$/);
    // Carla is a person: nothing of hers is agent activity.
    expect(screen.getByTestId("trend-fact-split")).toHaveTextContent(
      "100% people · 0% agents",
    );
    // Still coloured by type: the legend totals follow the filter.
    expect(legendChip("Card moves")).toHaveTextContent("15");
    expect(trendRequests).toHaveLength(1);
  });

  it("offers Reset once something is filtered and clears every filter with it", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    await user.click(await menuItem(user, peopleFilter, /Carla Méndez/));
    await user.keyboard("{Escape}");
    await user.click(legendChip("Card moves"));
    expect(total()).toHaveTextContent("15");

    await user.click(screen.getByRole("button", { name: "Reset" }));

    expect(total()).toHaveTextContent("177");
    expect(peopleFilter()).toHaveTextContent("Everyone");
    expect(typesFilter()).toHaveTextContent("All types");
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
  });

  it("lists the workspace's boards and refetches for the chosen one", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(boardFilter());
    await user.click(await screen.findByRole("option", { name: "Delivery" }));

    await waitFor(() =>
      expect(trendRequests.at(-1)!.searchParams.get("board_id")).toBe(
        DELIVERY_ID,
      ),
    );
    expect(trendRequests.at(-1)!.searchParams.get("days")).toBe("30");
    expect(trendRequests.at(-1)!.searchParams.get("tz")).toBe(
      "America/Santiago",
    );
    expect(boardFilter()).toHaveTextContent("Delivery");
    expect(screen.getByRole("button", { name: "Reset" })).toBeInTheDocument();
  });

  it("goes back to every board on Reset", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    await user.click(boardFilter());
    await user.click(await screen.findByRole("option", { name: "Delivery" }));
    await waitFor(() => expect(boardFilter()).toHaveTextContent("Delivery"));

    await user.click(screen.getByRole("button", { name: "Reset" }));

    expect(boardFilter()).toHaveTextContent("All boards");
    await loadedPlot();
  });
});

describe("ActivityTrendPanel footer and table", () => {
  it("says whose days these are and that today is not over", async () => {
    renderPanel();
    await loadedPlot();

    expect(
      screen.getByText(/Days follow your time zone \(America\/Santiago\)\./),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Today is still in progress\./),
    ).toBeInTheDocument();
  });

  it("says the browser's zone could not be used when the server fell back to UTC", async () => {
    serve((url) =>
      json(
        panelResponse(Number(url.searchParams.get("days")), { timezone: "UTC" }),
      ),
    );
    renderPanel();
    await loadedPlot();

    expect(
      screen.getByText(
        /Days follow UTC because your time zone could not be used\./,
      ),
    ).toBeInTheDocument();
    // UTC is not the viewer's zone, so it is never called theirs.
    expect(screen.queryByText(/your time zone \(/)).toBeNull();
    expect(screen.queryByText(/America\/Santiago/)).toBeNull();
  });

  it("calls the zone the viewer's own when the browser's zone is UTC", async () => {
    // Guard: same zone both ends, so nothing fell back.
    timeZoneStub.mockRestore();
    timeZoneStub = stubBrowserTimeZone("UTC");
    serve((url) =>
      json(
        panelResponse(Number(url.searchParams.get("days")), { timezone: "UTC" }),
      ),
    );
    renderPanel();
    await loadedPlot();

    expect(
      screen.getByText(/Days follow your time zone \(UTC\)\./),
    ).toBeInTheDocument();
  });

  it("keeps the table closed until asked", async () => {
    renderPanel();
    await loadedPlot();

    expect(screen.queryByRole("table")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show as table" }),
    ).toBeInTheDocument();
  });

  async function openTable() {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    await user.click(screen.getByRole("button", { name: "Show as table" }));
    return user;
  }

  function cellTexts(row: HTMLElement) {
    return Array.from(row.querySelectorAll("th, td")).map((cell) =>
      cell.textContent?.trim(),
    );
  }

  it("renders a real captioned table: a date column, one per series, a total", async () => {
    await openTable();

    const table = screen.getByRole("table", {
      name: /^Activity per day by type$/i,
    });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent?.trim()),
    ).toEqual([
      "Date",
      "Cards",
      "Card moves",
      "Notes and docs",
      "Agent runs",
      "Setup",
      "People and access",
      "Total",
    ]);
  });

  it("makes the captioned table keyboard-scrollable only while it overflows", async () => {
    const callbacks = new Set<() => void>();
    vi.stubGlobal("ResizeObserver", class {
      constructor(private callback: () => void) {}
      observe() { callbacks.add(this.callback); }
      disconnect() { callbacks.delete(this.callback); }
    });
    try {
      await openTable();
      const viewport = screen.getByRole("table").parentElement!;
      const resize = (width: number, height: number) => {
        Object.defineProperties(viewport, {
          scrollWidth: { value: width, configurable: true },
          scrollHeight: { value: height, configurable: true },
        });
        act(() => callbacks.forEach((callback) => callback()));
      };
      resize(0, 400);
      expect(viewport).toHaveAttribute("tabindex", "0");
      expect(viewport).toHaveAccessibleName("Activity per day by type");
      resize(550, 0);
      expect(viewport).toHaveAttribute("tabindex", "0");
      resize(0, 0);
      expect(viewport).not.toHaveAttribute("tabindex");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("has one row per bar, carrying the same numbers", async () => {
    await openTable();

    const rows = within(screen.getByRole("table")).getAllByRole("row");
    // Header plus 30 days.
    expect(rows).toHaveLength(31);
    const saturday = rows.find((row) => /Nov 14/.test(row.textContent ?? ""))!;
    expect(cellTexts(saturday).slice(1)).toEqual([
      "6", "9", "8", "2", "1", "0", "26",
    ]);
    const quietDay = rows.find((row) => /Nov 16/.test(row.textContent ?? ""))!;
    expect(cellTexts(quietDay).slice(1)).toEqual([
      "0", "0", "0", "0", "0", "0", "0",
    ]);
  });

  it("can be closed again", async () => {
    const user = await openTable();

    await user.click(screen.getByRole("button", { name: "Hide table" }));

    expect(screen.queryByRole("table")).toBeNull();
    expect(
      screen.getByRole("button", { name: "Show as table" }),
    ).toBeInTheDocument();
  });

  it("follows the filters: only visible series get a column", async () => {
    const user = await openTable();

    await user.click(legendChip("Card moves"));

    const table = screen.getByRole("table");
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((header) => header.textContent?.trim()),
    ).toEqual(["Date", "Card moves", "Total"]);
    const saturday = within(table)
      .getAllByRole("row")
      .find((row) => /Nov 14/.test(row.textContent ?? ""))!;
    expect(cellTexts(saturday).slice(1)).toEqual(["9", "9"]);
  });

  it("follows the colour-by choice and the range", async () => {
    const user = await openTable();

    await user.click(colorBy("Person"));
    const byPerson = screen.getByRole("table", {
      name: /^Activity per day by person$/i,
    });
    expect(
      within(byPerson)
        .getAllByRole("columnheader")
        .map((header) => header.textContent?.trim()),
    ).toEqual([
      "Date",
      expect.stringContaining("runner-atlas"),
      expect.stringContaining("Carla Méndez"),
      expect.stringContaining("Tomás Rivera"),
      "Total",
    ]);

    await user.click(rangeChip(90));
    const weekly = await screen.findByRole("table", {
      name: /^Activity per week by person$/i,
    });
    expect(within(weekly).getAllByRole("row")).toHaveLength(14);
  });
});

describe("ActivityTrendPanel remembered view", () => {
  it("renders with defaults when there is nowhere to remember the view", async () => {
    navigation.current = null;
    renderPanel();

    await loadedPlot();
    expect(rangeChip(30)).toHaveAttribute("aria-pressed", "true");
  });

  it("stores the whole view under the workspace's key when the range changes", async () => {
    useStoredView(undefined);
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(rangeChip(90));

    expect(lastStoredView()).toEqual({
      range: 90,
      colorBy: "type",
      families: [],
      actors: [],
      boardId: null,
      tableOpen: false,
    });
  });

  it("stores the colour-by choice, the filters, the board and the open table", async () => {
    useStoredView(undefined);
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(colorBy("Person"));
    expect(lastStoredView()).toMatchObject({ colorBy: "person" });

    await user.click(legendChip("Carla Méndez"));
    expect(lastStoredView()).toMatchObject({ actors: [CARLA.key] });

    await user.click(await menuItem(user, typesFilter, /Card moves/));
    expect(lastStoredView()).toMatchObject({ families: ["moves"] });
    await user.keyboard("{Escape}");

    await user.click(screen.getByRole("button", { name: "Show as table" }));
    expect(lastStoredView()).toMatchObject({ tableOpen: true });

    await user.click(boardFilter());
    await user.click(await screen.findByRole("option", { name: "Research" }));
    await waitFor(() =>
      expect(lastStoredView()).toEqual({
        range: 30,
        colorBy: "person",
        families: ["moves"],
        actors: [CARLA.key],
        boardId: RESEARCH_ID,
        tableOpen: true,
      }),
    );
  });

  it("restores a stored view on return, starting with the right request", async () => {
    useStoredView({
      range: 7,
      colorBy: "person",
      families: ["moves"],
      actors: [],
      boardId: DELIVERY_ID,
      tableOpen: true,
    });
    renderPanel();

    // Carla's 6 moves today are the only moves in the last week.
    await plotNamed(/^Activity per day, last 7 days, 6 events$/);
    expect(navigation.current!.readView).toHaveBeenCalledWith(VIEW_KEY);
    expect(trendRequests[0]!.searchParams.get("days")).toBe("7");
    expect(trendRequests[0]!.searchParams.get("board_id")).toBe(DELIVERY_ID);
    expect(rangeChip(7)).toHaveAttribute("aria-pressed", "true");
    expect(colorBy("Person")).toHaveAttribute("aria-pressed", "true");
    expect(typesFilter()).toHaveTextContent("Card moves");
    expect(await screen.findByRole("table")).toBeInTheDocument();
    await waitFor(() => expect(boardFilter()).toHaveTextContent("Delivery"));
  });

  it("silently drops a stored person who is no longer in the data", async () => {
    useStoredView({
      range: 30,
      colorBy: "type",
      families: [],
      actors: ["user:left-the-workspace"],
      boardId: null,
      tableOpen: false,
    });
    renderPanel();

    await loadedPlot();
    expect(total()).toHaveTextContent("177");
    expect(peopleFilter()).toHaveTextContent("Everyone");
    expect(screen.queryByText("Nothing matches these filters.")).toBeNull();
    expect(screen.queryByRole("button", { name: "Reset" })).toBeNull();
  });

  it("silently drops a stored board that no longer exists", async () => {
    useStoredView({
      range: 30,
      colorBy: "type",
      families: [],
      actors: [],
      boardId: "40000000-0000-4000-8000-00000000dead",
      tableOpen: false,
    });
    // The real endpoint answers 404 for a board outside the workspace.
    serve((url) =>
      url.searchParams.has("board_id")
        ? HttpResponse.json({ detail: "Board not found" }, { status: 404 })
        : servePanelData(url),
    );
    renderPanel();

    await loadedPlot();
    expect(boardFilter()).toHaveTextContent("All boards");
    expect(screen.queryByText("Could not load activity.")).toBeNull();
  });

  it("ignores a stored view that is not shaped like one", async () => {
    useStoredView({ range: 365, colorBy: "mood" });
    renderPanel();

    await loadedPlot();
    expect(rangeChip(30)).toHaveAttribute("aria-pressed", "true");
    expect(colorBy("Type")).toHaveAttribute("aria-pressed", "true");
    expect(trendRequests[0]!.searchParams.get("days")).toBe("30");
  });
});

describe("ActivityTrendPanel states", () => {
  it("holds its shape with a skeleton on first load, header and ranges already real", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    serve(async (url) => {
      await gate;
      return servePanelData(url);
    });
    renderPanel();

    expect(screen.getByTestId("trend-skeleton")).toBeInTheDocument();
    expect(screen.getByText("Activity trend")).toBeInTheDocument();
    expect(rangeChip(30)).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("group", { name: /^Activity per/ })).toBeNull();
    expect(screen.queryByText("Could not load activity.")).toBeNull();

    release();
    await loadedPlot();
    expect(screen.queryByTestId("trend-skeleton")).toBeNull();
  });

  it("explains an empty workspace instead of drawing an empty chart", async () => {
    serve((url) => json(emptyResponse(Number(url.searchParams.get("days")))));
    renderPanel();

    expect(
      await screen.findByText("No activity in the last 30 days."),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Create a card or a note and it will show up here."),
    ).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /^Activity per/ })).toBeNull();
    expect(
      screen.queryByRole("group", { name: /^Series\./ }),
    ).toBeNull();
    expect(screen.queryByText("Nothing matches these filters.")).toBeNull();
    // The ranges stay, so a longer window is one click away.
    expect(rangeChip(90)).toBeInTheDocument();
  });

  it("names the selected range in the empty message", async () => {
    serve((url) => json(emptyResponse(Number(url.searchParams.get("days")))));
    const user = userEvent.setup();
    renderPanel();
    await screen.findByText("No activity in the last 30 days.");

    await user.click(rangeChip(7));

    expect(
      await screen.findByText("No activity in the last 7 days."),
    ).toBeInTheDocument();
  });

  it("keeps the chart frame and offers a way out when a filter matches nothing", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    // No membership or access events happened in this range.
    await user.click(await menuItem(user, typesFilter, /People and access/));
    await user.keyboard("{Escape}");

    expect(
      await screen.findByText("Nothing matches these filters."),
    ).toBeInTheDocument();
    expect(total()).toHaveTextContent("0");
    expect(screen.queryByText(/vs previous/)).toBeNull();
    expect(
      screen.queryByText("No activity in the last 30 days."),
    ).toBeNull();
    const plot = screen.getByRole("group", {
      name: /^Activity per day, last 30 days, 0 events$/,
    });
    expect(barsIn(plot)).toHaveLength(30);

    await user.click(screen.getByRole("button", { name: "Reset filters" }));

    expect(total()).toHaveTextContent("177");
    expect(screen.queryByText("Nothing matches these filters.")).toBeNull();
  });

  it("hides the busiest day and the people and agents split when the filters match nothing", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(await menuItem(user, typesFilter, /People and access/));
    await user.keyboard("{Escape}");
    await screen.findByText("Nothing matches these filters.");

    // "Busiest day 0" and "0% people · 0% agents" say nothing true.
    expect(screen.queryByTestId("trend-fact-busiest")).toBeNull();
    expect(screen.queryByTestId("trend-fact-split")).toBeNull();
    expect(screen.queryByText(/0% people/)).toBeNull();
    expect(screen.getByTestId("trend-fact-quiet")).toBeInTheDocument();
    expect(total()).toHaveTextContent("0");

    await user.click(screen.getByRole("button", { name: "Reset filters" }));

    expect(screen.getByTestId("trend-fact-busiest")).toHaveTextContent("135");
    expect(screen.getByTestId("trend-fact-split")).toBeInTheDocument();
  });

  it("reports a failed load and recovers on Try again", async () => {
    let failing = true;
    serve((url) =>
      failing
        ? HttpResponse.json({ detail: "boom" }, { status: 500 })
        : servePanelData(url),
    );
    const user = userEvent.setup();
    renderPanel();

    expect(
      await screen.findByText("Could not load activity.", undefined, {
        timeout: 4_000,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /^Activity per/ })).toBeNull();
    expect(screen.getByText("Activity trend")).toBeInTheDocument();

    failing = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));

    await loadedPlot();
    expect(screen.queryByText("Could not load activity.")).toBeNull();
  });

  it("treats a backend without the endpoint as an error, with no old sparkline fallback", async () => {
    serve(() => HttpResponse.json({ detail: "Not Found" }, { status: 404 }));
    renderPanel();

    expect(
      await screen.findByText("Could not load activity.", undefined, {
        timeout: 4_000,
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Try again" }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId("sparkline-path")).toBeNull();
  });

  it("draws a single event from a zero baseline on an axis that tops out at 4", async () => {
    serve(() =>
      json(
        buildTrendResponse({
          days: 30,
          workspaceCreatedOn: "2026-10-15",
          actors: [CARLA],
          cells: [{ day: LAST_DAY, family: "cards", actor: CARLA.key, count: 1 }],
        }),
      ),
    );
    renderPanel();

    // Singular in the plot's name too.
    const plot = await plotNamed(/^Activity per day, last 30 days, 1 event$/);
    expect(barsIn(plot)).toHaveLength(30);
    // Singular unit, and not "1 events".
    expect(barsIn(plot).at(-1)).toHaveAccessibleName(/: 1 event\. Cards 1\.?$/);
    expect(screen.getByTestId("trend-summary")).toHaveTextContent(/1\s*event\b/);
    expect(screen.getByText("4")).toBeInTheDocument();
    expect(screen.getByTestId("trend-fact-quiet")).toHaveTextContent("29");
  });

  it("compacts axis labels and writes the total as a plain figure for a very busy workspace", async () => {
    serve(() =>
      json(
        buildTrendResponse({
          days: 30,
          workspaceCreatedOn: "2026-10-15",
          actors: [ATLAS],
          cells: [{ day: LAST_DAY, family: "runs", actor: ATLAS.key, count: 12_000 }],
        }),
      ),
    );
    renderPanel();

    await plotNamed(/^Activity per day, last 30 days/);
    // Figures are set in the data face, which never carries thousands separators.
    expect(total()).toHaveTextContent(/^12000$/);
    // The top tick is a round number above 12,000, written compactly.
    expect(screen.getByText(/^(15|20)K$/)).toBeInTheDocument();
    expect(screen.queryByText("15,000")).toBeNull();
  });
});

describe("ActivityTrendPanel server folds", () => {
  // Past twelve named actors the server folds people and agents apart:
  // 4 people with 30 notes, 2 agents with 20 runs. 100 events in all.
  function foldedResponse(days: number) {
    return buildTrendResponse({
      days,
      workspaceCreatedOn: "2026-10-15",
      actors: [ATLAS, CARLA],
      serverFolds: [
        {
          key: PEOPLE_FOLD_KEY,
          foldedKind: "user",
          memberCount: 4,
          cells: [{ day: LAST_DAY, family: "notes", count: 30 }],
        },
        {
          key: AGENTS_FOLD_KEY,
          foldedKind: "agent",
          memberCount: 2,
          cells: [{ day: LAST_DAY, family: "runs", count: 20 }],
        },
      ],
      cells: [
        { day: LAST_DAY, family: "runs", actor: ATLAS.key, count: 30 },
        { day: LAST_DAY, family: "cards", actor: CARLA.key, count: 20 },
      ],
    });
  }

  async function renderFolded() {
    serve((url) => json(foldedResponse(Number(url.searchParams.get("days")))));
    const user = userEvent.setup();
    renderPanel();
    await plotNamed(/100 events$/);
    return user;
  }

  function columnHeaders() {
    return within(screen.getByRole("table"))
      .getAllByRole("columnheader")
      .map((header) => header.textContent?.trim());
  }

  it("shows the people fold and the agents fold as one others series", async () => {
    const user = await renderFolded();

    await user.click(colorBy("Person"));

    const chips = within(legend()).getAllByRole("button");
    expect(chips).toHaveLength(3);
    expect(chips[2]).toHaveTextContent("6 others");
    expect(chips[2]).toHaveTextContent("50");
    expect(within(legend()).queryByText(/^4 others$|^2 others$/)).toBeNull();
  });

  it("gives the folds one column in the table", async () => {
    const user = await renderFolded();
    await user.click(colorBy("Person"));

    await user.click(screen.getByRole("button", { name: "Show as table" }));

    expect(columnHeaders()).toEqual([
      "Date",
      expect.stringContaining("runner-atlas"),
      expect.stringContaining("Carla Méndez"),
      "6 others",
      "Total",
    ]);
  });

  it("offers the folds as one choice in the people menu, narrowing to both", async () => {
    const user = await renderFolded();

    await user.click(peopleFilter());
    const choices = screen.getAllByRole("menuitemcheckbox");
    expect(choices).toHaveLength(3);
    expect(choices[2]).toHaveTextContent("6 others");
    expect(choices[2]).toHaveTextContent("50");

    await user.click(choices[2]!);

    expect(total()).toHaveTextContent("50");
    expect(
      screen.getByRole("menuitemcheckbox", { name: /6 others/ }),
    ).toHaveAttribute("aria-checked", "true");
  });

  it("splits people from agents by what each fold holds", async () => {
    await renderFolded();

    // People: Carla 20 and the people fold's 30; agents: atlas 30 and the
    // agents fold's 20.
    expect(screen.getByTestId("trend-fact-split")).toHaveTextContent(
      "50% people · 50% agents",
    );
  });
});

describe("ActivityTrendPanel empty fold", () => {
  // Someone active only in the previous period: the server keeps an empty
  // people fold for their previous cells to point at.
  function withEmptyFold(days: number) {
    return panelResponse(days, {
      serverFolds: [
        { key: PEOPLE_FOLD_KEY, foldedKind: "user", memberCount: 0, cells: [] },
      ],
      previous: [
        { family: "moves", actor: ATLAS.key, count: 100 },
        { family: "cards", actor: CARLA.key, count: 50 },
        { family: "cards", actor: PEOPLE_FOLD_KEY, count: 7 },
      ],
    });
  }

  async function renderWithEmptyFold() {
    serve((url) => json(withEmptyFold(Number(url.searchParams.get("days")))));
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    return user;
  }

  it("never shows a 0 others series in the legend", async () => {
    const user = await renderWithEmptyFold();

    await user.click(colorBy("Person"));

    const chips = within(legend()).getAllByRole("button");
    expect(chips.map((chip) => chip.textContent)).toEqual([
      expect.stringContaining("runner-atlas"),
      expect.stringContaining("Carla Méndez"),
      expect.stringContaining("Tomás Rivera"),
    ]);
    expect(screen.queryByText(/\b0 others\b/)).toBeNull();
  });

  it("never offers a 0 others choice in the people menu", async () => {
    const user = await renderWithEmptyFold();

    await user.click(peopleFilter());

    expect(screen.getAllByRole("menuitemcheckbox")).toHaveLength(3);
    expect(
      screen.queryByRole("menuitemcheckbox", { name: /others/ }),
    ).toBeNull();
  });

  it("never gives it a table column", async () => {
    const user = await renderWithEmptyFold();
    await user.click(colorBy("Person"));

    await user.click(screen.getByRole("button", { name: "Show as table" }));

    expect(
      within(screen.getByRole("table"))
        .getAllByRole("columnheader")
        .map((header) => header.textContent?.trim()),
    ).toEqual([
      "Date",
      expect.stringContaining("runner-atlas"),
      expect.stringContaining("Carla Méndez"),
      expect.stringContaining("Tomás Rivera"),
      "Total",
    ]);
  });

  it("still counts its previous activity in the change", async () => {
    // Guard: 177 now against 100 + 50 + 7 before.
    await renderWithEmptyFold();

    expect(screen.getByText("↑ 13% vs previous 30 days")).toBeInTheDocument();
  });

  it.each([
    ["Control", "{Control>}", "{/Control}"],
    ["Meta", "{Meta>}", "{/Meta}"],
  ])(
    "hides and shows the client's others series on %s click beside it",
    async (_key, press, release) => {
      // Seven people and agents: the last two fold into "2 others" on the
      // client, next to the server's empty fold.
      const counts = [50, 40, 30, 20, 10, 5, 3];
      const actors = counts.map((_, index) => ({
        key: `user:p${index}`,
        kind: "user" as const,
        name: `Person ${index}`,
      }));
      serve(() =>
        json(
          buildTrendResponse({
            days: 30,
            workspaceCreatedOn: "2026-10-15",
            actors,
            serverFolds: [
              { key: PEOPLE_FOLD_KEY, foldedKind: "user", memberCount: 0, cells: [] },
            ],
            cells: actors.map((actor, index) => ({
              day: LAST_DAY,
              family: "cards",
              actor: actor.key,
              count: counts[index]!,
            })),
            previous: [{ family: "cards", actor: PEOPLE_FOLD_KEY, count: 9 }],
          }),
        ),
      );
      const user = userEvent.setup();
      renderPanel();
      await plotNamed(/158 events$/);
      await user.click(colorBy("Person"));
      const others = () => legendChip("2 others");

      await user.keyboard(press);
      await user.click(others());
      await user.keyboard(release);

      expect(others()).toHaveAttribute("aria-pressed", "false");
      expect(legendChip("Person 0")).toHaveAttribute("aria-pressed", "true");
      expect(total()).toHaveTextContent("150");

      await user.keyboard(press);
      await user.click(others());
      await user.keyboard(release);

      expect(others()).toHaveAttribute("aria-pressed", "true");
      expect(total()).toHaveTextContent("158");
      expect(peopleFilter()).toHaveTextContent("Everyone");
    },
  );
});

describe("ActivityTrendPanel filter menus from the keyboard", () => {
  function openMenuNamed(name: RegExp) {
    return screen.getByRole("menu", { name });
  }

  it("opens the people menu with Enter on its first entry, a single tab stop", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    peopleFilter().focus();

    await user.keyboard("{Enter}");

    const menu = openMenuNamed(/People and agents/);
    const entries = within(menu).getAllByRole("menuitemcheckbox");
    expect(entries[0]).toHaveAccessibleName(/runner-atlas/);
    expect(entries[0]).toHaveFocus();
    expect(entries.filter((entry) => entry.tabIndex === 0)).toEqual([
      entries[0],
    ]);
    expect(peopleFilter()).toHaveAttribute("aria-expanded", "true");
  });

  it("toggles two people with the arrows and Space, stays open, and Escape returns to the trigger", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    peopleFilter().focus();

    await user.keyboard("{ArrowDown}");
    await user.keyboard("{ArrowDown}[Space]");

    const carla = screen.getByRole("menuitemcheckbox", { name: /Carla Méndez/ });
    expect(carla).toHaveAttribute("aria-checked", "true");
    expect(carla).toHaveFocus();
    expect(total()).toHaveTextContent("52");

    await user.keyboard("{ArrowDown}[Space]");

    const tomas = screen.getByRole("menuitemcheckbox", { name: /Tomás Rivera/ });
    expect(tomas).toHaveAttribute("aria-checked", "true");
    expect(tomas).toHaveFocus();
    // Carla 52 and Tomás 12.
    expect(total()).toHaveTextContent("64");

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(peopleFilter()).toHaveFocus();
    expect(peopleFilter()).toHaveTextContent("2 selected");
  });

  it("jumps to an agent by the first letter of its name, not of its hidden badge", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    peopleFilter().focus();

    await user.keyboard("{ArrowDown}{ArrowDown}");
    expect(screen.getByRole("menuitemcheckbox", { name: /Carla Méndez/ })).toHaveFocus();

    await user.keyboard("r");

    expect(screen.getByRole("menuitemcheckbox", { name: /runner-atlas/ })).toHaveFocus();
  });

  it("does the same in the types menu, opened with Space", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();
    typesFilter().focus();

    await user.keyboard("[Space]");
    expect(
      within(openMenuNamed(/Types/)).getByRole("menuitemcheckbox", {
        name: /^Cards/,
      }),
    ).toHaveFocus();

    await user.keyboard("{ArrowDown}[Space]");
    await user.keyboard("{ArrowDown}{ArrowDown}[Space]");

    expect(
      screen.getByRole("menuitemcheckbox", { name: /Card moves/ }),
    ).toHaveAttribute("aria-checked", "true");
    expect(
      screen.getByRole("menuitemcheckbox", { name: /Agent runs/ }),
    ).toHaveAttribute("aria-checked", "true");
    // Card moves 95 and agent runs 33.
    expect(total()).toHaveTextContent("128");

    await user.keyboard("{Escape}");

    expect(screen.queryByRole("menu")).toBeNull();
    expect(typesFilter()).toHaveFocus();
  });
});

describe("ActivityTrendPanel section and full width", () => {
  const EXPANDED_KEY = "valaris.activityTrend.workspaceExpanded";

  beforeEach(() => {
    window.localStorage.removeItem(EXPANDED_KEY);
  });

  function section() {
    return screen.getByRole("region", { name: "Activity trend" });
  }

  function fullWidth() {
    return within(section()).getByRole("button", { name: "Full width" });
  }

  it("is a section titled by a heading, with no box around it", async () => {
    renderPanel();
    await loadedPlot();

    expect(
      screen.getByRole("heading", { level: 2, name: "Activity trend" }),
    ).toBeInTheDocument();
    expect(section().tagName).toBe("SECTION");
  });

  it("offers a full width toggle that starts off", async () => {
    renderPanel();
    await loadedPlot();

    expect(fullWidth()).toHaveAttribute("aria-pressed", "false");
    expect(section()).toHaveAttribute("data-trend-expanded", "false");
    expect(section().style.gridColumn).toBe("");
  });

  it("spans every column of the page grid once pressed, and can be undone", async () => {
    const user = userEvent.setup();
    renderPanel();
    await loadedPlot();

    await user.click(fullWidth());

    expect(fullWidth()).toHaveAttribute("aria-pressed", "true");
    expect(section()).toHaveAttribute("data-trend-expanded", "true");
    expect(section()).toHaveStyle({ gridColumn: "1 / -1" });
    // The chart is the same chart, only wider.
    expect(barsIn(await loadedPlot())).toHaveLength(30);

    await user.click(fullWidth());

    expect(section()).toHaveAttribute("data-trend-expanded", "false");
    expect(section().style.gridColumn).toBe("");
  });

  it("stretches to the page frame when there is one, and gives it back when undone", async () => {
    const frame = document.createElement("main");
    frame.setAttribute("data-page-frame", "");
    Object.defineProperty(frame, "clientWidth", { get: () => 1200 });
    const capped = frame.appendChild(document.createElement("div"));
    document.body.appendChild(frame);
    const user = userEvent.setup();
    renderWithProviders(<ActivityTrendPanel slug="acme" />, { container: capped });
    await loadedPlot();

    await user.click(fullWidth());

    expect(section().style.width).toBe("1200px");
    expect(section()).toHaveStyle({ gridColumn: "1 / -1" });

    await user.click(fullWidth());

    expect(section().style.width).toBe("");
    expect(section().style.marginInlineStart).toBe("");
    frame.remove();
  });

  it("gives the plot more height while it spans the page", async () => {
    const user = userEvent.setup();
    renderPanel();
    // The plot group fills its parent, which carries the height.
    expect((await loadedPlot()).parentElement).not.toHaveClass("lg:h-[280px]");

    await user.click(fullWidth());

    expect((await loadedPlot()).parentElement).toHaveClass(
      "sm:h-[240px]",
      "lg:h-[280px]",
    );
  });

  it("remembers the choice in this browser, for every workspace", async () => {
    const user = userEvent.setup();
    const first = renderPanel();
    await loadedPlot();
    await user.click(fullWidth());
    first.unmount();

    renderWithProviders(<ActivityTrendPanel slug="another" />);

    expect(section()).toHaveAttribute("data-trend-expanded", "true");
    expect(fullWidth()).toHaveAttribute("aria-pressed", "true");
    expect(window.localStorage.getItem(EXPANDED_KEY)).toBe("true");
  });

  it("keeps the toggle reachable while the chart is still loading", () => {
    serve(() => new Promise<Response>(() => {}));
    renderPanel();

    expect(screen.getByTestId("trend-skeleton")).toBeInTheDocument();
    expect(fullWidth()).toBeEnabled();
  });
});
