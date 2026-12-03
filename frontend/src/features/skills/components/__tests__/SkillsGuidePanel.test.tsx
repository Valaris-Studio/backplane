// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import i18n from "@/i18n/config";
import {
  createTestQueryClient,
  renderWithProviders,
  screen,
  stubReducedMotion,
  userEvent,
  waitFor,
  within,
} from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { SkillsGuidePanel } from "@/features/skills/components/SkillsGuidePanel";
import { useSkillsGuideState } from "@/features/skills/hooks/use-skills-guide-state";
import { GUIDE_PROSE } from "../../__tests__/skills-guide-copy";
import {
  board,
  freshWorkspace,
  guideRegion,
  queryGuideRegion,
  readableText,
  refuseGuideStorage,
  renderGuide,
  serveBoards,
  stateKeyOf,
  trackKeyOf,
  trackPanel,
  trackTab,
} from "./skills-guide-panel-harness";

// States, memory and accessibility of the "How skills work" panel. What each
// track says is in SkillsGuidePanel.tracks.test.tsx.

const realLocalStorage = Object.getOwnPropertyDescriptor(window, "localStorage");
const realScrollIntoView = Object.getOwnPropertyDescriptor(
  Element.prototype,
  "scrollIntoView",
);
let scrollIntoView: ReturnType<typeof vi.fn>;

