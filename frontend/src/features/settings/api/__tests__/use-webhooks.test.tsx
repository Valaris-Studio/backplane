// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import type { ReactNode } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { http, HttpResponse, server } from "@/test/msw-server";
import { createTestQueryClient } from "@/test/test-utils";
import { WebSocketContext, type WebSocketContextValue } from "@/providers/WebSocketProvider";
import type { WebSocketEvent } from "@/lib/websocket";
import { useUpdateWebhook, useWebhookEvents, useWebhooks } from "../use-webhooks";

function setup() {
  const client = createTestQueryClient();
  const wrapper = ({children}: {children: ReactNode}) =>
    <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return {client, wrapper};
}

it("loads the event vocabulary for the selected workspace", async () => {
  const {wrapper} = setup();
  const events = ["execution.completed", "approval.created"];
  server.use(http.get("/api/workspaces/project/webhooks/events", () => HttpResponse.json(events)));
  const {result} = renderHook(() => useWebhookEvents("project"), {wrapper});
  await waitFor(() => expect(result.current.data).toEqual(events));
});

it("keeps signing secrets and echoed validation input out of mutation state", async () => {
  const {client, wrapper} = setup();
  const secret = "example-signing-secret";
  let received: unknown;
  server.use(http.patch("/api/workspaces/project/webhooks/one", async ({request}) => {
    received = await request.json();
    return HttpResponse.json({detail: [{input: secret}]}, {status: 422});
  }));
  const {result} = renderHook(() => useUpdateWebhook("project"), {wrapper});
  await act(async () => {
    await expect(result.current.mutateAsync({id: "one", data: {secret}})).rejects.toMatchObject({status: 422});
  });
  expect(received).toEqual({secret});
  expect(JSON.stringify(client.getMutationCache().getAll().map(m => m.state))).not.toContain(secret);
});

it("refreshes redacted destinations after a committed webhook change", async () => {
  const {client} = setup();
  let onChange: ((event: WebSocketEvent) => void) | undefined;
  const socket: WebSocketContextValue = {
    status: "connected",
    subscribe: (pattern, listener) => {
      if (pattern === "webhook.changed") onChange = listener;
      return () => {};
    },
  };
  const wrapper = ({children}: {children: ReactNode}) =>
    <QueryClientProvider client={client}><WebSocketContext.Provider value={socket}>{children}</WebSocketContext.Provider></QueryClientProvider>;
  let active = true;
  server.use(http.get("/api/workspaces/project/webhooks", () =>
    HttpResponse.json([{url: "https://example.org/key?token=sensitive", is_active: active}])));
  const {result} = renderHook(() => useWebhooks("project"), {wrapper});
  await waitFor(() => expect(result.current.data?.[0]?.url).toBe("https://example.org"));
  active = false;
  await act(() => onChange?.({event: "webhook.changed", event_id: "one", timestamp: "", payload: {}}));
  await waitFor(() => expect(result.current.data?.[0]?.is_active).toBe(false));
});
