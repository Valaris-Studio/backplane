// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { http, HttpResponse, server } from "@/test/msw-server";
import { createTestQueryClient, renderWithProviders, screen, waitFor, within } from "@/test/test-utils";
import type { GitConnection } from "@/types/git";
import type { Webhook } from "@/types/webhook";
import { WorkspaceSettingsPage } from "../WorkspaceSettingsPage";

const SLUG = "acme";
const BASE = `/api/workspaces/${SLUG}`;

function connection(overrides: Partial<GitConnection>): GitConnection {
  return {
    id: "conn-1",
    workspace_id: "ws-1",
    provider: "github",
    account_login: "octocat",
    account_type: "user",
    auth_kind: "pat",
    scopes: ["repo"],
    expires_at: null,
    base_url: null,
    last_verified_at: "2026-12-01T10:00:00Z",
    last_error: null,
    scopes_confirmed: true,
    connected_by: "user-id",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

function webhook(overrides: Partial<Webhook>): Webhook {
  return {
    id: "hook-1",
    name: "Build alerts",
    workspace_id: "ws-1",
    url: "https://example.com",
    events: ["approval.created"],
    payload_format: "generic",
    is_active: true,
    last_delivered_at: null,
    failure_count: 0,
    created_by_id: "user-id",
    created_at: "2026-11-01T00:00:00Z",
    updated_at: "2026-11-01T00:00:00Z",
    ...overrides,
  };
}

function openSettings({
  role,
  connections = [],
  webhooks = [],
  fragment = "",
  onWebhooksRequested = () => {},
}: {
  role: string;
  connections?: GitConnection[];
  webhooks?: Webhook[];
  fragment?: string;
  onWebhooksRequested?: () => void;
}) {
  const client = createTestQueryClient();
  server.use(
    http.get("/api/me", () => HttpResponse.json({ id: "user-id", email: "me@example.org" })),
    http.get(`${BASE}/members`, () => HttpResponse.json([{ user_id: "user-id", email: "me@example.org", role }])),
    http.get("/api/workspaces", () => HttpResponse.json([])),
    http.get(`${BASE}/git-connections`, () => HttpResponse.json(connections)),
    http.get(`${BASE}/webhooks`, () => {
      onWebhooksRequested();
      return HttpResponse.json(webhooks);
    }),
    http.get(`${BASE}/config`, () => HttpResponse.json({ skills_policy: "reviewed" })),
    http.get("/api/notifications/preferences", () =>
      HttpResponse.json({ relevance_scope: "watching", effective: {}, muted: false, category_overrides: {} }),
    ),
    http.get("/api/notifications/channels", () => HttpResponse.json({ channels: ["in_app"] })),
  );
  renderWithProviders(
    <Routes>
      <Route path="/:slug/settings" element={<WorkspaceSettingsPage />} />
    </Routes>,
    { queryClient: client, routerProps: { initialEntries: [`/${SLUG}/settings${fragment}`] } },
  );
  return client;
}

function sectionIndex() {
  return screen.getByRole("navigation", { name: /on this page/i });
}

describe("workspace settings section index", () => {
  it("marks only the current section after a deep link and follows keyboard focus", async () => {
    const client = openSettings({ role: "admin", fragment: "#skills-policy" });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    const index = within(sectionIndex());
    const current = () => index.getByRole("link", { current: "location" });
    expect(current()).toHaveAttribute("href", "#skills-policy");
    screen.getByRole("button", { name: /add webhook/i }).focus();
    await waitFor(() => expect(current()).toHaveAttribute("href", "#webhooks"));
    expect(index.getByRole("link", { name: /who can manage skills/i })).not.toHaveAttribute("aria-current");
  });

  it("does not mark a restricted deep link as the current location", async () => {
    const client = openSettings({ role: "member", fragment: "#webhooks" });
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(within(sectionIndex()).getByRole("link", { current: "location" })).toHaveAttribute("href", "#integrations");
  });

  it("jumps to every section an admin sees, and every target exists", async () => {
    const client = openSettings({ role: "admin" });
    await screen.findByRole("heading", { name: /^webhooks$/i });
    await waitFor(() => expect(client.isFetching()).toBe(0));

    const links = within(sectionIndex()).getAllByRole("link");
    const targets = links.map((link) => link.getAttribute("href"));
    expect(targets).toEqual([
      "#integrations",
      "#webhooks",
      "#skills-policy",
      "#notifications",
      "#mcp-setup",
      "#danger-zone",
    ]);
    for (const target of targets) {
      expect(document.getElementById(target!.slice(1))).not.toBeNull();
    }
    expect(within(sectionIndex()).getByRole("link", { name: "Git connections" })).toBeInTheDocument();
    expect(within(sectionIndex()).getByRole("link", { name: "Danger zone" })).toBeInTheDocument();
  });

  it("leaves webhooks out of the index for a member, who cannot see that section", async () => {
    const client = openSettings({ role: "member" });
    await waitFor(() => expect(client.isFetching()).toBe(0));

    const targets = within(sectionIndex())
      .getAllByRole("link")
      .map((link) => link.getAttribute("href"));
    expect(targets).not.toContain("#webhooks");
    expect(targets).toContain("#integrations");
  });

  it("offers no filled primary action: every section's action is a quiet button, the danger zone's red one aside", async () => {
    const client = openSettings({ role: "admin" });
    await screen.findByRole("button", { name: /add webhook/i });
    await waitFor(() => expect(client.isFetching()).toBe(0));

    const filledPrimary = [...document.querySelectorAll("button")].filter((button) =>
      button.className.split(" ").includes("bg-primary"),
    );
    expect(filledPrimary.map((button) => button.textContent)).toEqual([]);
  });

  it("renders the page when the address carries a fragment that cannot be decoded", async () => {
    const client = openSettings({ role: "admin", fragment: "#%E0%A4%A" });
    await waitFor(() => expect(client.isFetching()).toBe(0));

    expect(screen.getByRole("heading", { level: 1, name: "Workspace settings" })).toBeInTheDocument();
    expect(sectionIndex()).toBeInTheDocument();
  });

  it("drops the subtitle that only restated what the page is", async () => {
    const client = openSettings({ role: "admin" });
    await waitFor(() => expect(client.isFetching()).toBe(0));

    expect(
      screen.queryByText("Manage integrations, notifications, and destructive actions for this workspace."),
    ).not.toBeInTheDocument();
  });
});

describe("workspace settings status sentence", () => {
  it("links a Git connection that is not working to the connections section", async () => {
    openSettings({
      role: "member",
      connections: [
        connection({ id: "broken", last_error: "GitHub rejected this token (401)." }),
        connection({ id: "fine", account_login: "hubot" }),
      ],
    });

    const clause = await screen.findByRole("link", { name: /^1 git connection not working$/i });
    expect(clause.getAttribute("href")).toMatch(/#integrations$/);
  });

  it("links webhooks whose deliveries keep failing to the webhooks section for an admin", async () => {
    openSettings({
      role: "admin",
      webhooks: [webhook({ failure_count: 3 }), webhook({ id: "hook-2", name: "Quiet", failure_count: 0 })],
    });

    const clause = await screen.findByRole("link", { name: /^1 webhook failing deliveries$/i });
    expect(clause.getAttribute("href")).toMatch(/#webhooks$/);
  });

  it("never asks a member's browser for the webhooks, not even to count failures", async () => {
    const webhooksRequested = vi.fn();
    const client = openSettings({
      role: "member",
      connections: [connection({ last_error: "boom" })],
      onWebhooksRequested: webhooksRequested,
    });
    await screen.findByRole("link", { name: /^1 git connection not working$/i });
    await waitFor(() => expect(client.isFetching()).toBe(0));

    expect(webhooksRequested).not.toHaveBeenCalled();
  });

  it("stays unlit when every connection works and no webhook fails", async () => {
    const client = openSettings({ role: "admin", connections: [connection({})], webhooks: [webhook({})] });
    await screen.findByText("octocat");
    await waitFor(() => expect(client.isFetching()).toBe(0));

    expect(screen.queryByRole("navigation", { name: /settings status/i })).not.toBeInTheDocument();
  });
});
