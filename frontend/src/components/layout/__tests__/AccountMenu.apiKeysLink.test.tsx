// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, vi } from "vitest";
import { useLocation } from "react-router-dom";
import { renderWithProviders, screen, waitFor } from "@/test/test-utils";
import { http, HttpResponse, server } from "@/test/msw-server";
import { AccountMenu } from "../AccountMenu";

vi.mock("@/hooks/use-reduced-motion", () => ({
  useReducedMotion: () => true,
}));

// API keys live in a dialog of the account menu, not on a route of their own.
// A link to `?account=api-keys` (an MCP update notification) opens that dialog
// and then drops the parameter, so a reload or Back does not reopen it.

function LocationProbe() {
  const location = useLocation();
  return <div data-testid="location">{`${location.pathname}${location.search}`}</div>;
}

function renderAt(entry: string) {
  server.use(
    http.get("/api/me", () =>
      HttpResponse.json({ id: "u1", email: "ada@example.com", name: "Ada", avatar_url: null }),
    ),
    http.get("/api/auth/modes", () =>
      HttpResponse.json({ oidc_enabled: false, password_enabled: true, dev_mode: false }),
    ),
    http.get("/api/me/api-keys", () =>
      HttpResponse.json([
        {
          id: "key-1",
          name: "Laptop",
          key_prefix: "vlr_abcd",
          created_at: "2026-04-01T00:00:00Z",
          last_used_at: null,
        },
      ]),
    ),
  );
  renderWithProviders(
    <>
      <AccountMenu />
      <LocationProbe />
    </>,
    { routerProps: { initialEntries: [entry] } },
  );
}

describe("AccountMenu API keys link", () => {
  it("opens the API keys dialog from ?account=api-keys and drops the parameter", async () => {
    renderAt("/acme?account=api-keys&tab=board");

    expect(await screen.findByRole("heading", { name: "API Keys" })).toBeInTheDocument();
    expect(await screen.findByText("Laptop")).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByTestId("location")).toHaveTextContent(/^\/acme\?tab=board$/),
    );
  });

  it("keeps the dialog closed without the parameter", async () => {
    renderAt("/acme");

    await screen.findByRole("button", { name: /account/i });
    expect(screen.queryByRole("heading", { name: "API Keys" })).toBeNull();
  });
});
