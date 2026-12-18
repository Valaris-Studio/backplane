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

const source = {
  slug: "lab",
  board: "board",
  kind: "note" as const,
  id: "note",
  title: "Plan",
};
const base = "*/api/workspaces/lab/boards/board/decision-requests";
const button = (name: string) => screen.getByRole("button", { name });
const send = () => button("Send request");
const question = () => screen.getByLabelText("Question");

async function rejectSend(errorCode = "decision_limit_reached") {
  const previews: unknown[] = [];
  const cancelled: string[] = [];
  let confirmations = 0;
  server.use(
    http.get(base, () => HttpResponse.json({ items: [] })),
    http.get("*/api/workspaces/lab/members", () =>
      HttpResponse.json([
        { user_id: "ana", name: "Ana", email: "ana@example.test" },
      ]),
    ),
    http.post(base + "/previews", async ({ request }) => {
      const data = (await request.json()) as Record<string, string>;
      previews.push(data);
      return HttpResponse.json({
        ...data,
        id: String(previews.length),
        source_title: "Plan",
      });
    }),
    http.delete(base + "/previews/:id", ({ params }) => {
      cancelled.push(String(params.id));
      return new HttpResponse(null, { status: 204 });
    }),
    http.post(base + "/previews/:id/confirm", () => {
      confirmations++;
      return HttpResponse.json({ error_code: errorCode }, { status: 429 });
    }),
  );
  const queryClient = new QueryClient();
  queryClient.setQueryData(meKeys.me(), {
    id: "alex",
    decision_requests_available: true,
  });
  const user = userEvent.setup();
  const view = renderWithProviders(<RequestDecision source={source} />, {
    queryClient,
  });
  await user.click(button("Request a decision"));
  await user.type(question(), "Ready?");
  await user.click(screen.getByLabelText("Responder"));
  await user.click(await screen.findByRole("option", { name: /Ana/ }));
  await waitFor(() => expect(send()).toBeEnabled());
  await user.click(send());
  const alert = await screen.findByRole("alert");
  return {
    alert,
    user,
    previews,
    cancelled,
    view,
    queryClient,
    confirmations: () => confirmations,
  };
}

it("keeps a refused draft only on request and previews it afresh without resending", async () => {
  const { user, alert, previews, cancelled, confirmations } =
    await rejectSend();
  expect(alert).toHaveTextContent("shared across projects");
  expect(question()).toHaveValue("Ready?");
  await user.click(button("Keep draft and close"));
  await user.click(
    await screen.findByRole("button", { name: "Resume decision draft" }),
  );
  expect(question()).toHaveValue("Ready?");
  await waitFor(() => expect(screen.getByLabelText("Responder")).toHaveTextContent("Ana"));
  expect(screen.queryByRole("alert")).toBeNull();
  await waitFor(() => expect(send()).toBeEnabled());
  expect(cancelled).toEqual(["1"]);
  expect(previews).toHaveLength(2);
  expect(previews[1]).toEqual(previews[0]);
  expect(previews[1]).not.toHaveProperty("selection");
  expect(confirmations()).toBe(1);
  await user.click(button("Discard draft"));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  await user.click(button("Request a decision"));
  expect(question()).toHaveValue("");
  expect(confirmations()).toBe(1);
});

it("clears the refusal on edit and drops the draft on loss of source access", async () => {
  const { user, queryClient } = await rejectSend();
  await user.type(question(), " Updated");
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  await user.click(button("Keep draft and close"));
  await screen.findByRole("button", { name: "Resume decision draft" });
  server.use(http.get(base, () => new HttpResponse(null, { status: 403 })));
  await queryClient.refetchQueries({ type: "active" });
  await waitFor(() =>
    expect(screen.queryByText("Resume decision draft")).toBeNull(),
  );
  server.use(http.get(base, () => HttpResponse.json({ items: [] })));
  await queryClient.refetchQueries({ type: "active" });
  await user.click(
    await screen.findByRole("button", { name: "Request a decision" }),
  );
  expect(question()).toHaveValue("");
});

it("does not misidentify an unrelated 429 as a decision delivery refusal", async () => {
  const { alert, confirmations } = await rejectSend("rate_limited");
  expect(alert).toHaveTextContent("Review the request and try again.");
  expect(confirmations()).toBe(1);
});

it.each(["account", "source"])(
  "never resumes a draft across a change of %s",
  async (boundary) => {
    const { user, queryClient, view, confirmations } = await rejectSend();
    await user.keyboard("{Escape}");
    await screen.findByRole("button", { name: "Resume decision draft" });
    if (boundary === "account") {
      queryClient.setQueryData(meKeys.me(), {
        id: "other",
        decision_requests_available: true,
      });
    } else {
      view.rerender(
        <RequestDecision source={{ ...source, id: "another-note" }} />,
      );
    }
    await user.click(
      await screen.findByRole("button", { name: "Request a decision" }),
    );
    expect(question()).toHaveValue("");
    expect(screen.getByLabelText("Responder")).toHaveTextContent("Choose a member");
    expect(confirmations()).toBe(1);
  },
);
