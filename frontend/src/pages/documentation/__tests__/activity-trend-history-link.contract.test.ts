// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, expect, it } from "vitest";
import { ES_GETTING_STARTED } from "../content/sections/es/getting-started";
import { PT_BR_GETTING_STARTED } from "../content/sections/pt-BR/getting-started";
import { collectDocumentationTranslatableStrings } from "../section-localization";
import { GettingStartedCreatingYourFirstWorkspace } from "../sections/getting-started-creating-your-first-workspace";

// A bar's link opens History up to the end of its day: everything until then,
// not that day alone. The docs must say what the link does.
const WHAT_THE_LINK_DOES = "History up to the end of that day";
const RETIRED_WORDING = "a link to that day in History";

const SECTION = "creating-your-first-workspace";
const TRANSLATIONS: Record<string, Record<string, string>> = {
  es: ES_GETTING_STARTED[SECTION],
  "pt-BR": PT_BR_GETTING_STARTED[SECTION],
};

function englishStrings() {
  return collectDocumentationTranslatableStrings(
    GettingStartedCreatingYourFirstWorkspace(),
  );
}

function trendParagraph() {
  const matches = englishStrings().filter((text) =>
    text.includes(WHAT_THE_LINK_DOES),
  );
  expect(matches).toHaveLength(1);
  return matches[0]!;
}

describe("activity trend docs: where a bar's link goes", () => {
  it("says the link opens History up to the end of that day", () => {
    expect(trendParagraph()).toContain(`a link to ${WHAT_THE_LINK_DOES}`);
  });

  it("no longer says it links to that day", () => {
    expect(
      englishStrings().filter((text) => text.includes(RETIRED_WORDING)),
    ).toEqual([]);
  });

  it.each(Object.keys(TRANSLATIONS))(
    "%s translates the corrected paragraph and drops the old one",
    (locale) => {
      const translations = TRANSLATIONS[locale]!;
      const translated = translations[trendParagraph()];

      expect(typeof translated).toBe("string");
      expect(translated!.trim()).not.toBe("");
      expect(translated).not.toBe(trendParagraph());
      expect(
        Object.keys(translations).filter((source) =>
          source.includes(RETIRED_WORDING),
        ),
      ).toEqual([]);
    },
  );
});
