// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { http, HttpResponse } from "msw";
import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/lib/api";
import { server } from "@/test/msw-server";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { decisionPath, type Decision } from "../api";
import { DecisionQueue } from "../DecisionQueue";
import { DecisionRow } from "../DecisionRow";
import { ResolutionDraftContext, ResolutionDrafts } from "../drafts";
import { SourceDecisionList } from "../SourceDecisionHistory";

afterEach(() => vi.restoreAllMocks());

const VIA = "Claude (remote MCP)";
const fromAlex: Decision = {
  id: "person",
  workspace: "team",
  board_id: "board",
  board_frozen: false,
  source_id: "card",
  source_type: "card",
  source_title: "Proposal",
  sender_id: "alex",
  responder_id: "ana",
  sender_name: "Alex",
  responder_name: "Ana",
  question: "Asked in the app?",
  sent_at: "2026-12-10T10:30:00Z",
};
const byAlexsAgent: Decision = {
  ...fromAlex,
  id: "agent",
  question: "Asked by an agent?",
  origin: "agent",
  requested_via: VIA,
};
const alexAskedHimself: Decision = {
  ...byAlexsAgent,
  id: "self",
  question: "Asked of the sender?",
  responder_id: "alex",
  responder_name: "Alex",
};

// The sender line ends with " ·" before the source link.
const senderLine = (expected: string) => (content: string) => content === `${expected} ·`;

function renderRow(owner: string, item: Decision) {
  return renderWithProviders(
    <ResolutionDraftContext.Provider value={new ResolutionDrafts()}>
      <DecisionRow owner={owner} item={item} />
    </ResolutionDraftContext.Provider>,
  );
}

describe("who asked, on the decision itself", () => {
  it.each([
    ["ana", byAlexsAgent, "Asked by Alex's agent via Claude (remote MCP), for Ana"],
    ["ana", { ...byAlexsAgent, requested_via: null }, "Asked by Alex's agent, for Ana"],
    ["ana", { ...byAlexsAgent, requested_via: undefined }, "Asked by Alex's agent, for Ana"],
    ["ana", { ...byAlexsAgent, requested_via: " " }, "Asked by Alex's agent, for Ana"],
    ["alex", byAlexsAgent, "Your agent asked Ana via Claude (remote MCP)"],
    ["alex", { ...byAlexsAgent, requested_via: null }, "Your agent asked Ana"],
    ["alex", alexAskedHimself, "Your agent asked you via Claude (remote MCP)"],
    ["alex", { ...alexAskedHimself, requested_via: null }, "Your agent asked you"],
    ["ana", fromAlex, "Alex asked Ana"],
    ["ana", { ...fromAlex, origin: "person", requested_via: null }, "Alex asked Ana"],
  ] as const)("as %s reads %j", (owner, item, expected) => {
    renderRow(owner, item);

    expect(screen.getByText(senderLine(expected))).toBeVisible();
  });

  it("never shows an agent's request as one the person sent themselves", () => {
    renderRow("ana", byAlexsAgent);

    expect(screen.queryByText(senderLine("Alex asked Ana"))).not.toBeInTheDocument();
  });

  it("lets a person answer what their own agent asked them, in the app", () => {
    renderRow("alex", alexAskedHimself);

    expect(screen.getByText(senderLine("Your agent asked you via Claude (remote MCP)"))).toBeVisible();
    expect(screen.getByRole("button", { name: "Answer" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Decline" })).toBeVisible();
  });
});

describe("who asked, in the resolution center queues", () => {
  function queue(owner: string, section: "questions" | "sent_questions", items: Decision[]) {
    vi.spyOn(api, "get").mockResolvedValue({
      data: { [section]: { status: "complete", items, total: items.length } },
    });
    renderWithProviders(
      <DecisionQueue
        owner={owner}
        workspace="team"
        section={section}
        workspaceNames={new Map([["team", "Project team"]])}
      />,
    );
  }

  const rowOf = async (question: string) =>
    (await screen.findByRole("link", { name: question })).closest("li")!;

  it("says which requests Alex's agent sent, and through what", async () => {
    queue("alex", "sent_questions", [byAlexsAgent, alexAskedHimself, fromAlex]);

    expect(
      within(await rowOf(byAlexsAgent.question)).getByText("Your agent asked Ana via Claude (remote MCP)"),
    ).toBeVisible();
    expect(
      within(await rowOf(alexAskedHimself.question)).getByText("Your agent asked you via Claude (remote MCP)"),
    ).toBeVisible();
    expect(within(await rowOf(fromAlex.question)).getByText("To Ana")).toBeVisible();
    expect(within(await rowOf(byAlexsAgent.question)).queryByText("To Ana")).not.toBeInTheDocument();
  });

  it("tells Ana a request came from Alex's agent, and one from Alex himself", async () => {
    queue("ana", "questions", [byAlexsAgent, { ...fromAlex, origin: "person", requested_via: null }]);

    expect(
      within(await rowOf(byAlexsAgent.question)).getByText(
        "Asked by Alex's agent via Claude (remote MCP), for Ana",
      ),
    ).toBeVisible();
    expect(within(await rowOf(byAlexsAgent.question)).queryByText("From Alex")).not.toBeInTheDocument();
    expect(within(await rowOf(fromAlex.question)).getByText("From Alex")).toBeVisible();
  });
});

describe("who asked, in a source's request history", () => {
  it("names the agent's requests apart from the person's", async () => {
    server.use(
      http.get("*/api" + decisionPath("team", "board"), () =>
        HttpResponse.json({ items: [byAlexsAgent, { ...alexAskedHimself, requested_via: null }, fromAlex] }),
      ),
    );
    renderWithProviders(
      <SourceDecisionList
        owner="alex"
        source={{ slug: "team", board: "board", kind: "card", id: "card", title: "Proposal" }}
      />,
    );

    const row = async (question: string) => (await screen.findByRole("link", { name: new RegExp(question) }));
    expect(within(await row("Asked by an agent")).getByText("Your agent asked Ana via Claude (remote MCP)")).toBeVisible();
    expect(within(await row("Asked of the sender")).getByText("Your agent asked you")).toBeVisible();
    expect(within(await row("Asked in the app")).getByText("To Ana")).toBeVisible();
  });
});
