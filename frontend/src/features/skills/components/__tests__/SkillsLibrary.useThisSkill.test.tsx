// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { screen, userEvent, within } from "@/test/test-utils";
import { server } from "@/test/msw-server";
import en from "@/i18n/locales/en.json";
import serverSurface from "@/pages/documentation/mcp-reference/data/server-surface.json";
import {
  PROMPT_DOCS,
  PROMPT_NAMES,
} from "@/pages/documentation/mcp-reference/data/prompts-resources";

// The "Use this skill" panel of the detail pane (design spec 7.4): how this
// one skill reaches agents, in automated runs and in a person's own agent.
//
// Which boards bind a skill cannot be read without a per-skill bindings route
// (spec R4, not built): the board skills routes answer per board only. So the
// runs part says how binding works and links to the boards, and the panel
// reads no board's bindings. When R4 lands, a "Bound to" line can replace
// the sentence without changing anything else pinned here.
vi.mock("@/hooks/useWorkspaceAdmin", async () =>
  (await import("../import/__tests__/import-role-state")).workspaceAdminMock,
);

import { roleState } from "../import/__tests__/import-role-state";
import {
  RELEASE_CHECKLIST,
  SKILLS_URL,
  SLUG,
  renderLibrary,
  skillFixture,
  stubLibrary,
} from "./skills-library-harness";
import {
  BRAND_GUIDELINES,
  findOriginRegion,
  readableText,
  stubOriginLibrary,
} from "./skill-origin-harness";
import { fillPrompt } from "../../__tests__/skills-guide-copy";

const USE_REGION = "Use this skill";

// Review L7: get_skill truncates long text files and returns binary files as
// a manifest; file_path returns one of them whole. "Exactly as returned"
// made an agent write a truncated SKILL.md.
function installPrompt(skillSlug: string) {
  return (
    "Fetch the skill " +
    skillSlug +
    " from workspace " +
    SLUG +
    " with get_skill. For any file marked truncated or binary, call get_skill again with its file_path to get it whole. Write every file into your local skills folder unchanged."
  );
}

const COPY = {
  runsTitle: "In automated runs",
  runsHowTo:
    "Bind it in a board's settings and runners will install it before each run.",
  manageBindings: "Manage bindings on a board",
  agentTitle: "In your own agent",
  agentAsk: "Ask your agent to install it:",
  improveTitle: "Improve it",
  notPublishedPublisher:
    "This skill is not published yet, so agents cannot use it. Publish version 2 from the history below.",
  notPublishedReader:
    "This skill is not published yet, so agents cannot use it. Someone who can manage skills has to publish it.",
  // Review ruling 6: boards already bound to it keep receiving it.
  archived:
    "This skill is archived. Boards already bound to it keep receiving it, but it cannot be bound to another board until it is unarchived.",
} as const;

// userEvent.setup() installs its own clipboard stub on navigator; restoring
// the original keeps one test's stub out of the next.
const realClipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");

beforeEach(() => {
  roleState.current = "admin";
  // The panel may remember being folded; every test starts from a first visit.
  window.localStorage.clear();
});

afterEach(() => {
  if (realClipboard) Object.defineProperty(navigator, "clipboard", realClipboard);
  else delete (navigator as { clipboard?: unknown }).clipboard;
});

// Must run AFTER userEvent.setup(), which would otherwise replace this stub.
function stubClipboard() {
  const writeText = vi.fn(async (_text: string) => {});
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
  return writeText;
}

function findUseRegion() {
  return screen.findByRole("region", { name: USE_REGION });
}

/** The copy button that belongs to a prompt: the nearest one around its text. */
function copyButtonFor(container: HTMLElement, prompt: string): HTMLElement {
  const text = within(container).getByText(prompt);
  for (
    let node: HTMLElement | null = text.parentElement;
    node && container.contains(node);
    node = node.parentElement
  ) {
    const copyButtons = within(node).queryAllByRole("button", { name: /copy/i });
    if (copyButtons.length > 0) {
      expect(copyButtons, "one copy button per prompt").toHaveLength(1);
      return copyButtons[0] as HTMLElement;
    }
  }
  throw new Error('no copy button around "' + prompt + '"');
}

/** Every request the page sends, by path, to prove what it never asks. */
function recordRequestPaths() {
  const paths: string[] = [];
  const listener = ({ request }: { request: Request }) => {
    paths.push(new URL(request.url).pathname);
  };
  server.events.on("request:start", listener);
  return {
    paths,
    stop: () => server.events.removeListener("request:start", listener),
  };
}

async function openReleaseChecklist() {
  stubLibrary({ skills: [RELEASE_CHECKLIST], entries: [] });
  const user = userEvent.setup();
  renderLibrary({ search: "?skill=" + RELEASE_CHECKLIST.slug });
  const region = await findUseRegion();
  return { region, user };
}

