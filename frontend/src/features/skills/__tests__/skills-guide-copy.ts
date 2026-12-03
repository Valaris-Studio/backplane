// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import en from "@/i18n/locales/en.json";

// The agreed English copy of the "How skills work" panel, keyed by its path
// under `skills.guide`. Shared by the locale pin, the accuracy guard and the
// component tests so the three can never disagree about what the guide says.
// Inline code is written here as plain text: the catalog may mark it up with
// backticks or tags, which `plainGuideCopy` removes before comparing.
export const GUIDE_PROSE = {
  open: "How skills work",
  title: "How skills work",
  summary:
    "Bind skills to boards for automated runs, or install them in your own agent sessions.",
  intro:
    "A skill is a folder with a SKILL.md file: a method an agent can follow, such as how to triage a flaky test or write release notes. Skills live in this workspace, keep every version, and reach agents in two ways.",
  collapse: "Collapse",
  dismissHelp:
    'Hide this guide. Bring it back with "How skills work" at the top of the page.',
  "tracks.sessions": "In your own agent sessions",
  "tracks.runs": "In automated runs",

  "sessions.lead":
    "For Claude Code, Codex or any agent you run yourself, connected to Backplane over MCP.",
  "sessions.install.title": "Install",
  "sessions.install.body":
    "Your agent reads the skills and writes them into its own skills folder. Ask it:",
  "sessions.install.allLead":
    "For every published skill in the workspace, not just one board's:",
  "sessions.use.title": "Use",
  "sessions.use.body":
    'The agent picks a skill up when a task matches its description. You can also name it: "Follow the {{skill}} skill."',
  "sessions.save.title": "Save what you worked out",
  "sessions.save.body":
    "When a session produces a method worth keeping, turn it into a skill. Run the MCP prompt skill_from_thread, or ask:",
  "sessions.improve.title": "Improve a skill",
  "sessions.improve.body":
    "When a skill was wrong or incomplete, fix it where it lives. Run the MCP prompt improve_skill, or ask:",
  "sessions.onSave.title": "What happens on save",
  "sessions.onSave.body":
    "If you can manage skills, the new version is published at once and the earlier one stays in the history. If you cannot, the save is refused; ask someone who can manage skills.",
  "sessions.import.title": "Bring in a skill from GitHub",
  "sessions.import.body": "Use Import on this page, or ask:",
  "sessions.import.after":
    "An imported skill is a draft until someone publishes it.",
  "sessions.restoreNote":
    "Restoring an earlier version from an agent needs the skills toolset: ask it to call enable_toolsets with skills first.",
  "sessions.diagram.library": "Workspace skills",
  "sessions.diagram.install": "Your agent installs them",
  "sessions.diagram.follow": "Agent follows the skill",
  "sessions.diagram.save": "You save what it learned",
  "sessions.diagram.newVersion": "new version",
  "sessions.diagram.publishTag": "publishes at once if you can manage skills",

  "runs.lead": "For runners working cards on a board, in pipeline or loop mode.",
  "runs.bind.title": "Bind",
  "runs.bind.body":
    "Open a board's settings and choose its skills. A binding follows the latest published version, or is pinned to one version.",
  "runs.bind.action": "Open board settings",
  "runs.install.title": "The runner installs them",
  "runs.install.body":
    "Before each run the runner copies the board's skills into the working tree: .claude/skills/<slug>/ for Claude Code, .codex/skills/<slug>/ for Codex. Nothing to do by hand. Only published versions are copied; a draft never reaches a run.",
  "runs.propose.title": "Agents propose, people decide",
  "runs.propose.body":
    "When a run works out a reusable method, the agent saves it with save_skill. A runner cannot publish: its save becomes a proposed version and waits in Approvals.",
  "runs.approve.title": "Approve",
  "runs.approve.body":
    "Someone who can manage skills reads the changes and approves or rejects, on the skill or in Approvals. Approved versions are published, and boards that follow the latest version get them on the next run. Pinned boards do not change.",
  "runs.loop.title": "Loop boards",
  // Review L5: Skill proposals is on by default (loop_config_validation.py,
  // `skills_proposal_enabled: True`); only an explicit off closes a board.
  "runs.loop.body":
    "A loop agent can propose as well, unless someone turned off Skill proposals in the board's loop settings.",
  "runs.diagram.bind": "Bind skills to a board",
  "runs.diagram.copy": "Runner copies them into the working tree",
  "runs.diagram.work": "Agent works the card with them",
  "runs.diagram.propose": "Agent proposes an improvement",
  "runs.diagram.approve": "A person approves",
  "runs.diagram.nextRun": "next run",
} as const satisfies Record<string, string>;

