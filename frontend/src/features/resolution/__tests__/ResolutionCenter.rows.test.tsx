// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, expect, it, vi } from "vitest";
import { MAIN_CONTENT_ID } from "@/components/layout/main-content-id";
import { playPlaneArrival } from "@/components/signal";
import { api } from "@/lib/api";
import { formatExactDateTime, formatShortDate, formatWhen } from "@/lib/format";
import { renderWithProviders, screen, userEvent, waitFor, within } from "@/test/test-utils";
import type { Decision, QuestionSection, Watch } from "../api";
import { DecisionQueue } from "../DecisionQueue";
import { DecisionRow } from "../DecisionRow";
import { ResolutionDraftContext, ResolutionDrafts } from "../drafts";
import { PrivateWatches, SharedApprovals } from "../PersonalSections";
import { ResolutionCenter } from "../ResolutionCenter";

vi.mock("@/components/signal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/components/signal")>()),
  playPlaneArrival: vi.fn(),
}));

afterEach(() => vi.restoreAllMocks());

const fromAlex: Decision = {
  id: "request",
  workspace: "team",
  board_id: "board",
  board_frozen: false,
  source_id: "card",
  source_type: "card",
  source_title: "Release dates",
  sender_id: "alex",
  responder_id: "ana",
  sender_name: "Alex",
  responder_name: "Ana",
  question: "Do we release on Friday?",
  sent_at: "2026-12-10T10:30:00Z",
};

function complete(items: unknown[]) {
  return { status: "complete", items, total: items.length };
}

function renderQueue(owner: string, section: QuestionSection, items: Decision[]) {
  vi.spyOn(api, "get").mockResolvedValue({ data: { [section]: complete(items) } });
  renderWithProviders(
    <ResolutionDraftContext.Provider value={new ResolutionDrafts()}>
      <DecisionQueue owner={owner} workspace="" section={section} workspaceNames={new Map([["team", "Project team"]])} />
    </ResolutionDraftContext.Provider>,
  );
}

async function rowOf(question: string) {
  const link = await screen.findByRole("link", { name: question });
  return { link, row: within(link.closest("li")!) };
}

describe("the resolution center page", () => {
  it("sits under the global bar with one page title and keeps the way home", async () => {
    vi.spyOn(api, "get").mockImplementation(async (url) => {
      if (url === "/me") return { data: { id: "ana", name: "Ana", decision_requests_available: true } };
      if (url === "/workspaces") return { data: [{ id: "team", slug: "team", name: "Project team" }] };
      return { data: { questions: complete([]), sent_questions: complete([]), paused_questions: complete([]) } };
    });
    renderWithProviders(<ResolutionCenter />, { routerProps: { initialEntries: ["/-/resolution-center"] } });

    expect(await screen.findByRole("heading", { level: 1, name: "Resolution center" })).toBeVisible();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
    expect(screen.getByRole("link", { name: "Backplane" })).toHaveAttribute("href", "/");
    expect(screen.getByRole("main")).toContainElement(screen.getByRole("heading", { level: 1 }));
    // The skip link's target: it takes focus without a Tab stop or a ring around the page.
    expect(screen.getByRole("main")).toHaveAttribute("id", MAIN_CONTENT_ID);
    expect(screen.getByRole("main")).toHaveAttribute("tabindex", "-1");
    expect(screen.getByRole("main")).toHaveClass("focus:outline-none");
    expect(await screen.findByText("No decisions need your answer")).toBeVisible();
  });

  // jsdom does not move focus on fragment navigation; browsers do when the target takes focus
  // (tabindex -1). So this pins that contract: the skip link names the heading, and the heading can be focused.
  it("points the skip link at my requests' heading, which can take focus", async () => {
    vi.spyOn(api, "get").mockImplementation(async (url) => {
      if (url === "/me") return { data: { id: "alex", name: "Alex", decision_requests_available: true } };
      if (url === "/workspaces") return { data: [{ id: "team", slug: "team", name: "Project team" }] };
      return {
        data: { questions: complete([]), sent_questions: complete([{ ...fromAlex, sender_id: "alex" }]), paused_questions: complete([]) },
      };
    });
    renderWithProviders(<ResolutionCenter />, { routerProps: { initialEntries: ["/-/resolution-center"] } });
    await screen.findByRole("link", { name: fromAlex.question });
    const skip = screen.getByRole("link", { name: "Skip to my requests" }) as HTMLAnchorElement;
    const heading = screen.getByRole("heading", { name: "Requested by me" });

    expect(document.getElementById(skip.hash.slice(1))).toBe(heading);
    expect(heading).toHaveAttribute("tabindex", "-1");
    heading.focus();
    expect(heading).toHaveFocus();
  });
});