beforeEach(() => {
  window.localStorage.clear();
  // Dismissal animates out and only then unmounts; reduced motion makes that
  // immediate so the tests assert the end state, not a tween.
  stubReducedMotion(true);
  // jsdom has no scrollIntoView at all.
  scrollIntoView = vi.fn();
  Object.defineProperty(Element.prototype, "scrollIntoView", {
    configurable: true,
    writable: true,
    value: scrollIntoView,
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  stubReducedMotion(false);
  if (realLocalStorage)
    Object.defineProperty(window, "localStorage", realLocalStorage);
  if (realScrollIntoView)
    Object.defineProperty(Element.prototype, "scrollIntoView", realScrollIntoView);
  else
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
});

const collapseName = () => i18n.t("a11y.skills.collapseGuide");
const dismissName = () => i18n.t("a11y.skills.dismissGuide");

// The panel's own disclosure, told apart from the "Show prompt" disclosures
// inside the tracks by its name.
function disclosure(expanded: boolean): HTMLElement {
  return within(guideRegion()).getByRole("button", {
    name: collapseName(),
    expanded,
  });
}

function dismissButton(): HTMLElement {
  return within(guideRegion()).getByRole("button", { name: dismissName() });
}

// Stands in for the page header's "How skills work" button, which lives in
// another component and reaches the panel only through the shared hook.
function GuideWithHeaderButton({ workspaceSlug }: { workspaceSlug: string }) {
  const guide = useSkillsGuideState(workspaceSlug);
  return (
    <>
      <button type="button" onClick={guide.toggle}>
        header-button
      </button>
      <SkillsGuidePanel workspaceSlug={workspaceSlug} />
    </>
  );
}

function renderGuideWithHeaderButton(workspaceSlug: string) {
  serveBoards(workspaceSlug, []);
  return renderWithProviders(
    <GuideWithHeaderButton workspaceSlug={workspaceSlug} />,
    { routerProps: { initialEntries: [`/${workspaceSlug}/skills`] } },
  );
}

const headerButton = () => screen.getByRole("button", { name: "header-button" });

describe("SkillsGuidePanel first visit", () => {
  it("is an expanded, labelled region with the title as a heading", () => {
    renderGuide(freshWorkspace());

    const region = guideRegion();
    expect(
      within(region).getByRole("heading", { name: GUIDE_PROSE.title }),
    ).toBeInTheDocument();
    expect(disclosure(true)).toBeInTheDocument();
  });

  it("shows the intro", () => {
    renderGuide(freshWorkspace());

    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.intro);
  });

  it("offers both tracks and opens on agent sessions", () => {
    renderGuide(freshWorkspace());

    const tablist = within(guideRegion()).getByRole("tablist");
    expect(
      within(tablist)
        .getAllByRole("tab")
        .map((tab) => tab.textContent?.trim()),
    ).toEqual([GUIDE_PROSE["tracks.sessions"], GUIDE_PROSE["tracks.runs"]]);
    expect(trackTab("sessions")).toHaveAttribute("aria-selected", "true");
    expect(trackTab("runs")).toHaveAttribute("aria-selected", "false");
    expect(readableText(trackPanel("sessions"))).toContain(
      GUIDE_PROSE["sessions.lead"],
    );
  });

  it("reaches the automated runs track from there, and back", async () => {
    const user = userEvent.setup();
    renderGuide(freshWorkspace());

    await user.click(trackTab("runs"));

    expect(trackTab("runs")).toHaveAttribute("aria-selected", "true");
    expect(readableText(trackPanel("runs"))).toContain(GUIDE_PROSE["runs.lead"]);
    expect(readableText(guideRegion())).not.toContain(
      GUIDE_PROSE["sessions.lead"],
    );

    await user.click(trackTab("sessions"));

    expect(readableText(trackPanel("sessions"))).toContain(
      GUIDE_PROSE["sessions.lead"],
    );
    expect(readableText(guideRegion())).not.toContain(GUIDE_PROSE["runs.lead"]);
  });

  it("writes nothing to storage just by being shown", () => {
    const slug = freshWorkspace();
    renderGuide(slug);

    expect(guideRegion()).toBeInTheDocument();
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBeNull();
    expect(window.localStorage.getItem(trackKeyOf(slug))).toBeNull();
  });

  it("does not scroll the page to itself on an ordinary page load", () => {
    renderGuide(freshWorkspace());

    expect(guideRegion()).toBeInTheDocument();
    expect(scrollIntoView).not.toHaveBeenCalled();
  });

  it("uses no em or en dash in anything it renders, in either track or collapsed", async () => {
    const user = userEvent.setup();
    renderGuide(freshWorkspace(), { boards: [board("platform")] });

    expect(guideRegion().textContent).not.toMatch(/[—–]/);
    await user.click(trackTab("runs"));
    expect(guideRegion().textContent).not.toMatch(/[—–]/);
    await user.click(disclosure(true));
    expect(guideRegion().textContent).not.toMatch(/[—–]/);
  });
});

describe("SkillsGuidePanel collapse and expand", () => {
  it("collapses to the title and a one-line summary", async () => {
    const user = userEvent.setup();
    renderGuide(freshWorkspace());

    await user.click(disclosure(true));

    const region = guideRegion();
    expect(readableText(region)).toContain(GUIDE_PROSE.title);
    expect(readableText(region)).toContain(GUIDE_PROSE.summary);
    expect(readableText(region)).not.toContain(GUIDE_PROSE.intro);
    expect(within(region).queryByRole("tablist")).not.toBeInTheDocument();
    expect(within(region).queryByRole("tabpanel")).not.toBeInTheDocument();
    expect(disclosure(false)).toBeInTheDocument();
  });

  it("names the collapse control and keeps it apart from dismiss", () => {
    renderGuide(freshWorkspace());

    expect(disclosure(true)).toHaveAccessibleName(collapseName());
    expect(collapseName()).not.toBe(dismissName());
    expect(dismissButton()).not.toBe(disclosure(true));
    expect(dismissButton()).not.toHaveAttribute("aria-expanded");
  });

  it("remembers being collapsed across a remount", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    const firstVisit = renderGuide(slug);

    await user.click(disclosure(true));
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBe("collapsed");
    firstVisit.unmount();
    renderGuide(slug);

    expect(disclosure(false)).toBeInTheDocument();
    expect(readableText(guideRegion())).not.toContain(GUIDE_PROSE.intro);
  });

  it("opens collapsed when that is what storage holds", () => {
    const slug = freshWorkspace();
    window.localStorage.setItem(stateKeyOf(slug), "collapsed");

    renderGuide(slug);

    expect(disclosure(false)).toBeInTheDocument();
    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.summary);
  });

  it("expands again, and remembers that across a remount", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    window.localStorage.setItem(stateKeyOf(slug), "collapsed");
    const firstVisit = renderGuide(slug);

    await user.click(disclosure(false));

    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.intro);
    expect(within(guideRegion()).getByRole("tablist")).toBeInTheDocument();
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBeNull();

    firstVisit.unmount();
    renderGuide(slug);

    expect(disclosure(true)).toBeInTheDocument();
    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.intro);
  });

  it("keeps the selected track through a collapse and expand", async () => {
    const user = userEvent.setup();
    renderGuide(freshWorkspace());

    await user.click(trackTab("runs"));
    await user.click(disclosure(true));
    await user.click(disclosure(false));

    expect(trackTab("runs")).toHaveAttribute("aria-selected", "true");
  });

  it("treats an unknown stored state as expanded", () => {
    const slug = freshWorkspace();
    window.localStorage.setItem(stateKeyOf(slug), "minimised");

    renderGuide(slug);

    expect(disclosure(true)).toBeInTheDocument();
    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.intro);
  });
});

