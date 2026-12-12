// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { renderWithProviders, waitFor } from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { McpConnectionWizard } from "../McpConnectionWizard";
import { mockApiKeys, mockMe, stubMatchMedia } from "./wizard-harness";

// The Dashboard mounts the wizard closed on every visit: a page that never
// opens it must not pay for the recommended-version request.

let recommendedVersionRequests = 0;

beforeEach(() => {
  recommendedVersionRequests = 0;
  stubMatchMedia(true);
  mockMe();
  mockApiKeys([]);
  server.use(
    http.get("*/api/config/mcp-server", () => {
      recommendedVersionRequests += 1;
      return HttpResponse.json({ recommended_version: "0.10.5" });
    }),
  );
});

afterEach(() => stubMatchMedia(false));

describe("McpConnectionWizard recommended-version request", () => {
  it("does not ask while the wizard is closed", async () => {
    renderWithProviders(<McpConnectionWizard open={false} onOpenChange={() => {}} />);
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(recommendedVersionRequests).toBe(0);
  });

  it("asks once the wizard opens", async () => {
    const { rerender } = renderWithProviders(
      <McpConnectionWizard open={false} onOpenChange={() => {}} />,
    );
    rerender(<McpConnectionWizard open onOpenChange={() => {}} />);
    await waitFor(() => expect(recommendedVersionRequests).toBe(1));
  });
});
