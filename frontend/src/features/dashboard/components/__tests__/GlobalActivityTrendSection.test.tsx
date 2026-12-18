// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse, server } from "@/test/msw-server";
import {
  renderWithProviders,
  screen,
  stubReducedMotion,
  userEvent,
  waitFor,
  within,
} from "@/test/test-utils";
import {
  emptyResponse,
  panelResponse,
  stubBrowserTimeZone,
} from "../../__tests__/activity-trend-fixtures";
import { GlobalActivityTrendSection } from "../GlobalActivityTrendSection";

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

const OPEN_KEY = "valaris.activityTrend.globalOpen";
const EXPANDED_KEY = "valaris.activityTrend.globalExpanded";
const WORKSPACE_EXPANDED_KEY = "valaris.activityTrend.workspaceExpanded";
const VIEW_KEY = "dashboard-activity-trend:global";

type Responder = (url: URL) => Response | Promise<Response>;

let requests: URL[] = [];
let respond: Responder;
let timeZoneStub: ReturnType<typeof stubBrowserTimeZone>;

const servePanelData: Responder = (url) =>
  HttpResponse.json(panelResponse(Number(url.searchParams.get("days"))));

beforeEach(() => {
  requests = [];
  respond = servePanelData;
  navigation.current = null;
  for (const key of [OPEN_KEY, EXPANDED_KEY, WORKSPACE_EXPANDED_KEY]) {
    window.localStorage.removeItem(key);
  }
  stubReducedMotion(true);
  timeZoneStub = stubBrowserTimeZone("America/Santiago");
  server.use(
    http.get("/api/me/activity-trend", ({ request }) => {
      const url = new URL(request.url);
      requests.push(url);
      return respond(url);
    }),
  );
});

afterEach(() => {
  timeZoneStub.mockRestore();
  stubReducedMotion(false);
});

function section() {
  return screen.getByRole("region", { name: "Activity trend" });
}

function disclosure() {
  return screen.getByRole("button", { name: "Activity trend" });
}

function loadedPlot() {
  return screen.findByRole("group", {
    name: /^Activity per day, last 30 days, 177 events$/,
  });
}

async function openSection() {
  const user = userEvent.setup();
  renderWithProviders(<GlobalActivityTrendSection />);
  await user.click(disclosure());
  return user;
}