describe("SkillsGuidePanel dismiss and reopen", () => {
  it("disappears when dismissed and stays gone on the next visit", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    const firstVisit = renderGuide(slug);

    await user.click(dismissButton());

    await waitFor(() => expect(queryGuideRegion()).not.toBeInTheDocument());
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBe("dismissed");

    firstVisit.unmount();
    renderGuide(slug);

    expect(queryGuideRegion()).not.toBeInTheDocument();
    expect(screen.queryByText(GUIDE_PROSE.title)).not.toBeInTheDocument();
  });

  it("can be dismissed from the collapsed row too", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    window.localStorage.setItem(stateKeyOf(slug), "collapsed");
    renderGuide(slug);

    await user.click(dismissButton());

    await waitFor(() => expect(queryGuideRegion()).not.toBeInTheDocument());
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBe("dismissed");
  });

  // With motion on, the panel animates out before it unmounts. A reload in
  // that window must not bring it back, so the write comes first.
  it("stores the dismissal before any exit animation has finished", async () => {
    stubReducedMotion(false);
    const user = userEvent.setup();
    const slug = freshWorkspace();
    renderGuide(slug);

    await user.click(dismissButton());

    expect(window.localStorage.getItem(stateKeyOf(slug))).toBe("dismissed");
  });

  it("comes back expanded from the header button, and is scrolled to", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    window.localStorage.setItem(stateKeyOf(slug), "dismissed");
    renderGuideWithHeaderButton(slug);
    expect(queryGuideRegion()).not.toBeInTheDocument();

    await user.click(headerButton());

    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.intro);
    expect(disclosure(true)).toBeInTheDocument();
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBeNull();
    await waitFor(() => expect(scrollIntoView).toHaveBeenCalled());
  });

  it("can be dismissed and brought back in the same visit, repeatedly", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    renderGuideWithHeaderButton(slug);

    for (let round = 0; round < 2; round += 1) {
      await user.click(dismissButton());
      await waitFor(() => expect(queryGuideRegion()).not.toBeInTheDocument());

      await user.click(headerButton());
      expect(disclosure(true)).toBeInTheDocument();
    }
  });

  it("is collapsed and expanded by the header button while it is visible", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    renderGuideWithHeaderButton(slug);

    await user.click(headerButton());
    expect(disclosure(false)).toBeInTheDocument();
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBe("collapsed");

    await user.click(headerButton());
    expect(disclosure(true)).toBeInTheDocument();
  });

  it("returns on the track that was open when it was dismissed", async () => {
    const user = userEvent.setup();
    renderGuideWithHeaderButton(freshWorkspace());

    await user.click(trackTab("runs"));
    await user.click(dismissButton());
    await waitFor(() => expect(queryGuideRegion()).not.toBeInTheDocument());
    await user.click(headerButton());

    expect(trackTab("runs")).toHaveAttribute("aria-selected", "true");
  });
});

