// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import "@/i18n/config";
import { http, HttpResponse, server } from "@/test/msw-server";
import type { WebSocketEvent } from "@/lib/websocket";
import { showBrowserNotification } from "../../utils/show-browser-notification";
import { useNotificationLiveSync } from "../use-notifications";

// A live MCP update notification carries the route to the person's API keys on
// the OS notification, whatever link it was stored with.

let deliver: ((event: WebSocketEvent) => void) | null = null;

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocketEvent: (_pattern: string, callback: (event: WebSocketEvent) => void) => {
    deliver = callback;
  },
}));

vi.mock("../../utils/show-browser-notification", () => ({
  showBrowserNotification: vi.fn(),
}));

function wrapper({ children }: { children: ReactNode }) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}

function created(payload: Record<string, unknown>): WebSocketEvent {
  return {
    event: "notification.created",
    timestamp: new Date().toISOString(),
    event_id: "evt-1",
    payload: { recipient_user_id: "u1", workspace_id: "w1", unread_delta: 1, ...payload },
  };
}

async function liveSync(slug: string) {
  let meLoaded = false;
  server.use(
    http.get("/api/me", () => {
      meLoaded = true;
      return HttpResponse.json({ id: "u1", email: "ada@example.com", name: "Ada", avatar_url: null });
    }),
  );
  renderHook(() => useNotificationLiveSync(slug), { wrapper });
  await waitFor(() => expect(meLoaded).toBe(true));
}

beforeEach(() => {
  deliver = null;
  vi.mocked(showBrowserNotification).mockClear();
});

describe("useNotificationLiveSync for an MCP update", () => {
  it("routes the OS notification to the API keys of the link's workspace", async () => {
    await liveSync("current");

    act(() =>
      deliver!(
        created({
          category: "mcp_update_available",
          link: { kind: "settings_api_keys", workspace_slug: "acme" },
        }),
      ),
    );

    expect(showBrowserNotification).toHaveBeenCalledWith(
      expect.objectContaining({ url: "/acme?account=api-keys" }),
    );
  });

  it("routes to the API keys even when the link is a plain workspace link", async () => {
    await liveSync("acme");

    act(() =>
      deliver!(created({ category: "mcp_update_available", link: { kind: "workspace" } })),
    );

    expect(showBrowserNotification).toHaveBeenCalledWith(
      expect.objectContaining({ url: "/acme?account=api-keys" }),
    );
  });

  it("keeps other categories on their own link", async () => {
    await liveSync("acme");

    act(() =>
      deliver!(created({ category: "card_created", link: { kind: "workspace" } })),
    );

    expect(showBrowserNotification).toHaveBeenCalledWith(
      expect.objectContaining({ url: "/acme" }),
    );
  });
});
