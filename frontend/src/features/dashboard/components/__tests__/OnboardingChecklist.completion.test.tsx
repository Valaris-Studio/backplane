// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, describe, it, expect, vi, beforeEach } from "vitest";
import {
  renderWithProviders,
  screen,
  waitFor,
  within,
  userEvent,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import i18n from "@/i18n/config";

// Done-state arrives over the wire, so every false→true transition here is driven
// by a real msw round-trip: submit the channels mini-form → summary refetch → row
// flips. The panel has no motion (the redesign brief), so a step that lands done
// says so with its lamp and word at once, and the last one swaps to the all-done
// view without a hold.

const { fromToSpy } = vi.hoisted(() => ({
  fromToSpy: vi.fn((..._args: unknown[]) => ({ kill: vi.fn() })),
}));

// The step modals are house Dialogs, which drive their enter/exit with
// gsap.timeline(): stub it as a chainable no-op that completes immediately, so
// only the rows' own tweens (there should be none) reach the fromTo spy.
vi.mock("gsap", () => {
  function makeTimeline({ onComplete }: { onComplete?: () => void } = {}) {
    const timeline = {
      to: () => timeline,
      set: () => timeline,
      kill: () => {},
    };
    onComplete?.();
    return timeline;
  }
  return {
    gsap: {
      fromTo: fromToSpy,
      to: vi.fn(() => ({ kill: vi.fn() })),
      set: vi.fn(),
      timeline: vi.fn(makeTimeline),
    },
  };
});

import { OnboardingChecklist } from "../OnboardingChecklist";

const SLUG = "acme";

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

const ownerMember = {
  user_id: "u1",
  email: "owner@acme.dev",
  name: "Owner",
  role: "owner",
  joined_at: "2026-07-31T00:00:00Z",
};

const secondMember = {
  user_id: "u2",
  email: "dana@acme.dev",
  name: "Dana",
  role: "member",
  joined_at: "2026-07-31T00:00:00Z",
};

const definitionFixture = {
  id: "def-1",
  board_id: "b1",
  scope: "board",
  content: { objectives: [{ text: "Ship the first release", priority: null }] },
  created_at: "2026-07-31T00:00:00Z",
  updated_at: "2026-07-31T00:00:00Z",
};

const repoFixture = {
  id: "repo-1",
  name: "alpha",
  url: "https://github.com/acme/alpha",
  provider: "github",
};

interface Scenario {
  hasBoard?: boolean;
  noteCount?: number;
  channelDone?: boolean;
  members?: (typeof ownerMember)[];
  hasDefinition?: boolean;
  hasRepo?: boolean;
}

// Mutable channel count: the channels mini-form POST bumps it, so the
// guide's summary refetch observes the flip.
function installScenario(scenario: Scenario = {}) {
  const state = { channelCount: scenario.channelDone ? 1 : 0 };
  server.use(
    http.get(`/api/workspaces/${SLUG}/summary`, () =>
      HttpResponse.json({
        board_count: scenario.hasBoard ? 1 : 0,
        card_count: 0,
        note_count: scenario.noteCount ?? 0,
        channel_count: state.channelCount,
        recent_activity: [],
      }),
    ),
    http.get(`/api/workspaces/${SLUG}/boards`, () =>
      HttpResponse.json(scenario.hasBoard ? [boardAlpha] : []),
    ),
    http.get(`/api/workspaces/${SLUG}/members`, () =>
      HttpResponse.json(scenario.members ?? [ownerMember]),
    ),
    http.get(`/api/workspaces/${SLUG}/boards/:boardId/definitions`, () =>
      scenario.hasDefinition
        ? HttpResponse.json(definitionFixture)
        : HttpResponse.json({ detail: "Not found" }, { status: 404 }),
    ),
    http.get(`/api/workspaces/${SLUG}/boards/:boardId/git-repos`, () =>
      HttpResponse.json(scenario.hasRepo ? [repoFixture] : []),
    ),
    http.get(`/api/workspaces/${SLUG}/resources`, () => HttpResponse.json([])),
    http.post(`/api/workspaces/${SLUG}/channels`, () => {
      state.channelCount += 1;
      return HttpResponse.json(
        {
          id: "ch-1",
          workspace_id: "ws-1",
          name: "general",
          channel_type: "other",
          contact_value: "",
          description: "",
          metadata_json: null,
        },
        { status: 201 },
      );
    }),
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

afterEach(async () => {
  await i18n.changeLanguage("en");
});

beforeEach(() => {
  fromToSpy.mockClear();
  window.localStorage.clear();
  // Motion allowed: the guide must stay still even when the person allows motion.
  stubMatchMedia(false);
});

function renderChecklist() {
  return renderWithProviders(<OnboardingChecklist slug={SLUG} />);
}

function channelsRow(container: HTMLElement) {
  return container.querySelector<HTMLElement>('[data-onboarding-step="channels"]')!;
}

function modalEl() {
  return document.querySelector<HTMLElement>("[data-onboarding-modal]")!;
}

async function submitChannelsStep(user: ReturnType<typeof userEvent.setup>, container: HTMLElement) {
  await user.click(within(channelsRow(container)).getByRole("button"));
  await user.click(within(modalEl()).getByRole("button", { name: "Create channel" }));
}

// The old rail said how far along the person is, in a progress bar and a polite live
// region. The ruled list keeps that datum: the count in words in the guide's head, and
// a polite announcement when a step lands done during the session.
describe("OnboardingChecklist — how far along the person is", () => {
  it("says the count in words in the guide's head, its numbers set as figures", async () => {
    installScenario({ hasBoard: true });
    const { container } = renderChecklist();

    await screen.findByRole("button", { name: /Channel/ });
    const counter = container.querySelector<HTMLElement>("[data-onboarding-counter]")!;
    expect(counter).toHaveTextContent("1 of 6 steps done");
    expect([...counter.querySelectorAll(".font-data")].map((figure) => figure.textContent)).toEqual(["1", "6"]);
  });

  it("says it in Spanish and Portuguese", async () => {
    installScenario({ hasBoard: true });
    await i18n.changeLanguage("es");
    const first = renderChecklist();
    await screen.findByRole("button", { name: /Canal/ });
    expect(first.container.querySelector("[data-onboarding-counter]")).toHaveTextContent("1 de 6 pasos listos");
    first.unmount();

    await i18n.changeLanguage("pt-BR");
    const second = renderChecklist();
    await screen.findByRole("button", { name: /Canal/ });
    expect(second.container.querySelector("[data-onboarding-counter]")).toHaveTextContent("1 de 6 etapas concluídas");
  });

  it("announces the new count politely when a step lands done over the wire, never at mount", async () => {
    installScenario({ hasBoard: true });
    const user = userEvent.setup();
    const { container } = renderChecklist();

    await screen.findByRole("button", { name: /Channel/ });
    const region = container.querySelector<HTMLElement>("[data-onboarding-progress-announcement]")!;
    expect(region).toHaveAttribute("aria-live", "polite");
    expect(region).toBeEmptyDOMElement();

    await submitChannelsStep(user, container);

    await waitFor(() => expect(region).toHaveTextContent("Setup: 2 of 6 steps done."));
  });
});

describe("OnboardingChecklist — a step lands done without ceremony", () => {
  it("flips the row to its done lamp and word with no tween", async () => {
    installScenario({ hasBoard: true });
    const user = userEvent.setup();
    const { container } = renderChecklist();

    await screen.findByRole("button", { name: /Channel/ });
    await submitChannelsStep(user, container);

    const row = channelsRow(container);
    await waitFor(() => expect(row.getAttribute("data-step-state")).toBe("done"));
    expect(row.querySelector("[data-step-status]")).toHaveTextContent("Done");
    expect(row.querySelector("[data-step-celebration-ring]")).toBeNull();
    expect(fromToSpy).not.toHaveBeenCalled();
  });

  it("swaps to the all-done view as soon as the last step lands", async () => {
    installScenario({
      hasBoard: true,
      noteCount: 1,
      members: [ownerMember, secondMember],
      hasDefinition: true,
      hasRepo: true,
    });
    const user = userEvent.setup();
    const { container } = renderChecklist();

    await screen.findByRole("button", { name: /Channel/ });
    await submitChannelsStep(user, container);

    // The default waitFor timeout (1s) is shorter than the old 1.1s hold.
    expect(await screen.findByText("Your workspace is ready")).toBeInTheDocument();
    expect(fromToSpy).not.toHaveBeenCalled();
  });

  it("renders the all-done view when everything was done at mount", async () => {
    installScenario({
      hasBoard: true,
      noteCount: 1,
      channelDone: true,
      members: [ownerMember, secondMember],
      hasDefinition: true,
      hasRepo: true,
    });
    renderChecklist();

    expect(await screen.findByText("Your workspace is ready")).toBeInTheDocument();
    // The way to the board is a link, not a second filled primary on the panel.
    expect(screen.getByRole("link", { name: "Open your board" }).className).not.toMatch(/\bbg-primary\b/);
  });
});
