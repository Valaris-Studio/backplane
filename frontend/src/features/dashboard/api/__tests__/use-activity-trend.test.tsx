// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { http, HttpResponse, server } from "@/test/msw-server";
import { dashboardKeys, personalActivityTrendKeys } from "@/lib/query-keys";
import type { WebSocketEvent } from "@/lib/websocket";
import {
  panelResponse,
  stubBrowserTimeZone,
} from "../../__tests__/activity-trend-fixtures";
import {
  useActivityTrend,
  usePersonalActivityTrend,
} from "../use-activity-trend";

type Subscriber = (event: WebSocketEvent) => void;
const subscriptions: { pattern: string; handler: Subscriber }[] = [];

vi.mock("@/providers/WebSocketProvider", () => ({
  useWebSocketContext: () => ({
    status: "connected" as const,
    subscribe: (pattern: string, handler: Subscriber) => {
      subscriptions.push({ pattern, handler });
      return () => {
        const index = subscriptions.findIndex((entry) => entry.handler === handler);
        if (index >= 0) subscriptions.splice(index, 1);
      };
    },
  }),
}));

const BOARD_ID = "40000000-0000-4000-8000-000000000001";

let requests: URL[] = [];
let timeZoneStub: ReturnType<typeof stubBrowserTimeZone>;

beforeEach(() => {
  requests = [];
  subscriptions.length = 0;
  timeZoneStub = stubBrowserTimeZone("America/Santiago");
  server.use(
    http.get("/api/workspaces/:slug/activity-trend", ({ request }) => {
      const url = new URL(request.url);
      requests.push(url);
      return HttpResponse.json(
        panelResponse(Number(url.searchParams.get("days") ?? 30)),
      );
    }),
  );
});

afterEach(() => {
  timeZoneStub.mockRestore();
  vi.useRealTimers();
});

function createClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 5 * 60_000 } },
  });
}

function withClient(client: QueryClient) {
  return ({ children }: { children: React.ReactNode }) =>
    React.createElement(QueryClientProvider, { client }, children);
}

describe("dashboardKeys.activityTrend", () => {
  it("gives every range and board its own cache entry, apart from the summary", () => {
    const base = dashboardKeys.activityTrend("acme", 30, null);

    expect(base).not.toEqual(dashboardKeys.summary("acme"));
    expect(dashboardKeys.activityTrend("acme", 7, null)).not.toEqual(base);
    expect(dashboardKeys.activityTrend("acme", 30, BOARD_ID)).not.toEqual(base);
    expect(dashboardKeys.activityTrend("other", 30, null)).not.toEqual(base);
    expect(dashboardKeys.activityTrend("acme", 30, null)).toEqual(base);
  });
});

