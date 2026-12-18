// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { Route, Routes } from "react-router-dom";
import { http, HttpResponse, server } from "@/test/msw-server";
import { act, createTestQueryClient, renderWithProviders, screen, userEvent, waitFor } from "@/test/test-utils";
import { memberKeys } from "@/lib/query-keys";
import { WorkspaceSettingsPage } from "@/pages/WorkspaceSettingsPage";

const base = "/api/workspaces/acme";
const endpoint = base + "/webhooks";
function openSettings(role: string) {
  const client = createTestQueryClient();
  server.use(
    http.get("/api/me", () => HttpResponse.json({ id: "user-id", email: "me@example.org" })),
    http.get(base + "/members", () => HttpResponse.json([{ user_id: "user-id", email: "me@example.org", role }])),
    http.get("/api/workspaces", () => HttpResponse.json([])),
    http.get(base + "/git-connections", () => HttpResponse.json([])),
    http.get(base + "/config", () => HttpResponse.json({ skills_policy: "reviewed" })),
    http.get("/api/notifications/preferences", () => HttpResponse.json({ effective: {}, muted: false, category_overrides: {} })),
    http.get("/api/notifications/channels", () => HttpResponse.json({ channels: [] })),
  );
  renderWithProviders(
    <Routes><Route path="/:slug/settings" element={<WorkspaceSettingsPage />} /></Routes>,
    { queryClient: client, routerProps: { initialEntries: ["/acme/settings"] } },
  );
  return client;
}


describe("webhooks in workspace settings", () => {
  it.each(["admin", "owner"])("opens the section for a workspace %s", async role => {
    const requested = vi.fn(() => HttpResponse.json([]));
    server.use(http.get(endpoint, requested));
    openSettings(role);
    await waitFor(() => expect(requested).toHaveBeenCalled());
    // The section's own heading; its empty state below has a heading of its own.
    expect(screen.getByRole("heading", {level: 2, name: /^webhooks$/i})).toBeVisible();
  });

  it("preserves a draft on a transient membership error and closes it on an access denial", async () => {
    const user = userEvent.setup();
    server.use(
      http.get(endpoint, () => HttpResponse.json([])),
      http.get(endpoint + "/events", () => HttpResponse.json(["approval.created"])),
    );
    const client = openSettings("admin");
    await user.click(await screen.findByRole("button", { name: /add webhook/i }));
    const draft = "https://example.org/unsaved";
    await user.type(screen.getByLabelText(/webhook url/i), draft);

    async function failMembershipRefetch(status: number) {
      server.use(http.get(base + "/members", () => new HttpResponse(null, { status })));
      await act(async () => {
        await client.refetchQueries({ queryKey: memberKeys.list("acme") });
        // React Query batches its observer notification onto the next timer.
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
    }

    await failMembershipRefetch(503);
    expect(screen.getByLabelText(/webhook url/i)).toHaveValue(draft);
    await failMembershipRefetch(403);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByRole("heading", { name: /webhooks/i })).not.toBeInTheDocument();
  });

  it.each(["viewer", "member"])("keeps destinations private for a workspace %s", async role => {
    const requested = vi.fn(() => HttpResponse.json([]));
    server.use(http.get(endpoint, requested));
    const client = openSettings(role);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(screen.queryByRole("heading", {name: /webhooks/i})).toBeNull();
    expect(requested).not.toHaveBeenCalled();
  });
});