describe("SkillsGuidePanel workspace default", () => {
  // The page passes "collapsed" for a workspace that already has skills, so
  // the guide does not push the list off the first screen.
  it("opens collapsed when that is the default and nothing is stored", () => {
    const slug = freshWorkspace();
    renderGuide(slug, { defaultState: "collapsed" });

    expect(disclosure(false)).toBeInTheDocument();
    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.summary);
    expect(within(guideRegion()).queryByRole("tablist")).not.toBeInTheDocument();
  });

  it("does not record the default as if the person had chosen it", () => {
    const slug = freshWorkspace();
    renderGuide(slug, { defaultState: "collapsed" });

    expect(guideRegion()).toBeInTheDocument();
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBeNull();
  });

  it("keeps an expand made against a collapsed default across a remount", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    const firstVisit = renderGuide(slug, { defaultState: "collapsed" });

    await user.click(disclosure(false));
    expect(disclosure(true)).toBeInTheDocument();
    firstVisit.unmount();
    renderGuide(slug, { defaultState: "collapsed" });

    expect(disclosure(true)).toBeInTheDocument();
    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.intro);
  });

  it.each(["collapsed", "dismissed"] as const)(
    "lets a stored %s win over an expanded default",
    (stored) => {
      const slug = freshWorkspace();
      window.localStorage.setItem(stateKeyOf(slug), stored);

      renderGuide(slug, { defaultState: "expanded" });

      if (stored === "dismissed")
        expect(queryGuideRegion()).not.toBeInTheDocument();
      else expect(disclosure(false)).toBeInTheDocument();
    },
  );

  it("follows the default when it changes and nothing is stored", () => {
    const slug = freshWorkspace();
    serveBoards(slug, []);
    // The page learns whether the workspace has skills after first paint.
    const view = renderWithProviders(
      <SkillsGuidePanel workspaceSlug={slug} defaultState="expanded" />,
      { routerProps: { initialEntries: [`/${slug}/skills`] } },
    );
    expect(disclosure(true)).toBeInTheDocument();

    view.rerender(
      <SkillsGuidePanel workspaceSlug={slug} defaultState="collapsed" />,
    );

    expect(disclosure(false)).toBeInTheDocument();
    expect(window.localStorage.getItem(stateKeyOf(slug))).toBeNull();
  });
});

describe("SkillsGuidePanel where scrollIntoView is missing", () => {
  it("still comes back from dismissed", async () => {
    delete (Element.prototype as { scrollIntoView?: unknown }).scrollIntoView;
    const user = userEvent.setup();
    const slug = freshWorkspace();
    window.localStorage.setItem(stateKeyOf(slug), "dismissed");
    renderGuideWithHeaderButton(slug);

    await user.click(headerButton());

    expect(disclosure(true)).toBeInTheDocument();
    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.intro);
  });
});

describe("SkillsGuidePanel per-workspace memory", () => {
  it("keeps one workspace's dismissal out of another", async () => {
    const user = userEvent.setup();
    const dismissedWorkspace = freshWorkspace();
    const otherWorkspace = freshWorkspace();
    const firstVisit = renderGuide(dismissedWorkspace);
    await user.click(dismissButton());
    await waitFor(() => expect(queryGuideRegion()).not.toBeInTheDocument());
    firstVisit.unmount();

    renderGuide(otherWorkspace);

    expect(disclosure(true)).toBeInTheDocument();
    expect(window.localStorage.getItem(stateKeyOf(otherWorkspace))).toBeNull();
  });

  it("remembers the selected track per workspace across a remount", async () => {
    const user = userEvent.setup();
    const runsWorkspace = freshWorkspace();
    const otherWorkspace = freshWorkspace();
    const firstVisit = renderGuide(runsWorkspace);

    await user.click(trackTab("runs"));
    expect(window.localStorage.getItem(trackKeyOf(runsWorkspace))).toBe("runs");
    firstVisit.unmount();

    const secondVisit = renderGuide(runsWorkspace);
    expect(trackTab("runs")).toHaveAttribute("aria-selected", "true");
    secondVisit.unmount();

    renderGuide(otherWorkspace);
    expect(trackTab("sessions")).toHaveAttribute("aria-selected", "true");
  });

  it("stores a return to the sessions track as well", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    window.localStorage.setItem(trackKeyOf(slug), "runs");
    renderGuide(slug);

    await user.click(trackTab("sessions"));

    expect(window.localStorage.getItem(trackKeyOf(slug))).toBe("sessions");
  });

  it("ignores an unknown stored track", () => {
    const slug = freshWorkspace();
    window.localStorage.setItem(trackKeyOf(slug), "pipelines");

    renderGuide(slug);

    expect(trackTab("sessions")).toHaveAttribute("aria-selected", "true");
  });
});