describe("a decision row", () => {
  it("shows the title, the question in the reading voice, who asked, where, when and that it waits on me", async () => {
    renderQueue("ana", "questions", [fromAlex]);
    const { link, row } = await rowOf(fromAlex.question);

    expect(link).toHaveAttribute("href", expect.stringContaining("question=request"));
    expect(link).toHaveClass("font-prose");
    expect(row.getByText("Release dates")).toBeVisible();
    expect(row.getByText("From Alex")).toBeVisible();
    expect(row.getByText("Project team")).toBeVisible();
    expect(row.getByText("Waiting for your decision").closest("[data-status]")).toHaveAttribute(
      "data-status",
      "waiting",
    );
    expect(link.closest("li")!.querySelector("time")).toHaveAttribute("dateTime", fromAlex.sent_at);
  });

  it("keeps the way to the source beside the row, named after it", async () => {
    renderQueue("ana", "questions", [fromAlex]);
    const { link, row } = await rowOf(fromAlex.question);
    const source = row.getByRole("link", { name: "Open card: Release dates" });

    expect(source).toHaveAttribute("href", "/team/boards/board/kanban?card=card");
    expect(link).not.toContainElement(source);
    // A finger reaches it on its own: 44px tall with a coarse pointer (ruling 29.6).
    expect(source).toHaveClass("pointer-coarse:min-h-[44px]");
  });

  it("says a request I sent has no answer yet, without colouring it", async () => {
    renderQueue("alex", "sent_questions", [{ ...fromAlex, can_resolve: true }]);
    const { row } = await rowOf(fromAlex.question);

    expect(row.getByText("To Ana")).toBeVisible();
    expect(row.getByText("No answer yet").closest("[data-status]")).toHaveAttribute("data-status", "idle");
  });

  it("says a request on a frozen board is paused", async () => {
    renderQueue("ana", "paused_questions", [{ ...fromAlex, board_frozen: true }]);
    const { row } = await rowOf(fromAlex.question);

    expect(row.getByText("Responses are paused while this board is frozen.").closest("[data-status]")).toHaveAttribute(
      "data-status",
      "idle",
    );
  });

  it("says when with the product's one form, and gives every row its exact moment in words", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-11T12:00:00Z"));
    try {
      renderQueue("ana", "questions", [
        { ...fromAlex, sent_at: "2026-12-11T11:30:00Z" },
        { ...fromAlex, id: "older", question: "Do we keep the old date?", sent_at: "2026-01-15T10:30:00Z" },
      ]);
      const recent = (await rowOf(fromAlex.question)).link.closest("li")!.querySelector("time")!;
      const older = (await rowOf("Do we keep the old date?")).link.closest("li")!.querySelector("time")!;

      expect(recent.querySelector("[aria-hidden='true']")).toHaveTextContent(formatWhen("2026-12-11T11:30:00Z"));
      expect(older.querySelector("[aria-hidden='true']")).toHaveTextContent(formatWhen("2026-01-15T10:30:00Z"));
      expect(older.querySelector("[aria-hidden='true']")).toHaveTextContent(formatShortDate("2026-01-15T10:30:00Z"));
      for (const time of [recent, older]) {
        expect(time.querySelector(".sr-only")).toHaveTextContent(formatExactDateTime(time.getAttribute("dateTime")!));
        // Lifted above the question link's row-wide overlay, so hovering the time shows its exact date.
        expect(time).toHaveClass("relative", "z-10");
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it("marks a closed request done and says who closed it", async () => {
    renderQueue("alex", "question_history", [
      { ...fromAlex, outcome: "answered", answer: "Yes", responded_at: "2026-12-11T09:00:00Z" },
    ]);
    const { row } = await rowOf(fromAlex.question);

    expect(row.getByText("Ana answered").closest("[data-status]")).toHaveAttribute("data-status", "done");
  });
});

describe("a decision, opened", () => {
  function renderDecision(owner: string, item: Decision) {
    renderWithProviders(
      <ResolutionDraftContext.Provider value={new ResolutionDrafts()}>
        <DecisionRow owner={owner} item={item} />
      </ResolutionDraftContext.Provider>,
    );
  }

  it("reads the question and the answer in the reading voice", () => {
    renderDecision("alex", { ...fromAlex, outcome: "answered", answer: "Yes, Friday works." });

    expect(screen.getByText(fromAlex.question).closest(".signal-prose")).not.toBeNull();
    expect(screen.getByText("Yes, Friday works.").closest(".signal-prose")).not.toBeNull();
    expect(screen.getByText("Ana answered").closest("[data-status]")).toHaveAttribute("data-status", "done");
  });

  it("tells the person who must answer that it waits on them", () => {
    renderDecision("ana", fromAlex);

    expect(screen.getByText("Waiting for your decision").closest("[data-status]")).toHaveAttribute(
      "data-status",
      "waiting",
    );
    expect(screen.getByRole("textbox", { name: "Your answer" })).toBeVisible();
  });

  it("flies the plane to the decision's status once it says the person's own answer, and not before", async () => {
    vi.mocked(playPlaneArrival).mockClear();
    let settle: (value: { data: object }) => void = () => {};
    vi.spyOn(api, "post").mockImplementation(() => new Promise((resolve) => (settle = resolve)));
    const decision = (item: Decision) => (
      <ResolutionDraftContext.Provider value={drafts}>
        <DecisionRow owner="ana" item={item} />
      </ResolutionDraftContext.Provider>
    );
    const drafts = new ResolutionDrafts();
    const { rerender } = renderWithProviders(decision(fromAlex));
    const user = userEvent.setup();

    await user.type(screen.getByRole("textbox", { name: "Your answer" }), "Friday works.");
    await user.click(screen.getByRole("button", { name: "Answer" }));
    settle({ data: {} });
    await waitFor(() => expect(screen.getByRole("textbox", { name: "Your answer" })).toHaveValue(""));
    expect(playPlaneArrival).not.toHaveBeenCalled();

    rerender(decision({ ...fromAlex, outcome: "answered", answer: "Friday works." }));

    await waitFor(() => expect(playPlaneArrival).toHaveBeenCalledTimes(1));
    const target = vi.mocked(playPlaneArrival).mock.calls[0]?.[0];
    expect(target).toContainElement(screen.getByText("Ana answered"));
  });

  it("does not fly for an outcome that arrives without the person answering here", () => {
    vi.mocked(playPlaneArrival).mockClear();
    const decision = (item: Decision) => (
      <ResolutionDraftContext.Provider value={drafts}>
        <DecisionRow owner="ana" item={item} />
      </ResolutionDraftContext.Provider>
    );
    const drafts = new ResolutionDrafts();
    const { rerender } = renderWithProviders(decision(fromAlex));

    rerender(decision({ ...fromAlex, outcome: "answered", answer: "Answered elsewhere." }));

    expect(playPlaneArrival).not.toHaveBeenCalled();
  });
});

describe("private watches", () => {
  const watch: Watch = {
    id: "watch",
    notification_id: "delivery",
    source_revision: "r1",
    selection: "Ship the beta on Friday",
    label: "Beta date",
    annotation: "Check with Alex",
    workspace: "team",
    current_title: "Release dates",
    status: "active",
    needs_review: true,
    source: { workspace_id: "team", board_id: "board", entity_type: "card", entity_id: "card" },
  };

  it("names each action after the watch and reads the tracked text in the reading voice", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ data: { watches: complete([watch]) } });
    renderWithProviders(
      <ResolutionDraftContext.Provider value={new ResolutionDrafts()}>
        <PrivateWatches owner="ana" workspace="" visibleWorkspaces={new Set(["team"])} />
      </ResolutionDraftContext.Provider>,
    );

    expect(await screen.findByRole("button", { name: "Edit: Beta date" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Close watch: Beta date" })).toBeVisible();
    expect(screen.getByRole("button", { name: "Delete: Beta date" })).toBeVisible();
    expect(screen.getByText(watch.selection).closest(".signal-prose")).not.toBeNull();
    expect(screen.getByRole("status")).toHaveTextContent("The source changed");
    expect(screen.getByRole("button", { name: "Active" })).toHaveAttribute("aria-pressed", "true");
  });

  it("keeps the watch's workspace and source in view while it is being edited", async () => {
    vi.spyOn(api, "get").mockResolvedValue({ data: { watches: complete([watch]) } });
    renderWithProviders(
      <ResolutionDraftContext.Provider value={new ResolutionDrafts()}>
        <PrivateWatches owner="ana" workspace="" visibleWorkspaces={new Set(["team"])} />
      </ResolutionDraftContext.Provider>,
    );
    await userEvent.setup().click(await screen.findByRole("button", { name: "Edit: Beta date" }));

    expect(screen.getByRole("textbox", { name: "Private label" })).toBeVisible();
    const source = screen.getByRole("link", { name: watch.current_title });
    expect(source).toHaveAttribute("href", expect.stringContaining("card=card"));
    expect(source).toHaveClass("pointer-coarse:min-h-[44px]");
    expect(screen.getByText(watch.workspace)).toBeVisible();
  });
});

describe("shared approvals", () => {
  it("lists each approval as a row that waits on me, with its workspace by name", async () => {
    vi.spyOn(api, "get").mockResolvedValue({
      data: {
        approvals: complete([
          { approval_id: "ap1", workspace: "team", category: "deploy", description: "<p>Deploy the beta</p>" },
        ]),
      },
    });
    renderWithProviders(
      <ResolutionDraftContext.Provider value={new ResolutionDrafts()}>
        <SharedApprovals
          owner="ana"
          workspace=""
          visibleWorkspaces={new Set(["team"])}
          workspaceNames={new Map([["team", "Project team"]])}
        />
      </ResolutionDraftContext.Provider>,
    );
    const link = await screen.findByRole("link", { name: "Deploy the beta" });
    const row = within(link.closest("li")!);

    expect(link).toHaveAttribute("href", "/team/approvals?approval=ap1");
    expect(row.getByText("Project team")).toBeVisible();
    expect(row.getByText("Approval pending").closest("[data-status]")).toHaveAttribute("data-status", "waiting");
  });
});
