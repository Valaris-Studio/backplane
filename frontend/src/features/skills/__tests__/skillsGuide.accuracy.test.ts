// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import serverSurface from "@/pages/documentation/mcp-reference/data/server-surface.json";
import {
  PROMPT_DOCS,
  PROMPT_NAMES,
} from "@/pages/documentation/mcp-reference/data/prompts-resources";
import { BOARD_LOOP_DEFAULTS } from "@/features/kanban/api/use-board-loop";
import { allEnglishGuideStrings } from "./skills-guide-copy";

function englishCopy(path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (node, segment) =>
        node && typeof node === "object"
          ? (node as Record<string, unknown>)[segment]
          : undefined,
      en,
    );
}

// The guide hands people text to paste into an agent. A tool or prompt that
// was renamed since the copy was written makes that text fail in the agent,
// far from this page, with nothing pointing back here. Both catalogs below are
// already held to the real MCP server by drift tests (server-surface.json by
// serverSurface.parity.test.ts and the export script, PROMPT_NAMES by the
// backend's test_mcp_catalog_drift.py), so checking the guide against them
// checks it against the product.
interface SurfaceTool {
  params: Record<string, string | null>;
}
interface SurfaceToolset {
  id: string;
  tools: string[];
}
const surface = serverSurface as unknown as {
  tools: Record<string, SurfaceTool>;
  toolsets: SurfaceToolset[];
  default_toolset: { tools: string[] };
  deprecated: Record<string, { replacement?: string }>;
};

const TOOL_NAMES = new Set(Object.keys(surface.tools));
const PROMPT_NAME_SET = new Set<string>(PROMPT_NAMES);
const PROMPT_ARGUMENTS = new Map(
  PROMPT_DOCS.map((doc) => [
    doc.name,
    new Set(doc.params.map((param) => param.name)),
  ]),
);

