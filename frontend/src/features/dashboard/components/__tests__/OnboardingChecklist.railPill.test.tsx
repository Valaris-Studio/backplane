// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  renderWithProviders,
  screen,
  waitFor,
  within,
  userEvent,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";

// The done state stays unmistakable, now in words: each row states its step with
// one lamp and one word, and no state is told by a tinted box. Each row carries a
// single control; skip and revisit live in the step's modal.
import { OnboardingChecklist } from "../OnboardingChecklist";

const SLUG = "acme";

const STEP_IDS = ["board", "context", "notes", "members", "channels", "repos"];

const boardAlpha = {
  id: "b1",
  slug: "alpha",
  name: "Alpha",
  description: "",
  tags: [],
  workspace_id: "ws-1",
  created_at: "2026-07-31T00:00:00Z",
  updated_at: "2026-07-31T00:00:00Z",
};

const soloMember = {
  id: "m1",
  user_id: "u1",
  email: "owner@acme.dev",
  role: "owner",
  created_at: "2026-07-31T00:00:00Z",
};

const definitionFixture = {
  id: "def-1",
  board_id: "b1",
  scope: "board",
  content: { objectives: [{ text: "Ship the first release", priority: null }] },
  created_at: "2026-07-31T00:00:00Z",
  updated_at: "2026-07-31T00:00:00Z",
};

interface WorkspaceState {
  boardCount?: number;
  channelCount?: number;
  boards?: unknown[];
  hasDefinition?: boolean;
}

function installWorkspaceHandlers(state: WorkspaceState = {}) {
  server.use(
    http.get(`/api/workspaces/${SLUG}/summary`, () =>
      HttpResponse.json({
        board_count: state.boardCount ?? 0,
        card_count: 0,
        note_count: 0,
        channel_count: state.channelCount ?? 0,
        recent_activity: [],
      }),
    ),
    http.get(`/api/workspaces/${SLUG}/boards`, () =>
      HttpResponse.json(state.boards ?? []),
    ),
    http.get(`/api/workspaces/${SLUG}/members`, () =>
      HttpResponse.json([soloMember]),
    ),
    http.get(`/api/workspaces/${SLUG}/boards/:boardId/definitions`, () =>
      state.hasDefinition
        ? HttpResponse.json(definitionFixture)
        : HttpResponse.json({ detail: "Not found" }, { status: 404 }),
    ),
    http.get(`/api/workspaces/${SLUG}/boards/:boardId/git-repos`, () =>
      HttpResponse.json([]),
    ),
    http.get(`/api/workspaces/${SLUG}/resources`, () => HttpResponse.json([])),
  );
}

