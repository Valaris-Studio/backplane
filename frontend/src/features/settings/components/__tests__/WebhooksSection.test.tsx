// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { http, HttpResponse, server } from "@/test/msw-server";
import {
  act,
  createTestQueryClient,
  renderWithProviders,
  screen,
  stubReducedMotion,
  userEvent,
  waitFor,
  within,
} from "@/test/test-utils";
import { webhookKeys } from "@/lib/query-keys";
import { WebhooksSection } from "@/features/settings/components/WebhooksSection";

const endpoint = "/api/workspaces/studio/webhooks";
const stored = {
  id: "dest-1",
  name: "Build alerts",
  url: "https://example.com/private-token?sig=hidden",
  payload_format: "generic",
  events: ["card.created", "execution.completed"],
  is_active: true,
  failure_count: 0,
  last_delivered_at: null,
};

beforeEach(() => {
  stubReducedMotion(true);
  server.use(
    http.get(endpoint, () => HttpResponse.json([stored])),
    http.get(`${endpoint}/events`, () =>
      HttpResponse.json(["execution.completed", "approval.created", "activity.card.updated"]),
    ),
  );
});
afterEach(() => {
  stubReducedMotion(false);
  vi.restoreAllMocks();
});

async function openActions(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /actions.*build alerts/i }));
}

