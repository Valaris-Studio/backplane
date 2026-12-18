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
  "transient failure",
  "transient then denied",
  "source access lost",
  "different source",
  "different requester",
]) {
  it(`uses the exact acknowledged receipt after confirming an older ask: ${result}`, async () => {
    // The only row may be the just-confirmed ask or a newer distinct request.
    const listed = result === "transient failure" ? original : latest;
    const transient = result.startsWith("transient");
    let reads = 0;
    let listingReads = 0;
    let confirmations = 0;
    let sourceAvailable = true;
    let releasesRead!: () => void;
    const gate = new Promise<void>((resolve) => {
      releasesRead = resolve;
    });
    server.use(
      http.get(base, () => {
        listingReads++;
        if (!sourceAvailable) return HttpResponse.json({}, { status: 403 });
        return HttpResponse.json({ items: [listed] });
      }),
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
      http.post(base + "/previews/preview/confirm", () => {
        confirmations++;
        if (result === "source access lost") sourceAvailable = false;
        return HttpResponse.json({ id: original.id }, { status: 201 });
      }),
      http.get(base + "/A", async () => {
        reads++;
        await gate;
        if (!sourceAvailable || (transient && reads === 1))
          return HttpResponse.json({}, { status: 503 });
        if (result === "transient then denied")
          return HttpResponse.json({}, { status: 403 });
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
        decisionLink("lab", "board", listed.id),
      ),
    );
    await user.click(
      screen.getByRole("button", { name: "Request a decision" }),
    );
    await user.type(screen.getByLabelText("Question"), "Ship?");
    // The product Select: a labelled button named by its label and the value it shows.
    const responder = screen.getByRole("button", { name: "Responder Choose a member" });
    expect(responder).toHaveAttribute("aria-haspopup", "listbox");
    await user.click(responder);
    await user.click(await screen.findByRole("option", { name: "Ana (ana@example.test)" }));
    expect(screen.getByRole("button", { name: "Responder Ana (ana@example.test)" })).toBeInTheDocument();
    const send = screen.getByRole("button", { name: "Send request" });
    await waitFor(() => expect(send).toBeEnabled());
    await user.click(send);
    try {
      await waitFor(() => expect(reads).toBe(1));
      expect(receipt()).toBeNull();
    } finally {
      releasesRead();
    }
    await waitFor(() => expect(queryClient.isFetching()).toBe(0));
    const retryName = { name: "Try loading the sent request again" };
    if (transient) {
      expect(receipt()).toBeNull();
      const previousListingReads = listingReads;
      await user.click(await screen.findByRole("button", retryName));
      await waitFor(() => expect(reads).toBe(2));
      await waitFor(() => expect(queryClient.isFetching()).toBe(0));
      expect(listingReads).toBe(previousListingReads);
      expect(confirmations).toBe(1);
    }
    await waitFor(() =>
      expect(screen.queryByRole("button", retryName)).toBeNull(),
    );
    if (result === "original" || result === "transient failure") {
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
    sourceAvailable = true;
    renderWithProviders(<RequestDecision source={source} />, { queryClient });
    await waitFor(() =>
      expect(receipt()).toHaveAttribute(
        "href",
        decisionLink("lab", "board", listed.id),
      ),
    );
  });
}

it("leads the request button with its question mark, out of the name (comp 02b)", async () => {
  server.use(http.get(base, () => HttpResponse.json({ items: [] })));
  const queryClient = new QueryClient();
  queryClient.setQueryData(meKeys.me(), {
    id: "alex",
    decision_requests_available: true,
  });
  renderWithProviders(<RequestDecision source={source} />, { queryClient });
  const button = await screen.findByRole("button", { name: "Request a decision" });
  const icon = button.firstElementChild;
  expect(icon?.tagName.toLowerCase()).toBe("svg");
  expect(icon).toHaveAttribute("aria-hidden", "true");
  expect(icon?.getAttribute("class")).toMatch(/lucide-message-circle-question/);
});
