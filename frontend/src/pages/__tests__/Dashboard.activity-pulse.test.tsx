// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi, beforeEach } from "vitest";
import { Route, Routes } from "react-router-dom";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import i18n from "@/i18n/config";
import type { DashboardSummary } from "@/types/dashboard";
import type { Activity } from "@/types/activity";

// Spy on gsap to prove no activity entry is ever tweened: single-element
// fromTo calls were the old live pulse, array-target calls the old stagger.
const { fromToSpy } = vi.hoisted(() => ({
  // `progress` returns the tween so cleanup can chain progress(1).kill(), the
  // real GSAP contract the entrance cleanups rely on.
  fromToSpy: vi.fn((..._args: unknown[]) => {
    const tween = {
      kill: vi.fn(),
      targets: vi.fn(() => []),
      progress: vi.fn(() => tween),
    };
    return tween;
  }),
}));

vi.mock("gsap", () => ({
  gsap: {
    fromTo: fromToSpy,
    to: vi.fn(() => ({ kill: vi.fn() })),
    set: vi.fn(),
    ticker: { add: vi.fn(), remove: vi.fn() },
    utils: {
      toArray: (selector: string, scope?: Element) =>
        Array.from((scope ?? document).querySelectorAll(selector)),
    },
  },
}));

function makeActivity(
  id: string,
  summary: string,
  overrides: Partial<Activity> = {},
): Activity {
  return {
    id,
    workspace_id: "ws1",
    board_id: null,
    actor_id: "u1",
    actor_name: "Ada",
    actor_email: "ada@example.com",
    agent_id: null,
    entity_type: "card",
    entity_id: "c1",
    action: "moved",
    summary,
    changes: null,
    via_api_key: null,
    entity_title: null,
    created_at: new Date().toISOString(),
    ...overrides,
  };
}

let summaryData: DashboardSummary;

vi.mock("@/features/dashboard/api/use-dashboard", () => ({
  useDashboardSummary: () => ({ data: summaryData, isLoading: false }),
}));

vi.mock("@/features/agents/hooks/useAgentMetrics", () => ({
  useAgentMetrics: () => ({ data: [] }),
  useExecutions: () => ({ data: [] }),
  useInFlightExecutions: () => ({ data: [] }),
}));

import { Dashboard } from "../Dashboard";

function stubMatchMedia(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

function setSummary(activities: Activity[]) {
  summaryData = {
    board_count: 1,
    card_count: 2,
    note_count: 0,
    channel_count: 0,
    recent_activity: activities,
  };
}

// A FRESH element each call — reusing one JSX reference lets React bail out
// of the subtree on rerender, hiding the data change from the component.
function dashboardUi() {
  return (
    <Routes>
      <Route path="/:slug" element={<Dashboard />} />
    </Routes>
  );
}

function renderDashboard() {
  return renderWithProviders(dashboardUi(), {
    routerProps: { initialEntries: ["/acme"] },
  });
}

/** fromTo calls whose target is a single activity item element. */
function tweensTargeting(attr: string) {
  return fromToSpy.mock.calls.filter(([target]) => {
    return (
      target instanceof HTMLElement &&
      (target.hasAttribute(attr) || target.closest(`[${attr}]`) !== null)
    );
  });
}

beforeEach(async () => {
  fromToSpy.mockClear();
  stubMatchMedia(false);
  await i18n.changeLanguage("en");
});

// Nothing on the panel moves on its own: arrivals from the live feed (often an
// agent's work) replace the list in place. No entrance, no glow, no stagger.
describe("Dashboard — recent activity arrives without motion", () => {
  it("renders the first data without animating any entry", () => {
    setSummary([makeActivity("a1", "first"), makeActivity("a2", "second")]);
    renderDashboard();

    expect(tweensTargeting("data-activity-id")).toHaveLength(0);
    expect(fromToSpy.mock.calls.filter(([target]) => Array.isArray(target))).toHaveLength(0);
  });

  it("shows newly arrived activity in place without animating it", () => {
    setSummary([makeActivity("a1", "first"), makeActivity("a2", "second")]);
    const { rerender, container } = renderDashboard();
    fromToSpy.mockClear();

    setSummary([
      makeActivity("a3", "brand new"),
      makeActivity("a1", "first"),
      makeActivity("a2", "second"),
    ]);
    rerender(dashboardUi());

    expect(container.textContent).toContain("brand new");
    expect(container.querySelector('[data-activity-id="a3"]')).not.toBeNull();
    expect(tweensTargeting("data-activity-id")).toHaveLength(0);
  });

  it("draws no glow overlay on any entry", () => {
    setSummary([makeActivity("a1", "first")]);
    const { container } = renderDashboard();

    expect(container.querySelector("[data-activity-id]")).not.toBeNull();
    expect(container.querySelector("[data-activity-glow]")).toBeNull();
  });

  it("behaves the same under reduced motion: new items simply appear", () => {
    stubMatchMedia(true);
    setSummary([makeActivity("a1", "first")]);
    const { rerender, container } = renderDashboard();
    fromToSpy.mockClear();

    setSummary([makeActivity("a2", "quiet arrival"), makeActivity("a1", "first")]);
    rerender(dashboardUi());

    expect(tweensTargeting("data-activity-id")).toHaveLength(0);
    expect(container.textContent).toContain("quiet arrival");
  });

  it("renders known messages in the active locale and unknown keys as exact summaries", async () => {
    await i18n.changeLanguage("pt-BR");
    const unknownSummary = "  future -- summary <raw>  ";
    setSummary([
      makeActivity("known", "legacy moved summary", {
        board_id: "b1",
        message_key: "activity.card.moved",
        message_params: {
          card_title: "Launch",
          from_column_name: "Backlog",
          from_column_known: true,
          to_column_name: "Review",
        },
      }),
      makeActivity("unknown", unknownSummary, {
        message_key: "activity.card.future_operation",
        message_params: { card_title: "Launch" },
      }),
    ]);
    const { container } = renderDashboard();

    // Comp 01: names in weight and without quotes, only the card's own name linked.
    const known = container.querySelector<HTMLElement>('[data-activity-id="known"]')!;
    expect(known).toHaveTextContent("moveu Launch de Backlog para Review");
    expect(known.textContent).not.toMatch(/['‘’]/);
    expect(within(known).getByRole("link")).toHaveTextContent(/^Launch$/);
    // The link sits in the sentence itself, so it reads as an inline link (F14's inline exception).
    expect(within(known).getByRole("link").parentElement!.tagName).toBe("P");
    expect(container.textContent).toContain(unknownSummary);
    expect(screen.queryByText("legacy moved summary")).not.toBeInTheDocument();
  });

  it("says when in the shared short form, with the exact moment on hover and for screen readers", async () => {
    await i18n.changeLanguage("es");
    const twelveMinutesAgo = new Date(Date.now() - 12 * 60_000).toISOString();
    setSummary([makeActivity("recent", "created card 'Launch'", { created_at: twelveMinutesAgo })]);
    const { container } = renderDashboard();

    const time = container.querySelector<HTMLElement>('[data-activity-id="recent"] time')!;
    expect(time).toHaveAttribute("datetime", twelveMinutesAgo);
    expect(time.querySelector("[aria-hidden='true']")).toHaveTextContent("hace 12 min");
    expect(time.querySelector(".sr-only")!.textContent).toMatch(/\d{1,2}:\d{2}/);
    expect(time.getAttribute("title")).toBe(time.querySelector(".sr-only")!.textContent);
    // A time never wraps inside its column ("11:31 PM" once broke onto two lines).
    expect(time.className).toContain("whitespace-nowrap");
  });
});
