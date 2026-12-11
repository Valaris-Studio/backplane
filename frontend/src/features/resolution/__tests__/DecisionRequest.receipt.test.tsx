// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { QueryClient } from "@tanstack/react-query";
import { http, HttpResponse } from "msw";
import { expect, it } from "vitest";
import { server } from "@/test/msw-server";
import {
  renderWithProviders,
  screen,
  userEvent,
  waitFor,
} from "@/test/test-utils";
import { meKeys } from "@/lib/query-keys";
import { RequestDecision } from "../DecisionRequest";
import { decisionLink } from "../api";

const source = {
  slug: "lab",
  board: "board",
  kind: "card" as const,
  id: "card",
  title: "Planning",
};
const base = "*/api/workspaces/lab/boards/board/decision-requests";
const original = {
  id: "A",
  sender_id: "alex",
  responder_id: "ana",
  source_id: "card",
  source_type: "card",
  workspace: "lab",
  board_id: "board",
  question: "Ship?",
  sender_name: "Alex",
  responder_name: "Ana",
};
const latest = { ...original, id: "B", question: "Which release?" };

for (const result of [
  "original",
  "denied",
  "different source",
  "different requester",
]) {
  it(`uses the exact acknowledged receipt after confirming an older ask: ${result}`, async () => {
    let read = false;
    let releasesRead!: () => void;
    const gate = new Promise<void>((resolve) => {
      releasesRead = resolve;
    });
    server.use(
      http.get(base, () => HttpResponse.json({ items: [latest] })),
      http.get("*/api/workspaces/lab/members", () =>
        HttpResponse.json([
          { user_id: "ana", name: "Ana", email: "ana@example.test" },
        ]),
      ),
      http.post(base + "/previews", () =>
        HttpResponse.json({
          id: "preview",
          question: "Ship?",
          source_title: "Planning",
          responder_id: "ana",
        }),
      ),
      http.post(base + "/previews/preview/confirm", () =>
        HttpResponse.json({ id: "A" }, { status: 201 }),
      ),
      http.get(base + "/A", async () => {
        read = true;
        await gate;
        if (result === "denied") return HttpResponse.json({}, { status: 404 });
        const changes =
          result === "different source"
            ? { source_id: "other-card" }
            : result === "different requester"
              ? { sender_id: "someone-else" }
              : {};
        return HttpResponse.json({ ...original, ...changes });
      }),
    );
    const queryClient = new QueryClient();
    queryClient.setQueryData(meKeys.me(), {
      id: "alex",
      decision_requests_available: true,
    });
    const user = userEvent.setup();
    const editor = renderWithProviders(<RequestDecision source={source} />, {
      queryClient,
    });
    const receipt = () => screen.queryByRole("link", { name: "View request" });
    await waitFor(() =>
      expect(receipt()).toHaveAttribute(
        "href",
        decisionLink("lab", "board", "B"),
      ),
    );
    await user.click(
      screen.getByRole("button", { name: "Request a decision" }),
    );
    await user.type(screen.getByLabelText("Question"), "Ship?");
    await user.selectOptions(screen.getByLabelText("Responder"), "ana");
    const send = screen.getByRole("button", { name: "Send request" });
    await waitFor(() => expect(send).toBeEnabled());
    await user.click(send);
    try {
      await waitFor(() => expect(read).toBe(true));
      expect(receipt()).toBeNull();
    } finally {
      releasesRead();
    }
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    if (result === "original") {
      await waitFor(() =>
        expect(receipt()).toHaveAttribute(
          "href",
          decisionLink("lab", "board", "A"),
        ),
      );
    } else {
      expect(receipt()).toBeNull();
    }
    editor.unmount();
    renderWithProviders(<RequestDecision source={source} />, { queryClient });
    await waitFor(() =>
      expect(receipt()).toHaveAttribute(
        "href",
        decisionLink("lab", "board", "B"),
      ),
    );
  });
}