describe("SkillsGuidePanel default track", () => {
  it("opens on automated runs when the workspace has a loop board", async () => {
    renderGuide(freshWorkspace(), {
      boards: [board("platform"), board("billing", { loop_configured: true })],
    });

    await waitFor(() =>
      expect(trackTab("runs")).toHaveAttribute("aria-selected", "true"),
    );
  });

  it("stays on agent sessions when no board runs a loop", async () => {
    const slug = freshWorkspace();
    renderGuide(slug, { boards: [board("platform")] });

    // Wait for the boards to have arrived before judging the default.
    await within(guideRegion()).findByText(/platform/, { selector: "pre" });
    expect(trackTab("sessions")).toHaveAttribute("aria-selected", "true");
  });

  it("lets a remembered choice win over the workspace's default", async () => {
    const slug = freshWorkspace();
    window.localStorage.setItem(trackKeyOf(slug), "sessions");
    renderGuide(slug, { boards: [board("platform", { loop_configured: true })] });

    await within(guideRegion()).findByText(/platform/, { selector: "pre" });
    expect(trackTab("sessions")).toHaveAttribute("aria-selected", "true");
  });

  // The default arrives with the board list, after first paint. It must not
  // pull someone off a track they have already picked.
  it("does not override a track picked before the boards arrived", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    let releaseBoards: () => void = () => {};
    const boardsHeld = new Promise<void>((resolve) => {
      releaseBoards = resolve;
    });
    server.use(
      http.get(`/api/workspaces/${slug}/boards`, async () => {
        await boardsHeld;
        return HttpResponse.json([
          {
            ...board("platform", { loop_configured: true }),
            description: "",
            tags: [],
            workspace_id: "ws-1",
            created_at: "2026-11-01T00:00:00Z",
            updated_at: "2026-11-01T00:00:00Z",
          },
        ]);
      }),
    );
    renderWithProviders(<SkillsGuidePanel workspaceSlug={slug} />, {
      routerProps: { initialEntries: [`/${slug}/skills`] },
    });

    await user.click(trackTab("runs"));
    await user.click(trackTab("sessions"));
    releaseBoards();

    // The board's slug reaching a prompt shows the list has been applied.
    await within(guideRegion()).findByText(/platform/, { selector: "pre" });
    expect(trackTab("sessions")).toHaveAttribute("aria-selected", "true");
    expect(window.localStorage.getItem(trackKeyOf(slug))).toBe("sessions");
  });

  it("does not record the default as if the person had chosen it", async () => {
    const slug = freshWorkspace();
    renderGuide(slug, { boards: [board("platform", { loop_configured: true })] });

    await waitFor(() =>
      expect(trackTab("runs")).toHaveAttribute("aria-selected", "true"),
    );
    expect(window.localStorage.getItem(trackKeyOf(slug))).toBeNull();
  });
});

describe("SkillsGuidePanel without working storage", () => {
  it("renders expanded when reading storage throws", () => {
    refuseGuideStorage(["getItem"]);

    renderGuide(freshWorkspace());

    expect(disclosure(true)).toBeInTheDocument();
    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.intro);
  });

  it("still collapses, switches track and dismisses when writing throws", async () => {
    refuseGuideStorage(["setItem", "removeItem"]);
    const user = userEvent.setup();
    renderGuideWithHeaderButton(freshWorkspace());

    await user.click(trackTab("runs"));
    expect(trackTab("runs")).toHaveAttribute("aria-selected", "true");

    await user.click(disclosure(true));
    expect(disclosure(false)).toBeInTheDocument();

    await user.click(disclosure(false));
    expect(disclosure(true)).toBeInTheDocument();

    await user.click(dismissButton());
    await waitFor(() => expect(queryGuideRegion()).not.toBeInTheDocument());

    await user.click(headerButton());
    expect(disclosure(true)).toBeInTheDocument();
  });

  // Some browsers throw on the `localStorage` property itself. The shared
  // render wrapper's theme provider reads storage unguarded, so this case
  // mounts the panel with only the providers it needs.
  it("renders expanded and usable when localStorage cannot even be reached", async () => {
    const slug = freshWorkspace();
    serveBoards(slug, []);
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      get() {
        throw new DOMException("blocked", "SecurityError");
      },
    });
    const user = userEvent.setup();

    render(
      <QueryClientProvider client={createTestQueryClient()}>
        <MemoryRouter initialEntries={[`/${slug}/skills`]}>
          <SkillsGuidePanel workspaceSlug={slug} />
        </MemoryRouter>
      </QueryClientProvider>,
    );

    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.intro);
    await user.click(trackTab("runs"));
    expect(trackTab("runs")).toHaveAttribute("aria-selected", "true");
    await user.click(disclosure(true));
    expect(disclosure(false)).toBeInTheDocument();
  });

  it("renders with the board placeholder when the board list fails", async () => {
    const slug = freshWorkspace();
    server.use(
      http.get(`/api/workspaces/${slug}/boards`, () =>
        HttpResponse.json({ detail: "boom" }, { status: 500 }),
      ),
    );

    renderWithProviders(<SkillsGuidePanel workspaceSlug={slug} />, {
      routerProps: { initialEntries: [`/${slug}/skills`] },
    });

    expect(readableText(guideRegion())).toContain(GUIDE_PROSE.intro);
    expect(
      within(trackPanel("sessions")).getByText(/board <board> in workspace/, {
        selector: "pre",
      }),
    ).toBeInTheDocument();
  });
});