describe("GlobalActivityTrendSection disclosure", () => {
  it("starts collapsed and asks the server for nothing", async () => {
    renderWithProviders(<GlobalActivityTrendSection />);

    expect(
      screen.getByRole("heading", { level: 2, name: "Activity trend" }),
    ).toContainElement(disclosure());
    expect(disclosure()).toHaveAttribute("aria-expanded", "false");
    const body = document.getElementById(
      disclosure().getAttribute("aria-controls")!,
    );
    expect(body).not.toBeNull();
    expect(body).not.toBeVisible();
    expect(screen.queryByRole("group", { name: "Trend range" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Full width" })).toBeNull();

    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(requests).toHaveLength(0);
  });

  it("opens onto every workspace's activity, in the browser's time zone", async () => {
    await openSection();

    expect(disclosure()).toHaveAttribute("aria-expanded", "true");
    const plot = await loadedPlot();
    expect(within(plot).getAllByRole("img")).toHaveLength(30);
    expect(requests).toHaveLength(1);
    expect(requests[0]!.searchParams.get("days")).toBe("30");
    expect(requests[0]!.searchParams.get("tz")).toBe("America/Santiago");
    const body = document.getElementById(
      disclosure().getAttribute("aria-controls")!,
    );
    expect(body).toContainElement(plot);
    expect(
      screen.getByText(/Adds up every workspace you belong to\./),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Days follow your time zone \(America\/Santiago\)\./),
    ).toBeInTheDocument();
  });

  it("names every series in the legend", async () => {
    await openSection();
    await loadedPlot();

    const legend = screen.getByRole("group", {
      name: "Series. Select one to show only it",
    });
    for (const name of [
      "Cards",
      "Card moves",
      "Notes and docs",
      "Agent runs",
      "Setup",
      "People and access",
    ]) {
      expect(
        within(legend).getByRole("button", { name: new RegExp(`\\b${name}\\b`) }),
      ).toBeInTheDocument();
    }
  });

  it("remembers being open in this browser and opens straight away next time", async () => {
    const user = await openSection();
    await loadedPlot();
    expect(window.localStorage.getItem(OPEN_KEY)).toBe("true");

    await user.click(disclosure());
    expect(disclosure()).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group", { name: /^Activity per/ })).toBeNull();
    expect(window.localStorage.getItem(OPEN_KEY)).toBe("false");

    window.localStorage.setItem(OPEN_KEY, "true");
    renderWithProviders(<GlobalActivityTrendSection />);
    expect(
      screen.getAllByRole("button", { name: "Activity trend" }).at(-1),
    ).toHaveAttribute("aria-expanded", "true");
  });

  it("changes range from the section header", async () => {
    const user = await openSection();
    await loadedPlot();

    await user.click(
      within(screen.getByRole("group", { name: "Trend range" })).getByRole(
        "button",
        { name: "7 days" },
      ),
    );

    await screen.findByRole("group", {
      name: /^Activity per day, last 7 days, 16 events$/,
    });
    expect(requests.at(-1)!.searchParams.get("days")).toBe("7");
  });

  it("keeps its view under its own key, apart from any workspace", async () => {
    navigation.current = { readView: vi.fn(), writeView: vi.fn() };
    const user = await openSection();
    await loadedPlot();

    await user.click(
      within(screen.getByRole("group", { name: "Color by" })).getByRole(
        "button",
        { name: "Person" },
      ),
    );

    expect(navigation.current.readView).toHaveBeenCalledWith(VIEW_KEY);
    expect(navigation.current.writeView).toHaveBeenLastCalledWith(
      VIEW_KEY,
      expect.objectContaining({ colorBy: "person", boardId: null }),
    );
  });
});

describe("GlobalActivityTrendSection without a workspace", () => {
  it("offers no board filter: boards belong to one workspace", async () => {
    await openSection();
    await loadedPlot();

    expect(
      screen
        .queryAllByRole("button", { name: /board/i })
        .filter((button) => button.getAttribute("aria-haspopup") === "listbox"),
    ).toHaveLength(0);
  });

  it("reads a bar out without sending anyone to a workspace's history", async () => {
    const user = await openSection();
    const plot = await loadedPlot();

    plot.focus();
    await user.keyboard("{End}");
    await user.keyboard("{Enter}");

    const readout = screen.getByTestId("stacked-bars-readout");
    expect(readout).toHaveTextContent("Nov 29");
    expect(within(readout).queryByRole("link")).toBeNull();
  });
});

describe("GlobalActivityTrendSection states", () => {
  it("holds its shape with a skeleton until the first answer", async () => {
    respond = () => new Promise<Response>(() => {});
    await openSection();

    expect(screen.getByTestId("trend-skeleton")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /^Activity per/ })).toBeNull();
  });

  it("says there was no activity in the period instead of drawing an empty chart", async () => {
    respond = (url) =>
      HttpResponse.json(emptyResponse(Number(url.searchParams.get("days"))));
    await openSection();

    expect(
      await screen.findByText("No activity in the last 30 days."),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        "Activity from every workspace you belong to shows up here.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: /^Activity per/ })).toBeNull();
    expect(screen.queryByRole("button", { name: "Show as table" })).toBeNull();
    expect(
      within(screen.getByRole("group", { name: "Trend range" })).getByRole(
        "button",
        { name: "90 days" },
      ),
    ).toBeInTheDocument();
  });

  it("names the failure and recovers on retry", async () => {
    respond = () => HttpResponse.json({ detail: "boom" }, { status: 500 });
    const user = await openSection();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load activity.");

    respond = servePanelData;
    await user.click(within(alert).getByRole("button", { name: "Try again" }));

    await loadedPlot();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});

describe("GlobalActivityTrendSection full width", () => {
  function fullWidth() {
    return within(section()).getByRole("button", { name: "Full width" });
  }

  it("spans every column of the page grid once pressed", async () => {
    const user = await openSection();
    await loadedPlot();

    expect(section()).toHaveAttribute("data-trend-expanded", "false");
    expect(fullWidth()).toHaveAttribute("aria-pressed", "false");

    await user.click(fullWidth());

    expect(fullWidth()).toHaveAttribute("aria-pressed", "true");
    expect(section()).toHaveAttribute("data-trend-expanded", "true");
    expect(section()).toHaveStyle({ gridColumn: "1 / -1" });
    expect((await loadedPlot()).parentElement).toHaveClass("lg:h-[280px]");
  });

  it("remembers the choice apart from the workspace panel's", async () => {
    const user = await openSection();
    await loadedPlot();
    await user.click(fullWidth());

    expect(window.localStorage.getItem(EXPANDED_KEY)).toBe("true");
    expect(window.localStorage.getItem(WORKSPACE_EXPANDED_KEY)).toBeNull();
  });

  it("only spans the grid while open: a closed section is one heading row", async () => {
    window.localStorage.setItem(OPEN_KEY, "true");
    window.localStorage.setItem(EXPANDED_KEY, "true");
    const user = userEvent.setup();
    renderWithProviders(<GlobalActivityTrendSection />);
    await loadedPlot();
    expect(section()).toHaveAttribute("data-trend-expanded", "true");

    await user.click(disclosure());

    expect(section()).toHaveAttribute("data-trend-expanded", "false");
    expect(section().style.gridColumn).toBe("");

    await user.click(disclosure());
    await waitFor(() =>
      expect(section()).toHaveAttribute("data-trend-expanded", "true"),
    );
  });
});