describe("SkillsLibrary Use this skill: in your own agent", () => {
  it("hands over a prompt that installs this skill from this workspace", async () => {
    const { region, user } = await openReleaseChecklist();
    const writeText = stubClipboard();
    const prompt = installPrompt(RELEASE_CHECKLIST.slug);

    expect(readableText(region)).toContain(COPY.agentTitle);
    expect(readableText(region)).toContain(COPY.agentAsk);
    await user.click(copyButtonFor(region, prompt));

    expect(writeText).toHaveBeenCalledTimes(1);
    expect(writeText).toHaveBeenCalledWith(prompt);
  });

  it("hands over the improve prompt for this skill", async () => {
    const { region, user } = await openReleaseChecklist();
    const writeText = stubClipboard();
    const prompt = fillPrompt("improve", {
      workspace: SLUG,
      skill: RELEASE_CHECKLIST.slug,
    });

    expect(readableText(region)).toContain(COPY.improveTitle);
    await user.click(copyButtonFor(region, prompt));

    expect(writeText).toHaveBeenCalledWith(prompt);
  });

  it("names every copy button differently, so a screen reader can tell them apart", async () => {
    const { region } = await openReleaseChecklist();

    const names = within(region)
      .getAllByRole("button", { name: /copy/i })
      .map((button) => button.getAttribute("aria-label") ?? button.textContent);

    expect(names.length).toBeGreaterThanOrEqual(2);
    expect(new Set(names).size).toBe(names.length);
  });

  it("offers the published version as a zip, and says where to unpack it", async () => {
    const { region } = await openReleaseChecklist();

    const link = within(region).getByRole("link", {
      name: "Download .zip of version 2",
    });

    expect(link.getAttribute("href")).toMatch(
      new RegExp(SKILLS_URL + "/release-checklist/versions/2/export$"),
    );
    expect(link).toHaveAttribute("download");
    expect(readableText(region)).toContain(".claude/skills/release-checklist/");
  });
});

describe("SkillsLibrary Use this skill: in automated runs", () => {
  it("says how a board gets the skill and links to the boards", async () => {
    const { region } = await openReleaseChecklist();

    expect(readableText(region)).toContain(COPY.runsTitle);
    expect(readableText(region)).toContain(COPY.runsHowTo);
    expect(
      within(region).getByRole("link", { name: COPY.manageBindings }),
    ).toHaveAttribute("href", "/" + SLUG + "/boards");
  });

  it("reads no board's bindings to say it", async () => {
    stubLibrary({ skills: [RELEASE_CHECKLIST], entries: [] });
    const requests = recordRequestPaths();
    renderLibrary({ search: "?skill=" + RELEASE_CHECKLIST.slug });

    await findUseRegion();
    await new Promise((settle) => setTimeout(settle, 120));
    requests.stop();

    expect(requests.paths.filter((path) => path.includes("/boards/"))).toEqual(
      [],
    );
  });
});

describe("SkillsLibrary Use this skill: skills agents cannot use yet", () => {
  const DRAFT_ONLY = skillFixture({
    slug: "incident-writeup",
    name: "Incident Writeup",
    description: "Draft an incident write-up from a timeline",
    latest_published_version: null,
    latest_version_status: "draft",
  });
  const DRAFT_VERSIONS = {
    "incident-writeup": [
      { version: 1, status: "rejected" },
      { version: 2, status: "draft" },
    ],
  };

  it("tells someone who can publish which version to publish, and hands over no prompt", async () => {
    stubLibrary({
      skills: [DRAFT_ONLY],
      entries: [],
      versionsBySlug: DRAFT_VERSIONS,
    });
    renderLibrary({ search: "?skill=" + DRAFT_ONLY.slug });

    expect(await screen.findByText(COPY.notPublishedPublisher)).toBeInTheDocument();
    expect(
      screen.queryByText(installPrompt(DRAFT_ONLY.slug)),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: COPY.manageBindings }),
    ).not.toBeInTheDocument();
  });

  it.each([["member"], ["viewer"]])(
    "tells a %s who cannot publish that someone else has to",
    async (role) => {
      roleState.current = role;
      stubLibrary({
        skills: [DRAFT_ONLY],
        entries: [],
        versionsBySlug: DRAFT_VERSIONS,
      });
      renderLibrary({ search: "?skill=" + DRAFT_ONLY.slug });

      expect(await screen.findByText(COPY.notPublishedReader)).toBeInTheDocument();
      expect(screen.queryByText(COPY.notPublishedPublisher)).not.toBeInTheDocument();
    },
  );

  it("says boards already bound to an archived skill keep it, and hands over no prompt", async () => {
    const retired = skillFixture({
      ...RELEASE_CHECKLIST,
      archived_at: "2026-11-20T10:00:00Z",
    });
    stubLibrary({ skills: [retired], entries: [] });
    renderLibrary({ search: "?skill=" + retired.slug });

    expect(await screen.findByText(COPY.archived)).toBeInTheDocument();
    expect(screen.queryByText(installPrompt(retired.slug))).not.toBeInTheDocument();
  });
});

