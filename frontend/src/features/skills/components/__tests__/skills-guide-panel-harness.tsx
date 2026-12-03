// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { expect, vi } from "vitest";
import { renderWithProviders, screen, within } from "@/test/test-utils";
import { server, http, HttpResponse } from "@/test/msw-server";
import { SkillsGuidePanel } from "@/features/skills/components/SkillsGuidePanel";
import { GUIDE_PROSE } from "../../__tests__/skills-guide-copy";

export const stateKeyOf = (slug: string) => `valaris:skillsGuide:state:${slug}`;
export const trackKeyOf = (slug: string) => `valaris:skillsGuide:track:${slug}`;

// A fresh workspace per test: the guide state may be mirrored in memory (it
// must be, for browsers that refuse localStorage), so a reused slug could
// carry the previous test's collapsed panel or selected track into this one.
let workspaceCounter = 0;
export function freshWorkspace(): string {
  workspaceCounter += 1;
  return `guide-ws-${workspaceCounter}`;
}

export interface GuideBoard {
  id: string;
  slug: string | null;
  name: string;
  loop_configured?: boolean;
}

export function board(
  slug: string | null,
  overrides: Partial<GuideBoard> = {},
): GuideBoard {
  return {
    id: `board-${slug ?? "unslugged"}`,
    slug,
    name: slug ?? "Unslugged",
    loop_configured: false,
    ...overrides,
  };
}

export function serveBoards(workspaceSlug: string, boards: GuideBoard[]) {
  server.use(
    http.get(`/api/workspaces/${workspaceSlug}/boards`, () =>
      HttpResponse.json(
        boards.map((guideBoard) => ({
          description: "",
          tags: [],
          workspace_id: "ws-1",
          created_at: "2026-11-01T00:00:00Z",
          updated_at: "2026-11-01T00:00:00Z",
          ...guideBoard,
        })),
      ),
    ),
  );
}

export function renderGuide(
  workspaceSlug: string,
  options: {
    boards?: GuideBoard[];
    /** A skill the library resolved in its loaded list: handed to the panel
     * as `selectedSkillSlug`, and in the URL as the page would have it. */
    selectedSkill?: string;
    /** Raw query string, for a link that names something nothing resolved. */
    search?: string;
    defaultState?: "expanded" | "collapsed";
  } = {},
) {
  serveBoards(workspaceSlug, options.boards ?? []);
  // Review M1: the panel never reads `?skill=` itself. A link can carry any
  // text there; only the library knows whether it named a real skill.
  const search =
    options.search ??
    (options.selectedSkill
      ? `?skill=${encodeURIComponent(options.selectedSkill)}`
      : "");
  return renderWithProviders(
    <SkillsGuidePanel
      workspaceSlug={workspaceSlug}
      defaultState={options.defaultState}
      selectedSkillSlug={options.selectedSkill ?? null}
    />,
    { routerProps: { initialEntries: [`/${workspaceSlug}/skills${search}`] } },
  );
}

export function guideRegion(): HTMLElement {
  return screen.getByRole("region", { name: GUIDE_PROSE.title });
}

export function queryGuideRegion(): HTMLElement | null {
  return screen.queryByRole("region", { name: GUIDE_PROSE.title });
}

export function trackTab(track: "sessions" | "runs"): HTMLElement {
  return within(guideRegion()).getByRole("tab", {
    name: GUIDE_PROSE[`tracks.${track}`],
  });
}

export function trackPanel(track: "sessions" | "runs"): HTMLElement {
  return within(guideRegion()).getByRole("tabpanel", {
    name: GUIDE_PROSE[`tracks.${track}`],
  });
}

// Text as a reader gets it: inline code and emphasis are separate elements in
// the DOM but one sentence on the page.
export function readableText(element: HTMLElement): string {
  return (element.textContent ?? "").replace(/\s+/g, " ").trim();
}

// A prompt is a compact row (topic, "Show prompt", copy) with the full text in
// a <pre> that stays in the document but hidden until shown, so the block is
// the <pre>'s parent whether or not the text is on screen.
export function promptText(container: HTMLElement, prompt: string): HTMLElement {
  return within(container).getByText(prompt, { selector: "pre" });
}

export function promptBlock(container: HTMLElement, prompt: string): HTMLElement {
  const text = promptText(container, prompt);
  expect(text.parentElement).not.toBeNull();
  return text.parentElement as HTMLElement;
}

// The block's disclosure is its one button with aria-expanded; the other
// button copies.
export function showPromptButtonFor(
  container: HTMLElement,
  prompt: string,
): HTMLElement {
  const disclosures = within(promptBlock(container, prompt))
    .getAllByRole("button")
    .filter((button) => button.hasAttribute("aria-expanded"));
  expect(disclosures).toHaveLength(1);
  return disclosures[0] as HTMLElement;
}

export function copyButtonFor(container: HTMLElement, prompt: string): HTMLElement {
  const copyButtons = within(promptBlock(container, prompt))
    .getAllByRole("button")
    .filter((button) => !button.hasAttribute("aria-expanded"));
  expect(copyButtons).toHaveLength(1);
  return copyButtons[0] as HTMLElement;
}

export function expectDocumentOrder(elements: Element[]) {
  elements.slice(1).forEach((element, index) => {
    const previous = elements[index] as Element;
    const follows =
      previous.compareDocumentPosition(element) &
      Node.DOCUMENT_POSITION_FOLLOWING;
    expect(
      follows,
      `"${element.textContent}" should come after "${previous.textContent}"`,
    ).toBeTruthy();
  });
}

// Makes localStorage refuse the guide's own keys only. The app shell around
// the panel (the theme provider) reads storage too and is not what these
// tests are about, so every other key keeps working.
export function refuseGuideStorage(
  methods: Array<"getItem" | "setItem" | "removeItem">,
) {
  for (const method of methods) {
    const original = Storage.prototype[method] as (
      this: Storage,
      ...args: string[]
    ) => unknown;
    vi.spyOn(Storage.prototype, method).mockImplementation(function (
      this: Storage,
      ...args: string[]
    ) {
      if (args[0]?.startsWith("valaris:skillsGuide:"))
        throw new DOMException("refused", "SecurityError");
      return original.apply(this, args) as never;
    });
  }
}