export type GuideProseKey = keyof typeof GUIDE_PROSE;
export const GUIDE_PROSE_KEYS = Object.keys(GUIDE_PROSE) as GuideProseKey[];

// Copyable prompts, as stored: `{{workspace}}`, `{{board}}` and `{{skill}}`
// are i18next placeholders the panel fills in; `<owner/repo>` is literal text
// the reader replaces themselves.
export const GUIDE_PROMPTS = {
  // Review L7: get_skill truncates text files over 6000 characters and returns
  // binary files as a manifest; file_path returns one file whole.
  installBoard:
    "List the skills of board {{board}} in workspace {{workspace}} with list_skills and fetch each one with get_skill. For any file marked truncated or binary, call get_skill again with its file_path to get it whole. Write every file into your local skills folder unchanged.",
  installAll:
    "List the skills in workspace {{workspace}} with list_skills and fetch each one with get_skill. For any file marked truncated or binary, call get_skill again with its file_path to get it whole. Write every file into your local skills folder unchanged.",
  saveFromThread:
    "Turn what we worked out in this conversation into a skill in workspace {{workspace}}. Check list_skills first and improve an existing skill instead of creating a near duplicate. Save it with save_skill and tell me the status it returns.",
  improve:
    "Improve the skill {{skill}} in workspace {{workspace}} with what we learned here. Read it with get_skill, change only what the lesson requires, and save it with save_skill, passing the version you read as base_version.",
  import:
    "Enable the skills toolset with enable_toolsets, then use import_skill to list the skills in <owner/repo> for workspace {{workspace}} and import the one I pick as a draft.",
  cardInstruction:
    "If this card produces a reusable method, save it as a skill with save_skill and pass this board's id as board_id. Do not wait for the approval.",
} as const;

export type GuidePromptKey = keyof typeof GUIDE_PROMPTS;

export const SESSIONS_PROMPT_ORDER: GuidePromptKey[] = [
  "installBoard",
  "installAll",
  "saveFromThread",
  "improve",
  "import",
];
export const RUNS_PROMPT_ORDER: GuidePromptKey[] = ["cardInstruction"];

// Accessible names that the spec names as keys but gives no wording for; the
// tests look them up instead of pinning text.
export const GUIDE_A11Y_KEYS = [
  "collapseGuide",
  "dismissGuide",
  "copyPrompt",
] as const;

export function fillPrompt(
  key: GuidePromptKey,
  values: { workspace: string; board?: string; skill?: string },
): string {
  return GUIDE_PROMPTS[key]
    .replaceAll("{{workspace}}", values.workspace)
    .replaceAll("{{board}}", values.board ?? "<board>")
    .replaceAll("{{skill}}", values.skill ?? "<skill>");
}

// Strips inline-code markup (backticks, <code>, numbered Trans tags, emphasis)
// but keeps reader-facing angle placeholders such as <board> or <slug>.
export function plainGuideCopy(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/<\/?(?:code|strong|b|em|kbd|\d+)>/g, "")
    .replace(/`/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function lookup(root: unknown, path: string[]): unknown {
  return path.reduce<unknown>(
    (node, segment) =>
      node && typeof node === "object"
        ? (node as Record<string, unknown>)[segment]
        : undefined,
    root,
  );
}

export function englishGuideCopy(key: string): unknown {
  return lookup(en, ["skills", "guide", ...key.split(".")]);
}

export function englishA11yCopy(key: string): unknown {
  return lookup(en, ["a11y", "skills", key]);
}

// Every string under skills.guide in the shipped English catalog, including
// keys this fixture does not know about, so a guard cannot be sidestepped by
// adding copy under a new key.
export function allEnglishGuideStrings(): Array<{ path: string; value: string }> {
  const collected: Array<{ path: string; value: string }> = [];
  const walk = (node: unknown, path: string) => {
    if (typeof node === "string") collected.push({ path, value: node });
    else if (node && typeof node === "object")
      for (const [key, child] of Object.entries(node))
        walk(child, path ? `${path}.${key}` : key);
  };
  walk(lookup(en, ["skills", "guide"]), "");
  return collected;
}