describe("useActivityTrend", () => {
  it("requests the trend for the workspace with the range and the browser's time zone", async () => {
    const { result } = renderHook(
      () => useActivityTrend("acme", { days: 30, boardId: null }),
      { wrapper: withClient(createClient()) },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(requests).toHaveLength(1);
    expect(requests[0]!.pathname).toBe("/api/workspaces/acme/activity-trend");
    expect(requests[0]!.searchParams.get("days")).toBe("30");
    expect(requests[0]!.searchParams.get("tz")).toBe("America/Santiago");
    expect(requests[0]!.searchParams.has("board_id")).toBe(false);
  });

  it("returns the response as the server sent it", async () => {
    const { result } = renderHook(
      () => useActivityTrend("acme", { days: 30, boardId: null }),
      { wrapper: withClient(createClient()) },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(result.current.data).toEqual(panelResponse(30));
  });

  it("sends whatever zone the browser reports, not a fixed one", async () => {
    timeZoneStub.mockRestore();
    timeZoneStub = stubBrowserTimeZone("Asia/Kolkata");

    const { result } = renderHook(
      () => useActivityTrend("acme", { days: 7, boardId: null }),
      { wrapper: withClient(createClient()) },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(requests[0]!.searchParams.get("tz")).toBe("Asia/Kolkata");
  });

  it("sends 91 days untouched for the 90 day view", async () => {
    const { result } = renderHook(
      () => useActivityTrend("acme", { days: 91, boardId: null }),
      { wrapper: withClient(createClient()) },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(requests[0]!.searchParams.get("days")).toBe("91");
    expect(result.current.data!.days).toHaveLength(91);
  });

  it("restricts the request to a board when one is chosen", async () => {
    const { result } = renderHook(
      () => useActivityTrend("acme", { days: 30, boardId: BOARD_ID }),
      { wrapper: withClient(createClient()) },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(requests[0]!.searchParams.get("board_id")).toBe(BOARD_ID);
  });

  it("keeps the previous range on screen while the next one loads", async () => {
    const { result, rerender } = renderHook(
      ({ days }: { days: number }) =>
        useActivityTrend("acme", { days, boardId: null }),
      { wrapper: withClient(createClient()), initialProps: { days: 30 } },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    rerender({ days: 7 });

    // No gap: the 30 day frame stays until the 7 day response lands.
    expect(result.current.data?.days).toHaveLength(30);
    expect(result.current.isPlaceholderData).toBe(true);

    await waitFor(() => expect(result.current.isPlaceholderData).toBe(false));
    expect(result.current.data?.days).toHaveLength(7);
    expect(requests.map((url) => url.searchParams.get("days"))).toEqual([
      "30",
      "7",
    ]);
  });

  it("re-reads on every mount, even inside the stale window", async () => {
    const client = new QueryClient({
      defaultOptions: {
        queries: { staleTime: 30_000, retry: false, gcTime: 5 * 60_000 },
      },
    });
    const first = renderHook(
      () => useActivityTrend("acme", { days: 30, boardId: null }),
      { wrapper: withClient(client) },
    );
    await waitFor(() => expect(first.result.current.isSuccess).toBe(true));
    first.unmount();

    renderHook(() => useActivityTrend("acme", { days: 30, boardId: null }), {
      wrapper: withClient(client),
    });

    await waitFor(() => expect(requests).toHaveLength(2));
  });

  it("refetches after live activity, coalescing a burst into one debounced invalidation", () => {
    // Only the timers the debounce uses: faking everything would also freeze
    // the request the hook fires on mount.
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    const client = createClient();
    const invalidateSpy = vi.spyOn(client, "invalidateQueries");

    renderHook(() => useActivityTrend("acme", { days: 30, boardId: null }), {
      wrapper: withClient(client),
    });

    const subscription = subscriptions.find(
      (entry) => entry.pattern === "activity.*",
    );
    expect(subscription).toBeDefined();
    for (const eventId of ["e1", "e2", "e3"]) {
      subscription!.handler({
        event: "activity.card.moved",
        timestamp: "t",
        event_id: eventId,
        payload: { board_id: BOARD_ID, entity_id: "card-1" },
      });
    }

    // An agent burst must not refetch the chart on the default 250 ms cadence.
    vi.advanceTimersByTime(1_999);
    expect(invalidateSpy).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(invalidateSpy).toHaveBeenCalledTimes(1);
  });

  describe("live refresh during a sustained burst", () => {
    const BURST_SECONDS = 30;
    const MAX_WAIT_MS = 10_000;

    function emitActivity(eventId: string) {
      const subscription = subscriptions.find(
        (entry) => entry.pattern === "activity.*",
      );
      expect(subscription).toBeDefined();
      subscription!.handler({
        event: "activity.card.moved",
        timestamp: "t",
        event_id: eventId,
        payload: { board_id: BOARD_ID, entity_id: "card-1" },
      });
    }

    function mountWithFakeClock() {
      // The clock as well as the timers: a maximum wait may be measured either
      // way. The request on mount needs neither.
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });
      const client = createClient();
      const invalidateSpy = vi.spyOn(client, "invalidateQueries");
      renderHook(() => useActivityTrend("acme", { days: 30, boardId: null }), {
        wrapper: withClient(client),
      });
      return invalidateSpy;
    }

    it("still refreshes at least every 10 s while events keep arriving every second", () => {
      const invalidateSpy = mountWithFakeClock();
      const refreshedAtMs: number[] = [];
      let elapsedMs = 0;
      const noteRefreshes = () => {
        while (refreshedAtMs.length < invalidateSpy.mock.calls.length) {
          refreshedAtMs.push(elapsedMs);
        }
      };

      for (let second = 0; second < BURST_SECONDS; second++) {
        // A refresh may fire on the event itself or on a timer.
        emitActivity(`burst-${second}`);
        noteRefreshes();
        for (let tick = 0; tick < 1_000; tick += 250) {
          vi.advanceTimersByTime(250);
          elapsedMs += 250;
          noteRefreshes();
        }
      }

      // The first event arrived at 0 ms; no stretch of the burst may go
      // longer than the maximum wait without a refresh.
      const waits = [0, ...refreshedAtMs].flatMap((at, index, all) =>
        index === 0 ? [] : [at - all[index - 1]!],
      );
      expect(refreshedAtMs.length).toBeGreaterThanOrEqual(2);
      expect(Math.max(...waits)).toBeLessThanOrEqual(MAX_WAIT_MS);
      expect(BURST_SECONDS * 1_000 - refreshedAtMs.at(-1)!).toBeLessThanOrEqual(
        MAX_WAIT_MS,
      );
    });

    it("still waits the full 2 s after a single event, and refreshes once", () => {
      const invalidateSpy = mountWithFakeClock();

      emitActivity("lonely");
      vi.advanceTimersByTime(1_999);
      expect(invalidateSpy).not.toHaveBeenCalled();

      vi.advanceTimersByTime(1);
      expect(invalidateSpy).toHaveBeenCalledTimes(1);

      // No late second refresh from the maximum wait.
      vi.advanceTimersByTime(MAX_WAIT_MS * 2);
      expect(invalidateSpy).toHaveBeenCalledTimes(1);
    });
  });
});

describe("personalActivityTrendKeys", () => {
  it("gives every range its own entry, apart from any workspace's trend", () => {
    const base = personalActivityTrendKeys.range(30);

    expect(personalActivityTrendKeys.range(7)).not.toEqual(base);
    expect(personalActivityTrendKeys.range(30)).toEqual(base);
    expect(base.slice(0, personalActivityTrendKeys.all.length)).toEqual([
      ...personalActivityTrendKeys.all,
    ]);
    expect(base[0]).not.toEqual(dashboardKeys.activityTrendAll("acme")[0]);
  });
});

describe("usePersonalActivityTrend", () => {
  let personalRequests: URL[];

  beforeEach(() => {
    personalRequests = [];
    server.use(
      http.get("/api/me/activity-trend", ({ request }) => {
        const url = new URL(request.url);
        personalRequests.push(url);
        return HttpResponse.json(
          panelResponse(Number(url.searchParams.get("days") ?? 30)),
        );
      }),
    );
  });

  it("asks for the caller's own trend with the range and the browser's time zone", async () => {
    const { result } = renderHook(() => usePersonalActivityTrend({ days: 91 }), {
      wrapper: withClient(createClient()),
    });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    expect(personalRequests).toHaveLength(1);
    expect(personalRequests[0]!.pathname).toBe("/api/me/activity-trend");
    expect(personalRequests[0]!.searchParams.get("days")).toBe("91");
    expect(personalRequests[0]!.searchParams.get("tz")).toBe("America/Santiago");
    expect(personalRequests[0]!.searchParams.has("board_id")).toBe(false);
    expect(result.current.data).toEqual(panelResponse(91));
    expect(requests).toHaveLength(0);
  });

  it("keeps the previous range on screen while the next one loads", async () => {
    const { result, rerender } = renderHook(
      ({ days }: { days: number }) => usePersonalActivityTrend({ days }),
      { wrapper: withClient(createClient()), initialProps: { days: 30 } },
    );
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    rerender({ days: 7 });

    expect(result.current.data?.days).toHaveLength(30);
    expect(result.current.isPlaceholderData).toBe(true);
    await waitFor(() => expect(result.current.data?.days).toHaveLength(7));
  });

  it("does not ask until it is enabled", async () => {
    const { result, rerender } = renderHook(
      ({ enabled }: { enabled: boolean }) =>
        usePersonalActivityTrend({ days: 30, enabled }),
      { wrapper: withClient(createClient()), initialProps: { enabled: false } },
    );

    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(personalRequests).toHaveLength(0);
    expect(result.current.fetchStatus).toBe("idle");

    rerender({ enabled: true });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(personalRequests).toHaveLength(1);
  });
});
