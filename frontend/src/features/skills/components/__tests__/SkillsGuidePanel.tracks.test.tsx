// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import i18n from "@/i18n/config";
import { screen, userEvent, waitFor, within } from "@/test/test-utils";
import {
  GUIDE_PROSE,
  RUNS_PROMPT_ORDER,
  SESSIONS_PROMPT_ORDER,
  fillPrompt,
  type GuidePromptKey,
} from "../../__tests__/skills-guide-copy";
import {
  board,
  copyButtonFor,
  expectDocumentOrder,
  freshWorkspace,
  guideRegion,
  promptBlock,
  promptText,
  readableText,
  renderGuide,
  showPromptButtonFor,
  trackKeyOf,
  trackPanel,
  trackTab,
  type GuideBoard,
} from "./skills-guide-panel-harness";

// What each track of the "How skills work" panel says and hands over: steps
// in order, the copyable prompts, and the diagram. States and memory are in
// SkillsGuidePanel.test.tsx.

// userEvent.setup() installs its own clipboard stub on navigator; restoring
// the original keeps one test's stub out of the next.
const realClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

beforeEach(() => {
  window.localStorage.clear();
});

afterEach(() => {
  vi.restoreAllMocks();
  if (realClipboard)
    Object.defineProperty(navigator, "clipboard", realClipboard);
  else delete (navigator as { clipboard?: unknown }).clipboard;
});

// Must run AFTER userEvent.setup(), which would otherwise replace this stub.
function stubClipboard(writeText: (text: string) => Promise<void>) {
  const spy = vi.fn(writeText);
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText: spy },
  });
  return spy;
}

const PLATFORM_AND_BILLING = [board("platform"), board("billing")];
// Review L6: a prompt names a board only when the workspace has exactly one;
// with more, any one of them would be a guess.
const ONLY_PLATFORM = [board("platform")];

async function renderSessionsTrack(
  options: { boards?: GuideBoard[]; selectedSkill?: string } = {},
) {
  const slug = freshWorkspace();
  window.localStorage.setItem(trackKeyOf(slug), "sessions");
  renderGuide(slug, options);
  const panel = trackPanel("sessions");
  const firstBoardSlug = options.boards?.[0]?.slug;
  if (firstBoardSlug)
    await within(panel).findByText(new RegExp(`board ${firstBoardSlug} in`), {
      selector: "pre",
    });
  return { slug, panel: trackPanel("sessions") };
}

async function renderRunsTrack(options: { boards?: GuideBoard[] } = {}) {
  const slug = freshWorkspace();
  window.localStorage.setItem(trackKeyOf(slug), "runs");
  renderGuide(slug, options);
  return { slug, panel: trackPanel("runs") };
}

