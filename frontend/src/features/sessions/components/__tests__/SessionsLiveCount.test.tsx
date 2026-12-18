// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen, waitFor } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { stubAuthModes } from "../../__tests__/fixtures";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { SessionsLiveCount } from "../SessionsLiveCount";

function serveLive(liveCount: number) {
  server.use(
    http.get("/api/workspaces/acme/sessions/summary", () => HttpResponse.json({ live_count: liveCount })),
  );
}

describe("SessionsLiveCount", () => {
  it("shows the live lamp and figure, says it in words, and moves for no one", async () => {
    stubAuthModes(true);
    serveLive(2);
    const { container } = renderWithProviders(<SessionsLiveCount slug="acme" />);
    await waitFor(() => expect(container).toHaveTextContent("2 live sessions"));
    expect(container.querySelector('[data-lamp="live"]')).not.toBeNull();
    expect(screen.getByText("2", { selector: "[aria-hidden=true]" })).toBeInTheDocument();
    expect(container.innerHTML).not.toMatch(/animate-/);
  });

  it("shows nothing while nothing is live", async () => {
    stubAuthModes(true);
    serveLive(0);
    const { container } = renderWithProviders(<SessionsLiveCount slug="acme" />);
    await new Promise((settle) => setTimeout(settle, 50));
    expect(container).toBeEmptyDOMElement();
  });
});
