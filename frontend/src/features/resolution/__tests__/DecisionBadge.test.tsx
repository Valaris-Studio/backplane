// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { QueryClient } from "@tanstack/react-query";
import { renderWithProviders, screen, waitFor } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { meKeys } from "@/lib/query-keys";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { DecisionBadge } from "../DecisionBadge";

function serveCount(count: number) {
  server.use(
    http.get("/api/me/resolution-center/question-count", ({ request }) =>
      HttpResponse.json({ count, workspace: new URL(request.url).searchParams.get("workspace") ?? undefined }),
    ),
  );
}

// The badge observes the profile the shell already fetched; it never asks for it.
function signedInClient() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  queryClient.setQueryData(meKeys.me(), {
    id: "ana", name: "Ana", email: "ana@example.test", avatar_url: null, decision_requests_available: true,
  });
  return queryClient;
}

describe("DecisionBadge", () => {
  it("shows the waiting lamp and the figure, and says it in words", async () => {
    serveCount(2);
    const { container } = renderWithProviders(<DecisionBadge workspace="acme" />, { queryClient: signedInClient() });
    await waitFor(() => expect(container).toHaveTextContent("2 decisions need your answer"));
    expect(container.querySelector('[data-lamp="waiting"]')).not.toBeNull();
    expect(screen.getByText("2", { selector: "[aria-hidden=true]" })).toBeInTheDocument();
  });

  it("can drop the lamp where the bar shows a bare count", async () => {
    serveCount(2);
    const { container } = renderWithProviders(<DecisionBadge lamp={false} />, { queryClient: signedInClient() });
    await waitFor(() => expect(container).toHaveTextContent("2 decisions need your answer"));
    expect(container.querySelector("[data-lamp]")).toBeNull();
  });

  it("caps the figure at 99+ in the collapsed rail, keeping the exact count in words", async () => {
    serveCount(120);
    const { container } = renderWithProviders(<DecisionBadge workspace="acme" compact />, { queryClient: signedInClient() });
    await waitFor(() => expect(container).toHaveTextContent("120 decisions need your answer"));
    expect(screen.getByText("99+", { selector: "[aria-hidden=true]" })).toBeInTheDocument();
  });
});
