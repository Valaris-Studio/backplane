// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { renderWithProviders, screen, waitFor } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";

vi.mock("@/hooks/use-websocket", () => ({
  useWebSocket: () => ({ status: "connected", subscribe: () => () => {} }),
  useWebSocketEvent: () => {},
}));

import { ApprovalBadge } from "../ApprovalBadge";

function servePending(count: number) {
  let lastStatus: string | null = null;
  server.use(
    http.get("/api/workspaces/acme/approvals", ({ request }) => {
      lastStatus = new URL(request.url).searchParams.get("status");
      return HttpResponse.json(Array.from({ length: count }, (_, index) => ({ id: `ap-${index}` })));
    }),
  );
  return () => lastStatus;
}

describe("ApprovalBadge", () => {
  it("shows the waiting lamp and the pending figure, and says it in words", async () => {
    const statusAsked = servePending(3);
    const { container } = renderWithProviders(<ApprovalBadge slug="acme" />);
    await waitFor(() => expect(container).toHaveTextContent("3 approvals pending"));
    expect(statusAsked()).toBe("pending");
    expect(container.querySelector('[data-lamp="waiting"]')).not.toBeNull();
    expect(screen.getByText("3", { selector: "[aria-hidden=true]" })).toBeInTheDocument();
  });

  it("does not claim an exact number once the list reaches its 50 cap", async () => {
    servePending(50);
    const { container } = renderWithProviders(<ApprovalBadge slug="acme" />);
    await waitFor(() => expect(container).toHaveTextContent("50 or more approvals pending"));
    expect(screen.getByText("50+", { selector: "[aria-hidden=true]" })).toBeInTheDocument();
  });

  it("shows nothing when nothing waits", async () => {
    servePending(0);
    const { container } = renderWithProviders(<ApprovalBadge slug="acme" />);
    await new Promise((settle) => setTimeout(settle, 50));
    expect(container).toBeEmptyDOMElement();
  });
});