// snake_case is how every MCP tool, prompt and argument is spelled, and no
// English prose in the guide is.
const SNAKE_CASE_IDENTIFIER = /\b[a-z][a-z0-9]*(?:_[a-z0-9]+)+\b/g;
// A single lowercase word only counts as an identifier when the copy marks it
// as code (`whoami`); otherwise it is just a word.
const CODE_SPAN = /`([^`]+)`|<code>([^<]+)<\/code>/g;
const BARE_IDENTIFIER = /^[a-z][a-z0-9_]*$/;

function identifiersIn(copy: string): string[] {
  const found = new Set<string>(copy.match(SNAKE_CASE_IDENTIFIER) ?? []);
  for (const match of copy.matchAll(CODE_SPAN)) {
    const codeText = (match[1] ?? match[2] ?? "").trim();
    if (BARE_IDENTIFIER.test(codeText)) found.add(codeText);
  }
  return [...found];
}

function describeUnknown(identifier: string): string {
  const deprecated = surface.deprecated[identifier];
  return deprecated
    ? `${identifier} (removed; use ${deprecated.replacement ?? "its replacement"})`
    : identifier;
}

// An identifier is accurate when it is a tool, a prompt, or an argument of a
// tool or prompt named in the same piece of copy. Tying arguments to the
// string they appear in catches "save_skill ... as base_revision" style drift
// that a global argument list would let through.
function unknownIdentifiersIn(copy: string): string[] {
  const identifiers = identifiersIn(copy);
  const argumentsInReach = new Set<string>();
  for (const identifier of identifiers) {
    for (const name of Object.keys(surface.tools[identifier]?.params ?? {}))
      argumentsInReach.add(name);
    for (const name of PROMPT_ARGUMENTS.get(identifier) ?? [])
      argumentsInReach.add(name);
  }
  return identifiers
    .filter(
      (identifier) =>
        !TOOL_NAMES.has(identifier) &&
        !PROMPT_NAME_SET.has(identifier) &&
        !argumentsInReach.has(identifier),
    )
    .map(describeUnknown);
}

function guideStrings() {
  const strings = allEnglishGuideStrings();
  expect(strings.length, "en has no copy under skills.guide").toBeGreaterThan(0);
  return strings;
}

function namedAnywhereInGuide(): Set<string> {
  return new Set(guideStrings().flatMap(({ value }) => identifiersIn(value)));
}

describe("skills guide accuracy guard", () => {
  it("has a catalog to check against", () => {
    expect(TOOL_NAMES.size).toBeGreaterThan(0);
    expect(PROMPT_NAME_SET.size).toBeGreaterThan(0);
  });

  it("flags a renamed tool, a removed tool and a wrong argument", () => {
    expect(unknownIdentifiersIn("Save it with store_skill.")).toEqual([
      "store_skill",
    ]);
    expect(unknownIdentifiersIn("Call `claim_card` first.")).toEqual([
      expect.stringContaining("claim_card (removed; use"),
    ]);
    expect(
      unknownIdentifiersIn("Save with save_skill, passing base_revision."),
    ).toEqual(["base_revision"]);
    expect(unknownIdentifiersIn("Call <code>frobnicate</code>.")).toEqual([
      "frobnicate",
    ]);
  });

  it("accepts real tools, prompts and their own arguments, and ignores prose and paths", () => {
    expect(
      unknownIdentifiersIn(
        "Read it with get_skill and save it with save_skill, passing base_version. Or run `improve_skill`. Files land in `.claude/skills/<slug>/`.",
      ),
    ).toEqual([]);
    // An argument is only accurate next to a tool that takes it.
    expect(unknownIdentifiersIn("Pass base_version to get_skill.")).toEqual([
      "base_version",
    ]);
  });

  it("names only tools, prompts and arguments that exist", () => {
    const drifted = guideStrings().flatMap(({ path, value }) =>
      unknownIdentifiersIn(value).map(
        (identifier) => `skills.guide.${path}: ${identifier}`,
      ),
    );

    expect(drifted).toEqual([]);
  });

  // Without this the guard above would also pass on a guide that had quietly
  // stopped naming any tool at all.
  it.each([
    "list_skills",
    "get_skill",
    "save_skill",
    "import_skill",
    "enable_toolsets",
  ])("still names the tool %s, which exists", (tool) => {
    expect(namedAnywhereInGuide()).toContain(tool);
    expect(TOOL_NAMES).toContain(tool);
  });

  it.each(["skill_from_thread", "improve_skill"])(
    "still names the prompt %s, which exists",
    (prompt) => {
      expect(namedAnywhereInGuide()).toContain(prompt);
      expect(PROMPT_NAME_SET).toContain(prompt);
    },
  );
});

describe("skills guide claims about the product", () => {
  // restoreNote says an agent has to enable the skills toolset before it can
  // restore a version. That is true only while restore_skill sits in that
  // toolset and outside the default one.
  it("restore still needs the skills toolset the footnote sends people to", () => {
    const skillsToolset = surface.toolsets.find(
      (toolset) => toolset.id === "skills",
    );

    expect(namedAnywhereInGuide()).toContain("enable_toolsets");
    expect(skillsToolset?.tools).toContain("restore_skill");
    expect(surface.default_toolset.tools).not.toContain("restore_skill");
  });

  // The install, save and improve prompts are handed to agents that have not
  // enabled anything, so every tool they name must be in the default toolset.
  it.each(["installBoard", "installAll", "saveFromThread", "improve"])(
    "prompt %s only names tools an agent has without enabling a toolset",
    (promptKey) => {
      const prompt = guideStrings().find(
        ({ path }) => path === `prompts.${promptKey}`,
      );

      expect(prompt, `en missing skills.guide.prompts.${promptKey}`).toBeDefined();
      const toolsNamed = identifiersIn(prompt!.value).filter((identifier) =>
        TOOL_NAMES.has(identifier),
      );
      expect(toolsNamed.length).toBeGreaterThan(0);
      for (const tool of toolsNamed)
        expect(surface.default_toolset.tools, tool).toContain(tool);
    },
  );

  // An agent that has not widened its session only has the default tool set.
  // Copy that names a tool outside it without also naming enable_toolsets
  // sends the reader to a tool their agent cannot see.
  it("names enable_toolsets wherever it names a tool outside the default tool set", () => {
    const defaultTools = new Set(surface.default_toolset.tools);
    const needsToolsetStep = guideStrings().flatMap(({ path, value }) => {
      const identifiers = identifiersIn(value);
      if (identifiers.includes("enable_toolsets")) return [];
      return identifiers
        .filter(
          (identifier) =>
            TOOL_NAMES.has(identifier) && !defaultTools.has(identifier),
        )
        .map((tool) => `skills.guide.${path}: ${tool}`);
    });

    expect(defaultTools).toContain("enable_toolsets");
    expect(needsToolsetStep).toEqual([]);
  });

  it("names the loop setting by the label the loop dialog shows", () => {
    const loopSettingLabel = (en as { boardLoop: { skillsProposalLabel: string } })
      .boardLoop.skillsProposalLabel;
    const loopBody = guideStrings().find(
      ({ path }) => path === "runs.loop.body",
    );

    expect(loopBody, "en missing skills.guide.runs.loop.body").toBeDefined();
    expect(loopBody!.value).toContain(loopSettingLabel);
  });

  // Review L5. The note used to say to turn Skill proposals on; it is on for
  // every board unless someone turns it off (the backend gate reads a missing
  // key as open). If that default ever flips, this copy has to be reread.
  it("describes Skill proposals as on unless someone turned it off, which is the default", () => {
    const loopBody = guideStrings().find(({ path }) => path === "runs.loop.body");

    expect(BOARD_LOOP_DEFAULTS.skills_proposal_enabled).toBe(true);
    expect(loopBody, "en missing skills.guide.runs.loop.body").toBeDefined();
    expect(loopBody!.value).toMatch(/turned off|turns? it off/);
    expect(loopBody!.value).not.toMatch(/turn on/i);
  });

  // Review L7. get_skill truncates long text files and returns binary files
  // as a manifest; an install prompt that says "exactly as returned" makes an
  // agent write a truncated SKILL.md. Every install prompt names the way to a
  // whole file, and that way still exists on get_skill.
  it.each([
    ["skills.guide.prompts.installBoard"],
    ["skills.guide.prompts.installAll"],
    ["skills.use.prompts.install"],
  ])("%s fetches truncated and binary files whole with get_skill's file_path", (path) => {
    const prompt = englishCopy(path);

    expect(prompt, `en missing ${path}`).toBeTypeOf("string");
    expect(Object.keys(surface.tools.get_skill?.params ?? {})).toContain("file_path");
    expect(prompt as string).toContain("get_skill");
    expect(prompt as string).toContain("file_path");
    expect(prompt as string).toMatch(/truncated/);
    expect(prompt as string).toMatch(/binary/);
    expect(prompt as string).not.toMatch(/exactly as returned/);
  });

  // The "Use this skill" panel hands over prompts too, outside skills.guide.
  it("names only tools, prompts and arguments that exist in the Use panel's prompts", () => {
    const usePrompts = (en as { skills: { use: { prompts: Record<string, string> } } })
      .skills.use.prompts;
    const drifted = Object.entries(usePrompts).flatMap(([key, value]) =>
      unknownIdentifiersIn(value).map(
        (identifier) => `skills.use.prompts.${key}: ${identifier}`,
      ),
    );

    expect(Object.keys(usePrompts).length).toBeGreaterThan(0);
    expect(drifted).toEqual([]);
  });

  it("sends people to Approvals by the name the navigation uses", () => {
    const approvalsNavLabel = (en as { nav: { approvals: string } }).nav
      .approvals;
    const proposeBody = guideStrings().find(
      ({ path }) => path === "runs.propose.body",
    );

    expect(proposeBody, "en missing skills.guide.runs.propose.body").toBeDefined();
    expect(proposeBody!.value).toContain(approvalsNavLabel);
  });
});