describe("SkillsGuidePanel accessibility", () => {
  it("follows the tabs pattern: a named tablist, and one panel named by its tab", async () => {
    const user = userEvent.setup();
    renderGuide(freshWorkspace());

    const region = guideRegion();
    expect(within(region).getByRole("tablist")).toHaveAccessibleName();
    expect(within(region).getAllByRole("tabpanel")).toHaveLength(1);
    expect(trackPanel("sessions")).toBeInTheDocument();
    expect(trackTab("sessions")).toHaveAttribute(
      "aria-controls",
      trackPanel("sessions").id,
    );

    await user.click(trackTab("runs"));

    expect(within(region).getAllByRole("tabpanel")).toHaveLength(1);
    expect(trackPanel("runs")).toBeInTheDocument();
  });

  it("moves between tracks with the arrow keys", async () => {
    const user = userEvent.setup();
    renderGuide(freshWorkspace());

    trackTab("sessions").focus();
    await user.keyboard("{ArrowRight}");
    expect(trackTab("runs")).toHaveFocus();
    // Enter covers both flavours of the pattern: selection that follows focus
    // and selection that waits for activation.
    await user.keyboard("{Enter}");
    expect(trackTab("runs")).toHaveAttribute("aria-selected", "true");

    await user.keyboard("{ArrowLeft}");
    expect(trackTab("sessions")).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(trackTab("sessions")).toHaveAttribute("aria-selected", "true");
  });

  it("collapses and expands from the keyboard, keeping focus on the control", async () => {
    const user = userEvent.setup();
    renderGuide(freshWorkspace());

    disclosure(true).focus();
    await user.keyboard("{Enter}");

    expect(disclosure(false)).toHaveFocus();

    await user.keyboard(" ");

    expect(disclosure(true)).toHaveFocus();
  });

  it("dismisses from the keyboard", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    renderGuide(slug);

    dismissButton().focus();
    await user.keyboard("{Enter}");

    await waitFor(() => expect(queryGuideRegion()).not.toBeInTheDocument());
  });

  async function tabStops(user: ReturnType<typeof userEvent.setup>) {
    const stops: Element[] = [];
    for (let presses = 0; presses < 80; presses += 1) {
      await user.tab();
      const focused = document.activeElement;
      if (!focused || focused === document.body || stops.includes(focused))
        break;
      stops.push(focused);
    }
    return stops;
  }

  it.each(["sessions", "runs"] as const)(
    "reaches every control of the %s track by pressing Tab",
    async (track) => {
      const user = userEvent.setup();
      const slug = freshWorkspace();
      window.localStorage.setItem(trackKeyOf(slug), track);
      renderGuide(slug, { boards: [board("platform")] });
      // Wait for the board list: it changes which controls the track holds.
      if (track === "sessions")
        await within(guideRegion()).findByText(/platform/, { selector: "pre" });
      else
        await within(guideRegion()).findByText(GUIDE_PROSE["runs.bind.action"]);
      const panel = trackPanel(track);
      const controlsInPanel = [
        ...within(panel).queryAllByRole("button"),
        ...within(panel).queryAllByRole("link"),
      ];
      expect(controlsInPanel.length).toBeGreaterThan(0);

      const stops = await tabStops(user);

      expect(stops).toContain(disclosure(true));
      expect(stops).toContain(dismissButton());
      expect(stops).toContain(trackTab(track));
      for (const control of controlsInPanel) expect(stops).toContain(control);
    },
  );

  it("keeps both controls of the collapsed row reachable by Tab", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    window.localStorage.setItem(stateKeyOf(slug), "collapsed");
    renderGuide(slug);

    const stops = await tabStops(user);

    expect(stops).toContain(disclosure(false));
    expect(stops).toContain(dismissButton());
  });
});