function stubMatchMedia(matches: boolean) {
  window.matchMedia = ((query: string) => ({
    matches,
    media: query,
    onchange: null,
    addListener: () => {},
    removeListener: () => {},
    addEventListener: () => {},
    removeEventListener: () => {},
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

beforeEach(() => {
  window.localStorage.clear();
  stubMatchMedia(true);
});

afterEach(() => stubMatchMedia(false));

function renderChecklist() {
  return renderWithProviders(<OnboardingChecklist slug={SLUG} />);
}

function stepEl(container: HTMLElement, id: string) {
  return container.querySelector<HTMLElement>(
    `[data-onboarding-step="${id}"]`,
  )!;
}

function statusOf(step: HTMLElement) {
  return step.querySelector<HTMLElement>("[data-step-status]")!;
}

function modalEl() {
  return document.querySelector<HTMLElement>("[data-onboarding-modal]")!;
}

// Skip now runs through the step's modal — open the pill, skip, let it close.
async function skipStep(
  user: ReturnType<typeof userEvent.setup>,
  container: HTMLElement,
  id: string,
) {
  const step = stepEl(container, id);
  await user.click(within(step).getByRole("button"));
  await user.click(
    within(modalEl()).getByText(
      id === "members" ? "Working solo for now" : "Skip",
    ),
  );
  await waitFor(() =>
    expect(step.getAttribute("data-step-state")).toBe("skipped"),
  );
}

// A workspace with a board, a definition and a channel — three steps land done
// while the rest stay empty, so every state is on screen at once.
function installMixedWorkspace() {
  installWorkspaceHandlers({
    boardCount: 1,
    channelCount: 1,
    boards: [boardAlpha],
    hasDefinition: true,
  });
}

describe("OnboardingChecklist — unmistakable done state", () => {
  it("marks a done step with the done lamp and the word", async () => {
    installMixedWorkspace();
    const { container } = renderChecklist();

    await screen.findByRole("button", { name: /Board/ });
    const boardStep = stepEl(container, "board");
    await waitFor(() =>
      expect(boardStep.getAttribute("data-step-state")).toBe("done"),
    );

    expect(statusOf(boardStep)).toHaveTextContent("Done");
    expect(statusOf(boardStep).querySelector('[data-lamp="done"]')).not.toBeNull();
  });

  it("mounts exactly one status marker per step, in every state", async () => {
    installMixedWorkspace();
    const user = userEvent.setup();
    const { container } = renderChecklist();

    await screen.findByRole("button", { name: /Board/ });
    await waitFor(() =>
      expect(stepEl(container, "board").getAttribute("data-step-state")).toBe(
        "done",
      ),
    );
    await skipStep(user, container, "notes");

    for (const id of STEP_IDS) {
      expect(
        stepEl(container, id).querySelectorAll("[data-step-status]"),
        `step "${id}" has more than one status marker`,
      ).toHaveLength(1);
      expect(stepEl(container, id).querySelectorAll("[data-lamp]")).toHaveLength(1);
    }
  });

  it("names the done state in words inside the step's modal, only when done", async () => {
    installMixedWorkspace();
    const user = userEvent.setup();
    const { container } = renderChecklist();

    await screen.findByRole("button", { name: /Board/ });
    const boardStep = stepEl(container, "board");
    await waitFor(() =>
      expect(boardStep.getAttribute("data-step-state")).toBe("done"),
    );

    // The modal names the state too, since it opens over the row.
    await user.click(within(boardStep).getByRole("button"));
    expect(within(modalEl()).getByText("Done")).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(modalEl()).toBeNull());

    // Pending steps carry no done label — the word must mean one thing.
    await user.click(within(stepEl(container, "notes")).getByRole("button"));
    expect(within(modalEl()).queryByText("Done")).toBeNull();
  });

  it("fills no step: the state lives in the lamp and the word, never in a tinted box", async () => {
    installMixedWorkspace();
    const user = userEvent.setup();
    const { container } = renderChecklist();

    await screen.findByRole("button", { name: /Board/ });
    await waitFor(() =>
      expect(stepEl(container, "board").getAttribute("data-step-state")).toBe("done"),
    );
    await skipStep(user, container, "notes");

    for (const id of STEP_IDS) {
      const row = stepEl(container, id);
      for (const element of [row, within(row).getByRole("button")]) {
        expect(element.className, `step "${id}"`).not.toMatch(/\bbg-|success|\brounded-\[var\(--radius-cap\)\]/);
      }
    }
    expect(new Set(["board", "notes", "members"].map((id) => statusOf(stepEl(container, id)).textContent))).toEqual(
      new Set(["Done", "Skipped", "Pending"]),
    );
  });
});

describe("OnboardingChecklist — each row carries one control", () => {
  it("keeps every row a single button with no button nested inside it", async () => {
    installWorkspaceHandlers();
    const { container } = renderChecklist();

    await screen.findByRole("button", { name: /Board/ });

    for (const id of STEP_IDS) {
      const step = stepEl(container, id);
      // One control per step: the row's action. Skip/revisit live in the
      // modal, so the old "skip nested in the toggle" hazard cannot recur.
      expect(
        within(step).getAllByRole("button"),
        `step "${id}" has more than one control`,
      ).toHaveLength(1);
      expect(
        step.querySelectorAll("button button").length,
        `step "${id}" has a nested button`,
      ).toBe(0);
      expect(within(step).queryByText("Skip")).toBeNull();
      // Accessibility review F14: the row's action is 44px tall to a finger.
      expect(within(step).getByRole("button").className).toContain("pointer-coarse:min-h-[44px]");
      // "Ver" is one short word: the target is 44px wide as well.
      expect(within(step).getByRole("button").className).toContain("pointer-coarse:min-w-[44px]");
    }
  });

  it("swaps skip for revisit in the modal once a step is skipped", async () => {
    installWorkspaceHandlers();
    const user = userEvent.setup();
    const { container } = renderChecklist();

    await screen.findByRole("button", { name: /Channel/ });
    const step = stepEl(container, "channels");

    await user.click(within(step).getByRole("button"));
    expect(within(modalEl()).getByText("Skip")).toBeInTheDocument();
    expect(within(modalEl()).queryByText("Revisit")).toBeNull();
    await user.click(within(modalEl()).getByText("Skip"));
    await waitFor(() =>
      expect(step.getAttribute("data-step-state")).toBe("skipped"),
    );

    await user.click(within(step).getByRole("button"));
    expect(within(modalEl()).getByText("Revisit")).toBeInTheDocument();
    expect(within(modalEl()).queryByText("Skip")).toBeNull();
    expect(modalEl().querySelectorAll("button button")).toHaveLength(0);
  });
});
