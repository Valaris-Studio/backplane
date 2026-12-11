// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it, vi } from "vitest";
import { http, HttpResponse, server } from "@/test/msw-server";
import { act, createTestQueryClient, renderWithProviders, screen, userEvent, waitFor } from "@/test/test-utils";
import { webhookKeys } from "@/lib/query-keys";
import { WebhooksSection } from "../WebhooksSection";

const endpoint = "/api/workspaces/studio/webhooks";
const teams = {
  id: "release",
  name: "Release channel",
  url: "https://receiver.example/first",
  payload_format: "teams",
  events: ["execution.completed"],
  is_active: true,
  failure_count: 0,
  last_delivered_at: null,
  updated_at: "2026-12-10T12:00:00Z",
};

function settings() {
  const client = createTestQueryClient();
  let destination = teams;
  server.use(http.get(endpoint, () => HttpResponse.json([destination])));
  renderWithProviders(<WebhooksSection slug="studio" />, { queryClient: client });

  async function rotateDestination() {
    destination = {
      ...teams, url: "https://receiver.example/replaced", updated_at: "2026-12-10T12:01:00Z",
    };
    await act(() => client.invalidateQueries({ queryKey: webhookKeys.list("studio") }));
  }
  return { client, user: userEvent.setup(), rotateDestination };
}

describe("webhook test feedback", () => {
  it("names the test button for its destination", async () => {
    settings();
    expect(await screen.findByRole("button", { name: /send test.*release channel/i })).toHaveTextContent("Send test");
  });

  it.each([
    [200, /accepted the test/i],
    [503, /couldn’t run the test/i],
  ] as const)("clears the previous test feedback after a remote rotation (HTTP %i)", async (status, feedback) => {
    const receive = vi.fn(() => HttpResponse.json({ delivered: true, status_code: 202 }, { status }));
    server.use(http.post(`${endpoint}/release/test`, receive));
    const { user, rotateDestination } = settings();
    await user.click(await screen.findByRole("button", { name: /send test/i }));
    expect(await screen.findByText(feedback)).toBeVisible();
    await rotateDestination();
    await waitFor(() => expect(screen.queryByText(feedback)).not.toBeInTheDocument());
    expect(receive).toHaveBeenCalledTimes(1);
  });

  it("ignores a test response received after the webhook configuration changed", async () => {
    let finish!: () => void;
    const waiting = new Promise<void>((resolve) => { finish = resolve; });
    const receive = vi.fn(async () => {
      await waiting;
      return HttpResponse.json({ delivered: true, status_code: 202 });
    });
    server.use(http.post(`${endpoint}/release/test`, receive));
    const { user, client, rotateDestination } = settings();
    await user.click(await screen.findByRole("button", { name: /send test/i }));
    await waitFor(() => expect(receive).toHaveBeenCalledOnce());
    await rotateDestination();
    finish();
    await waitFor(() => {
      expect(client.isMutating()).toBe(0);
      expect(screen.getByRole("button", { name: /send test/i })).toBeEnabled();
    });
    expect(screen.queryByText(/accepted the test/i)).not.toBeInTheDocument();
    expect(receive).toHaveBeenCalledTimes(1);
  });
});