describe("workspace webhook settings", () => {
  it("adds a Slack destination with an explicit subscription and reuses the id on retry", async () => {
    const confirmation = vi.spyOn(toast, "success").mockReturnValue(1);
    const submissions: Record<string, unknown>[] = [];
    server.use(
      http.get(endpoint, () => HttpResponse.json([])),
      http.post(endpoint, async ({ request }) => {
        const input = (await request.json()) as Record<string, unknown>;
        submissions.push(input);
        if (submissions.length === 1) return new HttpResponse(null, { status: 503 });
        return HttpResponse.json({ ...stored, ...input }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksSection slug="studio" />);
    await user.click(await screen.findByRole("button", { name: /add webhook/i }));
    await user.click(screen.getByRole("radio", { name: /slack/i }));
    await user.type(screen.getByLabelText(/name/i), "On-call");
    await user.type(screen.getByLabelText(/webhook url/i), "https://example.com/alerts");
    await user.click(await screen.findByRole("checkbox", { name: /approval requested/i }));
    await user.click(screen.getByRole("button", { name: /create webhook/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/save/i);
    await user.click(screen.getByRole("button", { name: /create webhook/i }));
    await waitFor(() => expect(submissions).toHaveLength(2));
    expect(submissions[0]).toEqual({
      name: "On-call",
      payload_format: "slack",
      events: ["approval.created"],
      url: "https://example.com/alerts",
      id: expect.any(String),
    });
    expect(submissions[1]).toEqual(submissions[0]);
    await waitFor(() =>
      expect(confirmation).toHaveBeenCalledWith(expect.stringMatching(/Webhook created/i), {
        id: "webhook-created:studio",
      }),
    );
  });

  it("dismisses only the workspace’s creation notice when opening either editor", async () => {
    const dismiss = vi.spyOn(toast, "dismiss");
    const user = userEvent.setup();
    renderWithProviders(<WebhooksSection slug="studio" />);
    await user.click(await screen.findByRole("button", { name: /add webhook/i }));
    expect(dismiss.mock.calls).toEqual([["webhook-created:studio"]]);
    await user.click(screen.getByRole("button", { name: /cancel/i }));
    await openActions(user);
    await user.click(screen.getByRole("menuitem", { name: /edit/i }));
    expect(dismiss.mock.calls).toEqual([["webhook-created:studio"], ["webhook-created:studio"]]);
  });

  it("recovers a mismatched retry by loading the saved destination", async () => {
    let saved = false;
    server.use(
      http.get(endpoint, () => HttpResponse.json(saved ? [stored] : [])),
      http.post(endpoint, () => {
        saved = true;
        return HttpResponse.json({ error_code: "webhook_create_conflict" }, { status: 409 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksSection slug="studio" />);
    await user.click(await screen.findByRole("button", { name: /add webhook/i }));
    await user.click(screen.getByRole("radio", { name: /teams/i }));
    await user.type(screen.getByLabelText(/webhook url/i), "https://example.com/changed");
    await user.click(await screen.findByRole("checkbox", { name: /approval requested/i }));
    await user.click(screen.getByRole("button", { name: /create webhook/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/already saved/i);
    await user.click(screen.getByRole("button", { name: /view saved webhooks/i }));
    expect(await screen.findByRole("heading", { name: "Build alerts" })).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it.each([401, 403, 404])("removes the cached list and editor after access changes (%i)", async (status) => {
    const client = createTestQueryClient();
    const user = userEvent.setup();
    renderWithProviders(<WebhooksSection slug="studio" />, { queryClient: client });
    await user.click(await screen.findByRole("button", { name: /add webhook/i }));
    await user.type(screen.getByLabelText(/webhook url/i), "https://example.com/draft");
    server.use(http.get(endpoint, () => HttpResponse.json({}, { status })));
    await act(() => client.invalidateQueries({ queryKey: webhookKeys.list("studio") }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(screen.queryByText("Build alerts")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /add webhook/i })).not.toBeInTheDocument();
    server.use(http.get(endpoint, () => HttpResponse.json([stored])));
    await act(() => client.invalidateQueries({ queryKey: webhookKeys.list("studio") }));
    expect(await screen.findByText("Build alerts")).toBeVisible();
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("keeps a partially entered endpoint when the operator dismisses the editor by mistake", async () => {
    const user = userEvent.setup();
    renderWithProviders(<WebhooksSection slug="studio" />);
    await user.click(await screen.findByRole("button", { name: /add webhook/i }));
    await user.type(screen.getByLabelText(/webhook url/i), "https://example.com/private");
    await user.keyboard("{Escape}");
    const guard = screen.getByRole("alertdialog");
    await user.click(within(guard).getByRole("button", { name: /keep editing/i }));
    expect(screen.getByLabelText(/webhook url/i)).toHaveValue("https://example.com/private");
  });

  it.each([
    { source: "local validation", input: "not-an-endpoint", expectedRequests: 0 },
    { source: "server validation", input: "https://denied.example/hook", expectedRequests: 1 },
  ])(
    "returns focus to the URL after $source rejects it and keeps the saved host hint",
    async ({ input, expectedRequests }) => {
      const patch = vi.fn(() => HttpResponse.json({ error_code: "invalid_webhook_url" }, { status: 400 }));
      server.use(http.patch(`${endpoint}/dest-1`, patch));
      const user = userEvent.setup();
      renderWithProviders(<WebhooksSection slug="studio" />);
      await openActions(user);
      await user.click(screen.getByRole("menuitem", { name: /edit/i }));
      const url = screen.getByLabelText(/webhook url/i);
      const save = screen.getByRole("button", { name: /save changes/i });
      await user.type(url, input);
      await user.click(save);
      const errorText = /enter a valid public https url/i;
      expect(await screen.findByText(errorText)).toBeVisible();
      await waitFor(() => expect(url).toHaveFocus());
      expect(url).toHaveAttribute("aria-invalid", "true");
      expect(url).toHaveAccessibleDescription(errorText);
      expect(url).toHaveAccessibleDescription(/keep the URL at example.com/i);
      expect(screen.queryByRole("alert")).not.toBeInTheDocument();
      expect(patch).toHaveBeenCalledTimes(expectedRequests);
      await user.click(save);
      await waitFor(() => expect(url).toHaveFocus());
      await user.clear(url);
      expect(url).not.toHaveAttribute("aria-invalid", "true");
      expect(screen.queryByText(errorText)).not.toBeInTheDocument();
      expect(url).toHaveAccessibleDescription(/keep the URL at example.com/i);
    },
  );

  it("edits the subscription while preserving stored credentials and legacy event names", async () => {
    const patched = vi.fn();
    server.use(
      http.patch(`${endpoint}/dest-1`, async ({ request }) => {
        const data = await request.json();
        patched(data);
        return HttpResponse.json({ ...stored, ...(data as object) });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksSection slug="studio" />);
    expect(await screen.findByText("example.com")).toBeVisible();
    expect(document.body.innerHTML).not.toContain("private-token");
    await openActions(user);
    await user.click(screen.getByRole("menuitem", { name: /edit/i }));
    expect(screen.getByLabelText(/signing secret/i)).toHaveValue("");
    expect(screen.getByLabelText(/webhook url/i)).toHaveValue("");
    expect(document.body.innerHTML).not.toContain("private-token");
    await user.click(await screen.findByRole("checkbox", { name: /approval requested/i }));
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() =>
      expect(patched).toHaveBeenCalledWith({
        events: ["card.created", "execution.completed", "approval.created"],
      }),
    );
  });

  it("lets the operator restore a legacy selection without overwriting a concurrent rename", async () => {
    const patched = vi.fn();
    server.use(
      http.patch(`${endpoint}/dest-1`, async ({ request }) => {
        patched(await request.json());
        return HttpResponse.json(stored);
      }),
    );
    const client = createTestQueryClient();
    const user = userEvent.setup();
    renderWithProviders(<WebhooksSection slug="studio" />, { queryClient: client });
    await openActions(user);
    await user.click(screen.getByRole("menuitem", { name: /edit/i }));
    const legacy = () => screen.getByRole("checkbox", { name: "card.created" });
    await user.click(legacy());
    expect(legacy()).not.toBeChecked();
    await user.click(legacy());
    server.use(http.get(endpoint, () => HttpResponse.json([{ ...stored, name: "Renamed elsewhere" }])));
    await act(() => client.invalidateQueries({ queryKey: webhookKeys.list("studio") }));
    await user.click(await screen.findByRole("checkbox", { name: /approval requested/i }));
    await user.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() =>
      expect(patched).toHaveBeenCalledWith({
        events: expect.arrayContaining([...stored.events, "approval.created"]),
      }),
    );
  });

  it("sends a test to a paused destination and shows only the HTTP result", async () => {
    server.use(
      http.get(endpoint, () => HttpResponse.json([{ ...stored, is_active: false, failure_count: 2 }])),
      http.post(`${endpoint}/dest-1/test`, () =>
        HttpResponse.json({ delivered: false, status_code: 403, body: "sensitive remote response" }),
      ),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksSection slug="studio" />);
    expect(await screen.findByText("Paused")).toBeVisible();
    expect(screen.getByText(/no workspace events delivered yet/i)).toBeVisible();
    await user.click(screen.getByRole("button", { name: /send test/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/403/);
    expect(screen.queryByText(/sensitive remote response/)).not.toBeInTheDocument();
    expect(screen.getByText(/2 consecutive failures/)).toBeVisible();
  });

  it("pauses an active webhook and confirms deletion before sending the request", async () => {
    let active = true;
    const remove = vi.fn();
    server.use(
      http.get(endpoint, () => HttpResponse.json([{ ...stored, is_active: active }])),
      http.patch(`${endpoint}/dest-1`, async ({ request }) => {
        const data = (await request.json()) as { is_active: boolean };
        active = data.is_active;
        return HttpResponse.json({ ...stored, is_active: active });
      }),
      http.delete(`${endpoint}/dest-1`, () => {
        remove();
        return new HttpResponse(null, { status: 204 });
      }),
    );
    const user = userEvent.setup();
    renderWithProviders(<WebhooksSection slug="studio" />);
    await openActions(user);
    await user.click(screen.getByRole("menuitem", { name: /pause/i }));
    expect(await screen.findByText("Paused")).toBeVisible();
    await openActions(user);
    await user.click(screen.getByRole("menuitem", { name: /delete/i }));
    const dialog = screen.getByRole("dialog");
    expect(dialog).toHaveTextContent("Build alerts");
    expect(remove).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: /delete/i }));
    await waitFor(() => expect(remove).toHaveBeenCalledOnce());
  });
});
