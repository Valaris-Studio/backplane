// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import {
  GUIDE_A11Y_KEYS,
  GUIDE_PROMPTS,
  GUIDE_PROSE,
  GUIDE_PROSE_KEYS,
  allEnglishGuideStrings,
  englishA11yCopy,
  englishGuideCopy,
  plainGuideCopy,
  type GuidePromptKey,
} from "./skills-guide-copy";

// The guide tells people what to type at an agent and what a save will do.
// Loose wording here sends them to a refused save or a tool that is not there,
// so the English is pinned word for word. es and pt-BR are held to the same
// key set, placeholders and technical tokens by i18n/__tests__/
// locales.contract.test.ts; this file only pins the English.
const PROSE_KEYS = GUIDE_PROSE_KEYS;
const PROMPT_KEYS = Object.keys(GUIDE_PROMPTS) as GuidePromptKey[];

describe("skills guide English copy", () => {
  it.each(PROSE_KEYS)("skills.guide.%s is the agreed copy", (key) => {
    const value = englishGuideCopy(key);

    expect(value, `en missing skills.guide.${key}`).toBeTypeOf("string");
    expect(plainGuideCopy(value as string)).toBe(GUIDE_PROSE[key]);
  });

  // Prompts are pasted into an agent verbatim, so they carry no markup at all:
  // a stray backtick or tag would land on the clipboard.
  it.each(PROMPT_KEYS)(
    "skills.guide.prompts.%s is the agreed prompt, with no markup",
    (key) => {
      expect(englishGuideCopy(`prompts.${key}`)).toBe(GUIDE_PROMPTS[key]);
    },
  );

  it.each(GUIDE_A11Y_KEYS)("a11y.skills.%s names its control", (key) => {
    const value = englishA11yCopy(key);

    expect(value, `en missing a11y.skills.${key}`).toBeTypeOf("string");
    expect((value as string).trim().length).toBeGreaterThan(0);
  });

  it("gives the header button and the panel title the same words", () => {
    // dismissHelp tells the reader to look for "How skills work" at the top of
    // the page; that only helps while the button is called exactly that.
    expect(englishGuideCopy("open")).toBe(englishGuideCopy("title"));
    expect(englishGuideCopy("dismissHelp")).toContain(
      englishGuideCopy("open") as string,
    );
  });
});

describe("skills guide copy rules", () => {
  // An empty namespace would satisfy every rule below without checking a word.
  function guideStrings() {
    const strings = allEnglishGuideStrings();
    expect(
      strings.length,
      "en has no copy under skills.guide",
    ).toBeGreaterThanOrEqual(PROSE_KEYS.length + PROMPT_KEYS.length);
    return strings;
  }

  it("uses no em or en dash anywhere under skills.guide", () => {
    const withDash = guideStrings()
      .filter(({ value }) => /[—–]/.test(value))
      .map(({ path }) => path);

    expect(withDash).toEqual([]);
  });

  it("uses no em or en dash in the guide's accessible names", () => {
    for (const key of GUIDE_A11Y_KEYS) {
      const value = englishA11yCopy(key);
      expect(value, `en missing a11y.skills.${key}`).toBeTypeOf("string");
      expect(value as string).not.toMatch(/[—–]/);
    }
  });

  it("keeps step titles free of numbering and closing punctuation", () => {
    // The steps are an ordered list, which supplies the number. A number typed
    // into the string would be read twice by a screen reader.
    const titles = guideStrings().filter(({ path }) =>
      path.endsWith(".title"),
    );

    expect(titles.length).toBeGreaterThan(0);
    for (const { path, value } of titles) {
      expect(value, path).not.toMatch(/^\s*\d/);
      expect(value, path).not.toMatch(/[.:]\s*$/);
    }
  });

  it("only uses the three placeholders the panel knows how to fill", () => {
    const unknownPlaceholders = guideStrings().flatMap(
      ({ path, value }) =>
        [...value.matchAll(/\{\{\s*([^{}\s]+)\s*\}\}/g)]
          .map((match) => match[1] ?? "")
          .filter((name) => !["workspace", "board", "skill"].includes(name))
          .map((name) => `${path}: {{${name}}}`),
    );

    expect(unknownPlaceholders).toEqual([]);
  });
});
