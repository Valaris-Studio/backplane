// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

// Mirrors the backend's slug rule for workspaces, boards and skills.
export const SLUG_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// What the prompts and the "name it" sentence are filled with. A value the
// workspace cannot supply stays as an angle token the reader replaces.
// A type, not an interface: i18next takes it as interpolation options.
export type GuidePromptValues = {
  workspace: string;
  board: string;
  skill: string;
};

const PROMPT_PLACEHOLDERS: GuidePromptValues = {
  workspace: "<workspace>",
  board: "<board>",
  skill: "<skill>",
};

type PromptValueCandidates = {
  [name in keyof GuidePromptValues]?: string | null;
};

/** Every value a copyable prompt is filled with. People paste these prompts
 * into agents connected to their workspace, and a link or a name can carry
 * any text, so only a slug is written in: anything else becomes the
 * placeholder the reader fills in themselves. */
export function promptSafeValues(
  candidates: PromptValueCandidates,
): GuidePromptValues {
  const slugOrPlaceholder = (name: keyof GuidePromptValues) => {
    const candidate = candidates[name];
    return candidate && SLUG_PATTERN.test(candidate)
      ? candidate
      : PROMPT_PLACEHOLDERS[name];
  };
  return {
    workspace: slugOrPlaceholder("workspace"),
    board: slugOrPlaceholder("board"),
    skill: slugOrPlaceholder("skill"),
  };
}
