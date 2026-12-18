// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { act } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api-error";
import { api } from "@/lib/api";
import { renderWithProviders, screen, userEvent } from "@/test/test-utils";
import { PageStatus } from "../CenterPage";
import { DecisionQueue } from "../DecisionQueue";
import { ResolutionDraftContext, ResolutionDrafts } from "../drafts";
import { PrivateWatches, SharedApprovals } from "../PersonalSections";
import { SourceDecisionList } from "../SourceDecisionHistory";
import type { QuestionSection } from "../api";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const empty = { status: "complete", items: [], total: 0 };

function withDrafts(node: React.ReactNode) {
  return <ResolutionDraftContext.Provider value={new ResolutionDrafts()}>{node}</ResolutionDraftContext.Provider>;
}

describe("the resolution center's states, in the product's one shape", () => {
  it("holds still placeholders while loading and says what is loading after two seconds", () => {
    vi.useFakeTimers();
    renderWithProviders(<PageStatus loading />);

    expect(document.querySelector("[aria-busy='true']")).not.toBeNull();
    expect(screen.getByRole("status")).toBeEmptyDOMElement();
    act(() => vi.advanceTimersByTime(2000));
    expect(screen.getByRole("status")).toHaveTextContent("Loading the resolution center…");
  });

  it("names a failed read in a heading, says what to do, and offers to try again", async () => {
    const retry = vi.fn();
    renderWithProviders(<PageStatus loading={false} error={new ApiError("down", 503)} onRetry={retry} />);
    const alert = screen.getByRole("alert");

    expect(alert).toContainElement(screen.getByRole("heading", { level: 3, name: "This didn't load" }));
    expect(alert).toHaveTextContent("Couldn't load this information. Try again.");
    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    expect(retry).toHaveBeenCalledOnce();
  });

  it("says when something is out of reach without raising an alert", () => {
    renderWithProviders(<PageStatus loading={false} denied headingLevel={2} />);

    expect(screen.getByRole("heading", { level: 2, name: "No access" })).toBeVisible();
    expect(screen.getByText("This information is no longer available or you don’t have access.")).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("says when shared questions are not available yet", () => {
    renderWithProviders(<PageStatus loading={false} unsupported />);

    expect(screen.getByRole("heading", { level: 3, name: "Not available yet" })).toBeVisible();
  });

  it.each([
    ["questions", "No decisions need your answer", "When someone asks you to decide"],
    ["sent_questions", "No requests sent in this scope", "Ask for a decision from a card or a note"],
    ["question_history", "No closed decisions in this scope", "Answered and closed requests"],
  ] as const)("names an empty %s list in a heading and says what would fill it", async (section, title, body) => {
    vi.spyOn(api, "get").mockResolvedValue({ data: { [section]: empty } });
    renderWithProviders(
      withDrafts(<DecisionQueue owner="ana" workspace="" section={section as QuestionSection} workspaceNames={new Map()} />),
    );

    expect(await screen.findByRole("heading", { level: 3, name: title })).toBeVisible();
    expect(screen.getByText(new RegExp(body))).toBeVisible();
  });

  it("names empty watches and approvals the same way", async () => {
    vi.spyOn(api, "get").mockImplementation(async (url) =>
      String(url).includes("approval") || String(url).includes("section=approvals")
        ? { data: { approvals: empty } }
        : { data: { watches: empty, approvals: empty } },
    );
    renderWithProviders(
      withDrafts(
        <>
          <PrivateWatches owner="ana" workspace="" visibleWorkspaces={new Set(["team"])} />
          <SharedApprovals owner="ana" workspace="" visibleWorkspaces={new Set(["team"])} workspaceNames={new Map()} />
        </>,
      ),
    );

    expect(await screen.findByRole("heading", { level: 3, name: "No active watches" })).toBeVisible();
    expect(await screen.findByRole("heading", { level: 3, name: "No pending approvals you can decide" })).toBeVisible();
  });
});

describe("a source's requests, in the same shapes", () => {
  const source = { slug: "team", board: "board", kind: "card" as const, id: "card", title: "Planning" };

  it("holds placeholders while the requests load", () => {
    vi.spyOn(api, "get").mockReturnValue(new Promise(() => {}));
    renderWithProviders(<SourceDecisionList source={source} owner="ana" />);

    expect(document.querySelector("[aria-busy='true'] [aria-hidden='true']")).not.toBeNull();
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("says when the requests are out of reach", async () => {
    vi.spyOn(api, "get").mockRejectedValue(new ApiError("gone", 403));
    renderWithProviders(<SourceDecisionList source={source} owner="ana" />);

    expect(await screen.findByRole("heading", { level: 3, name: "No access" })).toBeVisible();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("names a failed read and keeps its named retry", async () => {
    const get = vi.spyOn(api, "get").mockRejectedValue(new ApiError("down", 503));
    renderWithProviders(<SourceDecisionList source={source} owner="ana" />);

    expect(await screen.findByRole("heading", { level: 3, name: "This didn't load" })).toBeVisible();
    const calls = get.mock.calls.length;
    await userEvent.setup().click(screen.getByRole("button", { name: "Try loading requests again" }));
    expect(get.mock.calls.length).toBeGreaterThan(calls);
  });
});
