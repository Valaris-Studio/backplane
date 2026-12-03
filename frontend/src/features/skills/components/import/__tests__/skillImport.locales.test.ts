// Copyright (c) 2026 Valaris Studio
// SPDX-License-Identifier: AGPL-3.0-or-later

import { describe, it, expect } from "vitest";
import en from "@/i18n/locales/en.json";
import es from "@/i18n/locales/es.json";
import ptBr from "@/i18n/locales/pt-BR.json";

// The import dialog's copy lives under skills.import.* and its refusals under
// errors.<code>. A key missing from a locale ships silently, because i18next
// falls back to English. The English wording itself is pinned by the dialog
// suites, which render through these resources.
const LOCALES = { en, es, "pt-BR": ptBr } as const;
type LocaleName = keyof typeof LOCALES;

const IMPORT_KEYS = [
  "action",
  "title",
  "intro",
  "steps.source",
  "steps.pick",
  "steps.review",
  "source.label",
  "source.placeholder",
  "source.helper",
  "source.findSkills",
  "source.importThisSkill",
  "source.singleSkillNote",
  "source.suggested",
  "source.browse",
  "source.pinnedTo",
  "source.budgetHelp",
  "source.reading",
  "source.slowNote",
  "source.invalidShape",
  "pick.header",
  "pick.found",
  "pick.filterPlaceholder",
  "pick.files",
  "pick.root",
  "pick.cannotRead",
  "pick.overFiles",
  "pick.overSize",
  "pick.alreadyImported",
  "pick.moreHeading",
  "pick.moreNote",
  "pick.descriptionNotRead",
  "pick.matchedByFolder",
  "pick.truncated",
  "pick.none",
  "pick.importAsDraft",
  "pick.back",
  "pick.needsPublisherNote",
  "review.created.title",
  "review.created.body",
  "review.newVersion.title",
  "review.newVersion.body",
  "review.unchanged.title",
  "review.unchanged.body",
  "review.openSkill",
  "review.files.label",
  "review.files.summary",
  "review.files.binary",
  "review.leftOut.label",
  "review.leftOut.overFileLimit",
  "review.leftOut.excludedByCaller",
  "review.leftOut.icon",
  "review.leftOut.incomplete",
  "review.links.label",
  "review.links.intro",
  "review.links.more",
  "review.commands.label",
  "review.commands.intro",
  "review.commands.more",
  "review.notes.label",
  "review.notes.intro",
  "review.changes.label",
  "review.publish",
  "review.published",
  "review.keepDraft",
  "review.kept",
  "review.discard",
  "review.discardTitle",
  "review.discardBodyFirst",
  "review.discardBodyLater",
  "review.needsPublisher",
  "review.copyLink",
  "errors.sourceRateLimitedAt",
  "errors.sourceRateLimited",
  "errors.importRateLimited",
  "errors.notFoundAtPath",
  "errors.didYouMean",
  "errors.listAgain",
  "errors.slugTaken",
  "errors.slugLabel",
  "errors.importAs",
  "errors.tooManyFiles",
  "errors.tooLarge",
  "errors.folderTooLarge",
  "errors.manifestTooLarge",
  "errors.unsupportedNames",
  "errors.pathTooLong",
  "errors.importWithout",
  "errors.tooManyToLeaveOut",
  "errors.unsupportedEntries",
  "errors.disabled",
  "errors.noRights",
  "errors.archived",
  "errors.network",
  "errors.leaveOutCounterFiles",
  "errors.leaveOutCounterSize",
  "errors.importWithoutSelected",
] as const;

// Fallbacks for the same refusals outside the dialog, for example in a toast.
const ERROR_CODES = [
  "invalid_import_source",
  "unsupported_source_host",
  "source_not_found_or_private",
  "source_ref_not_found",
  "source_rate_limited",
  "source_timeout",
  "source_unavailable",
  "import_rate_limited",
  "skill_not_found_at_path",
  "skill_bundle_over_limit",
  "unsupported_file_names",
  "unsupported_tree_entries",
  "file_path_too_long",
  "repository_too_large",
  "commit_not_on_default_branch",
  "skills_import_disabled",
  "skill_archived",
  "slug_not_derivable",
  "skill_version_not_draft",
] as const;

// i18next stores a counted string under suffixed keys instead of the bare one.
const PLURAL_SUFFIXES = ["", "_one", "_other", "_many", "_zero"];
const EM_DASH = "—";