// The accessible name as authored, by either labelling attribute.
function labelOf(element: HTMLElement): string | null {
  const labelledBy = element.getAttribute("aria-labelledby");
  return (
    element.getAttribute("aria-label") ??
    (labelledBy
      ? labelledBy
          .split(/\s+/)
          .map((id) => document.getElementById(id)?.textContent ?? "")
          .join(" ")
          .trim()
      : null)
  );
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

// A step title may be typeset with its number or a closing full stop; the
// words are what is pinned.
function titleElement(panel: HTMLElement, title: string): HTMLElement {
  return within(panel).getAllByText(
    new RegExp(`^(?:\\d+\\.\\s*)?${escapeRegExp(title)}\\.?$`),
  )[0] as HTMLElement;
}

type FourTitles = [string, string, string, string];
type FourSteps = [HTMLElement, HTMLElement, HTMLElement, HTMLElement];

// Numbered steps are the items of one ordered list, so a screen reader
// announces "1 of 4" without the number being typed into the copy.
function expectNumberedSteps(panel: HTMLElement, titles: FourTitles): FourSteps {
  const items = titles.map((title) => {
    const item = titleElement(panel, title).closest("li");
    expect(item, `"${title}" is not inside a list item`).not.toBeNull();
    return item as HTMLElement;
  }) as FourSteps;
  const list = items[0].parentElement as HTMLElement;
  expect(list.tagName).toBe("OL");
  expect(Array.from(list.children)).toEqual(items);
  return items;
}

describe("SkillsGuidePanel sessions track", () => {
  it("says who the track is for", async () => {
    const { panel } = await renderSessionsTrack();

    expect(readableText(panel)).toContain(GUIDE_PROSE["sessions.lead"]);
  });

  it("numbers install, use, save and improve as four steps, in that order", async () => {
    const { panel } = await renderSessionsTrack();

    expectNumberedSteps(panel, [
      GUIDE_PROSE["sessions.install.title"],
      GUIDE_PROSE["sessions.use.title"],
      GUIDE_PROSE["sessions.save.title"],
      GUIDE_PROSE["sessions.improve.title"],
    ]);
  });

  it("puts each step's explanation inside that step", async () => {
    const { panel } = await renderSessionsTrack({
      selectedSkill: "flaky-test-triage",
    });

    const [install, use, save, improve] = expectNumberedSteps(panel, [
      GUIDE_PROSE["sessions.install.title"],
      GUIDE_PROSE["sessions.use.title"],
      GUIDE_PROSE["sessions.save.title"],
      GUIDE_PROSE["sessions.improve.title"],
    ]);

    expect(readableText(install)).toContain(GUIDE_PROSE["sessions.install.body"]);
    expect(readableText(install)).toContain(
      GUIDE_PROSE["sessions.install.allLead"],
    );
    expect(readableText(use)).toContain(
      GUIDE_PROSE["sessions.use.body"].replace("{{skill}}", "flaky-test-triage"),
    );
    expect(readableText(save)).toContain(GUIDE_PROSE["sessions.save.body"]);
    expect(readableText(improve)).toContain(GUIDE_PROSE["sessions.improve.body"]);
  });

  it("follows the steps with what a save does, importing, and the restore footnote", async () => {
    const { slug, panel } = await renderSessionsTrack();

    const steps = expectNumberedSteps(panel, [
      GUIDE_PROSE["sessions.install.title"],
      GUIDE_PROSE["sessions.use.title"],
      GUIDE_PROSE["sessions.save.title"],
      GUIDE_PROSE["sessions.improve.title"],
    ]);
    const onSaveTitle = titleElement(panel, GUIDE_PROSE["sessions.onSave.title"]);
    const importTitle = titleElement(panel, GUIDE_PROSE["sessions.import.title"]);
    const importAfter = within(panel).getByText(
      GUIDE_PROSE["sessions.import.after"],
    );
    // Innermost element holding the whole footnote; `enable_toolsets` may be
    // its own inline element inside it.
    const restoreNote = within(panel)
      .getAllByText(
        (_content, element) =>
          readableText(element as HTMLElement) ===
          GUIDE_PROSE["sessions.restoreNote"],
      )
      .at(-1) as HTMLElement;

    expect(onSaveTitle.closest("li")).toBeNull();
    expect(importTitle.closest("li")).toBeNull();
    expectDocumentOrder([
      steps[3],
      onSaveTitle,
      importTitle,
      promptBlock(panel, fillPrompt("import", { workspace: slug })),
      importAfter,
      restoreNote,
    ]);
    expect(readableText(panel)).toContain(GUIDE_PROSE["sessions.onSave.body"]);
    expect(readableText(panel)).toContain(GUIDE_PROSE["sessions.import.body"]);
  });

  it("names the two MCP prompts as code, not as slash commands", async () => {
    const { panel } = await renderSessionsTrack();

    // Slash syntax differs per client and per server name, so the guide gives
    // the bare prompt name.
    for (const promptName of ["skill_from_thread", "improve_skill"]) {
      const named = within(panel).getByText(promptName);
      expect(named.tagName).toBe("CODE");
      expect(readableText(panel)).not.toContain(`/${promptName}`);
    }
  });

  it("shows its five prompts in order, each under the step it belongs to", async () => {
    const { slug, panel } = await renderSessionsTrack({
      boards: ONLY_PLATFORM,
      selectedSkill: "flaky-test-triage",
    });
    const values = {
      workspace: slug,
      board: "platform",
      skill: "flaky-test-triage",
    };
    const [install, , save, improve] = expectNumberedSteps(panel, [
      GUIDE_PROSE["sessions.install.title"],
      GUIDE_PROSE["sessions.use.title"],
      GUIDE_PROSE["sessions.save.title"],
      GUIDE_PROSE["sessions.improve.title"],
    ]);

    const blockOf = (key: GuidePromptKey) =>
      promptBlock(panel, fillPrompt(key, values));

    expectDocumentOrder(SESSIONS_PROMPT_ORDER.map(blockOf));
    expect(panel.querySelectorAll("pre")).toHaveLength(
      SESSIONS_PROMPT_ORDER.length,
    );
    expect(install).toContainElement(blockOf("installBoard"));
    expect(install).toContainElement(blockOf("installAll"));
    expect(save).toContainElement(blockOf("saveFromThread"));
    expect(improve).toContainElement(blockOf("improve"));
    // "For every published skill..." introduces the second install prompt.
    expectDocumentOrder([
      blockOf("installBoard"),
      within(install).getByText(GUIDE_PROSE["sessions.install.allLead"]),
      blockOf("installAll"),
    ]);
  });
});

describe("SkillsGuidePanel prompt placeholders", () => {
  it("fills the workspace, the only board and the selected skill", async () => {
    const { slug, panel } = await renderSessionsTrack({
      boards: ONLY_PLATFORM,
      selectedSkill: "flaky-test-triage",
    });

    const values = {
      workspace: slug,
      board: "platform",
      skill: "flaky-test-triage",
    };
    for (const key of SESSIONS_PROMPT_ORDER)
      expect(promptBlock(panel, fillPrompt(key, values))).toBeInTheDocument();
  });

  it("writes <board> when the workspace has more than one board", async () => {
    const user = userEvent.setup();
    const slug = freshWorkspace();
    // A loop board makes the panel open on the runs track once the boards
    // are in, which is how the test knows they are.
    renderGuide(slug, {
      boards: [board("platform"), board("billing", { loop_configured: true })],
      selectedSkill: "flaky-test-triage",
    });
    await waitFor(() =>
      expect(trackTab("runs")).toHaveAttribute("aria-selected", "true"),
    );

    await user.click(trackTab("sessions"));

    const panel = trackPanel("sessions");
    expect(readableText(panel)).toContain("board <board> in workspace " + slug);
    expect(readableText(panel)).not.toContain("platform");
    expect(readableText(panel)).not.toContain("billing");
  });

  it("writes <board> and <skill> when there is no board and no selection", async () => {
    const { slug, panel } = await renderSessionsTrack();

    for (const key of SESSIONS_PROMPT_ORDER)
      expect(
        promptBlock(panel, fillPrompt(key, { workspace: slug })),
      ).toBeInTheDocument();
    expect(readableText(panel)).toContain('"Follow the <skill> skill."');
  });

  it("writes <board> when the first board has no slug yet", async () => {
    const user = userEvent.setup();
    // One board, so the runs track shows its bind action once the list is in.
    const { slug, panel } = await renderRunsTrack({ boards: [board(null)] });
    await within(panel).findByText(GUIDE_PROSE["runs.bind.action"]);

    await user.click(trackTab("sessions"));

    expect(
      promptBlock(
        trackPanel("sessions"),
        fillPrompt("installBoard", { workspace: slug }),
      ),
    ).toBeInTheDocument();
  });

  it("never leaves an unfilled {{placeholder}} on the page", async () => {
    const user = userEvent.setup();
    const { panel } = await renderSessionsTrack();

    expect(readableText(panel)).not.toMatch(/\{\{|\}\}/);
    await user.click(trackTab("runs"));
    expect(readableText(trackPanel("runs"))).not.toMatch(/\{\{|\}\}/);
  });

  it("keeps <owner/repo> literal: the reader fills it in", async () => {
    const { slug, panel } = await renderSessionsTrack();

    expect(
      promptBlock(panel, fillPrompt("import", { workspace: slug })),
    ).toHaveTextContent("<owner/repo>");
  });
});

describe("SkillsGuidePanel compact prompts", () => {
  const SHOWN_KEYS: Array<{ track: "sessions" | "runs"; order: GuidePromptKey[] }> = [
    { track: "sessions", order: SESSIONS_PROMPT_ORDER },
    { track: "runs", order: RUNS_PROMPT_ORDER },
  ];

  // The prompts are the bulk of the panel; each starts as one row so the
  // track fits a screen, and the text is one click away.
  it.each(SHOWN_KEYS)(
    "starts every prompt of the $track track as a closed row",
    async ({ track, order }) => {
      const { slug, panel } =
        track === "sessions"
          ? await renderSessionsTrack()
          : await renderRunsTrack();

      for (const key of order) {
        const prompt = fillPrompt(key, { workspace: slug });
        expect(promptText(panel, prompt)).not.toBeVisible();
        expect(showPromptButtonFor(panel, prompt)).toHaveAttribute(
          "aria-expanded",
          "false",
        );
      }
    },
  );

  it("shows one prompt's text from its row, and hides it again", async () => {
    const user = userEvent.setup();
    const { slug, panel } = await renderSessionsTrack();
    const prompt = fillPrompt("improve", { workspace: slug });
    const other = fillPrompt("installAll", { workspace: slug });

    await user.click(showPromptButtonFor(panel, prompt));

    expect(promptText(panel, prompt)).toBeVisible();
    expect(showPromptButtonFor(panel, prompt)).toHaveAttribute(
      "aria-expanded",
      "true",
    );
    expect(showPromptButtonFor(panel, prompt)).toHaveAttribute(
      "aria-controls",
      promptText(panel, prompt).id,
    );
    expect(promptText(panel, other)).not.toBeVisible();

    await user.click(showPromptButtonFor(panel, prompt));

    expect(promptText(panel, prompt)).not.toBeVisible();
  });

  it("shows and hides from the keyboard, keeping focus on the row's control", async () => {
    const user = userEvent.setup();
    const { slug, panel } = await renderSessionsTrack();
    const prompt = fillPrompt("installAll", { workspace: slug });

    showPromptButtonFor(panel, prompt).focus();
    await user.keyboard("{Enter}");

    expect(promptText(panel, prompt)).toBeVisible();
    expect(showPromptButtonFor(panel, prompt)).toHaveFocus();
  });

  it("copies the exact text from a row whose prompt is showing", async () => {
    const user = userEvent.setup();
    const writeText = stubClipboard(async () => {});
    const { slug, panel } = await renderSessionsTrack();
    const prompt = fillPrompt("saveFromThread", { workspace: slug });

    await user.click(showPromptButtonFor(panel, prompt));
    await user.click(copyButtonFor(panel, prompt));

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(prompt);
    expect(promptText(panel, prompt)).toBeVisible();
  });

  it("leaves the prompt closed after a copy that worked", async () => {
    const user = userEvent.setup();
    stubClipboard(async () => {});
    const { slug, panel } = await renderSessionsTrack();
    const prompt = fillPrompt("saveFromThread", { workspace: slug });

    await user.click(copyButtonFor(panel, prompt));

    expect(promptText(panel, prompt)).not.toBeVisible();
  });

  // Every row says what its prompt is for, since the text itself is hidden.
  it.each(SHOWN_KEYS)(
    "labels every row of the $track track with a different topic",
    async ({ track, order }) => {
      const { slug, panel } =
        track === "sessions"
          ? await renderSessionsTrack()
          : await renderRunsTrack();

      const topics = order.map((key) => {
        const block = promptBlock(panel, fillPrompt(key, { workspace: slug }));
        const topic = i18n.t(`skills.guide.promptTopics.${key}`);
        expect(within(block).getByText(topic)).toBeVisible();
        return topic;
      });

      expect(new Set(topics).size).toBe(order.length);
    },
  );
});

describe("SkillsGuidePanel copying a prompt", () => {
  const SESSIONS_CASES = SESSIONS_PROMPT_ORDER.map((key) => ({ key }));

  it.each(SESSIONS_CASES)(
    "copies the $key prompt exactly as shown",
    async ({ key }) => {
      const user = userEvent.setup();
      const writeText = stubClipboard(async () => {});
      const { slug, panel } = await renderSessionsTrack({
        boards: ONLY_PLATFORM,
        selectedSkill: "flaky-test-triage",
      });
      const prompt = fillPrompt(key, {
        workspace: slug,
        board: "platform",
        skill: "flaky-test-triage",
      });

      await user.click(copyButtonFor(panel, prompt));

      expect(writeText).toHaveBeenCalledTimes(1);
      expect(writeText).toHaveBeenCalledWith(prompt);
      expect(within(panel).queryByRole("alert")).not.toBeInTheDocument();
    },
  );

  it("copies the placeholder form when nothing is there to fill it", async () => {
    const user = userEvent.setup();
    const writeText = stubClipboard(async () => {});
    const { slug, panel } = await renderSessionsTrack();
    const prompt = fillPrompt("improve", { workspace: slug });

    await user.click(copyButtonFor(panel, prompt));

    expect(writeText).toHaveBeenCalledWith(prompt);
    expect(prompt).toContain("<skill>");
  });

  it("copies the card instruction of the runs track", async () => {
    const user = userEvent.setup();
    const writeText = stubClipboard(async () => {});
    const { slug, panel } = await renderRunsTrack();
    const prompt = fillPrompt("cardInstruction", { workspace: slug });

    await user.click(copyButtonFor(panel, prompt));

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(prompt);
  });

  // A refused copy says so in the row and opens the text, so it can be
  // selected by hand.
  it("says so beside the prompt when the browser refuses the copy", async () => {
    const user = userEvent.setup();
    stubClipboard(async () => {
      throw new DOMException("denied", "NotAllowedError");
    });
    const { slug, panel } = await renderSessionsTrack();
    const prompt = fillPrompt("installAll", { workspace: slug });
    const block = promptBlock(panel, prompt);

    await user.click(copyButtonFor(panel, prompt));

    expect(await within(block).findByRole("alert")).toHaveTextContent(
      i18n.t("mcpOnboarding.copyFailed"),
    );
    expect(within(block).getByText(prompt, { selector: "pre" })).toBeVisible();
    expect(within(panel).getAllByRole("alert")).toHaveLength(1);
  });

  it("clears the refusal once a later copy of the same prompt works", async () => {
    const user = userEvent.setup();
    let refuse = true;
    stubClipboard(async () => {
      if (refuse) throw new DOMException("denied", "NotAllowedError");
    });
    const { slug, panel } = await renderSessionsTrack();
    const prompt = fillPrompt("installAll", { workspace: slug });

    await user.click(copyButtonFor(panel, prompt));
    await within(panel).findByRole("alert");
    refuse = false;
    await user.click(copyButtonFor(panel, prompt));

    await waitFor(() =>
      expect(within(panel).queryByRole("alert")).not.toBeInTheDocument(),
    );
  });

  // Several blocks share a panel; "Copy" alone would make them one
  // indistinguishable entry after another in a screen reader's button list.
  it.each([
    { track: "sessions" as const, order: SESSIONS_PROMPT_ORDER },
    { track: "runs" as const, order: RUNS_PROMPT_ORDER },
  ])(
    "gives every copy button of the $track track its own accessible name",
    async ({ track, order }) => {
      const { slug, panel } =
        track === "sessions"
          ? await renderSessionsTrack()
          : await renderRunsTrack();

      const names = order.map((key: GuidePromptKey) => {
        const button = copyButtonFor(
          panel,
          fillPrompt(key, { workspace: slug }),
        );
        expect(button).toHaveAccessibleName();
        return labelOf(button);
      });

      expect(new Set(names).size).toBe(order.length);
    },
  );
});

describe("SkillsGuidePanel runs track", () => {
  it("says who the track is for", async () => {
    const { panel } = await renderRunsTrack();

    expect(readableText(panel)).toContain(GUIDE_PROSE["runs.lead"]);
    expect(readableText(panel)).not.toContain(GUIDE_PROSE["sessions.restoreNote"]);
  });

  it("numbers bind, install, propose and approve as four steps, with their explanations", async () => {
    const { panel } = await renderRunsTrack();

    const [bind, install, propose, approve] = expectNumberedSteps(panel, [
      GUIDE_PROSE["runs.bind.title"],
      GUIDE_PROSE["runs.install.title"],
      GUIDE_PROSE["runs.propose.title"],
      GUIDE_PROSE["runs.approve.title"],
    ]);

    expect(readableText(bind)).toContain(GUIDE_PROSE["runs.bind.body"]);
    expect(readableText(install)).toContain(GUIDE_PROSE["runs.install.body"]);
    expect(readableText(propose)).toContain(GUIDE_PROSE["runs.propose.body"]);
    expect(readableText(approve)).toContain(GUIDE_PROSE["runs.approve.body"]);
  });

  it("shows where the runner writes skills, as code, with <slug> left literal", async () => {
    const { panel } = await renderRunsTrack();

    for (const path of [".claude/skills/<slug>/", ".codex/skills/<slug>/"])
      expect(within(panel).getByText(path).tagName).toBe("CODE");
  });

  it("follows the steps with the loop board note and the card instruction", async () => {
    const { slug, panel } = await renderRunsTrack();

    const steps = expectNumberedSteps(panel, [
      GUIDE_PROSE["runs.bind.title"],
      GUIDE_PROSE["runs.install.title"],
      GUIDE_PROSE["runs.propose.title"],
      GUIDE_PROSE["runs.approve.title"],
    ]);
    const loopTitle = titleElement(panel, GUIDE_PROSE["runs.loop.title"]);

    expect(loopTitle.closest("li")).toBeNull();
    expect(readableText(panel)).toContain(GUIDE_PROSE["runs.loop.body"]);
    expect(panel.querySelectorAll("pre")).toHaveLength(RUNS_PROMPT_ORDER.length);
    expectDocumentOrder([
      steps[3],
      loopTitle,
      promptBlock(panel, fillPrompt("cardInstruction", { workspace: slug })),
    ]);
  });

  it("offers Open board settings inside the bind step when there is exactly one board", async () => {
    const { panel } = await renderRunsTrack({ boards: [board("platform")] });

    const action = await within(panel).findByText(
      GUIDE_PROSE["runs.bind.action"],
    );

    const control = action.closest("a, button");
    expect(control).not.toBeNull();
    expect(
      titleElement(panel, GUIDE_PROSE["runs.bind.title"]).closest("li"),
    ).toContainElement(control as HTMLElement);
  });

  it.each([
    { scenario: "no board", boards: [] },
    { scenario: "several boards", boards: PLATFORM_AND_BILLING },
  ])(
    "links to the Boards page instead when the workspace has $scenario",
    async ({ boards }) => {
      const { slug, panel } = await renderRunsTrack({ boards });
      const bindStep = titleElement(
        panel,
        GUIDE_PROSE["runs.bind.title"],
      ).closest("li") as HTMLElement;

      await waitFor(() =>
        expect(
          within(bindStep)
            .getAllByRole("link")
            .map((link) => link.getAttribute("href")),
        ).toContain(`/${slug}/boards`),
      );
      expect(
        within(panel).queryByText(GUIDE_PROSE["runs.bind.action"]),
      ).not.toBeInTheDocument();
    },
  );
});

describe("SkillsGuidePanel diagrams", () => {
  // The picture is one image to assistive tech: a short name says what it is,
  // and its description walks the same path the arrows draw.
  function inThisOrder(labels: string[]): RegExp {
    return new RegExp(labels.map(escapeRegExp).join("[\\s\\S]*"));
  }

  it("gives the sessions track one named diagram that reads as install, follow, save", async () => {
    const { panel } = await renderSessionsTrack();

    const diagrams = within(panel).getAllByRole("img");
    expect(diagrams).toHaveLength(1);
    expect(diagrams[0]).toHaveAccessibleName();
    expect(diagrams[0]).toHaveAccessibleDescription(
      inThisOrder([
        GUIDE_PROSE["sessions.diagram.library"],
        GUIDE_PROSE["sessions.diagram.install"],
        GUIDE_PROSE["sessions.diagram.follow"],
        GUIDE_PROSE["sessions.diagram.save"],
      ]),
    );
    // The return arrow and the tag under the last node carry meaning the four
    // node names do not: saving feeds back in, and when it publishes.
    expect(diagrams[0]).toHaveAccessibleDescription(
      inThisOrder([GUIDE_PROSE["sessions.diagram.newVersion"]]),
    );
    expect(diagrams[0]).toHaveAccessibleDescription(
      inThisOrder([GUIDE_PROSE["sessions.diagram.publishTag"]]),
    );
  });

  it("gives the runs track one named diagram that reads as bind, copy, work, propose, approve", async () => {
    const { panel } = await renderRunsTrack();

    const diagrams = within(panel).getAllByRole("img");
    expect(diagrams).toHaveLength(1);
    expect(diagrams[0]).toHaveAccessibleName();
    expect(diagrams[0]).toHaveAccessibleDescription(
      inThisOrder([
        GUIDE_PROSE["runs.diagram.bind"],
        GUIDE_PROSE["runs.diagram.copy"],
        GUIDE_PROSE["runs.diagram.work"],
        GUIDE_PROSE["runs.diagram.propose"],
        GUIDE_PROSE["runs.diagram.approve"],
      ]),
    );
    expect(diagrams[0]).toHaveAccessibleDescription(
      inThisOrder([GUIDE_PROSE["runs.diagram.nextRun"]]),
    );
  });

  it("names the two diagrams differently", async () => {
    const user = userEvent.setup();
    const { panel } = await renderSessionsTrack();
    const sessionsName = labelOf(within(panel).getByRole("img"));

    await user.click(trackTab("runs"));
    const runsDiagram = within(trackPanel("runs")).getByRole("img");

    expect(sessionsName).toBeTruthy();
    expect(runsDiagram).not.toHaveAccessibleName(sessionsName as string);
  });

  it("puts the diagram before the steps it summarises", async () => {
    const { panel } = await renderSessionsTrack();

    expectDocumentOrder([
      within(panel).getByRole("img"),
      titleElement(panel, GUIDE_PROSE["sessions.install.title"]),
    ]);
    expect(guideRegion()).toContainElement(screen.getByRole("img"));
  });
});
