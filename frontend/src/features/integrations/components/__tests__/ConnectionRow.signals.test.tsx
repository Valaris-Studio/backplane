// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { ConnectionList } from "../ConnectionList";
import { ConnectionRow } from "../ConnectionRow";
import type { GitConnection } from "@/types/git";

const SLUG = "acme";

function makeConnection(overrides: Partial<GitConnection> = {}): GitConnection {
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
    last_verified_at: "2026-08-09T10:00:00Z",
    last_error: null,
    scopes_confirmed: null,
    connected_by: "user-1",
    created_at: "2026-04-20T00:00:00Z",
    updated_at: "2026-04-20T00:00:00Z",
    ...overrides,
  };
}

function renderRow(connection: GitConnection) {
  return renderWithProviders(
    <ul>
      <ConnectionRow slug={SLUG} connection={connection} isAdmin />
    </ul>,
  );
}

describe("ConnectionRow speaks its state as a lamp and a word", () => {
  it.each([
    [{ last_error: "boom" }, "failure", "Not working"],
    [{ scopes_confirmed: false }, "waiting", "Permissions unconfirmed"],
    [{}, "done", "Working"],
    [{ last_verified_at: null }, "idle", "Not verified"],
  ] as const)("draws %o as the %s shape next to its word", (overrides, lamp, word) => {
    renderRow(makeConnection(overrides));

    const state = screen.getByTestId("connection-health-chip");
    expect(state).toHaveTextContent(word);
    expect(state.querySelector(`[data-lamp="${lamp}"]`)).not.toBeNull();
  });

  it("follows a failing connection's error with what to do about it", () => {
    renderRow(makeConnection({ last_error: "GitHub rejected this token (401)." }));

    expect(screen.getByText("GitHub rejected this token (401).")).toBeInTheDocument();
    expect(screen.getByText(/replace the token or reconnect the account, then verify it again/i)).toBeInTheDocument();
  });

  it("names the provider in words, not only with its mark", () => {
    renderRow(makeConnection({ provider: "gitlab" }));

    expect(screen.getByText("GitLab")).toBeInTheDocument();
  });

  it("names the connection in the actions beside it", () => {
    renderRow(makeConnection());

    expect(screen.getByRole("button", { name: "Verify octocat" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Disconnect octocat" })).toBeInTheDocument();
  });

  it("lists connections as rows of a list", () => {
    renderWithProviders(
      <ConnectionList
        slug={SLUG}
        connections={[makeConnection(), makeConnection({ id: "conn-2", account_login: "hubot" })]}
        isAdmin
        onAddToken={() => {}}
      />,
    );

    const list = screen.getByRole("list");
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    expect(within(list).getByRole("heading", { name: "hubot" })).toBeInTheDocument();
  });
});