type Tree = { [key: string]: Tree | string };

function nodeAt(tree: unknown, path: string): unknown {
  return path
    .split(".")
    .reduce<unknown>(
      (node, segment) =>
        node !== null && typeof node === "object"
          ? (node as Tree)[segment]
          : undefined,
      tree,
    );
}

/** Every string stored for a key: one, or one per plural form. */
function stringsAt(tree: unknown, path: string): string[] {
  return PLURAL_SUFFIXES.map((suffix) => nodeAt(tree, path + suffix)).filter(
    (value): value is string => typeof value === "string" && value.trim() !== "",
  );
}

function leafStrings(node: unknown): string[] {
  if (typeof node === "string") return [node];
  if (node === null || typeof node !== "object") return [];
  return Object.values(node as Tree).flatMap(leafStrings);
}

function placeholders(text: string): string[] {
  return [...text.matchAll(/\{\{\s*([\w.]+)[^}]*\}\}/g)]
    .map((match) => match[1] ?? "")
    .sort();
}

function importCopy(locale: LocaleName) {
  return nodeAt(LOCALES[locale], "skills.import");
}

describe("skill import copy: every locale carries every key", () => {
  describe.each(Object.keys(LOCALES) as LocaleName[])("%s", (locale) => {
    it.each(IMPORT_KEYS)("skills.import.%s", (key) => {
      expect(stringsAt(importCopy(locale), key)).not.toHaveLength(0);
    });

    it.each(ERROR_CODES)("errors.%s", (code) => {
      expect(stringsAt(LOCALES[locale], "errors." + code)).not.toHaveLength(0);
    });
  });
});

describe("skill import copy: translations keep what the English interpolates", () => {
  it.each(IMPORT_KEYS)("skills.import.%s", (key) => {
    const english = stringsAt(importCopy("en"), key);
    expect(english).not.toHaveLength(0);
    const expected = [...new Set(english.flatMap(placeholders))].sort();

    for (const locale of ["es", "pt-BR"] as const) {
      const translated = stringsAt(importCopy(locale), key);
      expect(translated, locale + " has no " + key).not.toHaveLength(0);
      expect(
        [...new Set(translated.flatMap(placeholders))].sort(),
        locale + " interpolates other values in " + key,
      ).toEqual(expected);
    }
  });
});

describe("skill import copy: house style", () => {
  it.each(Object.keys(LOCALES) as LocaleName[])(
    "%s uses no em dash in the import copy",
    (locale) => {
      const strings = leafStrings(importCopy(locale));
      expect(strings.length).toBeGreaterThanOrEqual(IMPORT_KEYS.length);
      expect(strings.filter((text) => text.includes(EM_DASH))).toEqual([]);
    },
  );

  it.each(Object.keys(LOCALES) as LocaleName[])(
    "%s uses no em dash in the import error fallbacks",
    (locale) => {
      const fallbacks = ERROR_CODES.flatMap((code) =>
        stringsAt(LOCALES[locale], "errors." + code),
      );
      expect(fallbacks.length).toBeGreaterThanOrEqual(ERROR_CODES.length);
      expect(fallbacks.filter((text) => text.includes(EM_DASH))).toEqual([]);
    },
  );

  // Licensing is out of scope by owner decision: the dialog raises no licence
  // warning, so no locale may carry copy for one.
  it.each(Object.keys(LOCALES) as LocaleName[])(
    "%s carries no licence warning in the review copy",
    (locale) => {
      const reviewCopy = leafStrings(nodeAt(importCopy(locale), "review"));
      expect(reviewCopy.length).toBeGreaterThan(0);
      expect(
        reviewCopy.filter((text) =>
          /no licen[cs]e was found|not recognised|no se encontr[oó] .*licencia|nenhuma licen[cç]a/i.test(
            text,
          ),
        ),
      ).toEqual([]);
    },
  );
});

describe("skill import copy: the English a person reads outside the dialog", () => {
  it("names the entry point 'Import'", () => {
    expect(nodeAt(en, "skills.import.action")).toBe("Import");
  });

  it("tells a slug collision on import apart from the template wording", () => {
    // errors.slug_taken already exists for prompt templates and says
    // "another template": the import dialog must not show that sentence.
    expect(String(nodeAt(en, "skills.import.errors.slugTaken"))).toMatch(
      /another skill in this workspace/,
    );
  });
});
