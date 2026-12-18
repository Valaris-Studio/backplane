// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { beforeEach, describe, it, expect, vi } from "vitest";
import { act, renderWithProviders, screen, userEvent, within } from "@/test/test-utils";

vi.mock("@/features/kanban/api/use-boards", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useBoard: () => ({ data: { id: "board-1", is_frozen: false, has_definition: true } }),
}));
// One stable object: the editor re-seeds its fields whenever the definition's identity changes.
const DEFINITION = {
  id: "def-1",
  board_id: "board-1",
  workspace_id: "ws-1",
  scope: "<p>Ship the reading view.</p>",
  content: {
    objectives: [{ text: "Read notes on paper", priority: "high" }],
    exclusions: [],
    milestones: [],
    tech_stack: [],
    stakeholders: [],
    constraints: [],
    decisions: [],
    references: [],
    custom_fields: [],
    _overflow: {},
  },
  updated_by: "u1",
  created_at: "2026-01-01T00:00:00Z",
  updated_at: "2026-01-02T00:00:00Z",
};
const useDefinitionMock = vi.hoisted(() => vi.fn());
vi.mock("@/features/definitions/api/use-definitions", () => ({
  useDefinition: (...args: unknown[]) => useDefinitionMock(...args),
  useUpsertDefinition: () => ({ mutate: vi.fn(), isPending: false }),
}));
// One stable result object: a fresh `data` per render would re-seed the form forever.
const LOADED = { data: DEFINITION, isLoading: false };
beforeEach(() => {
  useDefinitionMock.mockReturnValue(LOADED);
});
vi.mock("@/features/members/api/use-members", () => ({
  useMembers: () => ({ data: [{ user_id: "u1", name: "Ada Lovelace", email: "ada@example.com" }] }),
}));
vi.mock("@/features/channels/api/use-channels", () => ({ useChannels: () => ({ data: [] }) }));
vi.mock("react-router-dom", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useParams: () => ({ slug: "acme", boardId: "board-1" }),
}));
vi.mock("@/components/shared/RichTextEditor", () => ({
  RichTextEditor: ({ content }: { content: string }) => <textarea data-testid="rte" defaultValue={content} />,
}));

import { DefinitionEditor } from "../DefinitionEditor";

const paper = () => document.querySelector("article.bg-paper") as HTMLElement;

describe("DefinitionEditor on paper", () => {
  it("sets the definition on the reading paper, with the scope written in the prose voice", () => {
    renderWithProviders(<DefinitionEditor />);

    const scope = screen.getByTestId("rte");
    expect(paper().contains(scope)).toBe(true);
    expect(scope.closest(".signal-prose")).not.toBeNull();
    expect(within(paper()).getByDisplayValue("Read notes on paper")).toBeInTheDocument();
  });

  it("titles each section in the display voice and collapses it from a real button", async () => {
    const user = userEvent.setup();
    renderWithProviders(<DefinitionEditor />);

    const toggle = screen.getByRole("button", { name: "Objectives" });
    expect(toggle).toHaveAttribute("aria-expanded", "true");
    expect(toggle.closest("h2")).not.toBeNull();
    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByDisplayValue("Read notes on paper")).not.toBeInTheDocument();
  });

  it("keeps who last saved it and the second Save beside the paper", () => {
    renderWithProviders(<DefinitionEditor />);

    const margin = document.querySelector("aside") as HTMLElement;
    expect(margin).toHaveTextContent(/Updated .+ by Ada Lovelace/);
    expect(within(margin).getByRole("button", { name: /^save$/i })).toBeInTheDocument();
  });

  it("names the fields help after the help it opens, not after the page", () => {
    renderWithProviders(<DefinitionEditor />);
    expect(screen.getByRole("button", { name: "About the definition's fields", hidden: true })).toHaveAttribute("aria-haspopup", "dialog");
  });

  it("holds the definition's place while loading and says what is loading after two seconds", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      useDefinitionMock.mockReturnValue({ data: undefined, isLoading: true });
      renderWithProviders(<DefinitionEditor />);
      expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
      await act(async () => {
        vi.advanceTimersByTime(2000);
      });
      expect(screen.getByText("Loading the definition…")).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says the definition did not load, with Retry, instead of offering an empty one to overwrite it", async () => {
    const refetch = vi.fn();
    useDefinitionMock.mockReturnValue({ data: undefined, isLoading: false, isError: true, isFetching: false, refetch });
    renderWithProviders(<DefinitionEditor />);

    const failure = screen.getByRole("alert");
    expect(within(failure).getByRole("heading", { level: 2, name: "The definition did not load" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^save$/i })).not.toBeInTheDocument();
    await userEvent.setup().click(within(failure).getByRole("button", { name: "Try again" }));
    expect(refetch).toHaveBeenCalled();
  });

  it("names the item each remove control removes", () => {
    renderWithProviders(<DefinitionEditor />);

    expect(screen.getByRole("button", { name: "Remove Read notes on paper" })).toBeInTheDocument();
  });
});