describe("SkillsLibrary Use this skill: place and copy", () => {
  it("sits after the origin block and before the skill's content", async () => {
    stubOriginLibrary();
    renderLibrary({ search: "?skill=" + BRAND_GUIDELINES.slug, onImportFrom: vi.fn() });

    const origin = await findOriginRegion();
    const use = await findUseRegion();
    const body = await screen.findByText("Body of " + BRAND_GUIDELINES.slug);

    expect(
      origin.compareDocumentPosition(use) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      use.compareDocumentPosition(body) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("is shown to a viewer too: installing a skill needs no rights in the workspace", async () => {
    roleState.current = "viewer";
    const { region } = await openReleaseChecklist();

    expect(
      within(region).getByText(installPrompt(RELEASE_CHECKLIST.slug)),
    ).toBeInTheDocument();
  });

  it("is written without em dashes", async () => {
    const { region } = await openReleaseChecklist();

    expect(readableText(region)).not.toMatch(/—/);
  });
});

// The panel hands people text to paste into an agent: a renamed tool makes it
// fail in the agent, far from this page. Same guard as the guide's
// (features/skills/__tests__/skillsGuide.accuracy.test.ts), over the panel's
// own catalog subtree `skills.use`.
interface SurfaceTool {
  params: Record<string, string | null>;
}
const surface = serverSurface as unknown as {
  tools: Record<string, SurfaceTool>;
  default_toolset: { tools: string[] };
};
const TOOL_NAMES = new Set(Object.keys(surface.tools));
const PROMPT_NAME_SET = new Set<string>(PROMPT_NAMES);
const PROMPT_ARGUMENTS = new Map(
  PROMPT_DOCS.map((doc) => [doc.name, new Set(doc.params.map((p) => p.name))]),
);
// snake_case is how every MCP tool, prompt and argument is spelled, and no
// English prose in the panel is.
const SNAKE_CASE_IDENTIFIER = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g;

function identifiersIn(copy: string): string[] {
  return [...new Set(copy.match(SNAKE_CASE_IDENTIFIER) ?? [])];
}

function unknownIdentifiersIn(copy: string): string[] {
  const identifiers = identifiersIn(copy);
  const argumentsInReach = new Set<string>();
  for (const identifier of identifiers) {
    for (const name of Object.keys(surface.tools[identifier]?.params ?? {}))
      argumentsInReach.add(name);
    for (const name of PROMPT_ARGUMENTS.get(identifier) ?? [])
      argumentsInReach.add(name);
  }
  return identifiers.filter(
    (identifier) =>
      !TOOL_NAMES.has(identifier) &&
      !PROMPT_NAME_SET.has(identifier) &&
      !argumentsInReach.has(identifier),
  );
}

function useStrings(): Array<{ path: string; value: string }> {
  const collected: Array<{ path: string; value: string }> = [];
  const walk = (node: unknown, path: string) => {
    if (typeof node === "string") collected.push({ path, value: node });
    else if (node && typeof node === "object")
      for (const [key, child] of Object.entries(node))
        walk(child, path ? path + "." + key : key);
  };
  walk((en as { skills: Record<string, unknown> }).skills.use, "");
  return collected;
}

describe("Use this skill accuracy guard", () => {
  it("has copy under skills.use to check", () => {
    expect(useStrings().length).toBeGreaterThan(0);
  });

  it("names only tools, prompts and arguments that exist", () => {
    const drifted = useStrings().flatMap(({ path, value }) =>
      unknownIdentifiersIn(value).map(
        (identifier) => "skills.use." + path + ": " + identifier,
      ),
    );

    expect(drifted).toEqual([]);
  });

  it("installs with get_skill, which an agent has without enabling a toolset", () => {
    const install = useStrings().find(({ path }) => path === "prompts.install");

    expect(install, "en missing skills.use.prompts.install").toBeDefined();
    const toolsNamed = identifiersIn(install!.value).filter((identifier) =>
      TOOL_NAMES.has(identifier),
    );
    expect(toolsNamed).toContain("get_skill");
    for (const tool of toolsNamed)
      expect(surface.default_toolset.tools, tool).toContain(tool);
  });

  it("keeps the install prompt's placeholders for the panel to fill", () => {
    const install =
      useStrings().find(({ path }) => path === "prompts.install")?.value ?? "";

    expect(install).toContain("{{skill}}");
    expect(install).toContain("{{workspace}}");
  });
});
