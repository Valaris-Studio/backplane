// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { http, HttpResponse, server } from "@/test/msw-server";
import { renderWithProviders, screen } from "@/test/test-utils";
import { ConnectionRow } from "@/features/integrations/components/ConnectionRow";
import { ApiKeyList } from "../ApiKeyList";
import type { GitConnection } from "@/types/git";

// One way to say when (ENCARGO ruling 26.1): a creation date reads as the short
// date ("Apr 20"), never "4/20/2026", and the exact moment stays on hover and
// for screen readers.
const CREATED_AT = "2026-04-20T12:00:00Z";

function connection(): GitConnection {
  return {
    id: "conn-1",
    workspace_id: "ws-1",
    provider: "github",
    account_login: "octocat",
    account_type: "user",
    auth_kind: "oauth",
    scopes: ["repo"],
    expires_at: null,
    base_url: null,
    last_verified_at: null,
    last_error: null,
    scopes_confirmed: null,
    connected_by: "user-1",
    created_at: CREATED_AT,
    updated_at: CREATED_AT,
  };
}

describe("dates in settings read the product's one way", () => {
  it("says when a Git connection was made as a short date, with the exact moment on hover", () => {
    renderWithProviders(
      <ul>
        <ConnectionRow slug="acme" connection={connection()} isAdmin resolveUserName={() => "Octo Cat"} />
      </ul>,
    );

    const connected = screen.getByText(/Connected by Octo Cat on Apr 20/);
    expect(connected.textContent).not.toMatch(/\d+\/\d+\/\d{4}/);
    expect(connected.closest("[title]")?.getAttribute("title")).toMatch(/2026/);
  });

  it("dates an API key by its short creation date, with the exact moment on hover", async () => {
    server.use(
      http.get("/api/me/api-keys", () =>
        HttpResponse.json([{ id: "key-1", name: "Laptop", key_prefix: "vlr_ab12", created_at: CREATED_AT }]),
      ),
    );
    renderWithProviders(<ApiKeyList />);

    const date = await screen.findByText(/^Apr 20/);
    expect(date.closest("[title]")?.getAttribute("title")).toMatch(/2026/);
  });
});
