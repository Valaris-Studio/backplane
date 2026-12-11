// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { QueryClient } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { meKeys, resolutionKeys } from "@/lib/query-keys";
import { server } from "@/test/msw-server";
import {
  act,
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
} from "@/test/test-utils";
import { RequestDecision } from "../DecisionRequest";
import { decisionLink, decisionPath } from "../api";

it.each([
  ["card", "board"],
  ["note", "board"],
  ["note", null],
] as const)(
  "opens every permitted %s receipt in scope %s, including a later page",
  async (kind, board) => {
    const source = {
      slug: "team",
      board,
      kind,
      id: "origin",
      title: "Planning",
    };
    const base = "*/api" + decisionPath("team", board);
    const row = {
      workspace: "team",
      source_scope: board ? "board" : "workspace",
      board_id: board,
      source_type: kind,
      source_id: "origin",
      sender_id: "alex",
      responder_id: "ana",
      sender_name: "Alex",
      responder_name: "Ana",
      sent_at: "2026-12-07T10:00:00Z",
    };
    const client = new QueryClient();
    const profile = {
      id: "alex",
      decision_requests_available: true,
      workspace_note_decision_requests_available: false,
    };
    client.setQueryData(meKeys.me(), profile);
    let viewer = "alex";
    let allowed = true;
    let reads = 0;
    server.use(
      http.get(base, ({ request }) => {
        reads++;
        const params = new URL(request.url).searchParams;
        if (!allowed) return HttpResponse.json({}, { status: 403 });
        if (viewer !== "alex") return HttpResponse.json({ items: [] });
        if (
          params.get("source_id") !== "origin" ||
          params.get("source_type") !== kind
        )
          return HttpResponse.json({}, { status: 400 });
        if (params.get("cursor") === "more")
          return HttpResponse.json({
            items: [{ ...row, id: "old", question: "Old receipt?" }],
          });
        return HttpResponse.json({
          items: [
            { ...row, id: "new", question: "Latest receipt?" },
            {
              ...row,
              id: "other",
              question: "Private question?",
              sender_id: "b",
              responder_id: "c",
            },
          ],
          next_cursor: "more",
        });
      }),
    );
    renderWithProviders(<RequestDecision source={source} disabled />, {
      queryClient: client,
    });
    const user = userEvent.setup();
    const trigger = await screen.findByRole("button", {
      name: "View requests",
    });
    expect(screen.queryByRole("link", { name: "View request" })).toBeNull();
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(
      await screen.findByRole("link", { name: /Latest receipt/ }),
    ).toHaveAttribute("href", decisionLink("team", board, "new"));
    expect(screen.queryByText("Private question?")).toBeNull();
    await user.click(
      screen.getByRole("button", { name: "Load older requests" }),
    );
    expect(
      await screen.findByRole("link", { name: /Old receipt/ }),
    ).toHaveAttribute("href", decisionLink("team", board, "old"));
    allowed = false;
    await act(async () => {
      await client.invalidateQueries({
        queryKey: resolutionKeys.owner("alex"),
      });
    });
    await waitFor(() => expect(screen.queryByText("Old receipt?")).toBeNull());
    expect(screen.queryByText("Latest receipt?")).toBeNull();
    expect(screen.queryByRole("button", { name: "View requests" })).toBeNull();
    allowed = true;
    await act(async () => {
      await client.invalidateQueries({
        queryKey: resolutionKeys.owner("alex"),
      });
    });
    await user.click(
      await screen.findByRole("button", { name: "View requests" }),
    );
    expect(await screen.findByText("Latest receipt?")).toBeInTheDocument();
    const before = reads;
    viewer = "ben";
    act(() => {
      client.setQueryData(meKeys.me(), { ...profile, id: viewer });
    });
    await waitFor(() => expect(reads).toBeGreaterThan(before));
    expect(screen.queryByText("Latest receipt?")).toBeNull();
    expect(screen.queryByRole("button", { name: "View requests" })).toBeNull();
    expect(screen.queryByRole("link", { name: "View request" })).toBeNull();
  },
);

it("revalidates the list before opening and clears earlier pages after the source disappears", async () => {
  const source = {
    slug: "team",
    board: "board",
    kind: "note" as const,
    id: "origin",
    title: "Planning",
  };
  const client = new QueryClient();
  client.setQueryData(meKeys.me(), {
    id: "alex",
    decision_requests_available: true,
  });
  const row = {
    workspace: "team",
    board_id: "board",
    source_type: "note",
    source_id: "origin",
    sender_id: "alex",
    responder_id: "ana",
    id: "new",
    question: "Sensitive receipt?",
  };
  let live = true;
  let reads = 0;
  let finish!: () => void;
  const gate = new Promise<void>((resolve) => {
    finish = resolve;
  });
  server.use(
    http.get("*/api" + decisionPath("team", "board"), async ({ request }) => {
      reads++;
      if (reads === 2) await gate;
      if (!live || new URL(request.url).searchParams.has("cursor"))
        return HttpResponse.json({ items: [] });
      return HttpResponse.json({ items: [row], next_cursor: "more" });
    }),
  );
  renderWithProviders(<RequestDecision source={source} disabled />, {
    queryClient: client,
  });
  const user = userEvent.setup();
  await user.click(
    await screen.findByRole("button", { name: "View requests" }),
  );
  try {
    expect(screen.queryByText("Sensitive receipt?")).toBeNull();
    await waitFor(() => expect(reads).toBe(2));
  } finally {
    finish();
  }
  expect(await screen.findByText("Sensitive receipt?")).toBeInTheDocument();
  live = false;
  await user.click(screen.getByRole("button", { name: "Load older requests" }));
  await waitFor(() =>
    expect(screen.queryByText("Sensitive receipt?")).toBeNull(),
  );
  await waitFor(() =>
    expect(screen.queryByRole("button", { name: "View requests" })).toBeNull(),
  );
});
